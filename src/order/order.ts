// Local custom order: an ordered list of ids (unique), never sent to YouTube. Watch Later's order
// holds videoIds; a list's holds its entryIds. Dividers (named lines the user puts between videos)
// live in the same order as `§div:<id>` tokens, so moving videos never moves them.

import type { Entry } from '../youtube/types';

export const DIVIDER_PREFIX = '§div:';
export const isDivider = (id: string) => id.startsWith(DIVIDER_PREFIX);
export const dividerToken = (id: string) => `${DIVIDER_PREFIX}${id}`;
export const dividerId = (token: string) => token.slice(DIVIDER_PREFIX.length);

export interface ReconcileOptions {
  /** the id the order keeps for an entry (default: its videoId) */
  keyOf?: (e: Entry) => string;
  /**
   * Where new entries come from: 'top' (Watch Later: new videos land at position 0) or 'bottom'
   * (a playlist: new videos land last). Either way they go to the top of the order, newest first.
   */
  newAt?: 'top' | 'bottom';
}

export function reconcileOrder(order: string[], entries: Entry[], opts: ReconcileOptions = {}): { order: string[]; newIds: string[] } {
  const keyOf = opts.keyOf ?? ((e: Entry) => e.videoId);
  const present = new Set(entries.map(keyOf));
  const known = new Set(order);
  const dir = opts.newAt === 'bottom' ? -1 : 1;
  const newIds = [...entries]
    .sort((a, b) => (a.position - b.position) * dir)
    .map(keyOf)
    .filter((id) => !known.has(id));
  return { order: [...newIds, ...order.filter((id) => present.has(id) || isDivider(id))], newIds };
}

export function moveIds(order: string[], ids: string[], to: 'top' | 'bottom' | { before: string }): string[] {
  const moving = new Set(ids);
  const moved = order.filter((id) => moving.has(id));
  const rest = order.filter((id) => !moving.has(id));
  if (to === 'top') return [...moved, ...rest];
  if (to === 'bottom') return [...rest, ...moved];
  const at = rest.indexOf(to.before);
  if (at === -1) return [...rest, ...moved];
  return [...rest.slice(0, at), ...moved, ...rest.slice(at)];
}

export function restoreAt(order: string[], items: Array<{ videoId: string; index: number }>): string[] {
  const out = [...order];
  for (const { videoId, index } of [...items].sort((a, b) => a.index - b.index)) {
    if (out.includes(videoId)) continue;
    out.splice(Math.min(Math.max(index, 0), out.length), 0, videoId);
  }
  return out;
}

export type ViewItem<T> = { kind: 'row'; row: T; index: number } | { kind: 'divider'; id: string; name: string };

/**
 * The rows with the order's dividers between them. A divider goes right before the first shown
 * row that follows it in the order; dividers after the last shown row go at the end, unless
 * `trailing` is false (a filtered view: they belong to rows that are hidden).
 */
export function withDividers<T>(rows: T[], order: string[], keyOf: (r: T) => string, names: Record<string, string>, trailing = true): Array<ViewItem<T>> {
  const tokens: Array<{ at: number; id: string }> = [];
  order.forEach((id, i) => {
    if (isDivider(id)) tokens.push({ at: i, id: dividerId(id) });
  });
  if (tokens.length === 0) return rows.map((row, index) => ({ kind: 'row', row, index }));
  const indexOf = new Map(order.map((id, i) => [id, i]));
  const out: Array<ViewItem<T>> = [];
  let t = 0;
  const name = (id: string) => names[id] ?? 'Bookmark';
  rows.forEach((row, index) => {
    const at = indexOf.get(keyOf(row));
    // rows not in the order (new, or on their way in) sit above everything
    if (at !== undefined) {
      while (t < tokens.length && tokens[t]!.at < at) {
        out.push({ kind: 'divider', id: tokens[t]!.id, name: name(tokens[t]!.id) });
        t++;
      }
    }
    out.push({ kind: 'row', row, index });
  });
  if (trailing) for (; t < tokens.length; t++) out.push({ kind: 'divider', id: tokens[t]!.id, name: name(tokens[t]!.id) });
  return out;
}
