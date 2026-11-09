import { expect, test } from 'vitest';
import { thumbFor } from '../../src/manager/format';

test('thumbnails: YouTube URLs by size, an inline image wins at every size', () => {
  expect(thumbFor('abc', null)).toBe('https://i.ytimg.com/vi/abc/mqdefault.jpg');
  expect(thumbFor('abc', 'https://i.ytimg.com/vi/abc/hqdefault.jpg?sqp=x')).toBe('https://i.ytimg.com/vi/abc/hqdefault.jpg?sqp=x');
  expect(thumbFor('abc', 'https://i.ytimg.com/vi/abc/small.jpg', 'hq')).toBe('https://i.ytimg.com/vi/abc/hqdefault.jpg');
  expect(thumbFor('abc', 'data:image/svg+xml,<svg/>', 'hq')).toBe('data:image/svg+xml,<svg/>');
});
