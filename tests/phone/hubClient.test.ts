// The phone app's connection to the hub (spec §4.3).
import { expect, test } from 'vitest';
import { createHubClient } from '../../src/phone/hubClient';
import { newCommandId } from '../../src/phone/ids';

const BASE = 'http://hub.test';
const snapshot = (version: number, schema = 1) => ({ schema, version, extVersion: '0.8.0', sentAt: 1, wl: { total: 0, entries: [] }, lists: [], listEntries: {}, home: {}, watched: [], notes: {}, pending: [] });

class FakeES {
  static last: FakeES | null = null;
  static count = 0;
  listeners = new Map<string, Array<(e: { data: string }) => void>>();
  onerror: (() => void) | null = null;
  closed = false;
  constructor(readonly url: string) {
    FakeES.last = this;
    FakeES.count++;
  }
  addEventListener(type: string, fn: (e: { data: string }) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), fn]);
  }
  emit(type: string, data: unknown) {
    for (const fn of this.listeners.get(type) ?? []) fn({ data: JSON.stringify(data) });
  }
  close() {
    this.closed = true;
  }
}

function setup(answer: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const timers: Array<() => void> = [];
  FakeES.last = null;
  FakeES.count = 0;
  const client = createHubClient(BASE, {
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), ...(init ? { init } : {}) });
      return answer(String(input), init);
    }) as typeof fetch,
    EventSource: FakeES as unknown as typeof EventSource,
    setTimeout: ((fn: () => void) => (timers.push(fn), 0)) as unknown as typeof setTimeout,
  });
  return { client, calls, timers };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

test('loads the snapshot and follows the manager state', async () => {
  const { client } = setup(() => Response.json(snapshot(4)));
  await flush();
  expect(client.get().connection).toBe('online');
  expect(client.get().snapshot?.version).toBe(4);
  FakeES.last!.emit('manager', { open: true });
  expect(client.get().managerOpen).toBe(true);
});

test('refetches when the hub announces a newer snapshot', async () => {
  let v = 4;
  const { client, calls } = setup(() => Response.json(snapshot(v)));
  await flush();
  v = 5;
  FakeES.last!.emit('snapshot', { version: 5 });
  await flush();
  expect(client.get().snapshot?.version).toBe(5);
  FakeES.last!.emit('snapshot', { version: 5 });
  await flush();
  expect(calls.filter((c) => c.url.endsWith('/api/snapshot'))).toHaveLength(2);
});

test('reconnects and refetches after the hub restarts', async () => {
  const { client, calls, timers } = setup(() => Response.json(snapshot(4)));
  await flush();
  const first = FakeES.last!;
  first.onerror!();
  expect(client.get().connection).toBe('offline');
  expect(first.closed).toBe(true);
  timers.shift()!();
  await flush();
  expect(FakeES.count).toBe(2);
  expect(calls.filter((c) => c.url.endsWith('/api/snapshot'))).toHaveLength(2);
  expect(client.get().connection).toBe('online');
});

test('send posts the command and retries a network error once with the same id', async () => {
  let fail = 1;
  const { client, calls } = setup((url) => {
    if (url.endsWith('/api/commands')) {
      if (fail-- > 0) throw new TypeError('fetch failed');
      return Response.json({ accepted: true }, { status: 202 });
    }
    return Response.json(snapshot(1));
  });
  await flush();
  const r = await client.send('mark-watched', { videoIds: ['va'], on: true });
  expect(r.ok).toBe(true);
  const posts = calls.filter((c) => c.url.endsWith('/api/commands')).map((c) => JSON.parse(String(c.init!.body)) as { id: string; kind: string });
  expect(posts).toHaveLength(2);
  expect(posts[0]!.id).toBe(posts[1]!.id);
  expect(posts[0]!.kind).toBe('mark-watched');
});

test('send reports a closed manager', async () => {
  const { client } = setup((url) => (url.endsWith('/api/commands') ? Response.json({ error: 'manager-closed' }, { status: 409 }) : Response.json(snapshot(1))));
  await flush();
  expect(await client.send('undo', {})).toEqual({ ok: false, error: 'manager-closed' });
});

test('a snapshot of another schema is refused with a message', async () => {
  const { client } = setup(() => Response.json(snapshot(1, 2)));
  await flush();
  expect(client.get().snapshot).toBeNull();
  expect(client.get().schemaError).toBe('The laptop runs a different version (schema 2). Update the extension and the hub.');
});

test('results from the hub reach listeners; play posts the video id', async () => {
  const { client, calls } = setup((url) => (url.endsWith('/api/play') ? Response.json({ ok: true }) : Response.json(snapshot(1))));
  await flush();
  const got: unknown[] = [];
  client.onResult((r) => got.push(r));
  FakeES.last!.emit('result', { commandId: 'c1', state: 'accepted' });
  expect(got).toEqual([{ commandId: 'c1', state: 'accepted' }]);
  expect(await client.play('dQw4w9WgXcQ')).toBe(true);
  expect(JSON.parse(String(calls.find((c) => c.url.endsWith('/api/play'))!.init!.body))).toEqual({ videoId: 'dQw4w9WgXcQ' });
});

test('command ids are 32 hex characters and unique', () => {
  const a = newCommandId();
  expect(a).toMatch(/^[0-9a-f]{32}$/);
  expect(newCommandId()).not.toBe(a);
});
