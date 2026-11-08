import { expect, test } from 'vitest';
import { WlmError, deserializeError, formatChanged, serializeError } from '../../src/youtube/errors';

test('round-trips name, message, details', () => {
  const back = deserializeError(
    serializeError(new WlmError('Rejected', 'nope', { status: 400, reason: 'bad' })),
  );
  expect(back).toBeInstanceOf(WlmError);
  expect([back.name, back.message, back.details]).toEqual(['Rejected', 'nope', { status: 400, reason: 'bad' }]);
});

test('foreign errors serialize as Unknown', () => {
  expect(serializeError(new TypeError('boom'))).toEqual({ name: 'Unknown', message: 'boom' });
  expect(serializeError('str')).toEqual({ name: 'Unknown', message: 'str' });
});

test('formatChanged carries the path', () => {
  const e = formatChanged('contents.x', 'missing');
  expect(e.name).toBe('YouTubeFormatChanged');
  expect(e.details).toEqual({ path: 'contents.x' });
  expect(e.message).toContain('contents.x');
});
