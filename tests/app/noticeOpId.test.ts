import { expect, test } from 'vitest';
import { createController } from '../../src/app/controller';
import { memoryKV } from '../../src/store/kv';
import { FakeWatchLater } from '../helpers/fakeWatchLater';

const vid = (i: number) => `x${String(i).padStart(10, '0')}`;
const vids = (n: number) => Array.from({ length: n }, (_, i) => vid(i));

async function setup() {
  let n = 0;
  const c = createController({ api: new FakeWatchLater(vids(10), { pageSize: 10 }), kv: memoryKV(), now: () => 1000, sleep: async () => {}, newId: () => `id${++n}` });
  await c.start();
  const entryOf = (v: string) => c.getState().list!.entries.find((e) => e.videoId === v)!.entryId;
  return { c, entryOf };
}

test('a finished change names itself in noticeOpId; dismissing clears it', async () => {
  const { c, entryOf } = await setup();
  const op = c.remove([entryOf(vid(1))])!;
  await c.idle();
  expect(c.getState().notice).toBe('Removed 1 of 1 — confirmed by YouTube');
  expect(c.getState().noticeOpId).toBe(op.id);
  expect(c.getState().history.some((r) => r.opId === op.id)).toBe(true);
  c.dismissNotice();
  expect(c.getState().noticeOpId).toBeNull();
});

test('a notice that is not a change result names no change', async () => {
  const { c, entryOf } = await setup();
  c.remove([entryOf(vid(1))]);
  await c.idle();
  c.undo();
  await c.idle();
  c.undo();
  expect(c.getState().notice).toBe('Nothing to undo from this session.');
  expect(c.getState().noticeOpId).toBeNull();
});
