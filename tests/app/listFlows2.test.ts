// Moving out of Watch Later, Add back, pasting into a list, reordering a list (Plan 3b-2 Task 7).
import { expect, test } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { setupLists } from '../helpers/listController';

/** 11-character ids, so they work in YouTube links */
const V = (c: string) => c.repeat(11);
const order = (yt: FakeYouTube, id: string) => (id === 'WL' ? yt.wl : yt.list(id)!).entries().map((e) => e.videoId);

test('moving adds to the list first, then removes from Watch Later, and one undo reverses both', async () => {
  const { c, yt } = setupLists({ wl: ['w1', 'w2', 'w3'] });
  yt.seedList('PL1', 'Podcasts', ['w1'], { marker: true });
  await c.start();
  expect(await c.addToLists(['w1', 'w2'], [{ listId: 'PL1' }], { removeFromWatchLater: true })).toEqual({ queued: 1 });
  const ops = c.getState().operations;
  const add = ops.find((o) => o.playlistId === 'PL1')!;
  const removal = ops.find((o) => o.kind === 'remove')!;
  expect(removal).toMatchObject({ label: 'Move 2 videos to Podcasts', dependsOn: [add.id] });
  await c.idle();
  expect(order(yt, 'PL1')).toEqual(['w1', 'w2']);
  expect(order(yt, 'WL')).toEqual(['w3']);
  let s = c.getState();
  expect(s.notice).toBe('Moved 2 of 2 to Podcasts — confirmed by YouTube');
  // one undo step for the whole move
  expect(s.history.map((r) => r.kind)).toEqual(['move']);
  const move = s.history[0]!;
  expect(move.items.map((i) => i.videoId)).toEqual(['w1', 'w2']);
  expect(move.list?.added).toEqual([{ playlistId: 'PL1', entryIds: [yt.list('PL1')!.entries()[1]!.entryId] }]);

  c.undo(move.opId);
  await c.idle();
  expect(order(yt, 'WL').sort()).toEqual(['w1', 'w2', 'w3']);
  expect(order(yt, 'PL1')).toEqual(['w1']);
  s = c.getState();
  expect(s.history.find((r) => r.opId === move.opId)?.undone).toBe(true);
});

test('a move whose list add fails removes nothing from Watch Later', async () => {
  const { c, yt } = setupLists({ wl: ['w1', 'w2'] });
  yt.seedList('PL1', 'Podcasts', [], { marker: true, fake: { alwaysFail: ['addVideos'] } });
  await c.start();
  await c.addToLists(['w1', 'w2'], [{ listId: 'PL1' }], { removeFromWatchLater: true });
  await c.idle();
  const add = c.getState().operations.find((o) => o.playlistId === 'PL1')!;
  expect(add.status).toBe('failed');
  c.discard(add.id);
  await c.idle();
  const removal = c.getState().operations.find((o) => o.kind === 'remove')!;
  expect(removal.status).toBe('failed');
  expect(removal.error?.message).toBe("Not run: add 2 videos to Podcasts didn't finish");
  expect(order(yt, 'WL')).toEqual(['w1', 'w2']);
  expect(yt.wl.removeCalls).toEqual([]);
});

test('moving to a new list creates it, then removes from Watch Later', async () => {
  const { c, yt } = setupLists({ wl: ['w1', 'w2'] });
  await c.start();
  await c.addToLists(['w1'], [{ newName: 'Later' }], { removeFromWatchLater: true });
  await c.idle();
  expect(order(yt, 'PLfake1')).toEqual(['w1']);
  expect(order(yt, 'WL')).toEqual(['w2']);
  expect(c.getState().history[0]).toMatchObject({ kind: 'move', label: 'Move 1 video to Later' });
});

test('Add back re-adds to Watch Later and refuses over 5,000', async () => {
  const { c, yt } = setupLists({ wl: ['w1'] });
  yt.seedList('PL1', 'Podcasts', ['x9'], { marker: true });
  await c.start();
  expect(c.addBack(['x9'])).toMatchObject({ queued: ['x9'], overCapacity: false });
  await c.idle();
  expect(order(yt, 'WL')).toEqual(['x9', 'w1']);

  const full = setupLists({ yt: new FakeYouTube(['w1'], { wl: { frozenCount: 5000 } }) });
  await full.c.start();
  expect(full.c.addBack(['x8'])).toMatchObject({ queued: [], overCapacity: true });
  expect(full.c.getState().notice).toBe('Watch Later would pass 5,000 videos — nothing added.');
});

test('pasting with a list open adds to Watch Later and then to the list', async () => {
  const { c, yt } = setupLists({ wl: [V('a')] });
  yt.seedList('PL1', 'Podcasts', [], { marker: true });
  await c.start();
  await c.openSource({ kind: 'list', id: 'PL1' });
  const r = c.addFromText(`https://youtu.be/${V('a')} https://youtu.be/${V('b')}`);
  expect(r).toMatchObject({ queued: [V('b')], alreadyPresent: [V('a')] });
  await c.idle();
  expect(order(yt, 'WL').sort()).toEqual([V('a'), V('b')]);
  expect(order(yt, 'PL1').sort()).toEqual([V('a'), V('b')]);
  expect(c.visible().map((r) => r.videoId).sort()).toEqual([V('a'), V('b')]);
});

test('reordering a list sends the moves, and undo restores the order', async () => {
  const { c, yt, listEntry } = setupLists();
  yt.seedList('PL1', 'Podcasts', ['a', 'b', 'c', 'd'], { marker: true });
  await c.start();
  await c.openSource({ kind: 'list', id: 'PL1' });
  c.setQuery({ sort: 'youtube' });
  const e = (v: string) => listEntry('PL1', v);
  c.moveInList('PL1', [e('c'), e('d')], 'top');
  await c.idle();
  expect(order(yt, 'PL1')).toEqual(['c', 'd', 'a', 'b']);
  expect(c.visible().map((r) => r.videoId)).toEqual(['c', 'd', 'a', 'b']);
  const rec = c.getState().history[0]!;
  expect(rec).toMatchObject({ kind: 'list-reorder', label: 'Reorder Podcasts', list: { playlistId: 'PL1', title: 'Podcasts' } });

  c.undo(rec.opId);
  await c.idle();
  expect(order(yt, 'PL1')).toEqual(['a', 'b', 'c', 'd']);
  expect(c.getState().history.find((r) => r.opId === rec.opId)?.undone).toBe(true);

  c.moveInList('PL1', [e('d')], { before: e('b') });
  await c.idle();
  expect(order(yt, 'PL1')).toEqual(['a', 'd', 'b', 'c']);
  c.moveInList('PL1', [e('a')], 'bottom');
  await c.idle();
  expect(order(yt, 'PL1')).toEqual(['d', 'b', 'c', 'a']);
});
