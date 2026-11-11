// Fixes from the Plan 3b-2 final review.
import { expect, test } from 'vitest';
import type { OpItem } from '../../src/app/types';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { NOT_A_LIST, createQueue } from '../../src/queue/queue';
import { KEYS, memoryKV } from '../../src/store/kv';
import { loadAll } from '../../src/youtube/loadAll';
import { setupLists } from '../helpers/listController';

const order = (yt: FakeYouTube, id: string) => (id === 'WL' ? yt.wl : yt.list(id)!).entries().map((e) => e.videoId);

test('adding to a list checks YouTube first, so a video added elsewhere is not added twice', async () => {
  const { c, yt } = setupLists({ wl: ['w1', 'w2'] });
  const list = yt.seedList('PL1', 'Podcasts', ['w1'], { marker: true });
  await c.start();
  await c.openSource({ kind: 'list', id: 'PL1' });
  await c.openSource({ kind: 'wl' });
  // added on the phone meanwhile: the copy here doesn't know
  list.addElsewhere('w2');
  expect(await c.addToLists(['w2'], [{ listId: 'PL1' }])).toEqual({ queued: 0 });
  await c.idle();
  expect(order(yt, 'PL1').filter((v) => v === 'w2')).toHaveLength(1);
});

test('a playlist whose marker was removed on YouTube is never written to', async () => {
  const { c, yt } = setupLists({ wl: ['w1'] });
  yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
  yt.seedList('PL2', 'Talks', ['b'], { marker: true });
  await c.start();
  await c.openSource({ kind: 'list', id: 'PL1' });
  yt.setDescription('PL1', 'my own notes');
  yt.setDescription('PL2', 'my own notes');
  // each failure stops the queue, as any failed change does; the user discards it
  const failNext = async (label: string) => {
    await c.idle();
    const op = c.getState().operations.find((o) => o.label === label)!;
    expect(op.status).toBe('failed');
    expect(op.error?.message).toBe(NOT_A_LIST);
    c.discard(op.id);
  };
  await c.addToLists(['w1'], [{ listId: 'PL1' }]);
  c.renameList('PL2', 'Chats');
  await failNext('Add 1 video to Podcasts');
  await failNext('Rename list Talks to Chats');
  expect(yt.list('PL1')!.addCalls).toEqual([]);
  expect(yt.meta('PL2')?.title).toBe('Talks');

  c.deleteList('PL1');
  await failNext('Delete list Podcasts');
  await c.idle();
  expect(yt.list('PL1')).toBeDefined();
});

test('a discarded list change that never ran is not reported as done', async () => {
  const kv = memoryKV();
  await kv.set(KEYS.queue, [
    { id: 'del1', kind: 'delete-list', label: 'Delete list Podcasts', items: [], createdAt: 0, status: 'queued', error: null, undoOf: null, playlistId: 'PL1' },
  ]);
  const { c, yt } = setupLists({ kv });
  yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
  await c.start();
  expect(c.getState().paused.map((o) => o.id)).toEqual(['del1']);
  c.discard('del1');
  await c.idle();
  const s = c.getState();
  expect(s.operations.find((o) => o.id === 'del1')?.status).toBe('failed');
  expect(s.lists.map((l) => l.id)).toEqual(['PL1']);
  expect(s.history.some((r) => r.kind === 'list-delete')).toBe(false);
  expect(s.notice).not.toMatch(/^Deleted/);
  expect(yt.list('PL1')).toBeDefined();
});

test("Watch Later's view is the same array until something changes", async () => {
  const { c } = setupLists();
  await c.start();
  expect(c.visible()).toBe(c.visible());
});

test('a list made from many videos is created with the first 50, then the rest are added in batches', async () => {
  const yt = new FakeYouTube([], { list: { failOn: [{ method: 'addVideos', call: 1 }] } });
  let n = 0;
  const queue = createQueue({
    api: yt.wl,
    playlists: yt,
    kv: memoryKV(),
    reconcileList: async (id) => (await loadAll(id === 'WL' ? yt.wl : yt.playlist(id), { showUnavailable: false, sleep: async () => {} })).entries,
    now: () => 0,
    sleep: async () => {},
    newId: () => `op${++n}`,
  });
  const items: OpItem[] = Array.from({ length: 60 }, (_, i) => ({ videoId: `v${i}`, entryId: null, title: `v${i}`, state: 'queued' }));
  const op = queue.enqueueList({ kind: 'create-list', label: 'Create list Big', title: 'Big', items });
  await queue.idle();
  const id = queue.operations().find((o) => o.id === op.id)!.createdPlaylistId!;
  expect(yt.log.find((l) => l.startsWith('create:'))?.split(':')[2]?.split(',')).toHaveLength(50);
  // the second batch failed: the rest is retried as adds to the same playlist
  expect(queue.operations().find((o) => o.id === op.id)?.status).toBe('partial');
  queue.retry(op.id);
  await queue.idle();
  const done = queue.operations().find((o) => o.id === op.id)!;
  expect(done.status).toBe('done');
  expect(yt.calls.create).toBe(1);
  expect(order(yt, id)).toEqual(items.map((i) => i.videoId));
});

test('Refresh lists keeps a list YouTube’s listing does not show yet', async () => {
  const { c, yt } = setupLists({ wl: ['w1'] });
  await c.start();
  await c.addToLists(['w1'], [{ newName: 'Later' }]);
  await c.idle();
  const listMine = yt.listMine.bind(yt);
  yt.listMine = async () => (await listMine()).filter((p) => p.id !== 'PLfake1');
  await c.refreshLists();
  expect(c.getState().lists.map((l) => l.title)).toEqual(['Later']);
});
