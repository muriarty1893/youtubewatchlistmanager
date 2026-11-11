import { expect, test } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { KEYS, listKey, memoryKV } from '../../src/store/kv';
import { createSync } from '../../src/sync/sync';

function setup() {
  const yt = new FakeYouTube(['w1']);
  const list = yt.seedList('PL1', 'Podcasts', ['a', 'u1', 'b'], { marker: true, fake: { hidden: ['u1'], unavailableParams: 'UP', pageSize: 2 } });
  const kv = memoryKV();
  const sync = createSync({ api: yt.playlist('PL1'), kv, now: () => 5, sleep: async () => {}, cacheKey: listKey('PL1') });
  return { yt, list, kv, sync };
}

test("a list's videos load and are cached under its own key, including unavailable ones", async () => {
  const { kv, sync } = setup();
  const r = await sync.fullRefresh();
  expect(r.list.entries.map((e) => [e.videoId, e.available])).toEqual([
    ['a', true],
    ['u1', false],
    ['b', true],
  ]);
  expect(r.list).toMatchObject({ totalCount: 3, countMatches: true, syncedAt: 5, showUnavailableParams: 'UP' });
  expect(listKey('PL1')).toBe('wlm.list.PL1');
  expect(await kv.get(listKey('PL1'))).toEqual(r.list);
  expect(await kv.get(KEYS.cache)).toBeUndefined();
  expect(await sync.loadCached()).toEqual(r.list);
});

test('the quick check on a list notices a change made elsewhere', async () => {
  const { list, sync } = setup();
  const { list: cached } = await sync.fullRefresh();
  expect(await sync.quickCheck(cached)).toBe('unchanged');
  list.removeElsewhere('a');
  expect(await sync.quickCheck(cached)).toBe('changed');
});

test('the list keys', () => {
  expect([KEYS.lists, KEYS.playlistsSeen, KEYS.listDrafts]).toEqual(['wlm.lists', 'wlm.playlistsSeen', 'wlm.listDrafts']);
});
