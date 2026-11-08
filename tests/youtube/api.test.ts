import { describe, expect, test } from 'vitest';
import { createWatchLaterApi, type RawExchange } from '../../src/youtube/api';
import { fakeTransport, ok } from '../helpers/fakeTransport';
import { contPage, firstPage, simpleItems } from '../helpers/ytFixtures';

const page1 = () => firstPage({ items: simpleItems('a', 1), countText: ['1 video'] });
const succeeded = { status: 'STATUS_SUCCEEDED' };

describe('request bodies', () => {
  test('first, params and continuation bodies', async () => {
    const { transport, calls } = fakeTransport([ok(page1()), ok(page1()), ok(contPage({ items: simpleItems('b', 1) }))]);
    const api = createWatchLaterApi(transport);
    await api.loadPage({ continuation: null, startPosition: 0 });
    await api.loadPage({ continuation: null, startPosition: 0, showUnavailableParams: 'P' });
    const p = await api.loadPage({ continuation: 'T', startPosition: 5 });
    expect(calls).toEqual([
      { endpoint: 'browse', body: { browseId: 'VLWL' } },
      { endpoint: 'browse', body: { browseId: 'VLWL', params: 'P' } },
      { endpoint: 'browse', body: { continuation: 'T' } },
    ]);
    expect(p.entries[0]?.position).toBe(5);
  });

  test('add and remove bodies', async () => {
    const { transport, calls } = fakeTransport([ok(succeeded), ok(succeeded)]);
    const api = createWatchLaterApi(transport);
    await api.addVideos(['a', 'b']);
    await api.removeEntries(['s1']);
    expect(calls).toEqual([
      {
        endpoint: 'browse/edit_playlist',
        body: {
          playlistId: 'WL',
          actions: [
            { action: 'ACTION_ADD_VIDEO', addedVideoId: 'a' },
            { action: 'ACTION_ADD_VIDEO', addedVideoId: 'b' },
          ],
        },
      },
      {
        endpoint: 'browse/edit_playlist',
        body: { playlistId: 'WL', actions: [{ action: 'ACTION_REMOVE_VIDEO', setVideoId: 's1' }] },
      },
    ]);
  });

  test('empty lists send nothing', async () => {
    const { transport, calls } = fakeTransport([]);
    const api = createWatchLaterApi(transport);
    expect(await api.addVideos([])).toEqual({ ok: true, status: 'NOOP', addedSetVideoIds: {} });
    expect(await api.removeEntries([])).toEqual({ ok: true, status: 'NOOP', addedSetVideoIds: {} });
    expect(calls).toHaveLength(0);
  });
});

describe('errors', () => {
  test('edit not ok → Rejected', async () => {
    const { transport } = fakeTransport([ok({ status: 'STATUS_FAILED' })]);
    await expect(createWatchLaterApi(transport).removeEntries(['s'])).rejects.toMatchObject({
      name: 'Rejected',
      details: { status: 'STATUS_FAILED' },
    });
  });

  test.each([
    [401, 'NotLoggedIn'],
    [403, 'NotLoggedIn'],
    [429, 'RateLimited'],
    [503, 'RequestFailed'],
  ])('HTTP %i → %s', async (httpStatus, name) => {
    const { transport } = fakeTransport([{ httpStatus, json: {} }]);
    await expect(createWatchLaterApi(transport).loadPage({ continuation: null, startPosition: 0 })).rejects.toMatchObject({
      name,
    });
  });

  test('400 → Rejected with reason', async () => {
    const { transport } = fakeTransport([{ httpStatus: 400, json: { error: { message: 'Bad setVideoId' } } }]);
    await expect(createWatchLaterApi(transport).removeEntries(['s'])).rejects.toMatchObject({
      name: 'Rejected',
      details: { status: 400, reason: 'Bad setVideoId' },
    });
  });
});

test('onRaw sees every exchange', async () => {
  const { transport } = fakeTransport([ok(page1()), { httpStatus: 429, json: {} }]);
  const seen: RawExchange[] = [];
  const api = createWatchLaterApi(transport, { onRaw: (x) => seen.push(x) });
  await api.loadPage({ continuation: null, startPosition: 0 });
  await api.addVideos(['v']).catch(() => {});
  expect(seen.map((x) => [x.endpoint, x.httpStatus])).toEqual([
    ['browse', 200],
    ['browse/edit_playlist', 429],
  ]);
  expect(seen[1]?.body).toEqual({ playlistId: 'WL', actions: [{ action: 'ACTION_ADD_VIDEO', addedVideoId: 'v' }] });
});

test('onFailure gets the exchanges that failed (HTTP or parse)', async () => {
  const { transport } = fakeTransport([{ httpStatus: 429, json: { e: 1 } }, ok({ not: 'a page' })]);
  const failed: Array<[number, string]> = [];
  const api = createWatchLaterApi(transport, { onFailure: (x, e) => failed.push([x.httpStatus, (e as Error).name]) });
  await api.loadPage({ continuation: null, startPosition: 0 }).catch(() => {});
  await api.loadPage({ continuation: 'T', startPosition: 0 }).catch(() => {});
  expect(failed).toEqual([
    [429, 'RateLimited'],
    [200, 'YouTubeFormatChanged'],
  ]);
});
