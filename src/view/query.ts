// Search, filters and sorting over the cached list. Pure; view-only (never written to YouTube).

import type { Entry } from '../youtube/types';

export type SortKey = 'youtube' | 'custom' | 'title' | 'channel' | 'duration' | 'published';
export type DurationPreset = 'shorts' | 'under20' | '20to60' | 'over1h' | 'over2h';

export interface ViewQuery {
  search: string;
  /** channelName values; '' means "no channel" */
  channels: string[];
  duration: DurationPreset | { minSec: number; maxSec: number } | null;
  /** keep the N entries with the highest position (oldest, since new videos land at the top) */
  oldestN: number | null;
  unavailableOnly: boolean;
  sort: SortKey;
  desc: boolean;
}

export const EMPTY_QUERY: ViewQuery = {
  search: '',
  channels: [],
  duration: null,
  oldestN: null,
  unavailableOnly: false,
  sort: 'youtube',
  desc: false,
};

export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ı/g, 'i')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

const UNIT_SEC: Record<string, number> = {
  sn: 1, saniye: 1, sec: 1, second: 1, seconds: 1,
  dk: 60, dakika: 60, min: 60, minute: 60, minutes: 60,
  sa: 3600, saat: 3600, hour: 3600, hours: 3600,
  gun: 86400, day: 86400, days: 86400,
  hafta: 604800, week: 604800, weeks: 604800,
  ay: 2592000, month: 2592000, months: 2592000,
  yil: 31536000, year: 31536000, years: 31536000,
};

/** Approximate age in seconds from YouTube's relative text ("17 sa. önce", "3 years ago"). */
export function publishedAgeSec(text: string | null): number | null {
  if (text === null) return null;
  const m = /(\d+)\s*([^\d\s.]+)/.exec(normalizeText(text));
  if (!m) return null;
  const unit = UNIT_SEC[m[2]!];
  return unit === undefined ? null : Number(m[1]) * unit;
}

const searchTextCache = new WeakMap<Entry, string>();
function searchText(e: Entry): string {
  let t = searchTextCache.get(e);
  if (t === undefined) {
    t = normalizeText(`${e.title} ${e.channelName ?? ''}`);
    searchTextCache.set(e, t);
  }
  return t;
}

const isShortVideo = (e: Entry) => e.isShort || (e.durationSec !== null && e.durationSec > 0 && e.durationSec <= 60);

function matchesDuration(e: Entry, d: NonNullable<ViewQuery['duration']>): boolean {
  if (d === 'shorts') return isShortVideo(e);
  const s = e.durationSec;
  if (s === null) return false;
  switch (d) {
    case 'under20':
      return s < 1200;
    case '20to60':
      return s >= 1200 && s <= 3600;
    case 'over1h':
      return s > 3600;
    case 'over2h':
      return s > 7200;
    default:
      return s >= d.minSec && s <= d.maxSec;
  }
}

export function isFiltered(q: ViewQuery): boolean {
  return (
    q.search.trim() !== '' || q.channels.length > 0 || q.duration !== null || q.oldestN !== null || q.unavailableOnly
  );
}

type Key = number | string | null;

/** One Turkish collator for every comparison: `localeCompare(…, 'tr')` builds one per call. */
const collator = new Intl.Collator('tr');

function sortKeyOf(q: ViewQuery, customIndex: Map<string, number>): (e: Entry) => Key {
  switch (q.sort) {
    case 'youtube':
      return (e) => e.position;
    case 'custom':
      return (e) => customIndex.get(e.videoId) ?? -1;
    case 'title':
      return (e) => e.title;
    case 'channel':
      return (e) => e.channelName ?? '';
    case 'duration':
      return (e) => e.durationSec;
    case 'published':
      return (e) => publishedAgeSec(e.publishedText);
  }
}

export function applyView<T extends Entry>(entries: T[], q: ViewQuery, customOrder: string[]): T[] {
  let out = entries;
  if (q.oldestN !== null) {
    const keep = new Set([...entries].sort((a, b) => b.position - a.position).slice(0, q.oldestN).map((e) => e.entryId));
    out = out.filter((e) => keep.has(e.entryId));
  }
  if (q.unavailableOnly) out = out.filter((e) => !e.available);
  if (q.channels.length > 0) {
    const set = new Set(q.channels);
    out = out.filter((e) => set.has(e.channelName ?? ''));
  }
  if (q.duration !== null) {
    const d = q.duration;
    out = out.filter((e) => matchesDuration(e, d));
  }
  const needle = normalizeText(q.search);
  if (needle !== '') out = out.filter((e) => searchText(e).includes(needle));

  const customIndex = new Map(customOrder.map((id, i) => [id, i]));
  const keyOf = sortKeyOf(q, customIndex);
  const dir = q.desc ? -1 : 1;
  const keyed = out.map((e) => ({ e, k: keyOf(e) }));
  keyed.sort((a, b) => {
    if (a.k === null || b.k === null) {
      if (a.k === b.k) return a.e.position - b.e.position;
      return a.k === null ? 1 : -1; // nulls always last
    }
    const c = typeof a.k === 'string' ? collator.compare(a.k, b.k as string) : a.k - (b.k as number);
    return c !== 0 ? c * dir : a.e.position - b.e.position;
  });
  return keyed.map((x) => x.e);
}

export function channelCounts(entries: Entry[]): Array<{ channel: string; count: number }> {
  const counts = new Map<string, number>();
  for (const e of entries) counts.set(e.channelName ?? '', (counts.get(e.channelName ?? '') ?? 0) + 1);
  return [...counts]
    .map(([channel, count]) => ({ channel, count }))
    .sort((a, b) => b.count - a.count || collator.compare(a.channel, b.channel));
}
