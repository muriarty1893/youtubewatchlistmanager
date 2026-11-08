import { expect, test } from 'vitest';
import { createWatchLaterApi } from '../../src/youtube/api';
import { loadAll } from '../../src/youtube/loadAll';
import { fakeTransport, ok } from '../helpers/fakeTransport';
import { contPage, firstPage, pvr, simpleItems } from '../helpers/ytFixtures';

const noSleep = () => Promise.resolve();

test('loads 3 pages', async () => {
  const { transport } = fakeTransport([
    ok(firstPage({ items: simpleItems('a', 2), token: 'T1', countText: ['5 videos'] })),
    ok(contPage({ items: simpleItems('b', 2), token: 'T2' })),
    ok(contPage({ items: simpleItems('c', 1) })),
  ]);
  const progress: Array<[number, number]> = [];
  const sleeps: number[] = [];
  const r = await loadAll(createWatchLaterApi(transport), {
    showUnavailable: false,
    onProgress: (loaded, total) => progress.push([loaded, total]),
    sleep: async (ms) => {
      sleeps.push(ms);
    },
  });
  expect(r.entries.map((e) => [e.videoId, e.position])).toEqual([
    ['a0', 0],
    ['a1', 1],
    ['b0', 2],
    ['b1', 3],
    ['c0', 4],
  ]);
  expect([r.totalCount, r.pages, r.countMatches]).toEqual([5, 3, true]);
  expect(progress).toEqual([
    [2, 5],
    [4, 5],
    [5, 5],
  ]);
  expect(sleeps).toEqual([250, 250]);
});

test('count mismatch is reported, not thrown', async () => {
  const { transport } = fakeTransport([
    ok(firstPage({ items: simpleItems('a', 2), token: 'T1', countText: ['6 videos'] })),
    ok(contPage({ items: simpleItems('b', 3) })),
  ]);
  const r = await loadAll(createWatchLaterApi(transport), { showUnavailable: false, sleep: noSleep });
  expect([r.entries.length, r.totalCount, r.countMatches]).toEqual([5, 6, false]);
});

test('repeated token stops', async () => {
  const { transport } = fakeTransport([
    ok(firstPage({ items: simpleItems('a', 1), token: 'T1', countText: ['9 videos'] })),
    ok(contPage({ items: simpleItems('b', 1), token: 'T1' })),
    ok(contPage({ items: simpleItems('c', 1) })),
  ]);
  await expect(loadAll(createWatchLaterApi(transport), { showUnavailable: false, sleep: noSleep })).rejects.toMatchObject({
    name: 'YouTubeFormatChanged',
    details: { path: 'continuation' },
  });
});

test('maxPages stops', async () => {
  const { transport, calls } = fakeTransport([
    ok(firstPage({ items: simpleItems('a', 1), token: 'T1', countText: ['9 videos'] })),
    ok(contPage({ items: simpleItems('b', 1), token: 'T2' })),
    ok(contPage({ items: simpleItems('c', 1), token: 'T3' })),
  ]);
  await expect(
    loadAll(createWatchLaterApi(transport), { showUnavailable: false, sleep: noSleep, maxPages: 2 }),
  ).rejects.toMatchObject({ name: 'YouTubeFormatChanged', details: { path: 'continuation' } });
  expect(calls).toHaveLength(2);
});

test('duplicate entryId stops', async () => {
  const { transport } = fakeTransport([
    ok(firstPage({ items: simpleItems('a', 2), token: 'T1', countText: ['3 videos'] })),
    ok(contPage({ items: [pvr({ videoId: 'a1', title: 'again' })] })),
  ]);
  await expect(loadAll(createWatchLaterApi(transport), { showUnavailable: false, sleep: noSleep })).rejects.toMatchObject({
    name: 'YouTubeFormatChanged',
    details: { path: 'entries' },
  });
});

test('showUnavailable re-requests first page with params', async () => {
  const { transport, calls } = fakeTransport([
    ok(firstPage({ items: simpleItems('a', 2), countText: ['2 videos'], unavailableParams: 'P', alerts: ['1 unavailable video is hidden'] })),
    ok(
      firstPage({
        items: [...simpleItems('a', 1), pvr({ videoId: 'gone', title: '[Deleted video]', isPlayable: false }), ...simpleItems('b', 1)],
        countText: ['3 videos'],
      }),
    ),
  ]);
  const r = await loadAll(createWatchLaterApi(transport), { showUnavailable: true, sleep: noSleep });
  expect(calls.map((c) => c.body)).toEqual([{ browseId: 'VLWL' }, { browseId: 'VLWL', params: 'P' }]);
  expect(r.entries.map((e) => [e.videoId, e.available])).toEqual([
    ['a0', true],
    ['gone', false],
    ['b0', true],
  ]);
  expect([r.totalCount, r.pages, r.showUnavailableParams, r.hiddenUnavailableNotice]).toEqual([
    3,
    1,
    'P',
    '1 unavailable video is hidden',
  ]);
});
