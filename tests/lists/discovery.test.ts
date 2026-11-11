import { expect, test } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { discoverLists } from '../../src/lists/discovery';

test('only playlists with the marker are lists; others are read once and remembered', async () => {
  const yt = new FakeYouTube();
  yt.seedList('PL1', 'Podcasts', ['a', 'b'], { marker: true });
  yt.seedList('PL2', 'Music', ['c'], { privacy: 'PUBLIC' });
  yt.seedList('PL3', 'Talks', ['d'], { description: 'my own notes\nMade with Watch Later Manager — keep this line to keep the list in the manager.' });
  const first = await discoverLists(yt, {});
  expect(first.lists).toEqual([
    { id: 'PL1', title: 'Podcasts', privacy: 'PRIVATE', count: 2 },
    { id: 'PL3', title: 'Talks', privacy: 'PRIVATE', count: 1 },
  ]);
  expect(first.seen).toEqual({ PL1: 'list', PL2: 'other', PL3: 'list' });
  expect(first.dropped).toEqual([]);

  // the second time, the other playlist isn't read again; known lists are
  const reads = () => yt.log.filter((l) => l.startsWith('readMeta:'));
  const before = reads().length;
  const second = await discoverLists(yt, first.seen);
  expect(reads().slice(before).sort()).toEqual(['readMeta:PL1', 'readMeta:PL3']);
  expect(second.lists.map((l) => l.id)).toEqual(['PL1', 'PL3']);
});

test('a list whose marker was removed, or that was deleted on YouTube, is dropped', async () => {
  const yt = new FakeYouTube();
  yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
  yt.seedList('PL2', 'Talks', ['b'], { marker: true });
  yt.seedList('PL3', 'Keep', ['c'], { marker: true });
  const { seen } = await discoverLists(yt, {});
  yt.setDescription('PL1', 'no marker now');
  yt.deleteElsewhere('PL2');
  const r = await discoverLists(yt, seen);
  expect(r.lists.map((l) => l.id)).toEqual(['PL3']);
  expect(r.dropped.sort()).toEqual(['PL1', 'PL2']);
  expect(r.seen).toEqual({ PL1: 'other', PL3: 'list' });
});

test('a known list missing from the listing for a moment is kept when it still reads with its marker', async () => {
  const yt = new FakeYouTube();
  yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
  const { seen } = await discoverLists(yt, {});
  const listMine = yt.listMine.bind(yt);
  yt.listMine = async () => (await listMine()).filter((p) => p.id !== 'PL1');
  const r = await discoverLists(yt, seen);
  expect(r.lists).toEqual([{ id: 'PL1', title: 'Podcasts', privacy: null, count: 1 }]);
  expect(r.dropped).toEqual([]);
});

test('a playlist in the listing that cannot be read yet is left for next time', async () => {
  const yt = new FakeYouTube([], { newVisibleAfter: 1 });
  yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
  const id = await yt.create('New', ['b']);
  const listMine = yt.listMine.bind(yt);
  // the listing already shows it, but reading it still says "does not exist"
  yt.listMine = async () => [...(await listMine()), { id, title: 'New', privacy: 'PRIVATE' }];
  const r = await discoverLists(yt, {});
  expect(r.lists.map((l) => l.id)).toEqual(['PL1']);
  expect(r.seen).toEqual({ PL1: 'list' });
});
