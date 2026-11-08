import { expect, test } from 'vitest';
import type { Operation } from '../../src/app/types';
import { WlmError } from '../../src/youtube/errors';
import { ids, setupQueue } from './setup';

const opById = (ops: Operation[], id: string) => ops.find((o) => o.id === id)!;
const loggedOut = () => new WlmError('NotLoggedIn', 'logged out', { status: 401 });

test('C1: discard with nothing else queued, then new work still runs and idle() resolves', async () => {
  const { queue, removeItems } = setupQueue(ids(20), { failOn: [{ method: 'removeEntries', call: 1, error: loggedOut() }] });
  const a = queue.enqueueRemove(removeItems(1, 0), 'op A');
  await queue.idle();
  queue.discard(a.id);
  const b = queue.enqueueRemove(removeItems(1, 5), 'op B');
  const settled = await Promise.race([queue.idle().then(() => 'idle'), new Promise((r) => setTimeout(() => r('hung'), 1000))]);
  expect(settled).toBe('idle');
  expect(opById(queue.operations(), b.id).status).toBe('done');
});

test('I8: a format error after the write applied stops the queue and shows the error', async () => {
  const formatError = new WlmError('YouTubeFormatChanged', 'edit response changed', { path: 'status' });
  const { queue, removeItems } = setupQueue(ids(20), { applyThenFail: { method: 'removeEntries', call: 1, error: formatError } });
  const a = queue.enqueueRemove(removeItems(1, 0), 'op A');
  const b = queue.enqueueRemove(removeItems(1, 5), 'op B');
  await queue.idle();
  const opA = opById(queue.operations(), a.id);
  expect(opA.items[0]!.state).toBe('confirmed');
  expect(opA.error?.name).toBe('YouTubeFormatChanged');
  expect(opById(queue.operations(), b.id).status).toBe('queued');
});

test('I6: discard reports the operation as finished', async () => {
  const { queue, removeItems } = setupQueue(ids(70), { failOn: [{ method: 'removeEntries', call: 2, error: loggedOut() }] });
  const finished: string[] = [];
  queue.onFinished((op) => finished.push(`${op.id}:${op.status}`));
  const a = queue.enqueueRemove(removeItems(60), 'op A');
  await queue.idle();
  finished.length = 0;
  queue.discard(a.id);
  await queue.idle();
  expect(finished).toEqual([`${a.id}:partial`]);
});

test('custom indexes travel with removal items', async () => {
  const { queue, removeItems } = setupQueue(ids(5));
  const op = queue.enqueueRemove(removeItems(1).map((i) => ({ ...i, customIndex: 3 })), 'op');
  await queue.idle();
  expect(opById(queue.operations(), op.id).items[0]!.customIndex).toBe(3);
});

test('C2 support: batches run inside the exclusive section', async () => {
  const order: string[] = [];
  const { fake, queue, removeItems } = setupQueue(ids(5), {}, undefined, async (fn) => {
    order.push('enter');
    const r = await fn();
    order.push('exit');
    return r;
  });
  queue.enqueueRemove(removeItems(1), 'op');
  await queue.idle();
  expect(order).toEqual(['enter', 'exit']);
  expect(fake.removeCalls).toHaveLength(1);
});
