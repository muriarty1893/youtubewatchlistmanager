import { expect, test } from 'vitest';
import { createController } from '../../src/app/controller';
import type { Operation } from '../../src/app/types';
import { KEYS, memoryKV, type KV } from '../../src/store/kv';
import type { WatchLaterApi } from '../../src/youtube/api';
import { WlmError } from '../../src/youtube/errors';
import { FakeWatchLater, type FakeOptions } from '../helpers/fakeWatchLater';

const vid = (i: number) => `x${String(i).padStart(10, '0')}`;
const vids = (n: number) => Array.from({ length: n }, (_, i) => vid(i));
const tick = () => new Promise((r) => setTimeout(r, 0));
const loggedOut = () => new WlmError('NotLoggedIn', 'logged out', { status: 401 });

function gate() {
  let open!: () => void;
  const p = new Promise<void>((r) => (open = r));
  return { p, open };
}

function setup(opts: FakeOptions = { pageSize: 10 }, o: { kv?: KV; fake?: FakeWatchLater; clock?: { t: number }; wrap?: (f: FakeWatchLater) => WatchLaterApi } = {}) {
  const fake = o.fake ?? new FakeWatchLater(vids(30), opts);
  const kv = o.kv ?? memoryKV();
  const clock = o.clock ?? { t: 1000 };
  let n = 0;
  const c = createController({ api: o.wrap ? o.wrap(fake) : fake, kv, now: () => clock.t, sleep: async () => {}, newId: () => `id${clock.t}-${++n}` });
  const entryOf = (videoId: string) => c.getState().list!.entries.find((e) => e.videoId === videoId)!.entryId;
  return { c, fake, kv, clock, entryOf };
}

test('C2: removing while a full refresh is loading waits for it and stays correct', async () => {
  const g = gate();
  let hold = false;
  const { c, fake, entryOf } = setup({ pageSize: 10 }, {
    wrap: (f) => ({
      loadPage: async (o) => {
        if (o.continuation !== null && hold) await g.p;
        return f.loadPage(o);
      },
      addVideos: (ids) => f.addVideos(ids),
      removeEntries: (ids) => f.removeEntries(ids),
    }),
  });
  await c.start();
  hold = true;
  const refreshing = c.refresh(true);
  await tick();
  c.remove([entryOf(vid(1))]);
  await tick();
  hold = false;
  g.open();
  await refreshing;
  await c.idle();
  const s = c.getState();
  expect(s.list!.entries.map((e) => e.videoId)).not.toContain(vid(1));
  expect(s.list!.entries).toHaveLength(29);
  expect(s.notice).toBe('Removed 1 of 1 — confirmed by YouTube');
  const log = fake.log;
  expect(log.lastIndexOf('load:cont')).toBeLessThan(log.findIndex((l) => l.startsWith('remove:')));
  c.undo();
  await c.idle();
  expect(fake.addCalls).toEqual([[vid(1)]]);
});

test('I5: concurrent refreshes share one load', async () => {
  const { c, fake } = setup();
  await c.start();
  let before = fake.calls.loadPage;
  await c.refresh(true);
  const one = fake.calls.loadPage - before;
  before = fake.calls.loadPage;
  await Promise.all([c.refresh(true), c.refresh(true), c.refreshIfStale(0)]);
  expect(fake.calls.loadPage - before).toBe(one);
});

test('I1a: a failed undo is not marked undone', async () => {
  const { c, entryOf } = setup({ pageSize: 10, failOn: [{ method: 'addVideos', call: 1, error: loggedOut() }] });
  await c.start();
  c.remove([entryOf(vid(1))]);
  await c.idle();
  c.undo();
  await c.idle();
  expect(c.getState().history.find((r) => r.kind === 'remove')!.undone).toBe(false);
});

test('I1b: Ctrl+Z while a change is running refuses instead of undoing an older one', async () => {
  const g = gate();
  let hold = false;
  const { c, fake, entryOf } = setup({ pageSize: 10 }, {
    wrap: (f) => ({
      loadPage: (o) => f.loadPage(o),
      addVideos: (ids) => f.addVideos(ids),
      removeEntries: async (ids) => {
        if (hold) await g.p;
        return f.removeEntries(ids);
      },
    }),
  });
  await c.start();
  c.remove([entryOf(vid(1))]);
  await c.idle();
  hold = true;
  c.remove([entryOf(vid(2))]);
  await tick();
  c.undo();
  expect(fake.addCalls).toEqual([]);
  expect(c.getState().notice).toBe('Wait for the current change to finish before undoing.');
  hold = false;
  g.open();
  await c.idle();
  expect(fake.addCalls).toEqual([]);
});

test('I1c: the same undo is not sent twice', async () => {
  const { c, entryOf } = setup();
  await c.start();
  c.remove([entryOf(vid(1))]);
  await c.idle();
  const rec = c.getState().history[0]!.opId;
  c.undo(rec);
  c.undo(rec);
  expect(c.getState().operations.filter((o) => o.kind === 'add')).toHaveLength(1);
  expect(c.getState().notice).toBe('Already undoing that.');
  await c.idle();
});

test('Ctrl+Z only undoes changes from this session; Activity can still undo older ones', async () => {
  const first = setup();
  await first.c.start();
  first.c.remove([first.entryOf(vid(1))]);
  await first.c.idle();
  const clock = { t: 999_999 };
  const second = setup(undefined, { kv: first.kv, fake: first.fake, clock });
  await second.c.start();
  second.c.undo();
  await second.c.idle();
  expect(first.fake.addCalls).toEqual([]);
  expect(second.c.getState().notice).toBe('Nothing to undo from this session.');
  expect(second.c.undoTarget()).toBeNull();
  const old = second.c.getState().history[0]!.opId;
  expect(second.c.undoTarget(old)?.opId).toBe(old);
});

test('I7: custom-order slot survives a removal that had to be reconciled', async () => {
  const { c, entryOf } = setup({ pageSize: 10, applyThenFail: { method: 'removeEntries', call: 1 } });
  await c.start();
  c.move([vid(5)], 'bottom');
  c.remove([entryOf(vid(5))]);
  await c.idle();
  expect(c.getState().history.find((r) => r.kind === 'remove')!.items[0]!.customIndex).toBe(29);
  c.undo();
  await c.idle();
  expect(c.getState().customOrder.at(-1)).toBe(vid(5));
});

test('I9: removals in one backup group save one backup', async () => {
  const { c, entryOf } = setup();
  await c.start();
  c.remove([entryOf(vid(1))], 'Triage: remove 1 video', { backupGroup: 'triage-1' });
  c.remove([entryOf(vid(2))], 'Triage: remove 1 video', { backupGroup: 'triage-1' });
  await c.idle();
  expect(c.getState().backups).toHaveLength(1);
});

test('I6: discarding a resumed op records history for what YouTube confirmed', async () => {
  const kv = memoryKV();
  const fake = new FakeWatchLater(vids(30), { pageSize: 10 });
  const items = fake.entries().slice(0, 4);
  await fake.removeEntries(items.slice(0, 2).map((e) => e.entryId)); // applied before the tab closed
  const op: Operation = {
    id: 'opR',
    kind: 'remove',
    label: 'Remove 4 videos',
    createdAt: 0,
    status: 'running',
    error: null,
    undoOf: null,
    items: items.map((e, i) => ({ videoId: e.videoId, entryId: e.entryId, title: e.title, state: i < 2 ? 'sending' : 'queued' })),
  };
  await kv.set(KEYS.queue, [op]);
  const { c } = setup(undefined, { kv, fake });
  await c.start();
  expect(c.getState().paused.map((o) => o.id)).toEqual(['opR']);
  c.discard('opR');
  await c.idle();
  const rec = c.getState().history.find((r) => r.opId === 'opR');
  expect(rec?.items.map((i) => i.videoId)).toEqual([vid(0), vid(1)]);
  expect(c.getState().notice).not.toMatch(/removed elsewhere/);
});

test('retrying a partly done removal keeps one history record', async () => {
  const { c, entryOf } = setup({ pageSize: 100, failOn: [{ method: 'removeEntries', call: 2, error: loggedOut() }] }, { fake: new FakeWatchLater(vids(80), { pageSize: 100, failOn: [{ method: 'removeEntries', call: 2, error: loggedOut() }] }) });
  await c.start();
  const op = c.remove(vids(60).map(entryOf))!;
  await c.idle();
  c.retry(op.id);
  await c.idle();
  const recs = c.getState().history.filter((r) => r.opId === op.id);
  expect(recs).toHaveLength(1);
  expect(recs[0]!.items).toHaveLength(60);
});
