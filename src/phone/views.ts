// What a phone view shows: the desktop's own applyView (search incl. Turkish letters, filters, sort)
// behind a few phone-sized filters.

import { applyView, EMPTY_QUERY, type ViewQuery } from '../view/query';
import type { PhoneVideo, Snapshot } from '../phonelink/protocol';

export type PhoneView = { kind: 'wl' } | { kind: 'list'; id: string };

export interface PhoneQuery {
  search: string;
  /** short: under 10 minutes; long: 20 minutes or more */
  duration: 'short' | 'long' | null;
  unwatched: boolean;
  channel: string | null;
  sort: 'youtube' | 'title' | 'channel' | 'duration' | 'published';
  desc: boolean;
}

export const DEFAULT_QUERY: PhoneQuery = { search: '', duration: null, unwatched: false, channel: null, sort: 'youtube', desc: false };

/** The view's videos before filtering; null while a list isn't loaded yet. */
export function entriesFor(s: Snapshot, view: PhoneView): PhoneVideo[] | null {
  return view.kind === 'wl' ? s.wl.entries : (s.listEntries[view.id] ?? null);
}

export function videosFor(s: Snapshot, view: PhoneView, q: PhoneQuery): PhoneVideo[] {
  const entries = entriesFor(s, view);
  if (entries === null) return [];
  const vq: ViewQuery = {
    ...EMPTY_QUERY,
    search: q.search,
    channels: q.channel === null ? [] : [q.channel],
    duration: q.duration === 'short' ? { minSec: 0, maxSec: 599 } : q.duration === 'long' ? { minSec: 1200, maxSec: Number.MAX_SAFE_INTEGER } : null,
    watched: q.unwatched ? 'hide' : 'all',
    sort: q.sort,
    desc: q.desc,
  };
  return applyView(entries, vq, [], (e) => e.videoId, new Set(s.watched), s.notes);
}
