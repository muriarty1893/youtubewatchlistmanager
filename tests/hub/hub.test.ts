// The hub between the phone and the extension (spec §4.1), over real HTTP.
import { mkdtemp, writeFile } from 'node:fs/promises';
import { get } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, test } from 'vitest';
import { createHub, type Hub, type HubOptions } from '../../src/hub/server';

const ID = (n: number) => n.toString(16).padStart(32, '0');
const snap = (version: number, extra: object = {}) => ({ schema: 1, version, extVersion: '0.8.0', sentAt: 1, wl: { total: 0, entries: [] }, lists: [], listEntries: {}, home: {}, watched: [], notes: {}, pending: [], ...extra });
const cmd = (n: number) => ({ id: ID(n), kind: 'mark-watched', args: { videoIds: ['va'], on: true } });

const hubs: Hub[] = [];
afterEach(async () => {
  for (const h of hubs.splice(0)) await h.close();
});

async function start(over: Partial<HubOptions> = {}) {
  const dataDir = over.dataDir ?? (await mkdtemp(join(tmpdir(), 'wlm-hub-')));
  const opened: string[] = [];
  const clock = { t: 1_000_000 };
  const hub = await createHub({ port: 0, staticDir: null, dataDir, openUrl: (u) => void opened.push(u), now: () => clock.t, pollMs: 200, tickMs: 20, ...over });
  hubs.push(hub);
  const call = (path: string, init?: RequestInit) => fetch(hub.url + path, init);
  const json = (method: string, path: string, body: unknown) => call(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { hub, dataDir, opened, clock, call, json };
}

/** collects SSE events as {event, data} */
async function listen(url: string) {
  const events: Array<{ event: string; data: unknown }> = [];
  const ctrl = new AbortController();
  const r = await fetch(url + '/api/events', { signal: ctrl.signal });
  const reader = r.body!.getReader();
  let buf = '';
  void (async () => {
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return;
        buf += new TextDecoder().decode(value);
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const ev = /^event: (.*)$/m.exec(block)?.[1];
          const data = /^data: (.*)$/m.exec(block)?.[1];
          if (ev && data) events.push({ event: ev, data: JSON.parse(data) });
        }
      }
    } catch {
      /* closed */
    }
  })();
  return { events, close: () => ctrl.abort() };
}

const waitFor = async (cond: () => boolean, ms = 2000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out');
    await new Promise((r) => setTimeout(r, 5));
  }
};

test('stores the snapshot, answers 304 for the same version, and keeps it across a restart', async () => {
  const a = await start();
  expect((await a.call('/api/snapshot')).status).toBe(204);
  expect((await a.json('PUT', '/api/ext/snapshot', snap(3))).status).toBe(204);
  const r = await a.call('/api/snapshot');
  expect(r.status).toBe(200);
  expect(r.headers.get('etag')).toBe('"3"');
  expect(((await r.json()) as { version: number }).version).toBe(3);
  expect((await a.call('/api/snapshot', { headers: { 'If-None-Match': '"3"' } })).status).toBe(304);
  await a.hub.close();
  hubs.splice(hubs.indexOf(a.hub), 1);
  const b = await start({ dataDir: a.dataDir });
  expect(((await (await b.call('/api/snapshot')).json()) as { version: number }).version).toBe(3);
});

test('refuses a snapshot of another schema', async () => {
  const a = await start();
  expect((await a.json('PUT', '/api/ext/snapshot', snap(1, { schema: 2 }))).status).toBe(400);
});

test('commands need the manager: 409 while nobody polls', async () => {
  const a = await start();
  const r = await a.json('POST', '/api/commands', cmd(1));
  expect(r.status).toBe(409);
  expect(await r.json()).toEqual({ error: 'manager-closed' });
});

test('a bad command is a 400', async () => {
  const a = await start();
  expect((await a.json('POST', '/api/commands', { id: 'x', kind: 'remove', args: {} })).status).toBe(400);
});

test('long-poll delivers commands, duplicates are answered, results reach the phone', async () => {
  const a = await start();
  const sse = await listen(a.hub.url);
  const poll = a.call('/api/ext/commands?wait=25');
  await waitFor(() => sse.events.some((e) => e.event === 'manager' && (e.data as { open: boolean }).open));
  const sent = await a.json('POST', '/api/commands', cmd(1));
  expect(sent.status).toBe(202);
  expect(await (await poll).json()).toEqual([cmd(1)]);
  const again = await a.json('POST', '/api/commands', cmd(1));
  expect(again.status).toBe(200);
  expect(await again.json()).toEqual({ duplicate: true });
  await a.json('POST', '/api/ext/results', { commandId: ID(1), state: 'accepted', opId: 'op9' });
  await waitFor(() => sse.events.some((e) => e.event === 'result'));
  expect(sse.events.find((e) => e.event === 'result')!.data).toEqual({ commandId: ID(1), state: 'accepted', opId: 'op9' });
  sse.close();
});

test('a delivered command with no result is delivered again after 60 s', async () => {
  const a = await start();
  const first = a.call('/api/ext/commands?wait=25');
  await new Promise((r) => setTimeout(r, 30));
  await a.json('POST', '/api/commands', cmd(2));
  expect(await (await first).json()).toEqual([cmd(2)]);
  expect(await (await a.call('/api/ext/commands?wait=0')).json()).toEqual([]);
  a.clock.t += 60_001;
  expect(await (await a.call('/api/ext/commands?wait=0')).json()).toEqual([cmd(2)]);
});

test('the manager counts as closed 35 s after the last poll', async () => {
  const a = await start();
  const sse = await listen(a.hub.url);
  expect(await (await a.call('/api/ext/commands?wait=0')).json()).toEqual([]);
  await waitFor(() => sse.events.some((e) => e.event === 'manager' && (e.data as { open: boolean }).open));
  a.clock.t += 35_001;
  await waitFor(() => sse.events.at(-1)?.event === 'manager' && !(sse.events.at(-1)!.data as { open: boolean }).open);
  sse.close();
});

test('play opens the video on the laptop, only for a real video id, even with the manager closed', async () => {
  const a = await start();
  expect((await a.json('POST', '/api/play', { videoId: 'dQw4w9WgXcQ' })).status).toBe(200);
  expect(a.opened).toEqual(['https://www.youtube.com/watch?v=dQw4w9WgXcQ']);
  expect((await a.json('POST', '/api/play', { videoId: 'x; rm -rf' })).status).toBe(400);
  expect(a.opened).toHaveLength(1);
});

test('serves the phone app and nothing outside its folder', async () => {
  const staticDir = await mkdtemp(join(tmpdir(), 'wlm-static-'));
  await writeFile(join(staticDir, 'index.html'), '<!doctype html><title>phone</title>');
  const a = await start({ staticDir });
  const r = await a.call('/');
  expect(r.status).toBe(200);
  expect(r.headers.get('content-type')).toContain('text/html');
  expect(await r.text()).toContain('<title>phone</title>');
  const port = new URL(a.hub.url).port;
  const status = await new Promise<number>((res) => get({ host: '127.0.0.1', port, path: '/../package.json' }, (m) => (m.resume(), res(m.statusCode!))));
  expect(status).toBe(404);
});

// Requests a web page in the user's browser could make must not reach the hub (final review).
import { request as httpRequest } from 'node:http';
const rawGet = (url: string, host: string) =>
  new Promise<number>((ok, fail) => {
    const u = new URL(url);
    httpRequest({ host: u.hostname, port: u.port, path: '/api/snapshot', headers: { Host: host } }, (r) => (r.resume(), ok(r.statusCode!))).on('error', fail).end();
  });

test('a POST that is not JSON is refused, so a web form cannot send one', async () => {
  const a = await start();
  const r = await a.call('/api/play', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ videoId: 'dQw4w9WgXcQ' }) });
  expect(r.status).toBe(415);
  expect(a.opened).toEqual([]);
});

test('a request from a web page is refused; the phone app and the extension are let in', async () => {
  const a = await start();
  const from = (origin: string) => a.call('/api/play', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify({ videoId: 'dQw4w9WgXcQ' }) });
  expect((await from('https://evil.example')).status).toBe(403);
  expect(a.opened).toEqual([]);
  expect((await from(a.hub.url)).status).toBe(200);
  expect((await from('chrome-extension://emmhoghkakgafibamdekbekoiggaogcc')).status).toBe(200);
});

test('a request for another host name is refused (DNS rebinding)', async () => {
  const a = await start();
  await a.json('PUT', '/api/ext/snapshot', snap(1));
  const port = new URL(a.hub.url).port;
  expect(await rawGet(a.hub.url, `attacker.example:${port}`)).toBe(403);
  expect(await rawGet(a.hub.url, `localhost:${port}`)).toBe(200);
  expect(await rawGet(a.hub.url, `127.0.0.1:${port}`)).toBe(200);
});

test('a command nobody picks up for 30 s is dropped, and the phone is told', async () => {
  const a = await start();
  const sse = await listen(a.hub.url);
  expect(await (await a.call('/api/ext/commands?wait=0')).json()).toEqual([]);
  expect((await a.json('POST', '/api/commands', cmd(3))).status).toBe(202);
  a.clock.t += 30_001;
  await waitFor(() => sse.events.some((e) => e.event === 'result'));
  expect(sse.events.find((e) => e.event === 'result')!.data).toEqual({ commandId: ID(3), state: 'rejected', message: 'The manager closed before it ran' });
  expect(await (await a.call('/api/ext/commands?wait=0')).json()).toEqual([]);
  sse.close();
});

test('a sideways swipe on the phone turns the PhoneBox page, next or back', async () => {
  const steps: string[] = [];
  const a = await start({ panelStep: (dir) => void steps.push(dir) });
  expect((await a.json('POST', '/api/panel/step', { dir: 'next' })).status).toBe(204);
  expect((await a.json('POST', '/api/panel/step', { dir: 'prev' })).status).toBe(204);
  expect((await a.json('POST', '/api/panel/step', { dir: 'sideways' })).status).toBe(400);
  expect(steps).toEqual(['next', 'prev']);
});
