// Per-view sort memory, list custom order, bookmark lines, sublists and importing playlists.
import { expect, test } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { dividerToken } from '../../src/order/order';
import { KEYS, memoryKV } from '../../src/store/kv';
import { setupLists } from '../helpers/listController';

test('each view keeps its own sort, also after a restart', async () => {
  const yt = new FakeYouTube(['w1', 'w2']);
  yt.seedList('PL1', 'Podcasts', ['a', 'b'], { marker: true });
  yt.seedList('PL2', 'Talks', ['c'], { marker: true });
  const kv = memoryKV();
  const { c } = setupLists({ yt, kv });
  await c.start();
  c.setQuery({ sort: 'duration', desc: true });
  await c.openSource({ kind: 'list', id: 'PL1' });
  expect(c.getState().query).toMatchObject({ sort: 'custom', desc: false });
  c.setQuery({ sort: 'title', desc: true });
  await c.openSource({ kind: 'list', id: 'PL2' });
  expect(c.getState().query).toMatchObject({ sort: 'custom', desc: false });
  await c.openSource({ kind: 'list', id: 'PL1' });
  expect(c.getState().query).toMatchObject({ sort: 'title', desc: true });
  await c.idle();

  const again = setupLists({ yt, kv });
  await again.c.start();
  expect(again.c.getState().query).toMatchObject({ sort: 'duration', desc: true });
  await again.c.openSource({ kind: 'list', id: 'PL1' });
  expect(again.c.getState().query).toMatchObject({ sort: 'title', desc: true });
});

test('new videos go on top of a list, and its custom order survives a restart', async () => {
  const yt = new FakeYouTube(['w1', 'w2', 'w3']);
  yt.seedList('PL1', 'Podcasts', ['a', 'b'], { marker: true });
  const kv = memoryKV();
  const { c, listEntry } = setupLists({ yt, kv });
  await c.start();
  await c.openSource({ kind: 'list', id: 'PL1' });
  expect(c.visible().map((r) => r.videoId)).toEqual(['b', 'a']);
  c.moveInListOrder('PL1', [listEntry('PL1', 'a')], 'top');
  await c.addToLists(['w1'], [{ listId: 'PL1' }]);
  await c.idle();
  expect(c.visible().map((r) => r.videoId)).toEqual(['w1', 'a', 'b']);
  // YouTube's order is untouched
  expect(yt.list('PL1')!.entries().map((e) => e.videoId)).toEqual(['a', 'b', 'w1']);

  const again = setupLists({ yt, kv });
  await again.c.start();
  await again.c.openSource({ kind: 'list', id: 'PL1' });
  expect(again.c.visible().map((r) => r.videoId)).toEqual(['w1', 'a', 'b']);
  // the local reorder can be undone
  const rec = c.getState().history.find((r) => r.kind === 'reorder')!;
  c.undo(rec.opId);
  await c.idle();
  expect(c.visible().map((r) => r.videoId)).toEqual(['w1', 'b', 'a']);
});

test('bookmark lines sit between videos, move, rename and delete', async () => {
  const { c, wlEntry } = setupLists({ wl: ['w1', 'w2', 'w3'] });
  await c.start();
  c.setQuery({ sort: 'custom' });
  const order = () => c.getState().customOrder;
  const id = c.addDivider('Weekend', { before: 'w2' })!;
  expect(order()).toEqual(['w1', dividerToken(id), 'w2', 'w3']);
  // moving videos doesn't move the line
  c.move(['w3'], 'top');
  expect(order()).toEqual(['w3', 'w1', dividerToken(id), 'w2']);
  c.moveDivider(id, 'bottom');
  expect(order()).toEqual(['w3', 'w1', 'w2', dividerToken(id)]);
  c.renameDivider(id, 'Later');
  expect(c.getState().dividers[id]).toBe('Later');
  // removing videos keeps the line
  c.remove([wlEntry('w2')]);
  await c.idle();
  expect(order()).toEqual(['w3', 'w1', dividerToken(id)]);
  c.deleteDivider(id);
  expect(order()).toEqual(['w3', 'w1']);
  expect(c.getState().dividers).toEqual({});
});

test('importing playlists makes them lists without touching YouTube, and they stay lists', async () => {
  const yt = new FakeYouTube(['w1']);
  yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
  yt.seedList('PL2', 'Music', ['b', 'c'], { privacy: 'PUBLIC' });
  yt.seedList('PL3', 'Old', ['d']);
  const kv = memoryKV();
  const { c } = setupLists({ yt, kv });
  await c.start();
  const found = await c.importable();
  expect(Array.isArray(found) && found.map((p) => p.id)).toEqual(['PL2', 'PL3']);
  expect(await c.importLists(['PL2'])).toEqual({ imported: 1 });
  expect(c.getState().lists.map((l) => [l.title, l.count])).toEqual([
    ['Podcasts', 1],
    ['Music', 2],
  ]);
  expect((await yt.playlist('PL2').readMeta()).description).toBe('');
  await c.refreshLists();
  await c.idle();
  expect(c.getState().lists.map((l) => l.id)).toEqual(['PL1', 'PL2']);

  const again = setupLists({ yt, kv });
  await again.c.start();
  await again.c.refreshLists();
  expect(again.c.getState().lists.map((l) => l.id)).toEqual(['PL1', 'PL2']);
  again.c.forgetList('PL2');
  await again.c.idle();
  await again.c.refreshLists();
  expect(again.c.getState().lists.map((l) => l.id)).toEqual(['PL1']);
  expect(yt.list('PL2')).toBeTruthy();
  expect(await kv.get(KEYS.importedLists)).toEqual([]);
});

test('lists nest inside each other and the layout is saved', async () => {
  const yt = new FakeYouTube(['w1']);
  yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
  yt.seedList('PL2', 'Talks', ['b'], { marker: true });
  const kv = memoryKV();
  const { c } = setupLists({ yt, kv });
  await c.start();
  c.nestList('PL2', 'PL1');
  c.nestList('PL1', 'PL2'); // a loop: ignored
  c.setListSort('name', true);
  await c.idle();
  expect(c.getState().listLayout).toMatchObject({ parent: { PL2: 'PL1' }, sort: 'name', desc: true });
  const again = setupLists({ yt, kv });
  await again.c.start();
  expect(again.c.getState().listLayout.parent).toEqual({ PL2: 'PL1' });
});

test('watched marks are kept across restarts and toggle together', async () => {
  const kv = memoryKV();
  const { c } = setupLists({ wl: ['w1', 'w2'], kv });
  await c.start();
  c.markWatched(['w1']);
  c.markWatched(['w1', 'w2']); // not all watched: marks both
  expect([...c.getState().watched].sort()).toEqual(['w1', 'w2']);
  c.markWatched(['w1', 'w2']); // all watched: unmarks both
  expect(c.getState().watched.size).toBe(0);
  c.markWatched(['w2'], true);
  c.setQuery({ watched: 'hide' });
  expect(c.visible().map((r) => r.videoId)).toEqual(['w1']);
  await c.idle();
  const again = setupLists({ wl: ['w1', 'w2'], kv });
  await again.c.start();
  expect([...again.c.getState().watched]).toEqual(['w2']);
});

const ids = (yt: FakeYouTube, id: string) => yt.list(id)!.entries().map((e) => e.videoId);

test('marking watched archives: a Watched list is made, and the videos leave Watch Later and the other lists', async () => {
  const yt = new FakeYouTube(['w1', 'w2', 'w3']);
  yt.seedList('PL1', 'Podcasts', ['w1', 'x9'], { marker: true });
  yt.seedList('PL2', 'Music', ['w1', 'm1']);
  const { c } = setupLists({ yt });
  await c.start();
  await c.importLists(['PL2']);
  await c.openSource({ kind: 'list', id: 'PL2' });
  await c.idle();
  c.markWatched(['w1', 'x9']);
  await c.idle();
  const watched = c.getState().lists.find((l) => l.title === 'Watched')!;
  expect(watched).toBeTruthy();
  expect(ids(yt, watched.id).sort()).toEqual(['w1', 'x9']);
  expect(ids(yt, 'WL')).toEqual(['w2', 'w3']);
  expect(ids(yt, 'PL1')).toEqual([]);
  // imported lists are written to as well
  expect(ids(yt, 'PL2')).toEqual(['m1']);

  // the next one goes to the same list
  c.markWatched(['w2']);
  await c.idle();
  expect(c.getState().lists.filter((l) => l.title === 'Watched')).toHaveLength(1);
  expect(ids(yt, watched.id).sort()).toEqual(['w1', 'w2', 'x9']);
  // unmarking only removes the mark
  c.markWatched(['w2'], false);
  await c.idle();
  expect(ids(yt, watched.id)).toContain('w2');
});

test('the archive list can be another list, and archiving can be off', async () => {
  const yt = new FakeYouTube(['w1', 'w2']);
  yt.seedList('PL1', 'Done', [], { marker: true });
  const { c } = setupLists({ yt });
  await c.start();
  c.setSettings({ archiveListId: 'PL1' });
  c.markWatched(['w1']);
  await c.idle();
  expect(ids(yt, 'PL1')).toEqual(['w1']);
  expect(ids(yt, 'WL')).toEqual(['w2']);
  c.setSettings({ archiveWatched: false });
  c.markWatched(['w2']);
  await c.idle();
  expect(ids(yt, 'WL')).toEqual(['w2']);
  expect(c.getState().watched.has('w2')).toBe(true);
});

test('a failed archive add leaves the video in its lists', async () => {
  const yt = new FakeYouTube(['w1']);
  const done = yt.seedList('PL1', 'Done', [], { marker: true });
  yt.seedList('PL2', 'Podcasts', ['w1'], { marker: true });
  const { c } = setupLists({ yt });
  await c.start();
  c.setSettings({ archiveListId: 'PL1' });
  done.addVideos = async () => {
    throw new Error('boom');
  };
  c.markWatched(['w1']);
  await c.idle();
  expect(ids(yt, 'PL2')).toEqual(['w1']);
  expect(ids(yt, 'WL')).toEqual(['w1']);
});

test('two videos marked watched quickly both reach a Watched list that is still being made', async () => {
  const yt = new FakeYouTube(['w1', 'w2', 'w3']);
  const { c } = setupLists({ yt });
  await c.start();
  c.markWatched(['w1']);
  c.markWatched(['w2']);
  await c.idle();
  const watched = c.getState().lists.filter((l) => l.title === 'Watched');
  expect(watched).toHaveLength(1);
  expect(ids(yt, watched[0]!.id).sort()).toEqual(['w1', 'w2']);
  expect(ids(yt, 'WL')).toEqual(['w3']);
});
