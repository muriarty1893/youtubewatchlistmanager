import { expect, test } from 'vitest';
import type { HistoryRecord } from '../../src/app/types';
import { backupToJson, createBackups, createHistory } from '../../src/history/history';
import { memoryKV } from '../../src/store/kv';
import { E } from '../helpers/entries';

const rec = (n: number): Omit<HistoryRecord, 'undone'> => ({
  opId: `op${n}`,
  kind: 'remove',
  at: n,
  label: `Remove ${n}`,
  items: [],
  orderBefore: null,
});

test('history keeps the newest 20', async () => {
  const h = createHistory(memoryKV());
  for (let n = 1; n <= 21; n++) await h.record(rec(n));
  const list = await h.list();
  expect(list).toHaveLength(20);
  expect(list[0]!.opId).toBe('op21');
  expect(list.at(-1)!.opId).toBe('op2');
});

test('markUndone flips only that record', async () => {
  const h = createHistory(memoryKV());
  await h.record(rec(1));
  await h.record(rec(2));
  await h.markUndone('op1');
  expect((await h.list()).map((r) => [r.opId, r.undone])).toEqual([
    ['op2', false],
    ['op1', true],
  ]);
});

test('backups keep the newest 10 and only backup fields', async () => {
  let n = 0;
  const b = createBackups(memoryKV(), () => 1000 + n, () => `b${++n}`);
  for (let i = 0; i < 11; i++) await b.save(E(['a', 'b']), `reason ${i}`);
  const list = await b.list();
  expect(list).toHaveLength(10);
  expect(list[0]!.reason).toBe('reason 10');
  expect(list[0]!.entries[0]).toEqual({ videoId: 'a', entryId: 'set-a', title: 'Title a', channelName: 'Chan', position: 0 });
});

test('backupToJson parses back', () => {
  const json = JSON.parse(
    backupToJson({ id: 'b1', at: 0, reason: 'Remove 2 videos', entries: [{ videoId: 'a', entryId: 's', title: 't', channelName: null, position: 0 }] }),
  );
  expect(json).toMatchObject({ reason: 'Remove 2 videos', count: 1 });
  expect(json.entries).toHaveLength(1);
  expect(typeof json.exportedAt).toBe('string');
});
