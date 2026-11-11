// Which of the user's lists each video is in, as the cards and rows show it.
import type { AppState } from '../app/controller';
import { listColor } from './theme';

export interface ListMark {
  color: string;
  name: string;
}

export const NO_MARKS: ListMark[] = [];

/** videoId → its lists (only lists whose videos have been loaded), in sidebar order. */
export function marksByVideo(state: Pick<AppState, 'lists' | 'listData'>): Map<string, ListMark[]> {
  const out = new Map<string, ListMark[]>();
  state.lists.forEach((l, i) => {
    const data = state.listData[l.id];
    if (data === undefined) return;
    const mark = { color: listColor(i), name: l.title };
    for (const videoId of new Set(data.entries.map((e) => e.videoId))) {
      const marks = out.get(videoId);
      if (marks === undefined) out.set(videoId, [mark]);
      else marks.push(mark);
    }
  });
  return out;
}

/** Entries waiting to be removed from what is open (Watch Later or the open list). */
export function removingIds(state: Pick<AppState, 'source' | 'pendingRemoval' | 'operations'>): ReadonlySet<string> {
  const src = state.source;
  if (src.kind === 'wl') return state.pendingRemoval;
  const ids = new Set<string>();
  if (src.kind !== 'list') return ids;
  for (const op of state.operations) {
    if (op.kind !== 'remove' || op.playlistId !== src.id || (op.status !== 'queued' && op.status !== 'running')) continue;
    for (const i of op.items) if ((i.state === 'queued' || i.state === 'sending') && i.entryId) ids.add(i.entryId);
  }
  return ids;
}

export const NO_PLACES: string[] = [];

/**
 * Videos that are in more than one place: Watch Later and every loaded list (the watched archive
 * too), each copy counted; copies being removed don't count. videoId → where each copy is.
 */
export function duplicatesOf(state: Pick<AppState, 'list' | 'lists' | 'listData' | 'pendingRemoval' | 'operations'>): Map<string, string[]> {
  const leaving = new Set<string>(state.pendingRemoval);
  for (const op of state.operations) {
    if (op.kind !== 'remove' || (op.status !== 'queued' && op.status !== 'running' && op.status !== 'paused')) continue;
    for (const i of op.items) if (i.entryId && i.state !== 'failed') leaving.add(i.entryId);
  }
  const places = new Map<string, string[]>();
  const add = (videoId: string, where: string) => {
    const p = places.get(videoId);
    if (p === undefined) places.set(videoId, [where]);
    else p.push(where);
  };
  for (const e of state.list?.entries ?? []) if (!leaving.has(e.entryId)) add(e.videoId, 'Watch Later');
  for (const l of state.lists) for (const e of state.listData[l.id]?.entries ?? []) if (!leaving.has(e.entryId)) add(e.videoId, l.title);
  for (const [v, p] of places) if (p.length < 2) places.delete(v);
  return places;
}
