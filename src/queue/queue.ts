// The only path for writes to YouTube. Operations run one at a time, in batches; a batch
// counts as done only when YouTube says OK and the first-page count moved by exactly the
// expected amount. Anything else is settled by reloading the list and checking per item.
// Every operation names its playlist (Watch Later when it names none). The list operations
// (create, rename, delete, reorder) run in one step, confirmed by reading YouTube back.

import type { ListMove, OpItem, OpKind, Operation } from '../app/types';
import { KEYS, type KV } from '../store/kv';
import type { WatchLaterApi } from '../youtube/api';
import { WlmError, serializeError, type SerializedWlmError } from '../youtube/errors';
import { LIST_MARKER, MARKER_TEXT, isNotFound, type PlaylistsApi } from '../youtube/playlists';
import type { EditOutcome, Entry } from '../youtube/types';

/** An operation on a playlist that YouTube no longer has. */
export const LIST_GONE = 'This list no longer exists on YouTube';
/** An operation on a playlist whose marker was removed on YouTube: it is not touched. */
export const NOT_A_LIST = 'This playlist is no longer one of your lists: its “Made with Watch Later Manager” line was removed on YouTube';
/** YouTube shows changes after a moment: list confirmations read again after these pauses (about 30 s). */
export const SETTLE_MS = [1000, 2000, 4000, 8000, 15000];

export interface QueueDeps {
  /** Watch Later */
  api: WatchLaterApi;
  /** the user's playlists; without it, only Watch Later operations can run */
  playlists?: PlaylistsApi;
  kv: KV;
  /** Full reload of a playlist ('WL': Watch Later); the caller also updates its own state from it. */
  reconcileList: (playlistId: string) => Promise<Entry[]>;
  /** Called once before a remove operation's first batch (backups). */
  beforeRemove?: (op: Operation) => Promise<void>;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  newId: () => string;
  writeDelayMs?: number;
  batchSize?: number;
  pollIntervalMs?: number;
  /** Runs each batch exclusively with full list loads (provided by the controller). */
  exclusive?: <T>(fn: () => Promise<T>) => Promise<T>;
  /** playlists the user imported as lists: written to without the marker */
  isImported?: (playlistId: string) => boolean;
}

export interface Queue {
  enqueueRemove(
    items: Array<{ entryId: string; videoId: string; title: string; customIndex?: number | null }>,
    label: string,
    undoOf?: string,
  ): Operation;
  enqueueAdd(items: Array<{ videoId: string; title: string }>, label: string, undoOf?: string): Operation;
  /** Any operation on any playlist, list operations included. */
  enqueueList(r: ListOpRequest): Operation;
  /** Newest first: unfinished operations plus the last finished ones. Immutable snapshots. */
  operations(): Operation[];
  subscribe(fn: () => void): () => void;
  onFinished(fn: (op: Operation) => void): () => void;
  retry(opId: string): void;
  discard(opId: string): void;
  continueOp(opId: string): void;
  resume(): Promise<Operation[]>;
  idle(): Promise<void>;
}

export interface ListOpRequest {
  kind: OpKind;
  label: string;
  playlistId?: string;
  title?: string;
  previousTitle?: string;
  moves?: ListMove[];
  dependsOn?: string[];
  thenAddToList?: string;
  items?: OpItem[];
  undoOf?: string;
}

const KEEP_FINISHED = 20;
const isDoneState = (s: OpItem['state']) => s === 'confirmed' || s === 'already';
const RATE_LIMIT_WAITS = [5000, 15000, 45000];
const POLL_ATTEMPTS = 3;

type BatchResult = 'ok' | 'stop';

const isTerminal = (op: Operation) => op.status === 'done' || op.status === 'partial' || op.status === 'failed';
/** create, rename, delete and reorder: one step each, not batches of items */
const isListStep = (op: Operation) => op.kind !== 'add' && op.kind !== 'remove';
const playlistOf = (op: Operation) => op.playlistId ?? 'WL';
const onWatchLater = (op: Operation) => playlistOf(op) === 'WL';
const lowerFirst = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

/** Errors as an operation keeps them: a playlist that isn't there any more is said plainly. */
function errorOf(e: unknown): SerializedWlmError {
  return isNotFound(e) ? { name: 'Rejected', message: LIST_GONE, details: { notFound: true } } : serializeError(e);
}

const unconfirmed = (what: string): SerializedWlmError => ({
  name: 'RequestFailed',
  message: `YouTube didn't show ${what} in time. Retry to check again.`,
  details: { unconfirmed: true },
});

/** The order after moving one entry right before or right after another. */
function applyMove(order: string[], m: ListMove): string[] {
  const rest = order.filter((id) => id !== m.entryId);
  const target = m.before ?? m.after!;
  const at = rest.indexOf(target);
  rest.splice(m.before !== undefined ? at : at + 1, 0, m.entryId);
  return rest;
}

export function createQueue(d: QueueDeps): Queue {
  const writeDelayMs = d.writeDelayMs ?? 1000;
  const batchSize = d.batchSize ?? 50;
  const pollIntervalMs = d.pollIntervalMs ?? 2000;
  const exclusive = d.exclusive ?? (<T>(fn: () => Promise<T>) => fn());

  let ops: Operation[] = [];
  let running: Promise<void> | null = null;
  /** failed operations that stop the queue until they are retried or discarded */
  const blocking = new Set<string>();
  /** operations the user restarted while the queue is stopped: they run on their own */
  const solo = new Set<string>();
  let writes = 0;
  let lastWriteAt = 0;
  let persisting: Promise<void> = Promise.resolve();
  const listeners = new Set<() => void>();
  const finishedListeners = new Set<(op: Operation) => void>();
  const backedUp = new Set<string>();

  // Snapshots: finished operations don't change, so their copies are reused and they are
  // saved only when the finished list itself changes.
  const snaps = new Map<string, Operation>();
  /** finished operations changed since their last snapshot (e.g. discarded) */
  const touched = new Set<string>();
  let snapshot: Operation[] = [];
  let savedFinished: Operation[] = [];

  function trim(): void {
    const finished = ops.filter(isTerminal);
    if (finished.length <= KEEP_FINISHED) return;
    const drop = new Set(finished.slice(KEEP_FINISHED).map((o) => o.id));
    ops = ops.filter((o) => !drop.has(o.id));
    for (const id of drop) snaps.delete(id);
  }

  function persist(): void {
    const active = snapshot.filter((o) => !isTerminal(o));
    const finished = snapshot.filter(isTerminal);
    const finishedChanged = finished.length !== savedFinished.length || finished.some((o, i) => o !== savedFinished[i]);
    if (finishedChanged) savedFinished = finished;
    persisting = persisting
      .then(() => (finishedChanged ? d.kv.setMany({ [KEYS.queue]: active, [KEYS.queueFinished]: finished }) : d.kv.set(KEYS.queue, active)))
      .catch(() => {});
  }

  function changed(): void {
    trim();
    snapshot = ops.map((o) => {
      let s = snaps.get(o.id);
      if (s === undefined || !isTerminal(o) || !isTerminal(s) || touched.has(o.id)) {
        s = structuredClone(o);
        snaps.set(o.id, s);
      }
      return s;
    });
    touched.clear();
    persist();
    for (const fn of listeners) fn();
  }

  function finish(op: Operation): void {
    const states = op.items.map((i) => i.state);
    const done = states.filter((s) => s === 'confirmed' || s === 'already').length;
    if (done === op.items.length && op.error === null) op.status = 'done';
    // An error always leaves the op retryable, so the halted queue can be resumed.
    else if (op.error !== null || states.includes('failed')) op.status = done > 0 ? 'partial' : 'failed';
    touched.add(op.id);
    changed();
    for (const fn of finishedListeners) fn(op);
  }

  async function pace(): Promise<void> {
    if (writes > 0) {
      const wait = lastWriteAt + writeDelayMs - d.now();
      if (wait > 0) await d.sleep(wait);
    }
    writes++;
    lastWriteAt = d.now();
  }

  function apiFor(playlistId: string): WatchLaterApi {
    return playlistId === 'WL' ? d.api : lists().playlist(playlistId);
  }

  function lists(): PlaylistsApi {
    if (d.playlists === undefined) throw new WlmError('Unknown', 'Lists are not available here.');
    return d.playlists;
  }

  async function readCount(op: Operation): Promise<number> {
    const page = await apiFor(playlistOf(op)).loadPage({ continuation: null, startPosition: 0 });
    if (page.totalCount === null) throw new WlmError('YouTubeFormatChanged', 'First page has no count.');
    return page.totalCount;
  }

  async function countReaches(op: Operation, expected: number): Promise<boolean> {
    for (let i = 0; i < POLL_ATTEMPTS; i++) {
      if (i > 0) await d.sleep(pollIntervalMs);
      try {
        if ((await readCount(op)) === expected) return true;
      } catch {
        // treated like a mismatch: settled by reconciliation
      }
    }
    return false;
  }

  function settle(op: Operation, batch: OpItem[], entries: Entry[]): void {
    const entryIds = new Set(entries.map((e) => e.entryId));
    const byVideo = new Map(entries.map((e) => [e.videoId, e.entryId]));
    for (const item of batch) {
      if (op.kind === 'remove') {
        item.state = entryIds.has(item.entryId ?? '') ? 'failed' : 'confirmed';
      } else {
        const entryId = byVideo.get(item.videoId);
        if (entryId === undefined) item.state = 'failed';
        else {
          item.state = 'confirmed';
          item.entryId = entryId;
        }
      }
      if (item.state === 'failed') item.error ??= 'Not applied by YouTube';
    }
  }

  /**
   * Reload the list and settle each item of the batch by what is actually there. If the
   * reload fails, the items stay `sending`: nobody knows whether they applied, so they are
   * checked again before anything is re-sent (see runOp).
   */
  async function reconcile(op: Operation, batch: OpItem[]): Promise<BatchResult> {
    let entries: Entry[];
    try {
      entries = await d.reconcileList(playlistOf(op));
    } catch (e) {
      op.error = errorOf(e);
      return 'stop';
    }
    settle(op, batch, entries);
    changed();
    return batch.some((i) => i.state === 'failed') ? 'stop' : 'ok';
  }

  function send(op: Operation, batch: OpItem[]): Promise<EditOutcome> {
    const api = apiFor(playlistOf(op));
    return write(() =>
      op.kind === 'remove' ? api.removeEntries(batch.map((i) => i.entryId!)) : api.addVideos(batch.map((i) => i.videoId)),
    );
  }

  /** One paced write; a rate limit is waited out a few times before it counts as an error. */
  async function write<T>(fn: () => Promise<T>): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      await pace();
      try {
        return await fn();
      } catch (e) {
        if (e instanceof WlmError && e.name === 'RateLimited' && attempt < RATE_LIMIT_WAITS.length) {
          await d.sleep(RATE_LIMIT_WAITS[attempt]!);
          continue;
        }
        throw e;
      }
    }
  }

  async function runBatch(op: Operation, batch: OpItem[], mayResendRejected: boolean): Promise<BatchResult> {
    let before: number;
    try {
      before = await readCount(op);
    } catch (e) {
      op.error = errorOf(e);
      return 'stop';
    }
    for (const item of batch) item.state = 'sending';
    changed();

    let out: EditOutcome;
    try {
      out = await send(op, batch);
    } catch (e) {
      return handleSendError(op, batch, e, mayResendRejected);
    }

    let expected: number;
    if (op.kind === 'remove') {
      expected = before - batch.length;
    } else {
      for (const item of batch) item.entryId = out.addedSetVideoIds[item.videoId] ?? null;
      expected = before + batch.filter((i) => i.entryId !== null).length;
    }
    if (!(await countReaches(op, expected))) return reconcile(op, batch);
    for (const item of batch) {
      item.state = op.kind === 'add' && item.entryId === null ? 'already' : 'confirmed';
    }
    changed();
    return 'ok';
  }

  async function handleSendError(op: Operation, batch: OpItem[], e: unknown, mayResendRejected: boolean): Promise<BatchResult> {
    if (isNotFound(e)) {
      // the playlist is gone: nothing was applied
      for (const item of batch) {
        item.state = 'failed';
        item.error = LIST_GONE;
      }
      op.error = errorOf(e);
      return 'stop';
    }
    const name = e instanceof WlmError ? e.name : 'Unknown';
    if (name === 'NotLoggedIn' || name === 'RateLimited') {
      // Refused before anything was applied.
      for (const item of batch) item.state = 'queued';
      op.error = errorOf(e);
      return 'stop';
    }
    if (name === 'Rejected' && op.kind === 'remove') {
      // Usually an entry in the batch was already gone (FAILED_PRECONDITION).
      const result = await reconcile(op, batch);
      if (result === 'stop' && op.error !== null) return 'stop';
      for (const item of batch) if (item.state === 'confirmed') item.state = 'already';
      const stillThere = batch.filter((i) => i.state === 'failed');
      if (stillThere.length === 0) return 'ok';
      if (!mayResendRejected) {
        for (const item of stillThere) item.error = 'Rejected by YouTube';
        op.error = errorOf(e);
        return 'stop';
      }
      for (const item of stillThere) {
        item.state = 'queued';
        delete item.error;
      }
      return runBatch(op, stillThere, false);
    }
    // Anything else might have been applied: settle by what is actually there.
    const result = await reconcile(op, batch);
    if (name === 'RequestFailed') {
      if (result === 'stop' && op.error === null) op.error = errorOf(e);
      return result;
    }
    // A changed response format, a lost connection to the page or an unknown error:
    // even if this batch applied, stop everything and show why.
    op.error ??= errorOf(e);
    return 'stop';
  }

  /** The label of a dependency that isn't done, or null when all are. */
  function unmetDependency(op: Operation): string | null {
    for (const id of op.dependsOn ?? []) {
      const dep = find(id);
      if (dep === undefined) return 'An earlier change';
      if (dep.status !== 'done') return dep.label;
    }
    return null;
  }

  /** Reads until `done` holds, pausing between reads as YouTube settles; null if it never does. */
  async function readUntil<T>(read: () => Promise<T>, done: (v: T) => boolean, notFoundMeansNotYet = false): Promise<T | null> {
    for (let i = 0; ; i++) {
      try {
        const v = await read();
        if (done(v)) return v;
      } catch (e) {
        if (!(notFoundMeansNotYet && isNotFound(e))) throw e;
      }
      if (i >= SETTLE_MS.length) return null;
      await d.sleep(SETTLE_MS[i]!);
    }
  }

  /** Only playlists with the marker are written to (create-list writes the marker itself). */
  async function assertList(playlistId: string): Promise<void> {
    if (d.isImported?.(playlistId) === true) return;
    const meta = await lists().playlist(playlistId).readMeta();
    if (!meta.description.includes(LIST_MARKER)) throw new WlmError('Rejected', NOT_A_LIST, { notList: true });
  }

  /**
   * Create with the first batch of videos, wait until YouTube shows it, mark it, confirm name,
   * marker and videos, then add the rest in ordinary batches (a retry sends what is left).
   */
  async function runCreate(op: Operation): Promise<void> {
    const api = lists();
    if (op.createdPlaylistId === undefined) {
      const first = op.items.filter((i) => i.state === 'queued').slice(0, batchSize);
      for (const item of first) item.state = 'sending';
      changed();
      try {
        op.createdPlaylistId = await write(() => api.create(op.title!, first.map((i) => i.videoId)));
      } catch (e) {
        for (const item of first) item.state = 'queued';
        throw e;
      }
      op.playlistId = op.createdPlaylistId;
      changed();
    }
    const id = op.createdPlaylistId;
    // its later batches, count checks and reloads are on the new playlist
    op.playlistId = id;
    const pl = api.playlist(id);
    const first = await readUntil(() => pl.readMeta(), () => true, true);
    if (first === null) {
      op.error = unconfirmed('the new list');
      return;
    }
    if (!first.description.includes(LIST_MARKER)) await write(() => pl.describe(MARKER_TEXT));
    const meta = await readUntil(() => pl.readMeta(), (m) => m.title === op.title && m.description.includes(LIST_MARKER));
    if (meta === null) {
      op.error = unconfirmed("the new list's name and note");
      return;
    }
    const uncertain = op.items.filter((i) => i.state === 'sending');
    if (uncertain.length > 0) {
      settle(op, uncertain, await d.reconcileList(id));
      changed();
    }
    for (;;) {
      const batch = op.items.filter((i) => i.state === 'queued').slice(0, batchSize);
      if (batch.length === 0) break;
      if ((await runBatch(op, batch, true)) === 'stop') break;
    }
  }

  async function runRename(op: Operation): Promise<void> {
    const pl = lists().playlist(playlistOf(op));
    await assertList(playlistOf(op));
    await write(() => pl.rename(op.title!));
    if ((await readUntil(() => pl.readMeta(), (m) => m.title === op.title)) === null) op.error = unconfirmed('the new name');
  }

  /** True when YouTube says the playlist isn't there; other errors say nothing and are thrown. */
  async function isGone(playlistId: string): Promise<boolean> {
    try {
      await lists().playlist(playlistId).readMeta();
      return false;
    } catch (e) {
      if (isNotFound(e)) return true;
      throw e;
    }
  }

  async function runDelete(op: Operation): Promise<void> {
    const id = playlistOf(op);
    // already gone (deleted elsewhere, or by an earlier try): nothing to send
    if (await isGone(id)) return;
    await assertList(id);
    try {
      await write(() => lists().delete(id));
    } catch (e) {
      if (isNotFound(e)) return;
      throw e;
    }
    for (let i = 0; ; i++) {
      if (await isGone(id)) return;
      if (i >= SETTLE_MS.length) {
        op.error = unconfirmed('the list as deleted');
        return;
      }
      await d.sleep(SETTLE_MS[i]!);
    }
  }

  async function runReorder(op: Operation): Promise<void> {
    const id = playlistOf(op);
    const pl = lists().playlist(id);
    await assertList(id);
    let order = (await d.reconcileList(id)).map((e) => e.entryId);
    for (const m of op.moves ?? []) {
      const target = m.before ?? m.after;
      // an entry removed meanwhile has nothing to move
      if (target === undefined || target === m.entryId || !order.includes(m.entryId) || !order.includes(target)) continue;
      await write(() => pl.move(m.entryId, m.before !== undefined ? { before: m.before } : { after: target }));
      order = applyMove(order, m);
    }
    const expected = order;
    const matches = (entries: Entry[]) => {
      const now = entries.map((e) => e.entryId).filter((x) => expected.includes(x));
      const want = expected.filter((x) => now.includes(x));
      return now.length === want.length && now.every((x, i) => x === want[i]);
    };
    if ((await readUntil(() => d.reconcileList(id), matches)) === null) op.error = unconfirmed('the new order');
  }

  async function runListStep(op: Operation): Promise<void> {
    try {
      if (op.kind === 'create-list') await runCreate(op);
      else if (op.kind === 'rename-list') await runRename(op);
      else if (op.kind === 'delete-list') await runDelete(op);
      else await runReorder(op);
    } catch (e) {
      op.error = errorOf(e);
    }
  }

  async function runOp(op: Operation): Promise<void> {
    op.status = 'running';
    op.error = null;
    changed();
    const blocker = unmetDependency(op);
    if (blocker !== null) {
      // nothing is sent: e.g. a move's removal from Watch Later after its list add failed
      const message = `Not run: ${lowerFirst(blocker)} didn't finish`;
      for (const item of op.items) {
        if (!isDoneState(item.state)) {
          item.state = 'failed';
          item.error = message;
        }
      }
      op.error = { name: 'Rejected', message, details: { dependency: true } };
      finish(op);
      return;
    }
    if (isListStep(op)) {
      await exclusive(() => runListStep(op));
      finish(op);
      return;
    }
    if (!onWatchLater(op)) {
      try {
        await exclusive(() => assertList(playlistOf(op)));
      } catch (e) {
        op.error = errorOf(e);
        finish(op);
        return;
      }
    }
    if (op.kind === 'remove' && d.beforeRemove && !backedUp.has(op.id)) {
      try {
        await d.beforeRemove(op);
        backedUp.add(op.id);
      } catch (e) {
        op.error = errorOf(e);
        finish(op);
        return;
      }
    }
    // Items whose earlier write was never settled: check them before sending anything.
    const uncertain = op.items.filter((i) => i.state === 'sending');
    if (uncertain.length > 0) {
      await exclusive(() => reconcile(op, uncertain));
      if (op.error !== null) {
        finish(op);
        return;
      }
      requeueNotApplied(uncertain);
      changed();
    }
    for (;;) {
      const batch = op.items.filter((i) => i.state === 'queued').slice(0, batchSize);
      if (batch.length === 0) break;
      if ((await exclusive(() => runBatch(op, batch, true))) === 'stop') break;
    }
    finish(op);
  }

  /** Items found not applied when settling an earlier, unchecked write: safe to send. */
  function requeueNotApplied(items: OpItem[]): void {
    for (const item of items) {
      if (item.state === 'failed') {
        item.state = 'queued';
        delete item.error;
      }
    }
  }

  /** Oldest queued operation allowed to run: while the queue is stopped, only restarted ones. */
  function nextRunnable(): Operation | undefined {
    for (let i = ops.length - 1; i >= 0; i--) {
      const op = ops[i]!;
      if (op.status === 'queued' && (blocking.size === 0 || solo.has(op.id))) return op;
    }
    return undefined;
  }

  /** The user restarted this operation: it runs now, even while others keep the queue stopped. */
  function restart(op: Operation): void {
    blocking.delete(op.id);
    if (blocking.size > 0) solo.add(op.id);
  }

  function kick(): void {
    if (running !== null || nextRunnable() === undefined) return;
    // eslint-disable-next-line prefer-const
    let runner: Promise<void> | undefined;
    runner = (async () => {
      await Promise.resolve(); // let `running` be assigned before the body can finish
      try {
        for (let op = nextRunnable(); op !== undefined; op = nextRunnable()) {
          solo.delete(op.id);
          await runOp(op);
          // a change that wasn't run because an earlier one failed doesn't stop the others
          if ((op.status !== 'done' || op.error !== null) && op.error?.details?.dependency !== true) blocking.add(op.id);
        }
      } finally {
        if (running === runner) running = null;
        changed();
      }
    })();
    running = runner;
  }

  function enqueue(kind: OpKind, items: OpItem[], label: string, undoOf?: string, extra: Partial<Operation> = {}): Operation {
    const op: Operation = {
      id: d.newId(),
      kind,
      label,
      items,
      createdAt: d.now(),
      status: 'queued',
      error: null,
      undoOf: undoOf ?? null,
      ...extra,
    };
    ops.unshift(op);
    changed();
    kick();
    return op;
  }

  const find = (opId: string) => ops.find((o) => o.id === opId);

  return {
    enqueueRemove(items, label, undoOf) {
      return enqueue(
        'remove',
        items.map((i) => ({
          videoId: i.videoId,
          entryId: i.entryId,
          title: i.title,
          state: 'queued' as const,
          ...(i.customIndex !== undefined ? { customIndex: i.customIndex } : {}),
        })),
        label,
        undoOf,
      );
    },
    enqueueAdd(items, label, undoOf) {
      return enqueue(
        'add',
        items.map((i) => ({ videoId: i.videoId, entryId: null, title: i.title, state: 'queued' })),
        label,
        undoOf,
      );
    },
    enqueueList(r) {
      const extra: Partial<Operation> = {};
      if (r.playlistId !== undefined) extra.playlistId = r.playlistId;
      if (r.title !== undefined) extra.title = r.title;
      if (r.previousTitle !== undefined) extra.previousTitle = r.previousTitle;
      if (r.moves !== undefined) extra.moves = r.moves.map((m) => ({ ...m }));
      if (r.dependsOn !== undefined) extra.dependsOn = [...r.dependsOn];
      if (r.thenAddToList !== undefined) extra.thenAddToList = r.thenAddToList;
      const items = (r.items ?? []).map((i) => ({ ...i, state: 'queued' as const }));
      return enqueue(r.kind, items, r.label, r.undoOf, extra);
    },
    operations: () => snapshot,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    onFinished(fn) {
      finishedListeners.add(fn);
      return () => finishedListeners.delete(fn);
    },
    retry(opId) {
      const op = find(opId);
      if (!op) return;
      for (const item of op.items) {
        if (item.state === 'failed') {
          item.state = 'queued';
          delete item.error;
        }
      }
      op.status = 'queued';
      op.error = null;
      restart(op);
      changed();
      kick();
    },
    discard(opId) {
      const op = find(opId);
      if (!op) return;
      // a list step that didn't finish has nothing to show for it: never 'done'
      if (isListStep(op) && op.status !== 'done') op.error = { name: 'Rejected', message: 'Discarded', details: { discarded: true } };
      for (const item of op.items) {
        if (item.state === 'queued' || item.state === 'sending' || item.state === 'failed') {
          item.state = 'failed';
          item.error ??= 'Discarded';
        }
      }
      blocking.delete(op.id);
      solo.delete(op.id);
      finish(op);
      kick();
    },
    continueOp(opId) {
      const op = find(opId);
      if (!op || op.status !== 'paused') return;
      op.status = 'queued';
      restart(op);
      changed();
      kick();
    },
    async resume() {
      const [active, finished] = await Promise.all([
        d.kv.get<Operation[]>(KEYS.queue),
        d.kv.get<Operation[]>(KEYS.queueFinished),
      ]);
      // An operation saved in both lists (closed between the two writes) is taken as finished.
      const finishedIds = new Set((finished ?? []).map((o) => o.id));
      ops = [...(active ?? []).filter((o) => !finishedIds.has(o.id)), ...(finished ?? [])].sort((a, b) => b.createdAt - a.createdAt);
      const unfinished = ops.filter((o) => !isTerminal(o));
      if (unfinished.length === 0) {
        changed();
        return [];
      }
      // list steps check YouTube themselves when they continue
      const uncertain = (o: Operation) => (isListStep(o) ? [] : o.items.filter((i) => i.state === 'sending'));
      const playlists = [...new Set(unfinished.filter((o) => uncertain(o).length > 0).map(playlistOf))];
      for (const playlistId of playlists) {
        const ofPlaylist = unfinished.filter((o) => playlistOf(o) === playlistId && uncertain(o).length > 0);
        try {
          const entries = await d.reconcileList(playlistId);
          for (const o of ofPlaylist) {
            const items = uncertain(o);
            settle(o, items, entries);
            requeueNotApplied(items);
          }
        } catch (e) {
          // Still unknown: continuing checks them first.
          for (const o of ofPlaylist) o.error = errorOf(e);
        }
      }
      const paused: Operation[] = [];
      for (const o of unfinished) {
        if (isListStep(o) || o.items.some((i) => i.state === 'queued' || i.state === 'sending')) {
          o.status = 'paused';
          paused.push(o);
        } else {
          finish(o);
        }
      }
      changed();
      return paused;
    },
    async idle() {
      while (running !== null) await running;
      await persisting;
    },
  };
}
