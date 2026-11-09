// The only path for writes to YouTube. Operations run one at a time, in batches; a batch
// counts as done only when YouTube says OK and the first-page count moved by exactly the
// expected amount. Anything else is settled by reloading the list and checking per item.

import type { OpItem, Operation } from '../app/types';
import { KEYS, type KV } from '../store/kv';
import type { WatchLaterApi } from '../youtube/api';
import { WlmError, serializeError } from '../youtube/errors';
import type { EditOutcome, Entry } from '../youtube/types';

export interface QueueDeps {
  api: WatchLaterApi;
  kv: KV;
  /** Full reload of the list; the caller also updates its own state from it. */
  reconcileList: () => Promise<Entry[]>;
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
}

export interface Queue {
  enqueueRemove(
    items: Array<{ entryId: string; videoId: string; title: string; customIndex?: number | null }>,
    label: string,
    undoOf?: string,
  ): Operation;
  enqueueAdd(items: Array<{ videoId: string; title: string }>, label: string, undoOf?: string): Operation;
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

const KEEP_FINISHED = 20;
const RATE_LIMIT_WAITS = [5000, 15000, 45000];
const POLL_ATTEMPTS = 3;

type BatchResult = 'ok' | 'stop';

const isTerminal = (op: Operation) => op.status === 'done' || op.status === 'partial' || op.status === 'failed';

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

  async function readCount(): Promise<number> {
    const page = await d.api.loadPage({ continuation: null, startPosition: 0 });
    if (page.totalCount === null) throw new WlmError('YouTubeFormatChanged', 'First page has no count.');
    return page.totalCount;
  }

  async function countReaches(expected: number): Promise<boolean> {
    for (let i = 0; i < POLL_ATTEMPTS; i++) {
      if (i > 0) await d.sleep(pollIntervalMs);
      try {
        if ((await readCount()) === expected) return true;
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
      entries = await d.reconcileList();
    } catch (e) {
      op.error = serializeError(e);
      return 'stop';
    }
    settle(op, batch, entries);
    changed();
    return batch.some((i) => i.state === 'failed') ? 'stop' : 'ok';
  }

  async function send(op: Operation, batch: OpItem[]): Promise<EditOutcome> {
    for (let attempt = 0; ; attempt++) {
      await pace();
      try {
        return op.kind === 'remove'
          ? await d.api.removeEntries(batch.map((i) => i.entryId!))
          : await d.api.addVideos(batch.map((i) => i.videoId));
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
      before = await readCount();
    } catch (e) {
      op.error = serializeError(e);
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
    if (!(await countReaches(expected))) return reconcile(op, batch);
    for (const item of batch) {
      item.state = op.kind === 'add' && item.entryId === null ? 'already' : 'confirmed';
    }
    changed();
    return 'ok';
  }

  async function handleSendError(op: Operation, batch: OpItem[], e: unknown, mayResendRejected: boolean): Promise<BatchResult> {
    const name = e instanceof WlmError ? e.name : 'Unknown';
    if (name === 'NotLoggedIn' || name === 'RateLimited') {
      // Refused before anything was applied.
      for (const item of batch) item.state = 'queued';
      op.error = serializeError(e);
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
        op.error = serializeError(e);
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
      if (result === 'stop' && op.error === null) op.error = serializeError(e);
      return result;
    }
    // A changed response format, a lost connection to the page or an unknown error:
    // even if this batch applied, stop everything and show why.
    op.error ??= serializeError(e);
    return 'stop';
  }

  async function runOp(op: Operation): Promise<void> {
    op.status = 'running';
    op.error = null;
    changed();
    if (op.kind === 'remove' && d.beforeRemove && !backedUp.has(op.id)) {
      try {
        await d.beforeRemove(op);
        backedUp.add(op.id);
      } catch (e) {
        op.error = serializeError(e);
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
          if (op.status !== 'done' || op.error !== null) blocking.add(op.id);
        }
      } finally {
        if (running === runner) running = null;
        changed();
      }
    })();
    running = runner;
  }

  function enqueue(kind: Operation['kind'], items: OpItem[], label: string, undoOf?: string): Operation {
    const op: Operation = {
      id: d.newId(),
      kind,
      label,
      items,
      createdAt: d.now(),
      status: 'queued',
      error: null,
      undoOf: undoOf ?? null,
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
      const uncertain = (o: Operation) => o.items.filter((i) => i.state === 'sending');
      if (unfinished.some((o) => uncertain(o).length > 0)) {
        try {
          const entries = await d.reconcileList();
          for (const o of unfinished) {
            const items = uncertain(o);
            settle(o, items, entries);
            requeueNotApplied(items);
          }
        } catch (e) {
          // Still unknown: continuing checks them first.
          for (const o of unfinished) if (uncertain(o).length > 0) o.error = serializeError(e);
        }
      }
      const paused: Operation[] = [];
      for (const o of unfinished) {
        if (o.items.some((i) => i.state === 'queued' || i.state === 'sending')) {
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
