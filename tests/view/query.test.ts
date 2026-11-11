import { describe, expect, test } from 'vitest';
import { EMPTY_QUERY, applyView, channelCounts, isFiltered, normalizeText, publishedAgeSec, type ViewQuery } from '../../src/view/query';
import { E } from '../helpers/entries';

const q = (patch: Partial<ViewQuery>): ViewQuery => ({ ...EMPTY_QUERY, ...patch });
const ids = (xs: { videoId: string }[]) => xs.map((x) => x.videoId);

describe('text', () => {
  test('normalizeText handles Turkish', () => {
    expect(normalizeText('İSTANBUL  Işık')).toBe('istanbul isik');
  });

  test('publishedAgeSec', () => {
    expect(publishedAgeSec('17 sa. önce')).toBe(61200);
    expect(publishedAgeSec('3 yıl önce')).toBe(94608000);
    expect(publishedAgeSec('2 months ago')).toBe(5184000);
    expect(publishedAgeSec('1 hafta önce')).toBe(604800);
    expect(publishedAgeSec('5 gün önce')).toBe(432000);
    expect(publishedAgeSec('canlı')).toBeNull();
    expect(publishedAgeSec(null)).toBeNull();
  });
});

describe('filters', () => {
  test('search matches Turkish title and channel', () => {
    const es = E(['a', 'b', 'c'], [{ title: 'İstanbul Vlog' }, { channelName: 'Işık TV' }, {}]);
    expect(ids(applyView(es, q({ search: 'istanbul' }), []))).toEqual(['a']);
    expect(ids(applyView(es, q({ search: 'isik' }), []))).toEqual(['b']);
  });

  test('duration shorts', () => {
    const es = E(['s', 'f', 'l', 'n'], [{ isShort: true, durationSec: 30 }, { durationSec: 45 }, { durationSec: 61 }, { durationSec: null }]);
    expect(ids(applyView(es, q({ duration: 'shorts' }), []))).toEqual(['s', 'f']);
  });

  test('duration presets and custom range', () => {
    const es = E(['a', 'b', 'c', 'd'], [{ durationSec: 600 }, { durationSec: 1800 }, { durationSec: 5000 }, { durationSec: 8000 }]);
    expect(ids(applyView(es, q({ duration: 'under20' }), []))).toEqual(['a']);
    expect(ids(applyView(es, q({ duration: '20to60' }), []))).toEqual(['b']);
    expect(ids(applyView(es, q({ duration: 'over1h' }), []))).toEqual(['c', 'd']);
    expect(ids(applyView(es, q({ duration: 'over2h' }), []))).toEqual(['d']);
    expect(ids(applyView(es, q({ duration: { minSec: 1000, maxSec: 6000 } }), []))).toEqual(['b', 'c']);
  });

  test('oldestN keeps the highest positions', () => {
    expect(ids(applyView(E(['p0', 'p1', 'p2', 'p3', 'p4']), q({ oldestN: 2 }), []))).toEqual(['p3', 'p4']);
  });

  test('channels and unavailable', () => {
    const es = E(['a', 'b', 'c'], [{ channelName: 'A' }, { channelName: null, available: false }, { channelName: 'B' }]);
    expect(ids(applyView(es, q({ channels: ['A', ''] }), []))).toEqual(['a', 'b']);
    expect(ids(applyView(es, q({ unavailableOnly: true }), []))).toEqual(['b']);
  });

  test('isFiltered', () => {
    expect(isFiltered(EMPTY_QUERY)).toBe(false);
    expect(isFiltered(q({ search: '  ' }))).toBe(false);
    expect(isFiltered(q({ oldestN: 5 }))).toBe(true);
    expect(isFiltered(q({ sort: 'title' }))).toBe(false);
  });
});

describe('sort', () => {
  test('published: newest first, null last, desc keeps null last', () => {
    const es = E(['old', 'none', 'new'], [{ publishedText: '3 yıl önce' }, { publishedText: null }, { publishedText: '17 sa. önce' }]);
    expect(ids(applyView(es, q({ sort: 'published' }), []))).toEqual(['new', 'old', 'none']);
    expect(ids(applyView(es, q({ sort: 'published', desc: true }), []))).toEqual(['old', 'new', 'none']);
  });

  test('custom: unknown ids first', () => {
    expect(ids(applyView(E(['a', 'b', 'c']), q({ sort: 'custom' }), ['c', 'a']))).toEqual(['b', 'c', 'a']);
  });

  test('title uses Turkish collation', () => {
    const es = E(['z', 'c', 'cc'], [{ title: 'Zebra' }, { title: 'Çay' }, { title: 'Cam' }]);
    expect(ids(applyView(es, q({ sort: 'title' }), []))).toEqual(['cc', 'c', 'z']);
  });

  test('duration with nulls last', () => {
    const es = E(['a', 'b', 'c'], [{ durationSec: 500 }, { durationSec: null }, { durationSec: 100 }]);
    expect(ids(applyView(es, q({ sort: 'duration' }), []))).toEqual(['c', 'a', 'b']);
    expect(ids(applyView(es, q({ sort: 'duration', desc: true }), []))).toEqual(['a', 'c', 'b']);
  });
});

test('channelCounts', () => {
  const es = E(['a', 'b', 'c'], [{ channelName: 'B' }, { channelName: 'A' }, { channelName: 'A' }]);
  expect(channelCounts(es)).toEqual([
    { channel: 'A', count: 2 },
    { channel: 'B', count: 1 },
  ]);
});

test('total watch time reads like people say it', async () => {
  const { totalTime, sumDuration } = await import('../../src/view/query');
  expect(totalTime(0)).toBe('0 min');
  expect(totalTime(45 * 60)).toBe('45 min');
  expect(totalTime(3600 * 4 + 12 * 60)).toBe('4 h 12 min');
  expect(totalTime(3600 * 1234)).toBe('1,234 h');
  expect(sumDuration([{ durationSec: 60 }, { durationSec: null }, { durationSec: 30 }])).toBe(90);
});
