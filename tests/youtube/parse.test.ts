import { describe, expect, test } from 'vitest';
import { parseBrowsePage, parseCountText, parseEditResponse } from '../../src/youtube/parse';
import { contPage, firstPage, pvr } from '../helpers/ytFixtures';

const formatError = (pathPart?: string) =>
  expect.objectContaining({
    name: 'YouTubeFormatChanged',
    ...(pathPart ? { details: { path: expect.stringContaining(pathPart) } } : {}),
  });

describe('entries', () => {
  test('parses a full entry', () => {
    const p = parseBrowsePage(
      firstPage({
        countAt: 'sidebar',
        countText: ['2', ' videos'],
        items: [
          pvr({
            videoId: 'vid1',
            setVideoId: 'set1',
            title: 'Hello',
            channel: 'Chan',
            channelId: 'UC1',
            lengthSeconds: '754',
            videoInfo: ['1.2M views', ' • ', '3 years ago'],
            progress: 40,
            thumbs: ['s.jpg', 'l.jpg'],
          }),
        ],
      }),
      0,
    );
    expect(p.entries[0]).toEqual({
      entryId: 'set1',
      videoId: 'vid1',
      position: 0,
      title: 'Hello',
      channelName: 'Chan',
      channelId: 'UC1',
      durationSec: 754,
      publishedText: '3 years ago',
      progressPct: 40,
      thumbnailUrl: 'l.jpg',
      isShort: false,
      available: true,
    });
    expect(p.totalCount).toBe(2);
  });

  test('parses unavailable entry', () => {
    const e = parseBrowsePage(
      contPage({ items: [pvr({ videoId: 'v', setVideoId: 's', title: '[Private video]', isPlayable: false })] }),
      0,
    ).entries[0];
    expect(e).toMatchObject({
      available: false,
      channelName: null,
      channelId: null,
      durationSec: null,
      publishedText: null,
      progressPct: null,
    });
  });

  test('entry without isPlayable (how YouTube sends private videos) is unavailable', () => {
    const e = parseBrowsePage(
      contPage({ items: [pvr({ videoId: 'v', setVideoId: 's', title: '[Gizli video]', isPlayable: null })] }),
      0,
    ).entries[0];
    expect(e?.available).toBe(false);
  });

  test('shorts', () => {
    const e = parseBrowsePage(contPage({ items: [pvr({ videoId: 'v', title: 't', style: 'SHORTS' })] }), 0)
      .entries[0];
    expect(e?.isShort).toBe(true);
  });

  test('positions start at startPosition', () => {
    const p = parseBrowsePage(
      contPage({ items: [pvr({ videoId: 'a', title: 'a' }), pvr({ videoId: 'b', title: 'b' })] }),
      100,
    );
    expect(p.entries.map((e) => e.position)).toEqual([100, 101]);
    expect(p.totalCount).toBeNull();
  });

  test('unknown item renderer → YouTubeFormatChanged naming it', () => {
    expect(() => parseBrowsePage(contPage({ items: [{ lockupViewModel: {} }] }), 0)).toThrow(
      formatError('lockupViewModel'),
    );
  });

  test('missing setVideoId → YouTubeFormatChanged with path ending setVideoId', () => {
    expect(() =>
      parseBrowsePage(contPage({ items: [pvr({ videoId: 'v', title: 't', setVideoId: null })] }), 0),
    ).toThrow(formatError('setVideoId'));
  });
});

describe('continuation', () => {
  test('continuation page that also carries a contents stub is parsed as a continuation', () => {
    const p = parseBrowsePage(
      contPage({ items: [pvr({ videoId: 'a', title: 'a' })], token: 'NEXT', contentsStub: true }),
      100,
    );
    expect(p.entries.map((e) => [e.videoId, e.position])).toEqual([['a', 100]]);
    expect(p.continuation).toBe('NEXT');
    expect(p.totalCount).toBeNull();
  });

  test('continuation token: direct and wrapped', () => {
    const items = [pvr({ videoId: 'a', title: 'a' })];
    expect(parseBrowsePage(contPage({ items, token: 'TOKEN' }), 0).continuation).toBe('TOKEN');
    expect(parseBrowsePage(contPage({ items, token: 'TOKEN', wrapped: true }), 0).continuation).toBe('TOKEN');
    expect(parseBrowsePage(contPage({ items }), 0).continuation).toBeNull();
    expect(
      parseBrowsePage(firstPage({ items, token: 'T1', countText: ['1 video'] }), 0).continuation,
    ).toBe('T1');
  });
});

describe('total count', () => {
  const items = [pvr({ videoId: 'a', title: 'a' })];
  test('totalCount from header and pageHeader', () => {
    expect(parseBrowsePage(firstPage({ items, countAt: 'header', countText: ['4,512 videos'] }), 0).totalCount).toBe(
      4512,
    );
    expect(
      parseBrowsePage(
        firstPage({ items, countAt: 'pageHeader', countText: ['Murat', '4 512 vidéos', 'No views'] }),
        0,
      ).totalCount,
    ).toBe(4512);
  });

  test('parseCountText handles locales', () => {
    expect(['4,512 videos', '4.512 video', '4 512 vidéos', '4 512 Videos', '1 video'].map(parseCountText)).toEqual(
      [4512, 4512, 4512, 4512, 1],
    );
    expect(() => parseCountText('No videos')).toThrow(formatError());
  });

  test('first page without any count → YouTubeFormatChanged totalCount', () => {
    expect(() => parseBrowsePage(firstPage({ items, countAt: 'none' }), 0)).toThrow(formatError('totalCount'));
  });
});

describe('not a real playlist page', () => {
  test('loggedOut → NotLoggedIn, not empty', () => {
    expect(() => parseBrowsePage(firstPage({ items: [], countText: ['0'], loggedOut: true }), 0)).toThrow(
      expect.objectContaining({ name: 'NotLoggedIn' }),
    );
  });

  test('first page without playlistVideoListRenderer → YouTubeFormatChanged', () => {
    expect(() => parseBrowsePage(firstPage({ items: [], countText: ['3 videos'], omitList: true }), 0)).toThrow(
      formatError('playlistVideoListRenderer'),
    );
  });

  test('neither root shape → YouTubeFormatChanged root', () => {
    expect(() => parseBrowsePage({ responseContext: {} }, 0)).toThrow(formatError('root'));
    expect(() => parseBrowsePage('nope', 0)).toThrow(formatError('root'));
  });
});

describe('unavailable videos', () => {
  test('unavailable params and notice', () => {
    const p = parseBrowsePage(
      firstPage({
        items: [pvr({ videoId: 'a', title: 'a' })],
        countText: ['1 video'],
        unavailableParams: 'wgYCCAA%3D',
        alerts: ['12 unavailable videos are hidden'],
      }),
      0,
    );
    expect(p.showUnavailableParams).toBe('wgYCCAA%3D');
    expect(p.hiddenUnavailableNotice).toBe('12 unavailable videos are hidden');
  });

  test('filter chips browsing VLWL with params are not mistaken for "show unavailable"', () => {
    const p = parseBrowsePage(
      firstPage({
        items: [pvr({ videoId: 'a', title: 'a' })],
        countText: ['1 video'],
        filterChipParams: ['wgYCEAE%3D', 'wgYCGAE%3D'],
        unavailableParams: 'wgYCCAA%3D',
      }),
      0,
    );
    expect(p.showUnavailableParams).toBe('wgYCCAA%3D');
  });

  test('filter chips alone give no unavailable params', () => {
    const p = parseBrowsePage(
      firstPage({ items: [pvr({ videoId: 'a', title: 'a' })], countText: ['1 video'], filterChipParams: ['wgYCEAE%3D'] }),
      0,
    );
    expect(p.showUnavailableParams).toBeNull();
  });

  test('absent params and notice are null', () => {
    const p = parseBrowsePage(firstPage({ items: [pvr({ videoId: 'a', title: 'a' })], countText: ['1 video'] }), 0);
    expect([p.showUnavailableParams, p.hiddenUnavailableNotice]).toEqual([null, null]);
  });
});

describe('edit responses', () => {
  test('parseEditResponse', () => {
    expect(
      parseEditResponse({
        status: 'STATUS_SUCCEEDED',
        playlistEditResults: [{ playlistEditVideoAddedResultData: { videoId: 'v', setVideoId: 's' } }],
      }),
    ).toEqual({ ok: true, status: 'STATUS_SUCCEEDED', addedSetVideoIds: { v: 's' } });
    expect(parseEditResponse({ status: 'STATUS_FAILED' }).ok).toBe(false);
    expect(() => parseEditResponse({})).toThrow(formatError('status'));
  });
});
