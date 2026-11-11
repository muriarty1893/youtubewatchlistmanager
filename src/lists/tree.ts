// How "My lists" is arranged: sublists (a list inside another, local only: YouTube playlists can't
// nest), collapsed lists, and the sidebar's sort. Pure.

export type ListSort = 'created' | 'name' | 'count' | 'custom';

export interface ListLayout {
  sort: ListSort;
  /** reversed sort (Z–A, fewest first, newest first) */
  desc: boolean;
  /** list → the list it is inside */
  parent: Record<string, string>;
  /** lists whose sublists are hidden */
  collapsed: string[];
  /** the order the user dragged lists into (sort 'custom'); lists missing from it go last */
  order: string[];
  /** lists pinned to Home */
  pinned: string[];
}

export const DEFAULT_LAYOUT: ListLayout = { sort: 'created', desc: false, parent: {}, collapsed: [], order: [], pinned: [] };

export interface TreeList {
  id: string;
  title: string;
  count: number | null;
}

export interface TreeRow<T extends TreeList> {
  list: T;
  /** its index among all lists (keeps its color) */
  index: number;
  depth: number;
  childCount: number;
  collapsed: boolean;
}

const collator = new Intl.Collator('tr', { numeric: true, sensitivity: 'base' });

/** The list's parent, if that parent is still a list (a deleted parent lets its sublists out). */
export function parentOf(layout: ListLayout, id: string, ids: ReadonlySet<string>): string | null {
  const p = layout.parent[id];
  return p !== undefined && ids.has(p) && p !== id ? p : null;
}

/** Lists inside `id`, at any depth. */
export function descendants(layout: ListLayout, id: string, ids: ReadonlySet<string>): Set<string> {
  const out = new Set<string>();
  let grew = true;
  while (grew) {
    grew = false;
    for (const x of ids) {
      if (out.has(x) || x === id) continue;
      const p = parentOf(layout, x, ids);
      if (p !== null && (p === id || out.has(p))) {
        out.add(x);
        grew = true;
      }
    }
  }
  return out;
}

/** Whether `child` may go inside `parent` (null: the top level). */
export function canNest(layout: ListLayout, child: string, parent: string | null, ids: ReadonlySet<string>): boolean {
  if (parent === null) return true;
  return parent !== child && !descendants(layout, child, ids).has(parent);
}

function sorter<T extends TreeList>(layout: ListLayout, created: Map<string, number>) {
  const custom = new Map(layout.order.map((id, i) => [id, i]));
  const dir = layout.desc ? -1 : 1;
  return (a: T, b: T): number => {
    let c = 0;
    if (layout.sort === 'name') c = collator.compare(a.title, b.title);
    else if (layout.sort === 'count') c = (a.count ?? 0) - (b.count ?? 0);
    else if (layout.sort === 'custom') c = (custom.get(a.id) ?? Infinity) - (custom.get(b.id) ?? Infinity) || 0;
    if (Number.isNaN(c)) c = 0;
    return c * dir || created.get(a.id)! - created.get(b.id)!;
  };
}

/** The sidebar's rows: each list followed by its sublists (unless collapsed), sorted at every level. */
export function treeRows<T extends TreeList>(lists: T[], layout: ListLayout): Array<TreeRow<T>> {
  const ids = new Set(lists.map((l) => l.id));
  const created = new Map(lists.map((l, i) => [l.id, i]));
  const children = new Map<string | null, T[]>();
  for (const l of lists) {
    const p = parentOf(layout, l.id, ids);
    const arr = children.get(p) ?? [];
    arr.push(l);
    children.set(p, arr);
  }
  const cmp = sorter<T>(layout, created);
  const collapsed = new Set(layout.collapsed);
  const out: Array<TreeRow<T>> = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, depth: number) => {
    for (const l of [...(children.get(parent) ?? [])].sort(cmp)) {
      if (seen.has(l.id)) continue;
      seen.add(l.id);
      const kids = children.get(l.id)?.length ?? 0;
      const isCollapsed = kids > 0 && collapsed.has(l.id);
      out.push({ list: l, index: created.get(l.id)!, depth, childCount: kids, collapsed: isCollapsed });
      if (!isCollapsed) walk(l.id, depth + 1);
      else for (const d of descendants(layout, l.id, ids)) seen.add(d);
    }
  };
  walk(null, 0);
  // a loop in saved data (shouldn't happen): show what's left at the top
  for (const l of lists) if (!seen.has(l.id)) out.push({ list: l, index: created.get(l.id)!, depth: 0, childCount: 0, collapsed: false });
  return out;
}

/** Puts `id` right before `before` (same parent as it), switching the sidebar to the custom sort. */
export function placeBefore<T extends TreeList>(lists: T[], layout: ListLayout, id: string, before: string): ListLayout {
  const ids = new Set(lists.map((l) => l.id));
  const parent = parentOf(layout, before, ids);
  if (!canNest(layout, id, parent, ids)) return layout;
  // the order as currently shown, so switching to custom keeps everything where it was
  const shown = treeRows(lists, { ...layout, collapsed: [] }).map((r) => r.list.id);
  const rest = shown.filter((x) => x !== id);
  const at = rest.indexOf(before);
  const order = at === -1 ? [...rest, id] : [...rest.slice(0, at), id, ...rest.slice(at)];
  const nextParent = { ...layout.parent };
  if (parent === null) delete nextParent[id];
  else nextParent[id] = parent;
  return { ...layout, sort: 'custom', desc: false, order, parent: nextParent };
}

export function nest(layout: ListLayout, id: string, parent: string | null, ids: ReadonlySet<string>): ListLayout {
  if (!canNest(layout, id, parent, ids)) return layout;
  const next = { ...layout.parent };
  if (parent === null) delete next[id];
  else next[id] = parent;
  // opening the new parent shows where the list went
  return { ...layout, parent: next, collapsed: layout.collapsed.filter((c) => c !== parent) };
}
