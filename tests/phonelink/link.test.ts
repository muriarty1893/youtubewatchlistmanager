// The phone link: snapshots out, commands in (spec §4.2).
import { afterEach, expect, test } from 'vitest';
import type { Controller } from '../../src/app/controller';
import { startPhoneLink } from '../../src/phonelink/link';
import type { CommandResult } from '../../src/phonelink/protocol';
import { setupLists } from '../helpers/listController';

const BASE = 'http://hub.test';
const X = 'f'.repeat(32);

function fakeHub() {
  const h = {
    snapshots: [] as Array<{ version: number; watched: string[]; wl: { entries: unknown[] } }>,
    queue: [] as unknown[],
    results: [] as CommandResult[],
    downPolls: 0,
    failResultPosts: 0,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const u = new URL(String(input));
      if (u.pathname === '/api/ext/snapshot') {
        h.snapshots.push(JSON.parse(String(init!.body)));
        return new Response(null, { status: 204 });
      }
      if (u.pathname === '/api/ext/commands') {
        if (h.downPolls > 0) {
          h.downPolls--;
          throw new TypeError('fetch failed');
        }
        const out = h.queue.splice(0);
        if (out.length === 0) await new Promise((r) => setTimeout(r, 3));
        return Response.json(out);
      }
      if (u.pathname === '/api/ext/results') {
        if (h.failResultPosts > 0) {
          h.failResultPosts--;
          throw new TypeError('fetch failed');
        }
        h.results.push(JSON.parse(String(init!.body)));
        return new Response(null, { status: 204 });
      }
      return new Response(null, { status: 404 });
    }) as typeof fetch,
  };
  return h;
}

function memSession() {
  const m = new Map<string, unknown>();
  return { get: async (k: string) => m.get(k), set: async (k: string, v: unknown) => void m.set(k, v) };
}

const waitFor = async (cond: () => boolean, ms = 1500) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 2));
  }
};

const stops: Array<() => void> = [];
afterEach(() => stops.splice(0).forEach((s) => s()));

async function setup(over: { controller?: Controller; session?: ReturnType<typeof memSession>; hub?: ReturnType<typeof fakeHub> } = {}) {
  const t = setupLists({ wl: ['va', 'vb'] });
  await t.c.start();
  await t.c.idle();
  const hub = over.hub ?? fakeHub();
  const sleeps: number[] = [];
  const session = over.session ?? memSession();
  const link = startPhoneLink({
    controller: over.controller ?? t.c,
    base: BASE,
    extVersion: '0.8.0',
    fetch: hub.fetch,
    now: () => 1000,
    sleep: async (ms) => void sleeps.push(ms),
    session,
    debounceMs: 5,
  });
  stops.push(() => link.stop());
  return { ...t, hub, sleeps, session, link };
}

test('sends one snapshot at start, and one per burst of changes', async () => {
  const { c, hub } = await setup();
  await waitFor(() => hub.snapshots.length === 1);
  expect(hub.snapshots[0]!.version).toBe(1000);
  c.markWatched(['va']);
  c.markWatched(['vb']);
  c.markWatched(['va'], false);
  await waitFor(() => hub.snapshots.length === 2);
  await new Promise((r) => setTimeout(r, 30));
  expect(hub.snapshots).toHaveLength(2);
  expect(hub.snapshots[1]!.version).toBe(1001);
  expect(hub.snapshots[1]!.watched).toEqual(['vb']);
});

test('a delivered command is applied and its result posted', async () => {
  const { c, hub } = await setup();
  hub.queue.push({ id: X, kind: 'mark-watched', args: { videoIds: ['va'], on: true } });
  await waitFor(() => hub.results.length === 1);
  expect(hub.results[0]).toEqual({ commandId: X, state: 'accepted' });
  expect(c.getState().watched.has('va')).toBe(true);
});

test('a command redelivered after a reload is applied once', async () => {
  const session = memSession();
  const hub = fakeHub();
  const first = await setup({ session, hub });
  let calls = 0;
  const counting = (c: Controller): Controller => ({ ...c, markWatched: (ids, on) => (calls++, c.markWatched(ids, on)) });
  first.link.stop();
  // the first link applies X but can't post its result, then the tab reloads
  const a = await setup({ session, hub, controller: counting(first.c) });
  hub.failResultPosts = 1;
  hub.queue.push({ id: X, kind: 'mark-watched', args: { videoIds: ['va'], on: true } });
  await waitFor(() => calls === 1 && hub.failResultPosts === 0);
  a.link.stop();
  const b = await setup({ session, hub, controller: counting(first.c) });
  hub.queue.push({ id: X, kind: 'mark-watched', args: { videoIds: ['va'], on: true } });
  await waitFor(() => hub.results.length === 1);
  expect(calls).toBe(1);
  expect(hub.results[0]).toEqual({ commandId: X, state: 'accepted' });
  b.link.stop();
});

test('backs off 2 s, doubling, while the hub is down, and resets after a success', async () => {
  const hub = fakeHub();
  hub.downPolls = 3;
  const { sleeps } = await setup({ hub });
  await waitFor(() => sleeps.length === 3);
  expect(sleeps).toEqual([2000, 4000, 8000]);
  await new Promise((r) => setTimeout(r, 15)); // a successful poll
  hub.downPolls = 1;
  await waitFor(() => sleeps.length === 4);
  expect(sleeps[3]).toBe(2000);
});

test('an invalid command is rejected without reaching the controller', async () => {
  const { c, hub } = await setup();
  hub.queue.push({ id: X, kind: 'format-disk', args: {} });
  await waitFor(() => hub.results.length === 1);
  expect(hub.results[0]).toEqual({ commandId: X, state: 'rejected', message: 'Bad command' });
  expect(c.getState().operations).toHaveLength(0);
});

test('nothing is sent before Watch Later has loaded, so the phone never gets an empty list', async () => {
  const t = setupLists({ wl: ['va', 'vb'] });
  const hub = fakeHub();
  const link = startPhoneLink({ controller: t.c, base: BASE, extVersion: '0.8.0', fetch: hub.fetch, now: () => 1000, sleep: async () => {}, session: memSession(), debounceMs: 5 });
  stops.push(() => link.stop());
  await new Promise((r) => setTimeout(r, 40));
  expect(hub.snapshots).toHaveLength(0);
  await t.c.start();
  await t.c.idle();
  await waitFor(() => hub.snapshots.length >= 1);
  expect(hub.snapshots.every((s) => s.wl.entries.length === 2)).toBe(true);
});

test('a desktop-only change (typing a search) sends nothing', async () => {
  const { c, hub } = await setup();
  await waitFor(() => hub.snapshots.length === 1);
  c.setQuery({ search: 'v' });
  c.setQuery({ search: 'va' });
  await new Promise((r) => setTimeout(r, 40));
  expect(hub.snapshots).toHaveLength(1);
});
