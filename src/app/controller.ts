// App state and actions. Owns the cached list, the view query, selection and custom order,
// and turns user actions into queue operations. React only renders this state.

import { createBackups, createHistory, backupToJson } from '../history/history';
import { discoverLists, type Seen } from '../lists/discovery';
import { extractVideoIds } from '../links/extract';
import { reconcileOrder, moveIds, restoreAt } from '../order/order';
import { createQueue } from '../queue/queue';
import { KEYS, listKey, type KV } from '../store/kv';
import { createSync, type Sync } from '../sync/sync';
import { EMPTY_QUERY, applyView, type ViewQuery } from '../view/query';
import { emptySelection, prune, selectAll, selectRange, setRange, toggle, type Selection } from '../view/selection';
import type { WatchLaterApi } from '../youtube/api';
import { serializeError, type SerializedWlmError } from '../youtube/errors';
import { isNotFound, type PlaylistsApi } from '../youtube/playlists';
import type { Entry } from '../youtube/types';
import type { Backup, CachedList, HistoryRecord, KnownList, ListDraft, Operation, Row, SidebarList, Source } from './types';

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
  /** the change the notice reports on (its undo history record), when it is a change's result */
  noticeOpId: string | null;
  /** YouTube's last answer said the user is logged out; cleared by the next successful read */
  loggedOut: boolean;
  /** lists are on: the controller has the user's playlists */
  listsEnabled: boolean;
  /** the user's lists (playlists made here), in the order they were made */
  lists: SidebarList[];
  /** lists named here, created on YouTube with their first videos */
  drafts: ListDraft[];
  /** each loaded list's copy of its videos */
  listData: Record<string, CachedList>;
  /** what the main view shows */
  source: Source;
  /** a list loading for the first time */
  listLoading: string | null;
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
  /** The view's videos: Watch Later, the open list's, or none for a draft. */
  visible(): Row[];
  /** Shows Watch Later, a list (loaded the first time, quick-checked after) or a draft. */
  openSource(source: Source): Promise<void>;
  /** Finds the lists again, reading every playlist (the sidebar's "Refresh lists"). */
  refreshLists(): Promise<void>;
  createDraft(name: string): { id: string } | { error: string };
  /** An error text, or null when renamed. */
  renameDraft(id: string, name: string): string | null;
  deleteDraft(id: string): void;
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
  /** Runs fn while no queue batch or list load runs (for writes outside the queue: the connection test). */
  runExclusive<T>(fn: () => Promise<T>): Promise<T>;
}

export interface ControllerDeps {
  api: WatchLaterApi;
  /** the user's playlists; without it, lists are off */
  playlists?: PlaylistsApi;
  kv: KV;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  newId: () => string;
  writeDelayMs?: number;
  pollIntervalMs?: number;
}

const num = (n: number) => n.toLocaleString('en-US');
export const MAX_LIST_NAME = 60;
const plural = (n: number, word: string) => `${num(n)} ${word}${n === 1 ? '' : 's'}`;
const isDone = (state: string) => state === 'confirmed' || state === 'already';

/** "Removed 2 of 3 — confirmed by YouTube · 1 already gone": what YouTube confirmed, said apart from what needed nothing. */
function outcomeMessage(op: Operation, verb: string, alreadyText: string): string {
  const confirmed = op.items.filter((i) => i.state === 'confirmed').length;
  const already = op.items.filter((i) => i.state === 'already').length;
  const total = op.items.length;
  const failed = total - confirmed - already;
  const outcome = op.items.some((i) => i.error === 'Discarded')
    ? 'the rest were discarded'
    : failed > 0
      ? `${num(failed)} failed (Retry)`
      : confirmed > 0
        ? 'confirmed by YouTube'
        : null;
  const notes = [outcome, already > 0 ? `${num(already)} ${alreadyText}` : null].filter((n) => n !== null);
  return `${verb} ${num(confirmed)} of ${num(total)}${notes.length > 0 ? ` — ${notes.join(' · ')}` : ''}`;
}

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
  const playlists = d.playlists;
  /** the user's lists in the order they were made (saved as wlm.lists) */
  let known: KnownList[] = [];
  /** playlists read once: lists and others (saved as wlm.playlistsSeen) */
  let seen: Seen = {};
  /** Watch Later's sort while a list is open */
  let wlSort: Pick<ViewQuery, 'sort' | 'desc' | 'oldestN'> | null = null;
  const listSyncs = new Map<string, Sync>();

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
    noticeOpId: null,
    loggedOut: false,
    listsEnabled: playlists !== undefined,
    lists: [],
    drafts: [],
    listData: {},
    source: { kind: 'wl' },
    listLoading: null,
  };

  function set(patch: Partial<AppState>): void {
    // a new notice is about nothing in particular unless it says which change it reports
    if ('notice' in patch && !('noticeOpId' in patch)) patch = { ...patch, noticeOpId: null };
    state = { ...state, ...patch };
    for (const fn of listeners) fn();
  }

  /** Run bookkeeping in order and let idle() wait for it. */
  function later(fn: () => Promise<void>): void {
    work = work.then(fn).catch((e: unknown) => set({ notice: `Something went wrong: ${serializeError(e).message}` }));
  }

  /** Never throws: a failed save is reported, the order in memory stays as it is. */
  async function saveOrder(order: string[]): Promise<void> {
    try {
      await d.kv.set(KEYS.order, order);
    } catch (e) {
      set({ notice: `Couldn't save your custom order: ${serializeError(e).message}` });
    }
  }

  /** Any answer from YouTube tells whether the user is logged in. null: a successful read. */
  function noteAuth(errorName: string | null): void {
    if (errorName === null) {
      if (state.loggedOut) set({ loggedOut: false });
    } else if (errorName === 'NotLoggedIn' && !state.loggedOut) {
      set({ loggedOut: true });
    }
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
      noteAuth(null);
      applyList(r.list);
      if (!opts.quiet && r.removedElsewhere.length > 0) {
        set({ notice: `${plural(r.removedElsewhere.length, 'video')} ${r.removedElsewhere.length === 1 ? 'was' : 'were'} removed elsewhere` });
      }
      set({ sync: { phase: 'idle', loaded: r.list.entries.length, total: r.list.totalCount, error: null } });
    } catch (e) {
      noteAuth(serializeError(e).name);
      set({ sync: { ...state.sync, phase: 'error', error: serializeError(e) } });
      throw e;
    }
  }

  function listSync(id: string): Sync {
    let s = listSyncs.get(id);
    if (s === undefined) {
      s = createSync({ api: playlists!.playlist(id), kv: d.kv, now: d.now, sleep: d.sleep, cacheKey: listKey(id) });
      listSyncs.set(id, s);
    }
    return s;
  }

  function sidebarLists(): SidebarList[] {
    return known.map((l) => ({ ...l, pending: null }));
  }

  /** New known lists: shown, and saved with what has been seen. */
  function setKnown(next: KnownList[]): void {
    known = next;
    set({ lists: sidebarLists() });
    later(() => d.kv.setMany({ [KEYS.lists]: known, [KEYS.playlistsSeen]: seen }));
  }

  /** A list's videos as loaded; its sidebar count follows. */
  function installList(id: string, data: CachedList): void {
    set({ listData: { ...state.listData, [id]: data } });
    const k = known.find((l) => l.id === id);
    if (k !== undefined && k.count !== data.totalCount) setKnown(known.map((l) => (l.id === id ? { ...l, count: data.totalCount } : l)));
  }

  /** Loads a list: 'check' uses its copy when a quick check finds it unchanged. Doesn't take the lock. */
  async function loadList(id: string, mode: 'check' | 'full'): Promise<CachedList> {
    const sync = listSync(id);
    if (mode === 'check') {
      const copy = state.listData[id] ?? (await sync.loadCached());
      if (copy !== null && (await sync.quickCheck(copy)) === 'unchanged') {
        const data = { ...copy, syncedAt: d.now() };
        installList(id, data);
        return data;
      }
    }
    const r = await sync.fullRefresh();
    installList(id, r.list);
    return r.list;
  }

  /** Lists that are no longer lists leave the sidebar; an open one goes back to Watch Later. */
  function dropLists(ids: string[]): void {
    if (ids.length === 0) return;
    const gone = new Set(ids);
    for (const id of ids) {
      listSyncs.delete(id);
      if (seen[id] === 'list') delete seen[id];
    }
    const listData = Object.fromEntries(Object.entries(state.listData).filter(([id]) => !gone.has(id)));
    set({ listData });
    if (state.source.kind === 'list' && gone.has(state.source.id)) showSource({ kind: 'wl' });
    setKnown(known.filter((l) => !gone.has(l.id)));
  }

  /** Switches the view at once (loading is separate): clears the selection and swaps sorts. */
  function showSource(source: Source): void {
    let query = state.query;
    if (source.kind !== 'wl') {
      if (state.source.kind === 'wl') wlSort = { sort: query.sort, desc: query.desc, oldestN: query.oldestN };
      query = { ...query, sort: 'custom', desc: false, oldestN: null };
    } else if (state.source.kind !== 'wl' && wlSort !== null) {
      query = { ...query, ...wlSort };
      wlSort = null;
    }
    set({ source, query, selection: emptySelection });
  }

  /** Discovery: lists keep their sidebar order; new ones go last; dropped ones leave. */
  async function refreshLists(full: boolean): Promise<void> {
    if (playlists === undefined) return;
    try {
      const r = await discoverLists(playlists, full ? {} : seen);
      seen = r.seen;
      const found = new Map(r.lists.map((l) => [l.id, l]));
      dropLists(known.filter((l) => !found.has(l.id)).map((l) => l.id));
      setKnown([...known.map((l) => found.get(l.id)!), ...r.lists.filter((l) => !known.some((k) => k.id === l.id))]);
      noteAuth(null);
      const open = state.source;
      if (open.kind === 'list') await exclusive(() => loadList(open.id, 'check'));
    } catch (e) {
      noteAuth(serializeError(e).name);
      set({ notice: `Couldn't refresh your lists: ${serializeError(e).message}` });
    }
  }

  function validateName(name: string, exceptId?: string): string | null {
    const n = name.trim();
    if (n === '') return 'Give the list a name.';
    if (n.length > MAX_LIST_NAME) return `Keep the name under ${MAX_LIST_NAME} characters.`;
    const key = n.toLocaleLowerCase('tr');
    const names = [
      ...state.lists.filter((l) => l.id !== exceptId).map((l) => l.title),
      ...state.drafts.filter((x) => x.id !== exceptId).map((x) => x.name),
    ];
    return names.some((t) => t.toLocaleLowerCase('tr') === key) ? 'You already have a list with that name.' : null;
  }

  function setDrafts(drafts: ListDraft[]): void {
    set({ drafts });
    later(() => d.kv.set(KEYS.listDrafts, state.drafts));
  }

  const queue = createQueue({
    api: d.api,
    ...(playlists !== undefined ? { playlists } : {}),
    kv: d.kv,
    // Called by the queue from inside its exclusive batch: must not take the lock again.
    reconcileList: async (playlistId) => {
      if (playlistId !== 'WL') return (await loadList(playlistId, 'full')).entries;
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
    const operations = [...queue.operations()];
    const pending = new Set<string>();
    for (const op of operations) {
      if (op.kind !== 'remove' || (op.status !== 'queued' && op.status !== 'running')) continue;
      for (const item of op.items) if ((item.state === 'queued' || item.state === 'sending') && item.entryId) pending.add(item.entryId);
    }
    set({ operations, pendingRemoval: pending });
  }
  queue.subscribe(syncFromQueue);
  queue.onFinished((op) => {
    // done: YouTube took the writes, so the user is logged in (a discard is never 'done')
    if (op.status === 'done') noteAuth(null);
    else if (op.error !== null) noteAuth(op.error.name);
    later(() => finished(structuredClone(op)));
  });

  async function finished(op: Operation): Promise<void> {
    if (op.undoOf !== null) undoing.delete(op.undoOf);
    if (op.kind === 'remove') await finishedRemove(op);
    else await finishedAdd(op);
    set({ history: await history.list() });
  }

  async function finishedRemove(op: Operation): Promise<void> {
    const done = op.items.filter((i) => isDone(i.state));
    if (state.list !== null) {
      const gone = new Set(done.map((i) => i.entryId));
      const entries = state.list.entries.filter((e) => !gone.has(e.entryId));
      const removedNow = state.list.entries.length - entries.length;
      const list: CachedList = {
        ...state.list,
        entries: entries.map((e, i) => ({ ...e, position: i })),
        totalCount: state.list.totalCount - removedNow,
      };
      // Only what this removal did can be undone: videos already gone were removed elsewhere.
      const removed = op.items.filter((i) => i.state === 'confirmed');
      if (op.undoOf === null && removed.length > 0) {
        await history.record({
          opId: op.id,
          kind: 'remove',
          at: d.now(),
          label: op.label,
          items: removed.map((i) => ({ videoId: i.videoId, entryId: i.entryId, title: i.title, customIndex: i.customIndex ?? null })),
          orderBefore: null,
        });
      }
      applyList(list);
      await saveList(list);
    }
    if (op.undoOf !== null && op.status === 'done') await history.markUndone(op.undoOf);
    set({ notice: outcomeMessage(op, op.undoOf !== null ? 'Undo: removed' : 'Removed', 'already gone'), noticeOpId: op.id });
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

    // Videos that were already there were added elsewhere: undoing this add leaves them.
    const added = op.items.filter((i) => i.state === 'confirmed');
    if (op.undoOf === null && added.length > 0) {
      await history.record({
        opId: op.id,
        kind: 'add',
        at: d.now(),
        label: op.label,
        items: added.map((i) => ({ videoId: i.videoId, entryId: i.entryId, title: i.title, customIndex: null })),
        orderBefore: null,
      });
    }
    set({ notice: outcomeMessage(op, op.undoOf !== null ? 'Undo: restored' : 'Added', 'already in Watch Later'), noticeOpId: op.id });
  }

  /** Watch Later rows keep their identity while their entry does. */
  const wlRows = new WeakMap<Entry, Row>();
  const wlRow = (e: Entry): Row => {
    let r = wlRows.get(e);
    if (r === undefined) {
      r = { ...e, wlEntryId: e.entryId };
      wlRows.set(e, r);
    }
    return r;
  };

  let memo: { list: CachedList | null; query: ViewQuery; order: string[]; source: Source; data: CachedList | undefined; out: Row[] } | null = null;
  function visible(): Row[] {
    const { list, query, customOrder, source } = state;
    const data = source.kind === 'list' ? state.listData[source.id] : undefined;
    if (memo && memo.list === list && memo.query === query && memo.order === customOrder && memo.source === source && memo.data === data) {
      return memo.out;
    }
    let out: Row[] = [];
    if (source.kind === 'wl') {
      out = list === null ? [] : applyView(list.entries, query, customOrder).map(wlRow);
    } else if (data !== undefined) {
      const inWl = new Map((list?.entries ?? []).map((e) => [e.videoId, e.entryId]));
      const rows = data.entries.map((e) => ({ ...e, wlEntryId: inWl.get(e.videoId) ?? null }));
      // a list's own order is YouTube's playlist order ("List order")
      out = applyView(rows, { ...query, oldestN: null }, data.entries.map((e) => e.videoId));
    }
    memo = { list, query, order: customOrder, source, data, out };
    return out;
  }

  /** One refresh at a time; it waits for queued work and runs exclusively with queue batches. */
  function refresh(force = false): Promise<void> {
    refreshing ??= (async () => {
      let ok = false;
      try {
        await queue.idle();
        await work;
        await exclusive(async () => {
          if (!force && state.list !== null) {
            if ((await sync.quickCheck(state.list)) === 'unchanged') {
              noteAuth(null);
              const list = { ...state.list, syncedAt: d.now() };
              set({ list, sync: { phase: 'idle', loaded: list.entries.length, total: list.totalCount, error: null } });
              await saveList(list);
              return;
            }
          }
          await loadFull();
        });
        ok = true;
      } catch (e) {
        noteAuth(serializeError(e).name);
        set({ sync: { ...state.sync, phase: 'error', error: serializeError(e) } });
      }
      try {
        if (ok) await refreshLists(false);
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  const busy = () => queue.operations().some((o) => o.status === 'queued' || o.status === 'running');

  /** Watch Later's size once everything waiting in the queue has run (paused removals may never run). */
  function projectedCount(): number {
    let n = state.list?.totalCount ?? 0;
    for (const op of queue.operations()) {
      const willRun = op.status === 'queued' || op.status === 'running' || (op.kind === 'add' && op.status === 'paused');
      if (!willRun) continue;
      // confirmed items aren't in the list yet either: it's updated when the operation ends
      const pending = op.items.filter((i) => i.state === 'queued' || i.state === 'sending' || i.state === 'confirmed').length;
      n += op.kind === 'add' ? pending : -pending;
    }
    return n;
  }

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
      if (playlists !== undefined) {
        const [lists, seenBefore, drafts] = await Promise.all([
          d.kv.get<KnownList[]>(KEYS.lists),
          d.kv.get<Seen>(KEYS.playlistsSeen),
          d.kv.get<ListDraft[]>(KEYS.listDrafts),
        ]);
        known = lists ?? [];
        seen = seenBefore ?? {};
        const copies = await Promise.all(known.map(async (l) => [l.id, await listSync(l.id).loadCached()] as const));
        const listData = Object.fromEntries(copies.filter((c): c is readonly [string, CachedList] => c[1] !== null));
        set({ lists: sidebarLists(), drafts: drafts ?? [], listData });
      }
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
      // while logged out, any visit to the tab checks again: the user may have just logged in
      if (state.list === null || state.loggedOut || d.now() - state.list.syncedAt > maxAgeMs) await refresh(false);
    },

    async openSource(source) {
      const exists =
        source.kind === 'wl' ||
        (source.kind === 'list' ? known.some((l) => l.id === source.id) : state.drafts.some((x) => x.id === source.id));
      showSource(exists ? source : { kind: 'wl' });
      if (!exists || source.kind !== 'list') return;
      const id = source.id;
      if (state.listData[id] === undefined) set({ listLoading: id });
      try {
        await exclusive(() => loadList(id, 'check'));
        noteAuth(null);
      } catch (e) {
        noteAuth(serializeError(e).name);
        if (isNotFound(e)) dropLists([id]);
        const name = known.find((l) => l.id === id)?.title ?? 'the list';
        set({ notice: isNotFound(e) ? 'This list no longer exists on YouTube' : `Couldn't load ${name}: ${serializeError(e).message}` });
      } finally {
        if (state.listLoading === id) set({ listLoading: null });
      }
    },

    refreshLists: () => refreshLists(true),

    createDraft(name) {
      const error = validateName(name);
      if (error !== null) return { error };
      const id = `draft-${d.newId()}`;
      setDrafts([...state.drafts, { id, name: name.trim() }]);
      return { id };
    },

    renameDraft(id, name) {
      const error = validateName(name, id);
      if (error !== null) return error;
      setDrafts(state.drafts.map((x) => (x.id === id ? { ...x, name: name.trim() } : x)));
      return null;
    },

    deleteDraft(id) {
      setDrafts(state.drafts.filter((x) => x.id !== id));
      if (state.source.kind === 'draft' && state.source.id === id) showSource({ kind: 'wl' });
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
      const overCapacity = state.list !== null && projectedCount() + queued.length > WL_CAP;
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
        if (projectedCount() + toAdd.length > WL_CAP) {
          set({ notice: `Undo would take Watch Later over ${num(WL_CAP)} videos — nothing re-added.` });
          return;
        }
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

    runExclusive: (fn) => exclusive(fn),
  };
}
