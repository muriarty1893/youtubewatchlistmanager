// What a phone view shows: the desktop's own filtering and sorting (applyView) behind phone-sized filters.
import { expect, test } from 'vitest';
import { DEFAULT_QUERY, videosFor, type PhoneQuery } from '../../src/phone/views';
import { snapshotWith, video } from './stubClient';

const s = snapshotWith({
  wl: {
    total: 6,
    entries: [
      video('v1', { position: 0, title: 'Çay demlemek', durationSec: 599, channelName: 'Mutfak' }),
      video('v2', { position: 1, title: 'İSTANBUL turu', durationSec: 600, channelName: 'Gezi' }),
      video('v3', { position: 2, title: 'Inception review', durationSec: 1200, channelName: 'Film' }),
      video('v4', { position: 3, title: 'Another one', durationSec: 3000, channelName: 'Film' }),
      video('v5', { position: 4, title: 'Bread', durationSec: null, channelName: null, available: false }),
      video('v6', { position: 5, title: 'Apples', durationSec: 100, channelName: 'Mutfak' }),
    ],
  },
  listEntries: { PL1: [video('v3'), video('vz', { title: 'Only in the list' })] },
  watched: ['v6'],
});
const q = (over: Partial<PhoneQuery>): PhoneQuery => ({ ...DEFAULT_QUERY, ...over });
const ids = (over: Partial<PhoneQuery>, view: Parameters<typeof videosFor>[1] = { kind: 'wl' }) => videosFor(s, view, q(over)).map((v) => v.videoId);

test('no filters: YouTube order', () => {
  expect(ids({})).toEqual(['v1', 'v2', 'v3', 'v4', 'v5', 'v6']);
});

test('search ignores case and Turkish and other accents', () => {
  expect(ids({ search: 'cay' })).toEqual(['v1']);
  expect(ids({ search: 'istanbul' })).toEqual(['v2']);
  expect(ids({ search: 'inception' })).toEqual(['v3']);
});

test('short means under 10 minutes; long means 20 minutes or more', () => {
  expect(ids({ duration: 'short' })).toEqual(['v1', 'v6']);
  expect(ids({ duration: 'long' })).toEqual(['v3', 'v4']);
});

test('unwatched hides watched videos; a channel keeps only its videos', () => {
  expect(ids({ unwatched: true })).not.toContain('v6');
  expect(ids({ channel: 'Film' })).toEqual(['v3', 'v4']);
});

test('sort by title, both ways', () => {
  const asc = ids({ sort: 'title' });
  expect(asc.slice(0, 4)).toEqual(['v4', 'v6', 'v5', 'v1']);
  expect(ids({ sort: 'title', desc: true })).toEqual([...asc].reverse());
});

test('a list view shows the list, including videos no longer in Watch Later', () => {
  expect(ids({}, { kind: 'list', id: 'PL1' })).toEqual(['v3', 'vz']);
  expect(videosFor(s, { kind: 'list', id: 'PLnot-loaded' }, DEFAULT_QUERY)).toEqual([]);
});
