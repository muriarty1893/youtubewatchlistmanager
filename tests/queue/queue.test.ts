import { expect, test } from 'vitest';
import type { Operation } from '../../src/app/types';
import { KEYS } from '../../src/store/kv';
import { ids, setupQueue } from './setup';

test('remove 120 entries in batches of 50', async () => {
  const { fake, queue, backups, removeItems } = setupQueue(ids(200));
  const items = removeItems(120);
  const op = queue.enqueueRemove(items, 'Remove 120 videos');
  await queue.idle();
  expect(fake.removeCalls.map((c) => c.length)).toEqual([50, 50, 20]);
  const done = queue.operations().find((o) => o.id === op.id)!;
  expect(done.status).toBe('done');
  expect(done.items.every((i) => i.state === 'confirmed')).toBe(true);
  expect(fake.entries()).toHaveLength(80);
  expect(backups).toHaveLength(1);
});

test('add 2 videos takes entryIds from the response', async () => {
  const { fake, queue } = setupQueue(ids(10));
  const op = queue.enqueueAdd(
    [
      { videoId: 'n1', title: 'N1' },
      { videoId: 'n2', title: 'N2' },
    ],
    'Add 2 videos',
  );
  await queue.idle();
  const done = queue.operations().find((o) => o.id === op.id)!;
  expect(done.status).toBe('done');
  const real = Object.fromEntries(fake.entries().map((e) => [e.videoId, e.entryId]));
  expect(done.items.map((i) => i.entryId)).toEqual([real.n1, real.n2]);
});

test('adding a video that is already there ends as "already"', async () => {
  const { fake, queue } = setupQueue(ids(10));
  const op = queue.enqueueAdd([{ videoId: 'v3', title: 'V3' }], 'Add 1 video');
  await queue.idle();
  const done = queue.operations().find((o) => o.id === op.id)!;
  expect(done.status).toBe('done');
  expect(done.items[0]!.state).toBe('already');
  expect(fake.entries()).toHaveLength(10);
});

test('operations run one at a time', async () => {
  const { fake, queue, removeItems } = setupQueue(ids(200));
  const a = removeItems(60, 0);
  const b = removeItems(60, 100);
  queue.enqueueRemove(a, 'op A');
  queue.enqueueRemove(b, 'op B');
  await queue.idle();
  const writes = fake.log.filter((l) => l.startsWith('remove:')).map((l) => l.slice('remove:'.length).split(','));
  const aIds = new Set(a.map((i) => i.entryId));
  const bIds = new Set(b.map((i) => i.entryId));
  const lastA = writes.map((w) => w.some((id) => aIds.has(id))).lastIndexOf(true);
  const firstB = writes.findIndex((w) => w.some((id) => bIds.has(id)));
  expect(writes).toHaveLength(4);
  expect(lastA).toBeLessThan(firstB);
});

test('state is persisted', async () => {
  const { kv, queue, removeItems } = setupQueue(ids(10));
  const op = queue.enqueueRemove(removeItems(2), 'Remove 2 videos');
  await queue.idle();
  const saved = await kv.get<Operation[]>(KEYS.queue);
  expect(saved?.find((o) => o.id === op.id)?.status).toBe('done');
});

test('subscribe fires on progress', async () => {
  const { queue, removeItems } = setupQueue(ids(200));
  let calls = 0;
  queue.subscribe(() => calls++);
  queue.enqueueRemove(removeItems(120), 'Remove 120 videos');
  await queue.idle();
  expect(calls).toBeGreaterThanOrEqual(3);
});

test('writes are spaced by writeDelayMs', async () => {
  const { queue, sleeps, removeItems } = setupQueue(ids(200));
  queue.enqueueRemove(removeItems(120), 'Remove 120 videos');
  await queue.idle();
  expect(sleeps.filter((ms) => ms === 1000)).toHaveLength(2);
});
