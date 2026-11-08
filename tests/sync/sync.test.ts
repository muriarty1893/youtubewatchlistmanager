import { expect, test } from 'vitest';
import { memoryKV } from '../../src/store/kv';
import { createSync } from '../../src/sync/sync';
import { FakeWatchLater } from '../helpers/fakeWatchLater';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `v${i}`);
const setup = (videoIds = ids(250)) => {
  const fake = new FakeWatchLater(videoIds, { hidden: ['v7'], unavailableParams: 'P', pageSize: 100 });
  const kv = memoryKV();
  let t = 1000;
  const sync = createSync({ api: fake, kv, now: () => t, sleep: async () => {} });
  return { fake, kv, sync, tick: (ms: number) => (t += ms) };
};

test('fullRefresh loads everything incl. unavailable and caches it', async () => {
  const { sync } = setup();
  const r = await sync.fullRefresh();
  expect(r.list.entries).toHaveLength(250);
  expect(r.list.entries.find((e) => e.videoId === 'v7')?.available).toBe(false);
  expect(r.list).toMatchObject({ totalCount: 250, countMatches: true, syncedAt: 1000, showUnavailableParams: 'P' });
  expect([r.added, r.removedElsewhere]).toEqual([[], []]);
  expect(await sync.loadCached()).toEqual(r.list);
});

test('second fullRefresh diffs against the cache', async () => {
  const { fake, sync } = setup();
  await sync.fullRefresh();
  fake.addElsewhere('n1');
  fake.removeElsewhere('v3');
  const r = await sync.fullRefresh();
  expect(r.added.map((e) => e.videoId)).toEqual(['n1']);
  expect(r.removedElsewhere.map((e) => e.videoId)).toEqual(['v3']);
});

test('quickCheck: one request when unchanged', async () => {
  const { fake, sync } = setup();
  const { list } = await sync.fullRefresh();
  const before = fake.calls.loadPage;
  expect(await sync.quickCheck(list)).toBe('unchanged');
  expect(fake.calls.loadPage - before).toBe(1);
});

test('quickCheck: changed after an add or a far removal elsewhere', async () => {
  const { fake, sync } = setup();
  const { list } = await sync.fullRefresh();
  fake.addElsewhere('n1');
  expect(await sync.quickCheck(list)).toBe('changed');
  fake.removeElsewhere('n1');
  fake.removeElsewhere('v240');
  expect(await sync.quickCheck(list)).toBe('changed');
});
