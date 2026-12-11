// The phone link (spec §4.2): runs beside the controller in the manager's app iframe. It sends the
// hub a snapshot after changes, and applies the commands the phone sent through the hub.
// When the hub isn't running it retries quietly; the desktop UI never notices.

import type { Controller } from '../app/controller';
import { applyCommand } from './commands';
import { isCommand, type CommandResult } from './protocol';
import { snapshotOf } from './snapshot';

export interface PhoneLinkDeps {
  controller: Controller;
  base: string;
  extVersion: string;
  fetch: typeof fetch;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  /** survives a reload of the manager tab (browser.storage.session) */
  session: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> };
  debounceMs?: number;
}

export const SESSION_KEY = 'phoneLinkApplied';
const KEEP = 500;
const WAIT_SEC = 25;
const BACKOFF_FIRST = 2000;
const BACKOFF_MAX = 60000;

export function startPhoneLink(deps: PhoneLinkDeps): { stop(): void } {
  const { controller: c, base } = deps;
  const abort = new AbortController();
  let running = true;
  let version = deps.now();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let unsent = false;
  /** what was last sent, without its version and time: an equal snapshot is not sent again */
  let lastSent = '';
  /** results of the commands applied lately, by id, oldest first */
  let applied = new Map<string, CommandResult>();

  const post = (path: string, method: string, body: unknown) =>
    deps.fetch(base + path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: abort.signal }).then((r) => {
      if (!r.ok) throw new Error(`hub answered ${r.status}`);
    });

  async function sendSnapshot(): Promise<void> {
    const state = c.getState();
    // Watch Later not loaded yet (the manager is starting): an empty snapshot would wipe the phone's
    if (state.list === null) return;
    const snap = snapshotOf(state, { version: 0, extVersion: deps.extVersion, now: 0 });
    const key = JSON.stringify(snap);
    if (key === lastSent && !unsent) return;
    try {
      await post('/api/ext/snapshot', 'PUT', { ...snap, version: version++, sentAt: deps.now() });
      lastSent = key;
      unsent = false;
    } catch {
      unsent = true; // sent again once the hub answers a poll
    }
  }

  const schedule = () => {
    if (!running) return;
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void sendSnapshot();
    }, deps.debounceMs ?? 500);
  };

  async function remember(r: CommandResult): Promise<void> {
    applied.set(r.commandId, r);
    while (applied.size > KEEP) applied.delete(applied.keys().next().value!);
    await deps.session.set(SESSION_KEY, [...applied.values()]);
  }

  async function handle(x: unknown): Promise<void> {
    const id = typeof (x as { id?: unknown })?.id === 'string' ? (x as { id: string }).id : '';
    if (!isCommand(x)) return post('/api/ext/results', 'POST', { commandId: id, state: 'rejected', message: 'Bad command' } satisfies CommandResult);
    const before = applied.get(x.id);
    // already applied (delivered again after a reload): answer again, never apply twice
    const result = before ?? (await applyCommand(c, x));
    if (before === undefined) await remember(result);
    await post('/api/ext/results', 'POST', result);
  }

  async function loop(): Promise<void> {
    const saved = await deps.session.get(SESSION_KEY);
    if (Array.isArray(saved)) applied = new Map((saved as CommandResult[]).map((r) => [r.commandId, r]));
    let backoff = BACKOFF_FIRST;
    while (running) {
      try {
        const r = await deps.fetch(`${base}/api/ext/commands?wait=${WAIT_SEC}`, { signal: abort.signal });
        if (!r.ok) throw new Error(`hub answered ${r.status}`);
        const commands = (await r.json()) as unknown[];
        backoff = BACKOFF_FIRST;
        if (unsent) void sendSnapshot();
        for (const x of commands) {
          if (!running) return;
          await handle(x);
        }
      } catch {
        if (!running) return;
        await deps.sleep(backoff);
        backoff = Math.min(backoff * 2, BACKOFF_MAX);
      }
    }
  }

  const unsubscribe = c.subscribe(schedule);
  void sendSnapshot();
  void loop();

  return {
    stop() {
      running = false;
      unsubscribe();
      if (timer !== null) clearTimeout(timer);
      abort.abort();
    },
  };
}
