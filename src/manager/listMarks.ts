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
