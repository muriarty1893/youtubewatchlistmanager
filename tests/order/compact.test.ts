import { expect, test } from 'vitest';
import { decodeOrder, encodeOrder } from '../../src/order/compact';
import { dividerToken } from '../../src/order/order';

const ids = (n: number) => Array.from({ length: n }, (_, i) => `v${i}`);

test('an untouched order is saved as nothing', () => {
  expect(encodeOrder(ids(1000), ids(1000))).toEqual([]);
});

test('a few moves are saved as a few pairs, and come back the same', () => {
  const d = ids(500);
  const order = [...d];
  // move v400 to the top, v3 to the bottom, v10 before v200
  const take = (id: string) => order.splice(order.indexOf(id), 1)[0]!;
  order.unshift(take('v400'));
  order.push(take('v3'));
  order.splice(order.indexOf('v200'), 0, take('v10'));
  const moves = encodeOrder(order, d);
  expect(moves.length).toBe(3);
  expect(decodeOrder(moves, d)).toEqual(order);
});

test('dividers are left out; videos gone or new since are handled', () => {
  const d = ['a', 'b', 'c', 'd'];
  const order = ['d', dividerToken('x'), 'a', 'b', 'c'];
  const moves = encodeOrder(order, d);
  expect(moves).toEqual([['d', 'a']]);
  // on the other computer: b is gone, e is new (on top by default)
  expect(decodeOrder(moves, ['e', 'a', 'c', 'd'])).toEqual(['e', 'd', 'a', 'c']);
  // the video it sat above is gone: it stays at its default place
  expect(decodeOrder([['d', 'zz']], d)).toEqual(['a', 'b', 'c', 'd']);
});

test('random shuffles round-trip', () => {
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let t = 0; t < 50; t++) {
    const d = ids(60);
    const order = [...d].sort(() => rnd() - 0.5);
    expect(decodeOrder(encodeOrder(order, d), d)).toEqual(order);
  }
});
