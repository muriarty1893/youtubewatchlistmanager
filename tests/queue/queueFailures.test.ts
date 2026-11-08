import { expect, test } from 'vitest';
import type { Operation } from '../../src/app/types';
import { KEYS, memoryKV } from '../../src/store/kv';
import { WlmError } from '../../src/youtube/errors';
import { ids, setupQueue } from './setup';

const opById = (ops: Operation[], id: string) => ops.find((o) => o.id === id)!;

test('timeout after applying → confirmed via reconcile, nothing re-sent', async () => {
  const { fake, queue, removeItems } = setupQueue(ids(20), { applyThenFail: { method: 'removeEntries', call: 1 } });
  const op = queue.enqueueRemove(removeItems(3), 'Remove 3 videos');
  await queue.idle();
  const done = opById(queue.operations(), op.id);
  expect(done.status).toBe('done');
  expect(done.items.map((i) => i.state)).toEqual(['confirmed', 'confirmed', 'confirmed']);
  expect(fake.removeCalls).toHaveLength(1);
});

test('one entry already gone → others re-sent once', async () => {
  const { fake, queue, removeItems } = setupQueue(ids(20), { rejectRemovalsOfMissing: true });
  const items = removeItems(3);
  fake.removeElsewhere(items[1]!.videoId);
  const op = queue.enqueueRemove(items, 'Remove 3 videos');
  await queue.idle();
  const done = opById(queue.operations(), op.id);
  expect(done.status).toBe('done');
  expect(done.items.map((i) => i.state)).toEqual(['confirmed', 'already', 'confirmed']);
  expect(fake.removeCalls).toHaveLength(2);
  expect(fake.entries()).toHaveLength(17);
});

test('rate limit backs off then succeeds', async () => {
  const limited = () => new WlmError('RateLimited', 'slow down', { status: 429 });
  const { queue, sleeps, removeItems } = setupQueue(ids(20), {
    failOn: [
      { method: 'removeEntries', call: 1, error: limited() },
      { method: 'removeEntries', call: 2, error: limited() },
    ],
  });
  const op = queue.enqueueRemove(removeItems(2), 'Remove 2 videos');
  await queue.idle();
  expect(opById(queue.operations(), op.id).status).toBe('done');
  expect(sleeps).toContain(5000);
  expect(sleeps).toContain(15000);
});

test('rate limited four times → op failed, items back to queued', async () => {
  const limited = () => new WlmError('RateLimited', 'slow down', { status: 429 });
  const s = setupQueue(ids(20), { failOn: [1, 2, 3, 4].map((call) => ({ method: 'removeEntries' as const, call, error: limited() })) });
  const op = s.queue.enqueueRemove(s.removeItems(2), 'Remove 2 videos');
  await s.queue.idle();
  const done = opById(s.queue.operations(), op.id);
  expect(done.status).toBe('failed');
  expect(done.error?.name).toBe('RateLimited');
  expect(done.items.map((i) => i.state)).toEqual(['queued', 'queued']);
});

test('logged out stops the queue', async () => {
  const { fake, queue, removeItems } = setupQueue(ids(20), {
    failOn: [{ method: 'removeEntries', call: 1, error: new WlmError('NotLoggedIn', 'logged out', { status: 401 }) }],
  });
  const a = queue.enqueueRemove(removeItems(2, 0), 'op A');
  const b = queue.enqueueRemove(removeItems(2, 10), 'op B');
  await queue.idle();
  expect(opById(queue.operations(), a.id)).toMatchObject({ status: 'failed', error: { name: 'NotLoggedIn' } });
  expect(opById(queue.operations(), b.id).status).toBe('queued');
  expect(fake.log.filter((l) => l.startsWith('remove:'))).toHaveLength(1);
});

test('retry after failure', async () => {
  const { queue, removeItems } = setupQueue(ids(20), {
    failOn: [{ method: 'removeEntries', call: 1, error: new WlmError('NotLoggedIn', 'logged out', { status: 401 }) }],
  });
  const op = queue.enqueueRemove(removeItems(2), 'op A');
  await queue.idle();
  queue.retry(op.id);
  await queue.idle();
  expect(opById(queue.operations(), op.id).status).toBe('done');
});

test('discard continues the queue', async () => {
  const { queue, removeItems } = setupQueue(ids(20), {
    failOn: [{ method: 'removeEntries', call: 1, error: new WlmError('NotLoggedIn', 'logged out', { status: 401 }) }],
  });
  const a = queue.enqueueRemove(removeItems(2, 0), 'op A');
  const b = queue.enqueueRemove(removeItems(2, 10), 'op B');
  await queue.idle();
  queue.discard(a.id);
  await queue.idle();
  expect(opById(queue.operations(), a.id).status).toBe('failed');
  expect(opById(queue.operations(), b.id).status).toBe('done');
});

test('count that does not move → settled by reconciliation', async () => {
  const { queue, removeItems } = setupQueue(ids(20), { frozenCount: 20 });
  // the removal applies but the count never moves; reconciliation shows the entry is gone
  const op = queue.enqueueRemove(removeItems(1), 'Remove 1 video');
  await queue.idle();
  expect(opById(queue.operations(), op.id).items[0]!.state).toBe('confirmed');
});

test('resume reconciles and pauses', async () => {
  const kv = memoryKV();
  const first = setupQueue(ids(20), {}, kv);
  const items = first.removeItems(4);
  // simulate a tab closed mid-operation: batch 1 (2 items) sent and applied, 2 still queued
  await first.fake.removeEntries(items.slice(0, 2).map((i) => i.entryId));
  const persisted: Operation = {
    id: 'opX',
    kind: 'remove',
    label: 'Remove 4 videos',
    createdAt: 0,
    status: 'running',
    error: null,
    undoOf: null,
    items: items.map((i, n) => ({ ...i, state: n < 2 ? 'sending' : 'queued' })),
  };
  await kv.set(KEYS.queue, [persisted]);

  // a second session over the same YouTube list
  const fake = first.fake;
  const queue = (await import('../../src/queue/queue')).createQueue({
    api: fake,
    kv,
    reconcileList: async () => fake.entries(),
    now: () => 0,
    sleep: async () => {},
    newId: () => 'new',
  });
  const paused = await queue.resume();
  expect(paused.map((o) => o.id)).toEqual(['opX']);
  expect(paused[0]!.status).toBe('paused');
  expect(paused[0]!.items.map((i) => i.state)).toEqual(['confirmed', 'confirmed', 'queued', 'queued']);
  const callsBefore = fake.removeCalls.length;
  queue.continueOp('opX');
  await queue.idle();
  const done = opById(queue.operations(), 'opX');
  expect(done.status).toBe('done');
  expect(fake.removeCalls.slice(callsBefore)).toEqual([items.slice(2).map((i) => i.entryId)]);
});
