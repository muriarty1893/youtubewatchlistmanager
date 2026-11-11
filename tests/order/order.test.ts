import { expect, test } from 'vitest';
import { moveIds, reconcileOrder, restoreAt } from '../../src/order/order';
import { E } from '../helpers/entries';

test('reconcileOrder prepends new ids in YouTube order and drops missing', () => {
  expect(reconcileOrder(['b', 'a'], E(['c', 'a', 'b']))).toEqual({ order: ['c', 'b', 'a'], newIds: ['c'] });
  expect(reconcileOrder(['x', 'a'], E(['a']))).toEqual({ order: ['a'], newIds: [] });
  expect(reconcileOrder([], E(['a', 'b']))).toEqual({ order: ['a', 'b'], newIds: ['a', 'b'] });
});

test('moveIds', () => {
  expect(moveIds(['a', 'b', 'c', 'd'], ['c', 'a'], 'top')).toEqual(['a', 'c', 'b', 'd']);
  expect(moveIds(['a', 'b', 'c', 'd'], ['a'], 'bottom')).toEqual(['b', 'c', 'd', 'a']);
  expect(moveIds(['a', 'b', 'c', 'd'], ['d'], { before: 'b' })).toEqual(['a', 'd', 'b', 'c']);
  expect(moveIds(['a', 'b', 'c'], ['a'], { before: 'a' })).toEqual(['b', 'c', 'a']);
});

test('restoreAt', () => {
  expect(restoreAt(['b', 'd'], [{ videoId: 'a', index: 0 }, { videoId: 'c', index: 2 }])).toEqual(['a', 'b', 'c', 'd']);
  expect(restoreAt(['b'], [{ videoId: 'b', index: 0 }, { videoId: 'z', index: 9 }])).toEqual(['b', 'z']);
});

test('a list order puts new entries on top, newest added first, and keeps dividers', async () => {
  const { reconcileOrder, withDividers, dividerToken } = await import('../../src/order/order');
  // playlists add at the bottom: the highest position is the newest
  expect(reconcileOrder([], E(['a', 'b', 'c']), { newAt: 'bottom' }).order).toEqual(['c', 'b', 'a']);
  const d = dividerToken('x');
  expect(reconcileOrder(['b', d, 'a'], E(['a', 'b', 'c']), { newAt: 'bottom' }).order).toEqual(['c', 'b', d, 'a']);
  const rows = ['c', 'b', 'a'];
  const items = withDividers(rows, ['c', 'b', d, 'a'], (r) => r, { x: 'Later' });
  expect(items.map((i) => (i.kind === 'row' ? i.row : `|${i.name}`))).toEqual(['c', 'b', '|Later', 'a']);
  // a filtered view leaves out dividers with nothing shown after them
  expect(withDividers(['c'], ['c', d], (r) => r, {}, false).map((i) => i.kind)).toEqual(['row']);
  expect(withDividers(['c'], ['c', d], (r) => r, {}).map((i) => i.kind)).toEqual(['row', 'divider']);
});
