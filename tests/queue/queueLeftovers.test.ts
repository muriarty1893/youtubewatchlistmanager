import { expect, test } from 'vitest';
import type { Operation } from '../../src/app/types';
import { createQueue } from '../../src/queue/queue';
import { KEYS, memoryKV, type KV } from '../../src/store/kv';
import { loadAll } from '../../src/youtube/loadAll';
import { WlmError } from '../../src/youtube/errors';
import { FakeWatchLater } from '../helpers/fakeWatchLater';
import { ids, setupQueue } from './setup';

const opById = (ops: Operation[], id: string) => ops.find((o) => o.id === id)!;
const loggedOut = () => new WlmError('NotLoggedIn', 'logged out', { status: 401 });

test('pacing only waits for what is left of the gap between writes', async () => {
  // every read takes 600 ms, so 1,200 ms pass between two writes on their own
  const clock = { t: 0 };
  const fake = new FakeWatchLater(ids(200));
  const sleeps: number[] = [];
  const queue = createQueue({
    api: {
      loadPage: async (o) => {
        clock.t += 600;
        return fake.loadPage(o);
      },
      addVideos: (v) => fake.addVideos(v),
      removeEntries: (e) => fake.removeEntries(e),
    },
    kv: memoryKV(),
    reconcileList: async () => fake.entries(),
    now: () => clock.t,
    sleep: async (ms) => {
      sleeps.push(ms);
      clock.t += ms;
    },
    newId: () => 'op',
  });
  queue.enqueueRemove(fake.entries().slice(0, 120), 'Remove 120 videos');
  await queue.idle();
  expect(fake.removeCalls).toHaveLength(3);
  expect(sleeps).toEqual([]);
});

test('a write whose result could not be checked is checked before anything is re-sent', async () => {
  // the removal applies but the connection drops, and the reload that would settle it fails too
  const { fake, queue, removeItems } = setupQueue(ids(20), {
    applyThenFail: { method: 'removeEntries', call: 1 },
    failOn: [{ method: 'loadPage', call: 2 }],
  });
  const op = queue.enqueueRemove(removeItems(3), 'Remove 3 videos');
  await queue.idle();
  expect(opById(queue.operations(), op.id).status).toBe('failed');
  queue.retry(op.id);
  await queue.idle();
  const done = opById(queue.operations(), op.id);
  expect(done.status).toBe('done');
  expect(done.items.map((i) => i.state)).toEqual(['confirmed', 'confirmed', 'confirmed']);
  expect(fake.removeCalls).toHaveLength(1);
});

function unfinishedOp(id: string, items: Array<{ entryId: string; videoId: string; title: string }>, state: 'queued' | 'sending'): Operation {
  return {
    id,
    kind: 'remove',
    label: `Remove ${items.length} videos`,
    createdAt: 0,
    status: 'running',
    error: null,
    undoOf: null,
    items: items.map((i) => ({ ...i, state })),
  };
}

test('a reload that fails while resuming still offers to continue, and continuing checks first', async () => {
  const kv = memoryKV();
  const fake = new FakeWatchLater(ids(20));
  const items = fake.entries().slice(0, 2);
  await fake.removeEntries(items.map((i) => i.entryId)); // sent and applied before the tab closed
  await kv.set(KEYS.queue, [unfinishedOp('opX', items, 'sending')]);
  let reloadFails = true;
  const queue = createQueue({
    api: fake,
    kv,
    reconcileList: async () => {
      if (reloadFails) throw loggedOut();
      return fake.entries();
    },
    now: () => 0,
    sleep: async () => {},
    newId: () => 'new',
  });
  const paused = await queue.resume();
  expect(paused.map((o) => [o.id, o.status])).toEqual([['opX', 'paused']]);
  reloadFails = false;
  queue.continueOp('opX');
  await queue.idle();
  const done = opById(queue.operations(), 'opX');
  expect(done.status).toBe('done');
  expect(done.items.map((i) => i.state)).toEqual(['confirmed', 'confirmed']);
  expect(fake.removeCalls).toHaveLength(1);
});

test('continuing a paused change does not restart changes stopped by a failure', async () => {
  const kv = memoryKV();
  const s = setupQueue(ids(20), { failOn: [{ method: 'removeEntries', call: 1, error: loggedOut() }] }, kv);
  await kv.set(KEYS.queue, [unfinishedOp('opP', s.removeItems(2, 15), 'queued')]);
  await s.queue.resume();
  const a = s.queue.enqueueRemove(s.removeItems(2, 0), 'op A');
  await s.queue.idle();
  const b = s.queue.enqueueRemove(s.removeItems(2, 5), 'op B');
  await s.queue.idle();
  expect(opById(s.queue.operations(), a.id).status).toBe('failed');

  s.queue.continueOp('opP');
  await s.queue.idle();
  expect(opById(s.queue.operations(), 'opP').status).toBe('done');
  expect(opById(s.queue.operations(), b.id).status).toBe('queued');

  s.queue.retry(a.id);
  await s.queue.idle();
  expect(opById(s.queue.operations(), a.id).status).toBe('done');
  expect(opById(s.queue.operations(), b.id).status).toBe('done');
});

function recordingKV(): KV & { writes: Array<{ key: string; value: unknown }> } {
  const inner = memoryKV();
  const writes: Array<{ key: string; value: unknown }> = [];
  return {
    writes,
    get: (key) => inner.get(key),
    async set(key, value) {
      writes.push({ key, value: structuredClone(value) });
      await inner.set(key, value);
    },
    async setMany(values) {
      for (const [key, value] of Object.entries(values)) writes.push({ key, value: structuredClone(value) });
      await inner.setMany(values);
    },
  };
}

const mentions = (value: unknown, opId: string) => Array.isArray(value) && value.some((o: Operation) => o.id === opId);

test('finished changes are not saved again while another change runs', async () => {
  const kv = recordingKV();
  const { queue, removeItems } = setupQueue(ids(300), {}, kv);
  const a = queue.enqueueRemove(removeItems(2, 0), 'op A');
  await queue.idle();
  kv.writes.length = 0;
  queue.enqueueRemove(removeItems(150, 100), 'op B');
  await queue.idle();
  expect(kv.writes.length).toBeGreaterThan(5);
  // once, when B finishes and joins the finished list
  expect(kv.writes.filter((w) => mentions(w.value, a.id))).toHaveLength(1);
});

test('finished and unfinished changes both come back after a reload', async () => {
  const kv = memoryKV();
  const first = setupQueue(ids(20), { failOn: [{ method: 'removeEntries', call: 2, error: loggedOut() }] }, kv);
  const a = first.queue.enqueueRemove(first.removeItems(2, 0), 'op A');
  const b = first.queue.enqueueRemove(first.removeItems(2, 5), 'op B');
  const c = first.queue.enqueueRemove(first.removeItems(2, 10), 'op C');
  await first.queue.idle();

  const second = createQueue({
    api: first.fake,
    kv,
    reconcileList: async () => (await loadAll(first.fake, { showUnavailable: false, sleep: async () => {} })).entries,
    now: () => 0,
    sleep: async () => {},
    newId: () => 'new',
  });
  const paused = await second.resume();
  expect(paused.map((o) => o.id)).toEqual([c.id]);
  expect(second.operations().map((o) => [o.id, o.status])).toEqual([
    [c.id, 'paused'],
    [b.id, 'failed'],
    [a.id, 'done'],
  ]);
});
