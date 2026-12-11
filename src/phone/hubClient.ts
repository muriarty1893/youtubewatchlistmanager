// The phone app's connection to the hub: the snapshot, live events, commands and Play (spec §4.3).

import { SNAPSHOT_SCHEMA, type Command, type CommandResult, type Snapshot } from '../phonelink/protocol';
import { newCommandId } from './ids';

export type Connection = 'connecting' | 'online' | 'offline';

export interface HubState {
  connection: Connection;
  snapshot: Snapshot | null;
  managerOpen: boolean;
  schemaError: string | null;
}

export type SendResult = { ok: true; id: string } | { ok: false; error: 'manager-closed' | 'offline' | 'bad' };

export interface HubClient {
  subscribe(fn: () => void): () => void;
  get(): HubState;
  send<K extends Command['kind']>(kind: K, args: Extract<Command, { kind: K }>['args']): Promise<SendResult>;
  onResult(fn: (r: CommandResult) => void): () => void;
  play(videoId: string): Promise<boolean>;
  /** turns the PhoneBox page: the app sits inside PhoneBox and catches the panel's own swipes */
  step(dir: 'next' | 'prev'): void;
  close(): void;
}

export interface HubClientDeps {
  fetch?: typeof fetch;
  EventSource?: typeof EventSource;
  setTimeout?: typeof setTimeout;
}

const RECONNECT_MS = 3000;

export function createHubClient(base: string, deps: HubClientDeps = {}): HubClient {
  const doFetch = deps.fetch ?? globalThis.fetch.bind(globalThis);
  const ES = deps.EventSource ?? globalThis.EventSource;
  const later = deps.setTimeout ?? globalThis.setTimeout.bind(globalThis);
  const subs = new Set<() => void>();
  const resultSubs = new Set<(r: CommandResult) => void>();
  let state: HubState = { connection: 'connecting', snapshot: null, managerOpen: false, schemaError: null };
  let es: EventSource | null = null;
  let closed = false;
  let failing = false;

  const set = (patch: Partial<HubState>) => {
    state = { ...state, ...patch };
    subs.forEach((f) => f());
  };

  async function load(): Promise<void> {
    const r = await doFetch(base + '/api/snapshot', { cache: 'no-store' });
    if (r.status === 204) return; // no snapshot yet
    if (!r.ok) throw new Error(`hub answered ${r.status}`);
    const s = (await r.json()) as Snapshot;
    if (s.schema !== SNAPSHOT_SCHEMA) {
      set({ snapshot: null, schemaError: `The laptop runs a different version (schema ${String(s.schema)}). Update the extension and the hub.` });
      return;
    }
    set({ snapshot: s, schemaError: null });
  }

  function fail(): void {
    if (failing || closed) return;
    failing = true;
    es?.close();
    set({ connection: 'offline' });
    later(() => {
      failing = false;
      connect();
    }, RECONNECT_MS);
  }

  function connect(): void {
    if (closed) return;
    const source = new ES(base + '/api/events');
    es = source;
    source.addEventListener('manager', (e) => set({ managerOpen: (JSON.parse((e as MessageEvent).data) as { open: boolean }).open }));
    source.addEventListener('snapshot', (e) => {
      const { version } = JSON.parse((e as MessageEvent).data) as { version: number };
      if (state.snapshot?.version !== version) void load().catch(fail);
    });
    source.addEventListener('result', (e) => {
      const r = JSON.parse((e as MessageEvent).data) as CommandResult;
      resultSubs.forEach((f) => f(r));
    });
    source.onerror = fail;
    load().then(() => set({ connection: 'online' }), fail);
  }

  connect();

  return {
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    get: () => state,
    async send(kind, args) {
      const body = JSON.stringify({ id: newCommandId(), kind, args });
      const id = (JSON.parse(body) as { id: string }).id;
      for (let attempt = 0; attempt < 2; attempt++) {
        let r: Response;
        try {
          r = await doFetch(base + '/api/commands', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body });
        } catch {
          continue; // the same id again: the hub answers a repeat as a duplicate, never twice
        }
        if (r.status === 409) return { ok: false, error: 'manager-closed' };
        if (!r.ok) return { ok: false, error: 'bad' };
        return { ok: true, id };
      }
      return { ok: false, error: 'offline' };
    },
    onResult(fn) {
      resultSubs.add(fn);
      return () => resultSubs.delete(fn);
    },
    step(dir) {
      void doFetch(base + '/api/panel/step', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dir }) }).catch(() => {});
    },
    async play(videoId) {
      try {
        const r = await doFetch(base + '/api/play', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ videoId }) });
        return r.ok;
      } catch {
        return false;
      }
    },
    close() {
      closed = true;
      es?.close();
    },
  };
}
