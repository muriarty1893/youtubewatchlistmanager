import { expect, test } from 'vitest';
import { extractVideoIds } from '../../src/links/extract';

test.each<[string, string[], string[]]>([
  ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s', ['dQw4w9WgXcQ'], []],
  ['https://youtu.be/jNQXAC9IVRw?si=x', ['jNQXAC9IVRw'], []],
  ['https://m.youtube.com/shorts/9bZkp7q19f0', ['9bZkp7q19f0'], []],
  ['https://music.youtube.com/watch?v=kJQP7kiw5Fk&list=RD', ['kJQP7kiw5Fk'], []],
  ['https://www.youtube.com/embed/OPf0YbXqDm0', ['OPf0YbXqDm0'], []],
  ['a https://youtu.be/jNQXAC9IVRw b\nhttps://youtu.be/jNQXAC9IVRw', ['jNQXAC9IVRw'], []],
  [
    'https://www.youtube.com/@channel https://example.com/x',
    [],
    ['https://www.youtube.com/@channel', 'https://example.com/x'],
  ],
  ['https://www.youtube.com/watch?v=short', [], ['https://www.youtube.com/watch?v=short']],
  ['hello world', [], []],
  ['https://evil-youtube.com/watch?v=dQw4w9WgXcQ', [], ['https://evil-youtube.com/watch?v=dQw4w9WgXcQ']],
])('%s', (text, ids, notYouTube) => {
  expect(extractVideoIds(text)).toEqual({ ids, notYouTube });
});
