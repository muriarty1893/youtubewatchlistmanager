import { expect, test } from 'vitest';
import { emptySelection, prune, selectAll, selectRange, setRange, toggle } from '../../src/view/selection';

const V = ['a', 'b', 'c', 'd', 'e'];
const ids = (s: { ids: ReadonlySet<string> }) => [...s.ids].sort();

test('toggle twice → empty', () => {
  const s = toggle(toggle(emptySelection, 'a'), 'a');
  expect(ids(s)).toEqual([]);
  expect(s.anchor).toBe('a');
});

test('range from anchor, both directions', () => {
  expect(ids(selectRange(toggle(emptySelection, 'b'), V, 'd'))).toEqual(['b', 'c', 'd']);
  expect(ids(selectRange(toggle(emptySelection, 'd'), V, 'b'))).toEqual(['b', 'c', 'd']);
});

test('range without anchor toggles', () => {
  expect(ids(selectRange(emptySelection, V, 'c'))).toEqual(['c']);
});

test('setRange keeps base ids', () => {
  const base = toggle(emptySelection, 'a');
  expect(ids(setRange(base, V, 'c', 'e'))).toEqual(['a', 'c', 'd', 'e']);
  expect(ids(setRange(base, V, 'e', 'd'))).toEqual(['a', 'd', 'e']);
});

test('selectAll adds', () => {
  expect(ids(selectAll(toggle(emptySelection, 'a'), ['c', 'd']))).toEqual(['a', 'c', 'd']);
});

test('prune drops missing ids and a missing anchor', () => {
  const s = prune(selectAll(toggle(emptySelection, 'b'), ['c']), new Set(['c']));
  expect(ids(s)).toEqual(['c']);
  expect(s.anchor).toBeNull();
});
