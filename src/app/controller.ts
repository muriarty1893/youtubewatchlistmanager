// App state and actions. Owns the cached list, the view query, selection and custom order,
// and turns user actions into queue operations. React only renders this state.

import { createBackups, createHistory, backupToJson } from '../history/history';
import { extractVideoIds } from '../links/extract';
import { reconcileOrder, moveIds, restoreAt } from '../order/order';
import { createQueue } from '../queue/queue';
import { KEYS, type KV } from '../store/kv';
import { createSync } from '../sync/sync';
import { EMPTY_QUERY, applyView, type ViewQuery } from '../view/query';
import { emptySelection, prune, selectAll, selectRange, setRange, toggle, type Selection } from '../view/selection';
import type { WatchLaterApi } from '../youtube/api';
import { serializeError, type SerializedWlmError } from '../youtube/errors';
import type { Entry } from '../youtube/types';
import type { Backup, CachedList, HistoryRecord, Operation } from './types';

export const WL_CAP = 5000;

export interface SyncState {
  phase: 'idle' | 'loading' | 'error';
  loaded: number;
  total: number;
  error: SerializedWlmError | null;
}

export interface AppState {
  list: CachedList | null;
  sync: SyncState;
  query: ViewQuery;
  selection: Selection;
  customOrder: string[];
  newIds: ReadonlySet<string>;
  pendingRemoval: ReadonlySet<string>;
  operations: Operation[];
  history: HistoryRecord[];
  backups: Backup[];
  paused: Operation[];
  notice: string | null;
}

export interface AddResult {
  queued: string[];
  alreadyPresent: string[];
  notYouTube: string[];
  overCapacity: boolean;
}

export interface Controller {
  getState(): AppState;
  subscribe(fn: () => void): () => void;
  visible(): Entry[];
  start(): Promise<void>;
  refresh(force?: boolean): Promise<void>;
  refreshIfStale(maxAgeMs?: number): Promise<void>;
  setQuery(patch: Partial<ViewQuery>): void;
  toggle(id: string): void;
  selectRange(toId: string): void;
  dragSelect(base: Selection, fromId: string, toId: string): void;
  selectAllMatching(): void;
  clearSelection(): void;
  remove(entryIds: string[], label?: string, opts?: { backupGroup?: string }): Operation | null;
  addFromText(text: string): AddResult;
  undo(opId?: string): void;
  /** What undo(opId) would act on, without doing it (null: nothing / refused). */
  undoTarget(opId?: string): HistoryRecord | null;
  move(videoIds: string[], to: 'top' | 'bottom' | { before: string }): void;
  retry(opId: string): void;
  discard(opId: string): void;
  continueOp(opId: string): void;
  exportBackup(id: string): string;
  dismissNotice(): void;
  /** Resolves when no queue work or follow-up bookkeeping is pending. */
  idle(): Promise<void>;
}

export interface ControllerDeps {
  api: WatchLaterApi;
  kv: KV;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  newId: () => string;
  writeDelayMs?: number;
  pollIntervalMs?: number;
}

const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`;
const isDone = (state: string) => state === 'confirmed' || state === 'already';

export function createController(d: ControllerDeps): Controller {
  const sync = createSync({ api: d.api, kv: d.kv, now: d.now, sleep: d.sleep });
  const history = createHistory(d.kv);
  const backups = createBackups(d.kv, d.now, d.newId);
  const listeners = new Set<() => void>();
  let work: Promise<void> = Promise.resolve();
  const sessionStart = d.now();
  /** history records with an undo operation in flight */
  const undoing = new Set<string>();
  const backupGroupOf = new Map<string, string>();
  const backedUpGroups = new Set<string>();
  let refreshing: Promise<void> | null = null;

  // Full list loads and queue batches never interleave: both run inside this section.
  let lockTail: Promise<unknown> = Promise.resolve();
  function exclusive<T>(fn: () => Promise<T>): Promise<T> {
    const run = lockTail.then(fn);
    lockTail = run.catch(() => {});
    return run;
  }

  let state: AppState = {
    list: null,
    sync: { phase: 'idle', loaded: 0, total: 0, error: null },
    query: EMPTY_QUERY,
    selection: emptySelection,
    customOrder: [],
    newIds: new Set(),
    pendingRemoval: new Set(),
    operations: [],
    history: [],
    backups: [],
    paused: [],
    notice: null,
  };

  function set(patch: Partial<AppState>): void {
    state = { ...state, ...patch };
    for (const fn of listeners) fn();
  }

  /** Run bookkeeping in order and let idle() wait for it. */
  function later(fn: () => Promise<void>): void {
    work = work.then(fn).catch((e: unknown) => set({ notice: `Something went wrong: ${serializeError(e).message}` }));
  }

  async function saveOrder(order: string[]): Promise<void> {
    await d.kv.set(KEYS.order, order);
  }

  async function saveList(list: CachedList): Promise<void> {
    await d.kv.set(KEYS.cache, list);
  }

  /** Install a new list: reconcile custom order, mark new videos, prune selection. */
  function applyList(list: CachedList, opts: { orderOverride?: string[] } = {}): void {
    const firstTime = state.customOrder.length === 0 && state.list === null;
    const { order, newIds } = reconcileOrder(opts.orderOverride ?? state.customOrder, list.entries);
    const ids = new Set(list.entries.map((e) => e.entryId));
    set({
      list,
      customOrder: order,
      newIds: firstTime ? state.newIds : new Set([...state.newIds, ...newIds]),
      selection: prune(state.selection, ids),
    });
    void saveOrder(order);
  }

  async function loadFull(opts: { quiet?: boolean } = {}): Promise<void> {
    set({ sync: { phase: 'loading', loaded: 0, total: state.list?.totalCount ?? 0, error: null } });
    try {
      const r = await sync.fullRefresh((loaded, total) => set({ sync: { phase: 'loading', loaded, total, error: null } }));
      applyList(r.list);
      if (!opts.quiet && r.removedElsewhere.length > 0) {
        set({ notice: `${plural(r.removedElsewhere.length, 'video')} ${r.removedElsewhere.length === 1 ? 'was' : 'were'} removed elsewhere` });
      }
      set({ sync: { phase: 'idle', loaded: r.list.entries.length, total: r.list.totalCount, error: null } });
    } catch (e) {
      set({ sync: { ...state.sync, phase: 'error', error: serializeError(e) } });
      throw e;
    }
  }

  const queue = createQueue({
    api: d.api,
    kv: d.kv,
    // Called by the queue from inside its exclusive batch: must not take the lock again.
    reconcileList: async () => {
      await loadFull({ quiet: true });
      return state.list!.entries;
    },
    beforeRemove: async (op) => {
      if (state.list === null) return;
      const group = backupGroupOf.get(op.id);
      if (group !== undefined && backedUpGroups.has(group)) return;
      await backups.save(state.list.entries, op.label);
      if (group !== undefined) backedUpGroups.add(group);
      set({ backups: await backups.list() });
    },
    exclusive,
    now: d.now,
    sleep: d.sleep,
    newId: d.newId,
    ...(d.writeDelayMs !== undefined ? { writeDelayMs: d.writeDelayMs } : {}),
    ...(d.pollIntervalMs !== undefined ? { pollIntervalMs: d.pollIntervalMs } : {}),
  });

  function syncFromQueue(): void {
    const operations = structuredClone(queue.operations());
    const pending = new Set<string>();
    for (const op of operations) {
      if (op.kind !== 'remove' || (op.status !== 'queued' && op.status !== 'running')) continue;
      for (const item of op.items) if ((item.state === 'queued' || item.state === 'sending') && item.entryId) pending.add(item.entryId);
    }
    set({ operations, pendingRemoval: pending });
  }
  queue.subscribe(syncFromQueue);
  queue.onFinished((op) => later(() => finished(structuredClone(op))));

  async function finished(op: Operation): Promise<void> {
    if (op.undoOf !== null) undoing.delete(op.undoOf);
    if (op.kind === 'remove') await finishedRemove(op);
    else await finishedAdd(op);
    set({ history: await history.list() });
  }

  async function finishedRemove(op: Operation): Promise<void> {
    const done = op.items.filter((i) => isDone(i.state));
    const total = op.items.length;
    if (state.list !== null) {
      const gone = new Set(done.map((i) => i.entryId));
      const entries = state.list.entries.filter((e) => !gone.has(e.entryId));
      const removedNow = state.list.entries.length - entries.length;
      const list: CachedList = {
        ...state.list,
        entries: entries.map((e, i) => ({ ...e, position: i })),
        totalCount: state.list.totalCount - removedNow,
      };
      if (op.undoOf === null && done.length > 0) {
        await history.record({
          opId: op.id,
          kind: 'remove',
          at: d.now(),
          label: op.label,
          items: done.map((i) => ({ videoId: i.videoId, entryId: i.entryId, title: i.title, customIndex: i.customIndex ?? null })),
          orderBefore: null,
        });
      }
      applyList(list);
      await saveList(list);
    }
    if (op.undoOf !== null && op.status === 'done') await history.markUndone(op.undoOf);
    const failed = total - done.length;
    const verb = op.undoOf !== null ? 'Undo: removed' : 'Removed';
    const discarded = op.items.some((i) => i.error === 'Discarded');
    set({
      notice: discarded
        ? `${verb} ${done.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} — the rest were discarded`
        : failed === 0
          ? `${verb} ${done.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} — confirmed by YouTube`
          : `${verb} ${done.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} — ${failed.toLocaleString('en-US')} failed (Retry)`,
    });
  }

  /** New videos land at the top: one first-page read brings their details in. Runs exclusively. */
  async function mergeAdded(doneIds: Set<string>, orderOverride: string[] | undefined): Promise<void> {
    if (state.list === null) return;
    try {
      const page = await d.api.loadPage({ continuation: null, startPosition: 0, showUnavailableParams: state.list.showUnavailableParams });
      const known = new Set(state.list.entries.map((e) => e.entryId));
      const fresh = page.entries.filter((e) => !known.has(e.entryId));
      const missing = [...doneIds].some(
        (v) => !state.list!.entries.some((e) => e.videoId === v) && !fresh.some((e) => e.videoId === v),
      );
      if (missing) {
        await loadFull({ quiet: true });
        if (orderOverride) applyList(state.list!, { orderOverride });
        return;
      }
      const list: CachedList = {
        ...state.list,
        entries: [...fresh, ...state.list.entries].map((e, i) => ({ ...e, position: i })),
        totalCount: page.totalCount ?? state.list.totalCount + fresh.length,
        syncedAt: d.now(),
      };
      applyList(list, orderOverride ? { orderOverride } : {});
      await saveList(list);
    } catch {
      await loadFull({ quiet: true }).catch(() => {});
    }
  }

  async function finishedAdd(op: Operation): Promise<void> {
    const done = op.items.filter((i) => isDone(i.state));
    const total = op.items.length;
    const doneIds = new Set(done.map((i) => i.videoId));

    let orderOverride: string[] | undefined;
    if (op.undoOf !== null) {
      const original = (await history.list()).find((r) => r.opId === op.undoOf);
      if (original) {
        orderOverride = restoreAt(
          state.customOrder,
          original.items
            .filter((i) => i.customIndex !== null && doneIds.has(i.videoId))
            .map((i) => ({ videoId: i.videoId, index: i.customIndex! })),
        );
      }
      if (op.status === 'done') await history.markUndone(op.undoOf);
    }

    // New videos land at the top: one first-page read brings their details in.
    if (state.list !== null && done.length > 0) await exclusive(() => mergeAdded(doneIds, orderOverride));

    if (op.undoOf === null && done.length > 0) {
      await history.record({
        opId: op.id,
        kind: 'add',
        at: d.now(),
        label: op.label,
        items: done.map((i) => ({ videoId: i.videoId, entryId: i.entryId, title: i.title, customIndex: null })),
        orderBefore: null,
      });
    }
    const failed = total - done.length;
    const verb = op.undoOf !== null ? 'Undo: restored' : 'Added';
    set({
      notice:
        failed === 0
          ? `${verb} ${done.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} — confirmed by YouTube`
          : `${verb} ${done.length.toLocaleString('en-US')} of ${total.toLocaleString('en-US')} — ${failed.toLocaleString('en-US')} failed (Retry)`,
    });
  }

  let memo: { list: CachedList | null; query: ViewQuery; order: string[]; out: Entry[] } | null = null;
  function visible(): Entry[] {
    const { list, query, customOrder } = state;
    if (memo && memo.list === list && memo.query === query && memo.order === customOrder) return memo.out;
    const out = list === null ? [] : applyView(list.entries, query, customOrder);
    memo = { list, query, order: customOrder, out };
    return out;
  }

  /** One refresh at a time; it waits for queued work and runs exclusively with queue batches. */
  function refresh(force = false): Promise<void> {
    refreshing ??= (async () => {
      try {
        await queue.idle();
        await work;
        await exclusive(async () => {
          if (!force && state.list !== null) {
            if ((await sync.quickCheck(state.list)) === 'unchanged') {
              const list = { ...state.list, syncedAt: d.now() };
              set({ list, sync: { phase: 'idle', loaded: list.entries.length, total: list.totalCount, error: null } });
              await saveList(list);
              return;
            }
          }
          await loadFull();
        });
      } catch (e) {
        set({ sync: { ...state.sync, phase: 'error', error: serializeError(e) } });
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  const busy = () => queue.operations().some((o) => o.status === 'queued' || o.status === 'running');

  function undoTarget(opId?: string): HistoryRecord | null {
    if (opId !== undefined) return state.history.find((r) => r.opId === opId && !r.undone) ?? null;
    if (busy()) return null;
    return state.history.find((r) => !r.undone && r.at >= sessionStart && !undoing.has(r.opId)) ?? null;
  }

  return {
    getState: () => state,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    visible,

    async start() {
      const [cached, order, hist, backs] = await Promise.all([
        sync.loadCached(),
        d.kv.get<string[]>(KEYS.order),
        history.list(),
        backups.list(),
      ]);
      set({ customOrder: order ?? [], history: hist, backups: backs });
      if (cached !== null) applyList(cached);
      try {
        const paused = await queue.resume();
        set({ paused });
      } catch (e) {
        set({ notice: `Couldn't check unfinished operations: ${serializeError(e).message}` });
      }
      syncFromQueue();
      await refresh(false);
    },

    refresh,

    async refreshIfStale(maxAgeMs = 300_000) {
      if (state.list === null || d.now() - state.list.syncedAt > maxAgeMs) await refresh(false);
    },

    setQuery(patch) {
      set({ query: { ...state.query, ...patch } });
    },
    toggle(id) {
      set({ selection: toggle(state.selection, id) });
    },
    selectRange(toId) {
      set({ selection: selectRange(state.selection, visible().map((e) => e.entryId), toId) });
    },
    dragSelect(base, fromId, toId) {
      set({ selection: setRange(base, visible().map((e) => e.entryId), fromId, toId) });
    },
    selectAllMatching() {
      set({ selection: selectAll(state.selection, visible().map((e) => e.entryId)) });
    },
    clearSelection() {
      set({ selection: emptySelection });
    },

    remove(entryIds, label, opts) {
      if (state.list === null) return null;
      const byId = new Map(state.list.entries.map((e) => [e.entryId, e]));
      const items = [...new Set(entryIds)]
        .filter((id) => byId.has(id) && !state.pendingRemoval.has(id))
        .map((id) => {
          const videoId = byId.get(id)!.videoId;
          const idx = state.customOrder.indexOf(videoId);
          return { entryId: id, videoId, title: byId.get(id)!.title, customIndex: idx === -1 ? null : idx };
        });
      if (items.length === 0) return null;
      const taken = new Set(items.map((i) => i.entryId));
      set({ selection: { ids: new Set([...state.selection.ids].filter((id) => !taken.has(id))), anchor: state.selection.anchor } });
      const op = queue.enqueueRemove(items, label ?? `Remove ${plural(items.length, 'video')}`);
      if (opts?.backupGroup !== undefined) backupGroupOf.set(op.id, opts.backupGroup);
      return op;
    },

    addFromText(text) {
      const { ids, notYouTube } = extractVideoIds(text);
      const present = new Set(state.list?.entries.map((e) => e.videoId) ?? []);
      for (const op of state.operations) {
        if (op.kind === 'add' && (op.status === 'queued' || op.status === 'running')) for (const i of op.items) present.add(i.videoId);
      }
      const queued = ids.filter((id) => !present.has(id));
      const alreadyPresent = ids.filter((id) => present.has(id));
      const overCapacity = state.list !== null && state.list.totalCount + queued.length > WL_CAP;
      if (overCapacity) return { queued: [], alreadyPresent, notYouTube, overCapacity };
      if (queued.length > 0) {
        queue.enqueueAdd(queued.map((videoId) => ({ videoId, title: videoId })), `Add ${plural(queued.length, 'video')}`);
      }
      return { queued, alreadyPresent, notYouTube, overCapacity };
    },

    undoTarget,

    undo(opId) {
      if (opId === undefined && busy()) {
        set({ notice: 'Wait for the current change to finish before undoing.' });
        return;
      }
      const rec = undoTarget(opId);
      if (!rec) {
        if (opId === undefined) set({ notice: 'Nothing to undo from this session.' });
        return;
      }
      if (undoing.has(rec.opId)) {
        set({ notice: 'Already undoing that.' });
        return;
      }
      const nothing = () =>
        later(async () => {
          await history.markUndone(rec.opId);
          set({ history: await history.list(), notice: 'Nothing to undo — already back' });
        });
      if (rec.kind === 'reorder') {
        const order = rec.orderBefore ?? state.customOrder;
        set({ customOrder: order });
        later(async () => {
          await saveOrder(order);
          await history.markUndone(rec.opId);
          set({ history: await history.list() });
        });
        return;
      }
      const list = state.list?.entries ?? [];
      if (rec.kind === 'remove') {
        const present = new Set(list.map((e) => e.videoId));
        const toAdd = rec.items.filter((i) => !present.has(i.videoId));
        if (toAdd.length === 0) return nothing();
        undoing.add(rec.opId);
        queue.enqueueAdd(toAdd.map((i) => ({ videoId: i.videoId, title: i.title })), `Undo: re-add ${plural(toAdd.length, 'video')}`, rec.opId);
        return;
      }
      const videos = new Set(rec.items.map((i) => i.videoId));
      const toRemove = list.filter((e) => videos.has(e.videoId) && !state.pendingRemoval.has(e.entryId));
      if (toRemove.length === 0) return nothing();
      undoing.add(rec.opId);
      queue.enqueueRemove(
        toRemove.map((e) => ({ entryId: e.entryId, videoId: e.videoId, title: e.title })),
        `Undo: remove ${plural(toRemove.length, 'video')}`,
        rec.opId,
      );
    },

    move(videoIds, to) {
      const before = state.customOrder;
      const order = moveIds(before, videoIds, to);
      set({ customOrder: order });
      later(async () => {
        await saveOrder(order);
        await history.record({ opId: d.newId(), kind: 'reorder', at: d.now(), label: `Reorder ${plural(videoIds.length, 'video')}`, items: [], orderBefore: before });
        set({ history: await history.list() });
      });
    },

    retry: (opId) => queue.retry(opId),
    discard(opId) {
      queue.discard(opId);
      set({ paused: state.paused.filter((o) => o.id !== opId) });
    },
    continueOp(opId) {
      queue.continueOp(opId);
      set({ paused: state.paused.filter((o) => o.id !== opId) });
    },

    exportBackup(id) {
      const b = state.backups.find((x) => x.id === id);
      if (!b) throw new Error(`No backup ${id}`);
      return backupToJson(b);
    },

    dismissNotice() {
      set({ notice: null });
    },

    async idle() {
      for (;;) {
        await queue.idle();
        const w = work;
        await w;
        if (w === work) return;
      }
    },
  };
}
