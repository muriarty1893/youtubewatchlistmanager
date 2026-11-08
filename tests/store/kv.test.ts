import { expect, test } from 'vitest';
import { memoryKV } from '../../src/store/kv';

test('round-trips a value', async () => {
  const kv = memoryKV();
  await kv.set('k', { a: [1, 2] });
  expect(await kv.get('k')).toEqual({ a: [1, 2] });
});

test('stored values are copies', async () => {
  const kv = memoryKV();
  const value = { a: [1] };
  await kv.set('k', value);
  value.a.push(2);
  const got = await kv.get<{ a: number[] }>('k');
  got!.a.push(3);
  expect(await kv.get('k')).toEqual({ a: [1] });
});

test('missing key → undefined', async () => {
  expect(await memoryKV().get('nope')).toBeUndefined();
});
