// The seeded snapshot behind the phone preview.
import { expect, test } from 'vitest';
import { seededSnapshot } from '../../src/dev/phoneSeed';

test('a small seeded world', async () => {
  const s = await seededSnapshot(200);
  expect(s.schema).toBe(1);
  expect(s.wl.entries).toHaveLength(200);
  expect(s.lists).toHaveLength(4);
  const known = new Set([...s.wl.entries, ...Object.values(s.listEntries).flat()].map((v) => v.videoId));
  for (const id of [...s.home.recent, ...s.home.quick, ...s.home.continueWatching, ...s.home.lists.flatMap((l) => l.thumbs)]) expect(known.has(id), id).toBe(true);
});

test('the full preview world stays under 2 MB', async () => {
  const s = await seededSnapshot();
  expect(s.wl.entries.length).toBe(4612);
  expect(JSON.stringify(s).length).toBeLessThan(2_000_000);
}, 30_000);
