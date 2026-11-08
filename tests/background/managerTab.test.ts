import { expect, test } from 'vitest';
import { shouldInject } from '../../src/background/managerTab';

test('shouldInject', () => {
  expect(shouldInject('https://www.youtube.com/playlist?list=WL')).toBe(true);
  expect(shouldInject('https://www.youtube.com/watch?v=x')).toBe(true);
  expect(shouldInject('https://example.com/')).toBe(false);
  expect(shouldInject('https://www.youtube.com.evil.example/')).toBe(false);
  expect(shouldInject(undefined)).toBe(false);
});
