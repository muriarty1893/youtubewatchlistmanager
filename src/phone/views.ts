// Where the phone's video actions apply, which videos that place has, and the phone's own changes
// shown before the laptop reports them.

import type { PhoneVideo, Snapshot } from '../phonelink/protocol';

export type PhoneView = { kind: 'wl' } | { kind: 'list'; id: string };

/** The place's videos in YouTube's order; null while a list isn't loaded yet. */
export function entriesFor(s: Snapshot, view: PhoneView): PhoneVideo[] | null {
  return view.kind === 'wl' ? s.wl.entries : (s.listEntries[view.id] ?? null);
}

/** A change tapped on the phone, shown at once: videos gone from places, and watched marks. */
export interface LocalChange {
  key: number;
  /** by place ('WL' or a list id): the entry ids that left it */
  hide: Record<string, string[]>;
  /** video id → watched */
  watched: Record<string, boolean>;
}

/** The snapshot as it will be once the phone's own changes reach it. */
export function withLocal(s: Snapshot, changes: readonly LocalChange[]): Snapshot {
  if (changes.length === 0) return s;
  const gone = new Map<string, Set<string>>();
  const watched = new Set(s.watched);
  for (const c of changes) {
    for (const [place, ids] of Object.entries(c.hide)) {
      const set = gone.get(place) ?? new Set<string>();
      for (const id of ids) set.add(id);
      gone.set(place, set);
    }
    for (const [videoId, on] of Object.entries(c.watched)) {
      if (on) watched.add(videoId);
      else watched.delete(videoId);
    }
  }
  const keep = (place: string, entries: PhoneVideo[]) => {
    const g = gone.get(place);
    return g === undefined ? entries : entries.filter((e) => !g.has(e.entryId));
  };
  const wl = keep('WL', s.wl.entries);
  const listEntries: Record<string, PhoneVideo[]> = {};
  for (const [id, entries] of Object.entries(s.listEntries)) listEntries[id] = keep(id, entries);
  return {
    ...s,
    wl: { total: Math.max(0, s.wl.total - (s.wl.entries.length - wl.length)), entries: wl },
    listEntries,
    lists: s.lists.map((l) => {
      const before = s.listEntries[l.id];
      return before === undefined || l.count === null ? l : { ...l, count: Math.max(0, l.count - (before.length - listEntries[l.id]!.length)) };
    }),
    watched: [...watched],
  };
}

/** Whether the laptop's snapshot already shows a change: then the phone follows the laptop again. */
export function settled(s: Snapshot, c: LocalChange): boolean {
  for (const [place, ids] of Object.entries(c.hide)) {
    const entries = place === 'WL' ? s.wl.entries : s.listEntries[place];
    if (entries !== undefined && entries.some((e) => ids.includes(e.entryId))) return false;
  }
  const w = new Set(s.watched);
  return Object.entries(c.watched).every(([id, on]) => w.has(id) === on);
}
