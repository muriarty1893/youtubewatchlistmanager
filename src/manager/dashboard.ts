// What Home shows, worked out from the app's state. Pure.
import { archiveListOf, type AppState } from '../app/controller';
import type { Source } from '../app/types';
import { dividerId, isDivider } from '../order/order';
import { publishedAgeSec, sumDuration } from '../view/query';
import type { Entry } from '../youtube/types';

const SHELF = 12;
const TWO_YEARS = 2 * 31536000;

export interface ListTile {
  id: string;
  title: string;
  index: number;
  count: number | null;
  seconds: number | null;
  thumbs: Entry[];
  pinned: boolean;
}

export interface BookmarkLink {
  id: string;
  name: string;
  where: string;
  /** the list's index (its color), or null for Watch Later */
  index: number | null;
  source: Source;
}

export interface Dashboard {
  wlCount: number;
  wlSeconds: number;
  listCount: number;
  watchedCount: number;
  recent: Entry[];
  continueWatching: Entry[];
  quick: Entry[];
  /** pinned lists, or (none pinned) the biggest ones */
  lists: ListTile[];
  anyPinned: boolean;
  bookmarks: BookmarkLink[];
  cleanup: { unavailable: number; shorts: number; watchedInWl: number; old: number };
}

const isShort = (e: Entry) => e.isShort || (e.durationSec !== null && e.durationSec > 0 && e.durationSec <= 60);

export function dashboardOf(s: AppState): Dashboard {
  const wl = s.list?.entries ?? [];
  const archive = archiveListOf(s);
  const lists = s.lists.filter((l) => l.id !== archive?.id);
  const byPosition = [...wl].sort((a, b) => a.position - b.position);

  // half-watched videos anywhere: Watch Later first, then the lists (each video once)
  const seen = new Set<string>();
  const everywhere: Entry[] = [];
  for (const e of [...byPosition, ...lists.flatMap((l) => s.listData[l.id]?.entries ?? [])]) {
    if (seen.has(e.videoId)) continue;
    seen.add(e.videoId);
    everywhere.push(e);
  }
  const continueWatching = everywhere
    .filter((e) => e.progressPct !== null && e.progressPct >= 5 && e.progressPct <= 95 && !s.watched.has(e.videoId))
    .sort((a, b) => b.progressPct! - a.progressPct!)
    .slice(0, SHELF);

  const tile = (l: (typeof lists)[number]): ListTile => {
    const data = s.listData[l.id];
    const order = s.listOrders[l.id] ?? [];
    const byId = new Map((data?.entries ?? []).map((e) => [e.entryId, e]));
    const thumbs = order.flatMap((id) => (byId.has(id) ? [byId.get(id)!] : [])).filter((e) => e.available).slice(0, 4);
    return {
      id: l.id,
      title: l.title,
      index: s.lists.indexOf(l),
      count: data?.totalCount ?? l.count,
      seconds: data ? sumDuration(data.entries) : null,
      thumbs,
      pinned: s.listLayout.pinned.includes(l.id),
    };
  };
  const pinned = s.listLayout.pinned.flatMap((id) => lists.filter((l) => l.id === id));
  const shownLists = pinned.length > 0 ? pinned : [...lists].sort((a, b) => (b.count ?? 0) - (a.count ?? 0)).slice(0, 6);

  const bookmarks: BookmarkLink[] = [];
  const collect = (order: string[], where: string, index: number | null, source: Source) => {
    for (const t of order) if (isDivider(t)) bookmarks.push({ id: dividerId(t), name: s.dividers[dividerId(t)] ?? 'Bookmark', where, index, source });
  };
  collect(s.customOrder, 'Watch Later', null, { kind: 'wl' });
  s.lists.forEach((l, i) => collect(s.listOrders[l.id] ?? [], l.title, i, { kind: 'list', id: l.id }));

  return {
    wlCount: s.list?.totalCount ?? 0,
    wlSeconds: sumDuration(wl),
    listCount: lists.length,
    watchedCount: Math.max(s.watched.size, archive?.count ?? 0),
    recent: byPosition.slice(0, SHELF),
    continueWatching,
    quick: byPosition.filter((e) => e.available && !isShort(e) && e.durationSec !== null && e.durationSec <= 600 && !s.watched.has(e.videoId)).slice(0, SHELF),
    lists: shownLists.map(tile),
    anyPinned: pinned.length > 0,
    bookmarks,
    cleanup: {
      unavailable: wl.filter((e) => !e.available).length,
      shorts: wl.filter(isShort).length,
      watchedInWl: wl.filter((e) => s.watched.has(e.videoId)).length,
      old: wl.filter((e) => (publishedAgeSec(e.publishedText) ?? 0) > TWO_YEARS).length,
    },
  };
}
