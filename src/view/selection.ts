// Immutable selection keyed by entryId.

export interface Selection {
  ids: ReadonlySet<string>;
  anchor: string | null;
}

export const emptySelection: Selection = { ids: new Set(), anchor: null };

export function toggle(s: Selection, id: string): Selection {
  const ids = new Set(s.ids);
  if (ids.has(id)) ids.delete(id);
  else ids.add(id);
  return { ids, anchor: id };
}

function between(visibleIds: string[], a: string, b: string): string[] {
  const i = visibleIds.indexOf(a);
  const j = visibleIds.indexOf(b);
  if (i === -1 || j === -1) return j === -1 ? [] : [b];
  return visibleIds.slice(Math.min(i, j), Math.max(i, j) + 1);
}

export function selectRange(s: Selection, visibleIds: string[], toId: string): Selection {
  if (s.anchor === null) return toggle(s, toId);
  return { ids: new Set([...s.ids, ...between(visibleIds, s.anchor, toId)]), anchor: s.anchor };
}

export function setRange(base: Selection, visibleIds: string[], fromId: string, toId: string): Selection {
  return { ids: new Set([...base.ids, ...between(visibleIds, fromId, toId)]), anchor: fromId };
}

export function selectAll(s: Selection, ids: string[]): Selection {
  return { ids: new Set([...s.ids, ...ids]), anchor: s.anchor };
}

export function prune(s: Selection, existing: ReadonlySet<string>): Selection {
  const ids = new Set([...s.ids].filter((id) => existing.has(id)));
  const anchor = s.anchor !== null && existing.has(s.anchor) ? s.anchor : null;
  return ids.size === s.ids.size && anchor === s.anchor ? s : { ids, anchor };
}
