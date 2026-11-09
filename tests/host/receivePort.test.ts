// @vitest-environment happy-dom
import { afterEach, expect, test } from 'vitest';
import { PORT_MESSAGE } from '../../src/host/messages';
import { waitForHostPort } from '../../src/host/receivePort';

const YT = 'https://www.youtube.com';
const open: MessagePort[] = [];
afterEach(() => {
  for (const p of open.splice(0)) p.close();
});

function offer(opts: { origin?: string; source?: unknown; data?: unknown } = {}): MessagePort {
  const ch = new MessageChannel();
  open.push(ch.port1, ch.port2);
  window.dispatchEvent(
    new MessageEvent('message', {
      data: opts.data ?? PORT_MESSAGE,
      origin: opts.origin ?? YT,
      source: (opts.source ?? window.parent) as Window,
      ports: [ch.port2],
    }),
  );
  return ch.port2;
}

test('accepts the port posted by the parent from the expected origin', async () => {
  const waiting = waitForHostPort(window, { parentOrigin: YT, timeoutMs: 500 });
  const port = offer();
  expect(await waiting).toBe(port);
});

test('ignores ports from other origins or other windows', async () => {
  const waiting = waitForHostPort(window, { parentOrigin: YT, timeoutMs: 500 });
  offer({ origin: 'https://evil.example' });
  offer({ source: {} });
  offer({ data: { ns: 'wlm', kind: 'something-else' } });
  const port = offer();
  expect(await waiting).toBe(port);
});

test('rejects after the timeout with the connection message', async () => {
  await expect(waitForHostPort(window, { parentOrigin: YT, timeoutMs: 20 })).rejects.toThrow(
    "Couldn't connect to YouTube's page. Reload this tab.",
  );
});
