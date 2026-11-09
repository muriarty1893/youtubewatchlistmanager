import { expect, test } from 'vitest';
import { seedVideos } from '../../src/dev/seed';

test('the same seed gives the same videos', () => {
  expect(seedVideos(50, 7)).toEqual(seedVideos(50, 7));
  expect(seedVideos(50, 7)).not.toEqual(seedVideos(50, 8));
});

test('ids are unique 11-character YouTube ids', () => {
  const { videoIds, details } = seedVideos(4612);
  expect(new Set(videoIds).size).toBe(4612);
  expect(videoIds.every((id) => /^[\w-]{11}$/.test(id))).toBe(true);
  expect(Object.keys(details)).toHaveLength(4612);
});

test('the mix has Shorts, long videos and unavailable ones', () => {
  const all = Object.values(seedVideos(4612).details);
  expect(all.some((d) => d.durationSec != null && d.durationSec < 60 && d.isShort)).toBe(true);
  expect(all.some((d) => d.durationSec != null && d.durationSec > 5400)).toBe(true);
  expect(all.some((d) => d.available === false && d.channelName === null)).toBe(true);
  expect(all.some((d) => d.progressPct != null)).toBe(true);
  expect(all.some((d) => /önce/.test(d.publishedText ?? ''))).toBe(true);
});

test("available videos get an inline thumbnail (previews can't load remote images)", () => {
  const all = Object.values(seedVideos(200).details);
  expect(all.filter((d) => d.available).every((d) => d.thumbnailUrl?.startsWith('data:image/svg+xml'))).toBe(true);
});
