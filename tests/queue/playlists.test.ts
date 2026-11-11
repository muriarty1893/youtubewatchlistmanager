// The queue on any playlist, and the single-step list operations (spec: lists-as-playlists §4).
import { describe, expect, test } from 'vitest';
import type { OpItem, Operation } from '../../src/app/types';
import { FakeYouTube, type FakeYouTubeOptions } from '../../src/dev/fakeYouTube';
import { LIST_GONE, createQueue } from '../../src/queue/queue';
import { KEYS, memoryKV, type KV } from '../../src/store/kv';
import { WlmError } from '../../src/youtube/errors';
import { loadAll } from '../../src/youtube/loadAll';
import { MARKER_TEXT, type PlaylistsApi } from '../../src/youtube/playlists';

function setup(o: { wl?: string[]; yt?: FakeYouTubeOptions; kv?: KV; wrap?: (yt: FakeYouTube) => PlaylistsApi } = {}) {
  const yt = new FakeYouTube(o.wl ?? [], o.yt);
  const playlists = o.wrap?.(yt) ?? yt;
  const sleeps: number[] = [];
  const reconciled: string[] = [];
  const backups: Operation[] = [];
  let n = 0;
  const queue = createQueue({
    api: yt.wl,
    playlists,
    kv: o.kv ?? memoryKV(),
    reconcileList: async (playlistId) => {
      reconciled.push(playlistId);
      const api = playlistId === 'WL' ? yt.wl : playlists.playlist(playlistId);
      return (await loadAll(api, { showUnavailable: false, sleep: async () => {} })).entries;
    },
    beforeRemove: async (op) => {
      backups.push(op);
    },
    now: () => 0,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    newId: () => `op${++n}`,
  });
  const op = (id: string) => queue.operations().find((x) => x.id === id)!;
  return { yt, queue, sleeps, reconciled, backups, op };
}

const item = (videoId: string, entryId: string | null = null): OpItem => ({ videoId, entryId, title: `Title ${videoId}`, state: 'queued' });
const order = (yt: FakeYouTube, id: string) => yt.list(id)!.entries().map((e) => e.videoId);
const entryOf = (yt: FakeYouTube, id: string, videoId: string) => yt.list(id)!.entries().find((e) => e.videoId === videoId)!.entryId;

describe('add and remove on a list', () => {
  test('add and remove on a list use that playlist and its count', async () => {
    const { yt, queue, op, backups } = setup({ wl: ['w1'] });
    const list = yt.seedList('PL1', 'Podcasts', ['a', 'b'], { marker: true });
    const add = queue.enqueueList({ kind: 'add', label: 'Add 2 videos to Podcasts', playlistId: 'PL1', items: [item('c'), item('d')] });
    await queue.idle();
    expect(op(add.id).status).toBe('done');
    expect(op(add.id).items.map((i) => [i.videoId, i.state, i.entryId])).toEqual([
      ['c', 'confirmed', entryOf(yt, 'PL1', 'c')],
      ['d', 'confirmed', entryOf(yt, 'PL1', 'd')],
    ]);
    expect(order(yt, 'PL1')).toEqual(['a', 'b', 'c', 'd']);

    const rem = queue.enqueueList({ kind: 'remove', label: 'Remove 1 video from Podcasts', playlistId: 'PL1', items: [item('b', entryOf(yt, 'PL1', 'b'))] });
    await queue.idle();
    expect(op(rem.id).status).toBe('done');
    expect(order(yt, 'PL1')).toEqual(['a', 'c', 'd']);
    expect(backups.map((b) => [b.id, b.playlistId])).toEqual([[rem.id, 'PL1']]);
    // Watch Later was neither read nor changed
    expect(yt.wl.calls).toEqual({ loadPage: 0, addVideos: 0, removeEntries: 0 });
    expect(list.calls.loadPage).toBeGreaterThan(0);
  });

  test('a list deleted elsewhere makes a change to it fail with a clear message', async () => {
    const { yt, queue, op } = setup();
    yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
    yt.deleteElsewhere('PL1');
    const add = queue.enqueueList({ kind: 'add', label: 'Add 1 video to Podcasts', playlistId: 'PL1', items: [item('c')] });
    await queue.idle();
    expect(op(add.id).status).toBe('failed');
    expect(op(add.id).error).toMatchObject({ message: LIST_GONE, details: { notFound: true } });
    expect(LIST_GONE).toBe('This list no longer exists on YouTube');
  });

  test('a list changed elsewhere between batches is settled by the reload', async () => {
    // after the first batch is sent, another computer adds a video to the same list
    let removes = 0;
    const { yt, queue, op, reconciled } = setup({
      wrap: (yt) => ({
        listMine: () => yt.listMine(),
        create: (t, v) => yt.create(t, v),
        delete: (id) => yt.delete(id),
        playlist(id) {
          const pl = yt.playlist(id);
          return {
            ...pl,
            async removeEntries(e) {
              const r = await pl.removeEntries(e);
              if (++removes === 2) yt.list(id)!.addElsewhere('zz');
              return r;
            },
          };
        },
      }),
    });
    const vids = Array.from({ length: 60 }, (_, i) => `v${i}`);
    yt.seedList('PL1', 'Big', vids, { marker: true });
    const items = yt.list('PL1')!.entries().map((e) => item(e.videoId, e.entryId));
    const rem = queue.enqueueList({ kind: 'remove', label: 'Remove 60 videos from Big', playlistId: 'PL1', items });
    await queue.idle();
    expect(op(rem.id).status).toBe('done');
    expect(op(rem.id).items.every((i) => i.state === 'confirmed')).toBe(true);
    expect(reconciled).toEqual(['PL1']);
    expect(order(yt, 'PL1')).toEqual(['zz']);
  });
});

describe('list operations', () => {
  test('create-list waits for the new playlist to appear, then confirms it with its marker and videos', async () => {
    const { yt, queue, op, sleeps } = setup({ yt: { newVisibleAfter: 2 } });
    const c = queue.enqueueList({ kind: 'create-list', label: 'Create list Podcasts', title: 'Podcasts', items: [item('a'), item('b')] });
    await queue.idle();
    const done = op(c.id);
    expect(done.status).toBe('done');
    const id = done.createdPlaylistId!;
    expect(id).toMatch(/^PLfake/);
    expect(yt.meta(id)).toEqual({ title: 'Podcasts', description: MARKER_TEXT, privacy: 'PRIVATE' });
    expect(done.items.map((i) => [i.videoId, i.state, i.entryId])).toEqual([
      ['a', 'confirmed', entryOf(yt, id, 'a')],
      ['b', 'confirmed', entryOf(yt, id, 'b')],
    ]);
    // created once; the marker was written only once YouTube showed the playlist
    expect(yt.log.filter((l) => l.startsWith('create:'))).toEqual(['create:Podcasts:a,b']);
    const describeAt = yt.log.findIndex((l) => l.startsWith('describe:'));
    expect(yt.log.slice(0, describeAt).filter((l) => l.startsWith('readMeta:'))).toHaveLength(3);
    expect(sleeps.slice(0, 2)).toEqual([1000, 2000]);
  });

  test('a create-list that stopped after creating is finished on retry without a second playlist', async () => {
    const { yt, queue, op } = setup({ yt: { failOn: [{ method: 'describe', call: 1 }] } });
    const c = queue.enqueueList({ kind: 'create-list', label: 'Create list Podcasts', title: 'Podcasts', items: [item('a')] });
    await queue.idle();
    expect(op(c.id).status).toBe('failed');
    expect(op(c.id).createdPlaylistId).toMatch(/^PLfake/);
    queue.retry(c.id);
    await queue.idle();
    expect(op(c.id).status).toBe('done');
    expect(yt.calls.create).toBe(1);
    expect(yt.meta(op(c.id).createdPlaylistId!)?.description).toBe(MARKER_TEXT);
  });

  test('rename-list and delete-list are confirmed by reading back', async () => {
    const { yt, queue, op } = setup({ yt: { metaLagReads: 2 } });
    yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
    const r = queue.enqueueList({ kind: 'rename-list', label: 'Rename list Podcasts to Talks', playlistId: 'PL1', title: 'Talks' });
    await queue.idle();
    expect(op(r.id).status).toBe('done');
    expect(yt.meta('PL1')?.title).toBe('Talks');
    // one read checks its marker; then YouTube showed the old name twice before the new one
    expect(yt.log.filter((l) => l === 'readMeta:PL1')).toHaveLength(4);

    const del = queue.enqueueList({ kind: 'delete-list', label: 'Delete list Talks', playlistId: 'PL1' });
    await queue.idle();
    expect(op(del.id).status).toBe('done');
    expect(yt.list('PL1')).toBeUndefined();
  });

  test('a rename that YouTube never shows fails', async () => {
    const { yt, queue, op } = setup({ yt: { metaLagReads: 100 } });
    yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
    const r = queue.enqueueList({ kind: 'rename-list', label: 'Rename list Podcasts to Talks', playlistId: 'PL1', title: 'Talks' });
    await queue.idle();
    expect(op(r.id).status).toBe('failed');
    expect(op(r.id).error?.message).toMatch(/didn.t show/);
  });

  test('a rate-limited read after delete leaves delete-list failed, not done', async () => {
    const limited = new WlmError('RateLimited', 'YouTube is rate-limiting requests (HTTP 429).', { status: 429 });
    // reads 1 and 2 check the list is still there and still marked; read 3 is the check after the delete
    const { yt, queue, op } = setup({ yt: { failOn: [{ method: 'readMeta', call: 3, error: limited }] } });
    yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
    const del = queue.enqueueList({ kind: 'delete-list', label: 'Delete list Podcasts', playlistId: 'PL1' });
    await queue.idle();
    expect(yt.list('PL1')).toBeUndefined();
    expect(op(del.id).status).toBe('failed');
    expect(op(del.id).error?.name).toBe('RateLimited');
    // checking again: the delete went through, so the list is gone and the operation is done
    queue.retry(del.id);
    await queue.idle();
    expect(op(del.id).status).toBe('done');
  });

  test('a list already gone counts as deleted; a rename of a gone list fails clearly', async () => {
    const { yt, queue, op } = setup();
    yt.seedList('PL1', 'A', ['a'], { marker: true });
    yt.seedList('PL2', 'B', ['b'], { marker: true });
    yt.deleteElsewhere('PL1');
    yt.deleteElsewhere('PL2');
    const del = queue.enqueueList({ kind: 'delete-list', label: 'Delete list A', playlistId: 'PL1' });
    await queue.idle();
    expect(op(del.id).status).toBe('done');
    const r = queue.enqueueList({ kind: 'rename-list', label: 'Rename list B to C', playlistId: 'PL2', title: 'C' });
    await queue.idle();
    expect(op(r.id).status).toBe('failed');
    expect(op(r.id).error?.message).toBe(LIST_GONE);
  });

  test('reorder-list applies the moves in order', async () => {
    const { yt, queue, op } = setup();
    yt.seedList('PL1', 'Podcasts', ['a', 'b', 'c', 'd'], { marker: true });
    const e = (v: string) => entryOf(yt, 'PL1', v);
    const moves = [
      { entryId: e('d'), before: e('a') },
      { entryId: e('c'), after: e('d') },
    ];
    const r = queue.enqueueList({ kind: 'reorder-list', label: 'Reorder Podcasts', playlistId: 'PL1', moves });
    await queue.idle();
    expect(op(r.id).status).toBe('done');
    expect(order(yt, 'PL1')).toEqual(['d', 'c', 'a', 'b']);
    expect(yt.log.filter((l) => l.startsWith('move:'))).toEqual([
      `move:PL1:${e('d')}:before:${e('a')}`,
      `move:PL1:${e('c')}:after:${e('d')}`,
    ]);
  });
});

describe('dependencies and stored operations', () => {
  test('a removal that depends on a failed add sends nothing', async () => {
    const { yt, queue, op, backups } = setup({ wl: ['w1', 'w2'] });
    yt.seedList('PL1', 'Podcasts', [], { marker: true, fake: { alwaysFail: ['addVideos'] } });
    const wlItems = yt.wl.entries().map((e) => item(e.videoId, e.entryId));
    const add = queue.enqueueList({ kind: 'add', label: 'Add 2 videos to Podcasts', playlistId: 'PL1', items: [item('w1'), item('w2')] });
    const rem = queue.enqueueList({ kind: 'remove', label: 'Move 2 videos to Podcasts', items: wlItems, dependsOn: [add.id] });
    await queue.idle();
    expect(op(add.id).status).toBe('failed');
    expect(op(rem.id).status).toBe('queued');
    queue.discard(add.id);
    await queue.idle();
    expect(op(rem.id).status).toBe('failed');
    expect(op(rem.id).error?.message).toBe("Not run: add 2 videos to Podcasts didn't finish");
    expect(op(rem.id).items.every((i) => i.state === 'failed')).toBe(true);
    expect(yt.wl.removeCalls).toEqual([]);
    expect(backups).toEqual([]);
    // the unrun removal doesn't stop later changes
    const later = queue.enqueueList({ kind: 'add', label: 'Add 1 video', items: [item('w9')] });
    await queue.idle();
    expect(op(later.id).status).toBe('done');
  });

  test('a removal runs once the add it depends on is done', async () => {
    const { yt, queue, op } = setup({ wl: ['w1'] });
    yt.seedList('PL1', 'Podcasts', [], { marker: true });
    const add = queue.enqueueList({ kind: 'add', label: 'Add 1 video to Podcasts', playlistId: 'PL1', items: [item('w1')] });
    const rem = queue.enqueueList({ kind: 'remove', label: 'Move 1 video to Podcasts', items: [item('w1', 'orig-0')], dependsOn: [add.id] });
    await queue.idle();
    expect([op(add.id).status, op(rem.id).status]).toEqual(['done', 'done']);
    expect(yt.wl.entries()).toEqual([]);
    expect(order(yt, 'PL1')).toEqual(['w1']);
  });

  test('operations stored without playlistId still run on Watch Later', async () => {
    const kv = memoryKV();
    const stored = {
      id: 'old1',
      kind: 'remove',
      label: 'Remove 1 video',
      items: [{ videoId: 'w1', entryId: 'orig-0', title: 'w1', state: 'queued' }],
      createdAt: 0,
      status: 'queued',
      error: null,
      undoOf: null,
    };
    await kv.set(KEYS.queue, [stored]);
    const { yt, queue, op } = setup({ wl: ['w1', 'w2'], kv });
    yt.seedList('PL1', 'Podcasts', ['w1'], { marker: true });
    expect((await queue.resume()).map((o) => o.id)).toEqual(['old1']);
    queue.continueOp('old1');
    await queue.idle();
    expect(op('old1').status).toBe('done');
    expect(yt.wl.entries().map((e) => e.videoId)).toEqual(['w2']);
    expect(order(yt, 'PL1')).toEqual(['w1']);
  });
});
