import { describe, expect, test } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { MARKER_TEXT, isNotFound } from '../../src/youtube/playlists';

const first = { continuation: null, startPosition: 0 } as const;
const ids = async (yt: FakeYouTube, id: string) => (await yt.playlist(id).loadPage(first)).entries.map((e) => e.videoId);
const caught = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e);

describe('FakeYouTube', () => {
  test('create, describe, read and delete a playlist, with the not-found delay', async () => {
    const yt = new FakeYouTube(['w1'], { newVisibleAfter: 2 });
    const id = await yt.create('Podcasts', ['a', 'b']);
    const pl = yt.playlist(id);
    // not there yet: reads and edits answer "not found"; two reads use up the delay
    expect(isNotFound(await caught(pl.readMeta()))).toBe(true);
    expect(isNotFound(await caught(pl.describe(MARKER_TEXT)))).toBe(true);
    expect(isNotFound(await caught(pl.loadPage(first)))).toBe(true);
    expect(await pl.readMeta()).toEqual({ title: 'Podcasts', description: '', count: 2 });
    await pl.describe(MARKER_TEXT);
    await pl.rename('Talks');
    expect(await pl.readMeta()).toEqual({ title: 'Talks', description: MARKER_TEXT, count: 2 });
    expect(await ids(yt, id)).toEqual(['a', 'b']);
    // adds land at the bottom and keep duplicates, like YouTube's playlists
    await pl.addVideos(['c', 'a']);
    expect(await ids(yt, id)).toEqual(['a', 'b', 'c', 'a']);
    // Watch Later is its own playlist
    expect(await ids(yt, 'WL')).toEqual(['w1']);
    await yt.delete(id);
    expect(isNotFound(await caught(pl.readMeta()))).toBe(true);
    expect(isNotFound(await caught(pl.removeEntries(['x'])))).toBe(true);
    expect(isNotFound(await caught(yt.playlist('PLnever').readMeta()))).toBe(true);
    expect(yt.log).toEqual(expect.arrayContaining([`create:Podcasts:a,b`, `delete:${id}`]));
  });

  test('listMine shows only visible playlists other than WL and LL', async () => {
    const yt = new FakeYouTube([], { newVisibleAfter: 1 });
    yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
    yt.seedList('PL2', 'Music', ['b'], { privacy: 'PUBLIC' });
    yt.seedList('LL', 'Liked', ['c']);
    const id = await yt.create('New', ['d']);
    expect(await yt.listMine()).toEqual([
      { id: 'PL1', title: 'Podcasts', privacy: 'PRIVATE' },
      { id: 'PL2', title: 'Music', privacy: 'PUBLIC' },
    ]);
    expect(isNotFound(await caught(yt.playlist(id).readMeta()))).toBe(true);
    expect((await yt.listMine()).map((p) => p.id)).toEqual(['PL1', 'PL2', id]);
    expect((await yt.playlist('PL1').readMeta()).description).toBe(MARKER_TEXT);
    // something done on YouTube itself
    yt.setDescription('PL1', 'my notes');
    yt.deleteElsewhere('PL2');
    expect(await yt.listMine()).toEqual([{ id: 'PL1', title: 'Podcasts', privacy: 'PRIVATE' }, { id, title: 'New', privacy: 'PRIVATE' }]);
    expect((await yt.playlist('PL1').readMeta()).description).toBe('my notes');
  });

  test('move before and after reorders entries', async () => {
    const yt = new FakeYouTube();
    const list = yt.seedList('PL1', 'L', ['a', 'b', 'c', 'd'], { marker: true });
    const entry = (v: string) => list.entries().find((e) => e.videoId === v)!.entryId;
    const pl = yt.playlist('PL1');
    await pl.move(entry('d'), { before: entry('a') });
    expect(await ids(yt, 'PL1')).toEqual(['d', 'a', 'b', 'c']);
    await pl.move(entry('d'), { after: entry('b') });
    expect(await ids(yt, 'PL1')).toEqual(['a', 'b', 'd', 'c']);
    await expect(pl.move('missing', { after: entry('b') })).rejects.toMatchObject({ name: 'Rejected' });
    // entry ids are unique across playlists
    const wlIds = yt.wl.entries().map((e) => e.entryId);
    expect(list.entries().some((e) => wlIds.includes(e.entryId))).toBe(false);
  });

  test('failOn makes the Nth call of a method fail', async () => {
    const yt = new FakeYouTube([], { failOn: [{ method: 'readMeta', call: 2 }, { method: 'create', call: 1 }] });
    yt.seedList('PL1', 'L', ['a'], { marker: true });
    await expect(yt.create('x', ['a'])).rejects.toMatchObject({ name: 'RequestFailed' });
    await yt.playlist('PL1').readMeta();
    await expect(yt.playlist('PL1').readMeta()).rejects.toMatchObject({ name: 'RequestFailed' });
    await yt.playlist('PL1').readMeta();
  });

  test('metaLagReads keeps showing the old title for a few reads', async () => {
    const yt = new FakeYouTube([], { metaLagReads: 2 });
    yt.seedList('PL1', 'Old', ['a'], { marker: true });
    await yt.playlist('PL1').rename('New');
    expect((await yt.playlist('PL1').readMeta()).title).toBe('Old');
    expect((await yt.playlist('PL1').readMeta()).title).toBe('Old');
    expect((await yt.playlist('PL1').readMeta()).title).toBe('New');
  });
});
