import { expect, test } from 'vitest';
import { DEFAULT_LAYOUT, canNest, nest, placeBefore, treeRows, type ListLayout } from '../../src/lists/tree';

const L = (id: string, title: string, count: number) => ({ id, title, count });
const lists = [L('a', 'Music', 5), L('b', 'Anime', 2), L('c', 'Cooking', 9), L('d', 'Drums', 1)];
const shown = (rows: ReturnType<typeof treeRows>) => rows.map((r) => `${'-'.repeat(r.depth)}${r.list.id}`);

test('lists sort by creation, name or count, and reverse', () => {
  expect(shown(treeRows(lists, DEFAULT_LAYOUT))).toEqual(['a', 'b', 'c', 'd']);
  expect(shown(treeRows(lists, { ...DEFAULT_LAYOUT, sort: 'name' }))).toEqual(['b', 'c', 'd', 'a']);
  expect(shown(treeRows(lists, { ...DEFAULT_LAYOUT, sort: 'count', desc: true }))).toEqual(['c', 'a', 'b', 'd']);
});

test('sublists show under their parent, sorted there, and hide when collapsed', () => {
  const ids = new Set(lists.map((l) => l.id));
  let layout: ListLayout = nest(DEFAULT_LAYOUT, 'd', 'a', ids);
  layout = nest(layout, 'b', 'a', ids);
  layout = nest(layout, 'c', 'd', ids);
  expect(shown(treeRows(lists, { ...layout, sort: 'name' }))).toEqual(['a', '-b', '-d', '--c']);
  expect(treeRows(lists, layout)[0]).toMatchObject({ childCount: 2, collapsed: false });
  expect(shown(treeRows(lists, { ...layout, collapsed: ['d'] }))).toEqual(['a', '-b', '-d']);
  // no loops: a list can't go inside its own sublist
  expect(canNest(layout, 'a', 'c', ids)).toBe(false);
  expect(nest(layout, 'a', 'c', ids)).toBe(layout);
  // a deleted parent lets its sublists out
  expect(shown(treeRows(lists.filter((l) => l.id !== 'a'), layout))).toEqual(['b', 'd', '-c']);
  expect(shown(treeRows(lists, nest(layout, 'd', null, ids)))).toEqual(['a', '-b', 'd', '-c']);
});

test('placing a list before another switches to the custom sort and keeps the rest where it was', () => {
  const layout = placeBefore(lists, { ...DEFAULT_LAYOUT, sort: 'name' }, 'a', 'c');
  expect(layout.sort).toBe('custom');
  expect(shown(treeRows(lists, layout))).toEqual(['b', 'a', 'c', 'd']);
});
