// Local custom order: an ordered list of videoIds (unique). Never sent to YouTube.

import type { Entry } from '../youtube/types';

export function reconcileOrder(order: string[], entries: Entry[]): { order: string[]; newIds: string[] } {
  const present = new Set(entries.map((e) => e.videoId));
  const known = new Set(order);
  const newIds = [...entries].sort((a, b) => a.position - b.position).map((e) => e.videoId).filter((id) => !known.has(id));
  return { order: [...newIds, ...order.filter((id) => present.has(id))], newIds };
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
