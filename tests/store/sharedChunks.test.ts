// Values synced to Chrome are split into items under its 8 KB per-item limit.
import { expect, test } from 'vitest';
import { chunkText, getShared, setShared, SHARED } from '../../src/store/shared';
import { memoryKV } from '../../src/store/kv';

const bytes = (part: string) => new TextEncoder().encode(JSON.stringify(part)).length;

test('parts stay under the item limit, even with quotes, Turkish text and emoji', () => {
  for (const text of ['"'.repeat(20_000), 'ğüşıöç'.repeat(4000), '😀'.repeat(9000), 'x'.repeat(13_000), '']) {
    const parts = chunkText(text);
    expect(parts.join('')).toBe(text);
    for (const p of parts) expect(bytes(p) + 40).toBeLessThan(8192);
  }
});

test('an emoji is never split between two parts', () => {
  const text = `${'a'.repeat(5999)}😀${'b'.repeat(10)}`;
  const parts = chunkText(text);
  expect(parts.join('')).toBe(text);
  for (const p of parts) expect(p).not.toMatch(/^[\udc00-\udfff]|[\ud800-\udbff]$/);
});

test('a big value comes back the same', async () => {
  const kv = memoryKV();
  const notes = Object.fromEntries(Array.from({ length: 300 }, (_, i) => [`vid${i}`, { text: `çok güzel 😀 "${i}"`, tags: ['müzik'] }]));
  await setShared(kv, SHARED.notes, notes);
  expect(await getShared(kv, SHARED.notes)).toEqual(notes);
});
