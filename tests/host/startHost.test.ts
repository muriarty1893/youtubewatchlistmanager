// @vitest-environment happy-dom
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { messagePortAdapter } from '../../src/bridge/protocol';
import { isHostEvent, type HostEvent } from '../../src/host/messages';
import { startHost, type HostDeps } from '../../src/host/startHost';
import { WlmError } from '../../src/youtube/errors';
import type { Transport } from '../../src/youtube/transport';

const APP_URL = 'chrome-extension://abc/app.html';
const tick = () => new Promise((r) => setTimeout(r, 10));
const ports: MessagePort[] = [];

// YouTube's page stand-in: a fresh document per test. happy-dom can't load extension pages and logs
// "Iframe page loading is disabled" for each frame; that line is expected.
let doc: Document;
beforeEach(() => {
  doc = document.implementation.createHTMLDocument('YouTube');
});

afterEach(() => {
  vi.restoreAllMocks();
  for (const p of ports.splice(0)) p.close();
});

function host(over: Partial<HostDeps> = {}) {
  const sent: MessagePort[] = [];
  const deps: HostDeps = {
    win: window,
    doc,
    appUrl: APP_URL,
    appOrigin: 'chrome-extension://abc',
    connectUpstream: () => new Promise<Transport>(() => {}),
    sendPort: (_frame, port) => {
      sent.push(port);
      ports.push(port);
    },
    ...over,
  };
  const { frame } = startHost(deps);
  const load = () => frame.dispatchEvent(new Event('load'));
  return { frame, sent, load };
}

test('adds one full-tab iframe and locks the page scroll', () => {
  const { frame } = host();
  expect(doc.querySelectorAll('#wlm-app')).toHaveLength(1);
  expect(frame.getAttribute('src')).toBe(APP_URL);
  expect(frame.style.position).toBe('fixed');
  expect(doc.documentElement.style.getPropertyValue('overflow')).toBe('hidden');
  expect(doc.documentElement.style.getPropertyPriority('overflow')).toBe('important');
  expect(doc.body.style.getPropertyValue('overflow')).toBe('hidden');
});

test('a second start reuses the iframe', () => {
  const a = host();
  const b = host();
  expect(doc.querySelectorAll('#wlm-app')).toHaveLength(1);
  expect(b.frame).toBe(a.frame);
});

test('sends the port when the frame loads', () => {
  const { sent, load } = host();
  expect(sent).toHaveLength(0);
  load();
  expect(sent).toHaveLength(1);
  expect(typeof sent[0]?.postMessage).toBe('function');
});

test('reports a failed upstream connection to the app', async () => {
  const { sent, load } = host({
    connectUpstream: () => Promise.reject(new WlmError('ConnectorUnavailable', "Couldn't connect to YouTube's page. Reload this tab.")),
  });
  load();
  const got: HostEvent[] = [];
  messagePortAdapter(sent[0]!).subscribe((m) => {
    if (isHostEvent(m)) got.push(m);
  });
  await tick();
  expect(got).toEqual([{ ns: 'wlm', kind: 'host-error', message: "Couldn't connect to YouTube's page. Reload this tab." }]);
});

test('warns before leaving only while the app says it is busy', async () => {
  const { sent, load } = host();
  load();
  const app = messagePortAdapter(sent[0]!);
  const leave = () => {
    const e = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(e);
    return e.defaultPrevented;
  };
  expect(leave()).toBe(false);
  app.post({ ns: 'wlm', kind: 'busy', value: true });
  await tick();
  expect(leave()).toBe(true);
  app.post({ ns: 'wlm', kind: 'busy', value: false });
  await tick();
  expect(leave()).toBe(false);
});

test('focuses the app once it has loaded', () => {
  const { frame, load } = host();
  const focus = vi.spyOn(frame, 'focus');
  load();
  expect(focus).toHaveBeenCalled();
});
