// App state and actions. Owns the cached list, the view query, selection and custom order,
// and turns user actions into queue operations. React only renders this state.

import { createBackups, createHistory, backupToJson } from '../history/history';
import { discoverLists, type Seen } from '../lists/discovery';
import { extractVideoIds } from '../links/extract';
import { reconcileOrder, moveIds, restoreAt, dividerToken, dividerId, isDivider } from '../order/order';
import { DEFAULT_LAYOUT, nest, placeBefore, type ListLayout, type ListSort } from '../lists/tree';
import { createQueue } from '../queue/queue';
import { KEYS, listKey, listOrderKey, type KV } from '../store/kv';
import { MAX_SHARED_WATCHED, SHARED, getShared, setShared, type SharedBookmark, type SharedKey } from '../store/shared';
import { decodeOrder, encodeOrder, type OrderMoves } from '../order/compact';
import { createSync, type Sync } from '../sync/sync';
import { EMPTY_QUERY, applyView, cleanTag, type SortKey, type VideoNote, type ViewQuery } from '../view/query';
import { emptySelection, prune, selectAll, selectRange, setRange, toggle, type Selection } from '../view/selection';
import type { WatchLaterApi } from '../youtube/api';
import { serializeError, type SerializedWlmError } from '../youtube/errors';
import { isNotFound, type PlaylistsApi, type PlaylistSummary } from '../youtube/playlists';
import type { Entry } from '../youtube/types';
import type {
  Backup,
  CachedList,
  HistoryItem,
  HistoryRecord,
  KnownList,
  ListDraft,
  ListMove,
  OpItem,
  Operation,
  Row,
  SidebarList,
  Source,
} from './types';

export const WL_CAP = 5000;

/** The user's settings (saved as wlm.settings; new ones start at their defaults). */
export interface Settings {
  /** syncing Watch Later also checks every list (otherwise only the open one) */
  syncLists: boolean;
  /** dragging videos from Watch Later onto a list moves them out of Watch Later */
  dragMoves: boolean;
  /** the Add to list menu starts with "Also remove from Watch Later" on */
  moveByDefault: boolean;
  /** Grid or List, as last chosen */
  view: 'grid' | 'list';
  /** marking a video watched moves it to the archive list, out of Watch Later and the other lists */
  archiveWatched: boolean;
  /** the archive list; null: a list named "Watched" (made when first needed) */
  archiveListId: string | null;
}

/** The archive list's name when the user hasn't picked one. */
export const ARCHIVE_NAME = 'Watched';

/** The archive list, if it exists: the one chosen in settings, else the list named Watched. */
export function archiveListOf(s: Pick<AppState, 'lists' | 'settings'>): SidebarList | undefined {
  const chosen = s.settings.archiveListId;
  const picked = chosen !== null ? s.lists.find((l) => l.id === chosen) : undefined;
  return picked ?? s.lists.find((l) => l.title.toLocaleLowerCase('tr') === ARCHIVE_NAME.toLocaleLowerCase('tr'));
}

export const DEFAULT_SETTINGS: Settings = {
  syncLists: true,
  dragMoves: true,
  moveByDefault: false,
  view: 'grid',
  archiveWatched: true,
  archiveListId: null,
};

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
  /** the lists being checked after a sync: how far it got */
  listSync: { done: number; total: number } | null;
  settings: Settings;
  /** each list's own custom order: its entryIds and dividers (newest added on top by default) */
  listOrders: Record<string, string[]>;
  /** divider names by id; where they are is in the orders */
  dividers: Record<string, string>;
  /** how My lists is arranged: sublists, collapsed lists, sort */
  listLayout: ListLayout;
  /** lists imported from the user's other playlists (they have no marker) */
  imported: string[];
  /** videos the user marked as watched */
  watched: ReadonlySet<string>;
  /** the user's notes and tags, by videoId */
  notes: Readonly<Record<string, VideoNote>>;
}

/** A view's sort, remembered per view (Watch Later, each list, each draft). */
export type ViewPref = Pick<ViewQuery, 'sort' | 'desc'>;
/** Where a divider goes: before the video with this order id (videoId in Watch Later, entryId in a list), or at the top / bottom. */
export type DividerPlace = 'top' | 'bottom' | { before: string };

export interface AddResult {
  queued: string[];
  alreadyPresent: string[];
  notYouTube: string[];
  overCapacity: boolean;
}

/** Where addToLists puts videos: a list, a draft (created on YouTube now), or a new list by name. */
export type ListTarget = { listId: string } | { draftId: string } | { newName: string };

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
  setSettings(patch: Partial<Settings>): void;
  /**
   * Adds videos to lists, skipping videos already in each (a list never loaded is loaded first).
   * A draft or a new name creates the list on YouTube with these videos. A `group` (a triage
   * session) gathers its list changes into one history record.
   */
  addToLists(
    videoIds: string[],
    targets: ListTarget[],
    opts?: { removeFromWatchLater?: boolean; removeFromLists?: boolean; group?: string },
  ): Promise<{ queued: number } | { error: string }>;
  /** Removes entries from a list (a backup of the list is saved first). */
  removeFromList(listId: string, entryIds: string[], opts?: { group?: string }): Operation | null;
  /** An error text, or null when the rename is queued (or nothing changed). */
  renameList(id: string, name: string): string | null;
  /** Backs the list up, then deletes the playlist on YouTube. */
  deleteList(id: string): void;
  deleteImpact(id: string): { total: number; notInWatchLater: number };
  /** Adds videos back to Watch Later (from a list), with the 5,000 check. */
  addBack(videoIds: string[]): AddResult;
  /** Reorders a list on YouTube: the entries go to the top, the bottom, or before another entry. */
  moveInList(listId: string, entryIds: string[], to: 'top' | 'bottom' | { before: string }): void;
  /** Reorders a list's own custom order (local, like Watch Later's): `before` is an entryId or a divider. */
  moveInListOrder(listId: string, entryIds: string[], to: 'top' | 'bottom' | { before: string }): void;
  /** Adds a named divider to what is open (Watch Later or a list); returns its id. */
  addDivider(name: string, place: DividerPlace): string | null;
  renameDivider(id: string, name: string): void;
  deleteDivider(id: string): void;
  moveDivider(id: string, place: DividerPlace): void;
  /** My lists: sort, collapse, nest and place lists (local only). */
  setListSort(sort: ListSort, desc: boolean): void;
  toggleCollapsed(id: string): void;
  /** Pins a list to Home, or unpins it. */
  togglePinned(id: string): void;
  nestList(id: string, parent: string | null): void;
  placeListBefore(id: string, before: string): void;
  /** The user's playlists that aren't lists yet. */
  importable(): Promise<PlaylistSummary[] | { error: string }>;
  /** Makes these playlists lists (nothing is written to YouTube). */
  importLists(ids: string[]): Promise<{ imported: number } | { error: string }>;
  /** How full the storage synced to the user's other computers is (null: no sync). */
  syncUsage(): Promise<{ used: number; quota: number } | null>;
  /** Stops showing an imported list here (the playlist stays on YouTube). */
  forgetList(id: string): void;
  /** Marks videos watched (or not); with no `on`, watched unless they all already are. */
  markWatched(videoIds: string[], on?: boolean): void;
  /** Sets a video's note and tags (empty ones are removed). */
  setNote(videoId: string, note: VideoNote): void;
  /** Adds tags to several videos (or takes them off). */
  tagVideos(videoIds: string[], tags: string[], remove?: boolean): void;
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
  /** storage that follows the user to their other computers (Chrome sync); absent: none */
  shared?: KV;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  newId: () => string;
  writeDelayMs?: number;
  pollIntervalMs?: number;
}

const num = (n: number) => n.toLocaleString('en-US');
export const MAX_LIST_NAME = 60;
const plural = (n: number, word: string) => `${num(n)} ${word}${n === 1 ? '' : 's'}`;
/** YouTube's limit, for Watch Later and for every playlist */
export const LIST_CAP = 5000;
/** Watch Later's view doesn't depend on operations: one shared empty list keeps its memo valid. */
const NO_OPS: Operation[] = [];
const isActive = (op: Operation) => op.status === 'queued' || op.status === 'running' || op.status === 'paused';

/** A row for a video known only by its id and title. */
const placeholderEntry = (videoId: string, title: string): Entry => ({
  entryId: '',
  videoId,
  position: 0,
  title,
  channelName: null,
  channelId: null,
  durationSec: null,
  publishedText: null,
  progressPct: null,
  thumbnailUrl: null,
  isShort: false,
  available: true,
});
const onWatchLater = (op: Operation) => (op.playlistId ?? 'WL') === 'WL';
const isDone = (state: string) => state === 'confirmed' || state === 'already';

/** "Removed 2 of 3 — confirmed by YouTube · 1 already gone": what YouTube confirmed, said apart from what needed nothing. */
function outcomeMessage(op: Operation, verb: string, alreadyText: string, where = ''): string {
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
  return `${verb} ${num(confirmed)} of ${num(total)}${where ? ` ${where}` : ''}${notes.length > 0 ? ` — ${notes.join(' · ')}` : ''}`;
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
  const listSyncs = new Map<string, Sync>();
  /** triage sessions: an operation → the history record its session shares */
  const groupOf = new Map<string, string>();
  /** list removals: the list's entry order when they were asked for (undo puts videos back there) */
  const orderBeforeOf = new Map<string, string[]>();
  /** list removals: the list's custom order when they were asked for */
  const localOrderOf = new Map<string, string[]>();
  /** moves out of Watch Later: the removal → the list adds it waited for */
  const moveOf = new Map<string, { adds: string[]; where: string }>();
  /** list reorders: the order before and what moved (for their history record) */
  const reorderOf = new Map<string, { before: string[]; moved: HistoryItem[] }>();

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
    listSync: null,
    settings: DEFAULT_SETTINGS,
    listOrders: {},
    dividers: {},
    listLayout: DEFAULT_LAYOUT,
    imported: [],
    watched: new Set(),
    notes: {},
  };
  /** each view's last sort (saved as wlm.viewPrefs) */
  let viewPrefs: Record<string, ViewPref> = {};
  /** Watch Later's "Only the oldest" while a list is open */
  let wlOldestN: number | null = null;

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
  /** Saves Watch Later's custom order as it is now (a save queued earlier never writes an older one). */
  async function saveOrder(_order?: string[]): Promise<void> {
    later(async () => pushBookmarks());
    try {
      await d.kv.set(KEYS.order, state.customOrder);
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
    const r = reconcileOrder(opts.orderOverride ?? state.customOrder, list.entries);
    const { newIds } = r;
    const order = syncedOrder('wl', placeBookmarks('wl', r.order), list.entries);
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
    const active = queue.operations().filter(isActive);
    return known.map((l) => {
      const mine = active.filter((o) => o.playlistId === l.id);
      const deleting = mine.some((o) => o.kind === 'delete-list');
      const renaming = mine.find((o) => o.kind === 'rename-list');
      return {
        ...l,
        ...(renaming?.title !== undefined && !deleting ? { title: renaming.title } : {}),
        pending: deleting ? 'deleting' : renaming ? 'renaming' : null,
      };
    });
  }

  const listTitle = (id: string) => known.find((l) => l.id === id)?.title ?? 'the list';

  /** A video's details from Watch Later or any loaded list. */
  function detailsFor(videoId: string): Entry | undefined {
    const inWl = state.list?.entries.find((e) => e.videoId === videoId);
    if (inWl !== undefined) return inWl;
    for (const data of Object.values(state.listData)) {
      const e = data.entries.find((x) => x.videoId === videoId);
      if (e !== undefined) return e;
    }
    return undefined;
  }

  /** Saves a list's new copy and shows it. */
  async function saveListCopy(id: string, data: CachedList): Promise<void> {
    installList(id, data);
    await d.kv.set(listKey(id), data);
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
    reconcileListOrder(id, data);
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

  /** A list's custom order after its videos changed: new ones on top, newest first; gone ones out. */
  function reconcileListOrder(id: string, data: CachedList): void {
    const before = state.listOrders[id] ?? [];
    const order = syncedOrder(id, placeBookmarks(id, reconcileOrder(before, data.entries, { keyOf: (e) => e.entryId, newAt: 'bottom' }).order));
    if (order.length === before.length && order.every((x, i) => x === before[i])) return;
    setListOrder(id, order);
  }

  function setListOrder(id: string, order: string[]): void {
    set({ listOrders: { ...state.listOrders, [id]: order } });
    // the order as it is when the save runs: never an older one
    later(() => d.kv.set(listOrderKey(id), state.listOrders[id] ?? order));
    later(async () => pushBookmarks());
  }

  // ---- Sync with the user's other computers (Chrome sync) ----
  /** false until the synced values were read: nothing is written before, so nothing is overwritten */
  let sharedReady = false;
  /** what was last read from or written to sync, per key (JSON), to write only changes */
  const sharedSeen = new Map<string, string>();
  /** keys being written from here: until written, sync still holds their old value */
  const sharedWriting = new Map<string, number>();
  /** every bookmark line, as synced; lines are only dropped from it when deleted */
  let bookmarkMap: Record<string, SharedBookmark> = {};

  function pushShared(key: SharedKey, value: unknown): void {
    if (d.shared === undefined || !sharedReady) return;
    const json = JSON.stringify(value);
    if (sharedSeen.get(key) === json) return;
    sharedSeen.set(key, json);
    sharedWriting.set(key, (sharedWriting.get(key) ?? 0) + 1);
    const shared = d.shared;
    later(async () => {
      try {
        await setShared(shared, key, value);
      } catch (e) {
        sharedSeen.delete(key);
        set({ notice: `Couldn't sync to your other computers: ${serializeError(e).message}` });
      } finally {
        const n = (sharedWriting.get(key) ?? 1) - 1;
        if (n > 0) sharedWriting.set(key, n);
        else sharedWriting.delete(key);
      }
    });
  }

  /** Each bookmark line's place, read from the orders (lines in orders not loaded here keep theirs). */
  function pushBookmarks(): void {
    if (d.shared === undefined || !sharedReady) return;
    const next = { ...bookmarkMap };
    const scan = (scope: string, order: string[]) => {
      order.forEach((t, i) => {
        if (!isDivider(t)) return;
        const id = dividerId(t);
        const below = order.slice(i + 1).find((x) => !isDivider(x)) ?? null;
        next[id] = { name: state.dividers[id] ?? next[id]?.name ?? 'Bookmark', scope, before: below };
      });
    };
    // only views whose videos are here: an order still empty would put every line at the end
    if (state.list !== null) scan('wl', state.customOrder);
    for (const [id, order] of Object.entries(state.listOrders)) if (state.listData[id] !== undefined) scan(id, order);
    bookmarkMap = next;
    pushShared(SHARED.bookmarks, bookmarkMap);
  }

  /** An order with the synced bookmark lines of its view put in their places. */
  function placeBookmarks(scope: string, order: string[]): string[] {
    const mine = Object.entries(bookmarkMap).filter(([, b]) => b.scope === scope);
    if (mine.length === 0) return order;
    let out = order;
    for (const [id, b] of mine) {
      const token = dividerToken(id);
      const rest = out.filter((x) => x !== token);
      const there = out.indexOf(token);
      if (b.before !== null && rest.includes(b.before)) {
        // already right above that video (other lines may sit between): leave it
        const at = rest.indexOf(b.before);
        const below = out.indexOf(b.before);
        if (there !== -1 && there < below && out.slice(there + 1, below).every(isDivider)) continue;
        out = [...rest.slice(0, at), token, ...rest.slice(at)];
      } else if (b.before === null) {
        if (there !== -1 && out.slice(there + 1).every(isDivider)) continue;
        out = [...rest, token];
      } else if (there === -1) {
        // its video isn't here (yet): at the end for now
        out = [...rest, token];
      }
    }
    return out;
  }

  function saveNotes(notes: Record<string, VideoNote>): void {
    set({ notes });
    later(() => d.kv.set(KEYS.notes, notes));
    pushShared(SHARED.notes, notes);
  }

  /** custom orders as synced: each view's moves away from its default order */
  let orderMoves: Record<string, OrderMoves> = {};

  /** A view's default order: Watch Later in YouTube's order; a list newest added first. null: not loaded. */
  function defaultOrderOf(scope: string, wlEntries?: Entry[]): string[] | null {
    if (scope === 'wl') {
      const es = wlEntries ?? state.list?.entries;
      return es === undefined ? null : [...es].sort((a, b) => a.position - b.position).map((e) => e.videoId);
    }
    const data = state.listData[scope];
    return data === undefined ? null : [...data.entries].sort((a, b) => b.position - a.position).map((e) => e.entryId);
  }

  /** After the user reordered a view: its moves go to the other computers. */
  function pushOrder(scope: string): void {
    if (d.shared === undefined || !sharedReady) return;
    const defaults = defaultOrderOf(scope);
    const order = scope === 'wl' ? state.customOrder : state.listOrders[scope];
    if (defaults === null || order === undefined) return;
    const moves = encodeOrder(order, defaults);
    const next = { ...orderMoves };
    if (moves.length > 0) next[scope] = moves;
    else delete next[scope];
    orderMoves = next;
    pushShared(SHARED.orders, orderMoves);
  }

  /** A view's order as the other computers left it (its bookmark lines put back in). */
  function syncedOrder(scope: string, order: string[], wlEntries?: Entry[]): string[] {
    if (d.shared === undefined || !sharedReady || orderMoves[scope] === undefined) return order;
    const defaults = defaultOrderOf(scope, wlEntries);
    if (defaults === null) return order;
    const lines = order.filter(isDivider);
    let out = decodeOrder(orderMoves[scope] ?? [], defaults);
    // this computer's lines: back above the same video they were above
    for (const t of lines) {
      const i = order.indexOf(t);
      const below = order.slice(i + 1).find((x) => !isDivider(x));
      const at = below === undefined ? -1 : out.indexOf(below);
      out = at === -1 ? [...out, t] : [...out.slice(0, at), t, ...out.slice(at)];
    }
    return placeBookmarks(scope, out);
  }

  /** Puts the synced orders into every loaded view. */
  function applySyncedOrders(): void {
    if (state.list !== null) {
      const next = syncedOrder('wl', state.customOrder);
      if (next.join() !== state.customOrder.join()) {
        set({ customOrder: next });
        later(() => d.kv.set(KEYS.order, next));
      }
    }
    for (const [id, order] of Object.entries(state.listOrders)) {
      if (state.listData[id] === undefined) continue;
      const next = syncedOrder(id, order);
      if (next.join() !== order.join()) {
        set({ listOrders: { ...state.listOrders, [id]: next } });
        later(() => d.kv.set(listOrderKey(id), next));
      }
    }
  }

  /** Reads what the other computers synced and uses it; the first time, sends up what is here if sync is empty. */
  async function pullShared(): Promise<void> {
    const shared = d.shared;
    if (shared === undefined) return;
    let values: Partial<Record<SharedKey, unknown>>;
    try {
      const keys = Object.values(SHARED);
      const got = await Promise.all(keys.map((k) => getShared<unknown>(shared, k)));
      values = Object.fromEntries(keys.map((k, i) => [k, got[i]]));
    } catch (e) {
      set({ notice: `Couldn't read what your other computers synced: ${serializeError(e).message}` });
      return;
    }
    /** keys sync has at all */
    const had = new Set(Object.entries(values).flatMap(([k, v]) => (v !== undefined ? [k] : [])));
    // first: this computer joins sync for the first time ever (it merges instead of taking sync's values)
    const first = !sharedReady && (await d.kv.get<boolean>(KEYS.syncJoined)) !== true;
    // only what changed since the last look (when starting: everything)
    const starting = !sharedReady;
    for (const [k, v] of Object.entries(values)) {
      if (v === undefined) continue;
      // our own newer value is still on its way: what sync has now is older
      if (sharedWriting.has(k)) {
        values[k as SharedKey] = undefined;
        continue;
      }
      const json = JSON.stringify(v);
      if (!starting && sharedSeen.get(k) === json) values[k as SharedKey] = undefined;
      sharedSeen.set(k, json);
    }

    // Joining sync the first time merges: a computer with nothing set up never wipes out one that has
    // (a fresh install would otherwise send up empty values that every other computer then takes).
    const isDefault = (v: unknown, def: unknown) => JSON.stringify(v) === JSON.stringify(def);
    const settings = values[SHARED.settings] as Partial<Settings> | undefined;
    if (settings !== undefined && !(first && isDefault({ ...DEFAULT_SETTINGS, ...settings }, DEFAULT_SETTINGS))) {
      set({ settings: { ...DEFAULT_SETTINGS, ...settings } });
      later(() => d.kv.set(KEYS.settings, state.settings));
    }
    const prefs = values[SHARED.viewPrefs] as Record<string, ViewPref> | undefined;
    if (prefs !== undefined) {
      viewPrefs = { ...viewPrefs, ...prefs };
      set({ query: { ...state.query, ...prefFor(state.source) } });
      later(() => d.kv.set(KEYS.viewPrefs, viewPrefs));
    }
    const layout = values[SHARED.listLayout] as Partial<ListLayout> | undefined;
    if (layout !== undefined) {
      const remote = { ...DEFAULT_LAYOUT, ...layout };
      const local = state.listLayout;
      const merged: ListLayout = first
        ? {
            sort: remote.sort === DEFAULT_LAYOUT.sort && !remote.desc ? local.sort : remote.sort,
            desc: remote.sort === DEFAULT_LAYOUT.sort && !remote.desc ? local.desc : remote.desc,
            parent: { ...local.parent, ...remote.parent },
            collapsed: [...new Set([...local.collapsed, ...remote.collapsed])],
            order: remote.order.length > 0 ? remote.order : local.order,
            pinned: [...new Set([...remote.pinned, ...local.pinned])],
          }
        : remote;
      set({ listLayout: merged });
      later(() => d.kv.set(KEYS.listLayout, state.listLayout));
    }
    const imported = values[SHARED.importedLists] as string[] | undefined;
    if (imported !== undefined) {
      // imported elsewhere: lists here too (found by the next look at the playlists)
      for (const id of imported) if (seen[id] === 'other') delete seen[id];
      set({ imported: [...new Set([...state.imported, ...imported])] });
      later(() => d.kv.set(KEYS.importedLists, state.imported));
    }
    const watched = values[SHARED.watched] as string[] | undefined;
    if (watched !== undefined) {
      const next = first ? new Set([...state.watched, ...watched]) : new Set(watched);
      set({ watched: next });
      later(() => d.kv.set(KEYS.watched, [...next]));
    }
    const notes = values[SHARED.notes] as Record<string, VideoNote> | undefined;
    if (notes !== undefined) {
      // the first time, this computer's notes join the synced ones
      const merged = first ? { ...state.notes, ...notes } : notes;
      set({ notes: merged });
      later(() => d.kv.set(KEYS.notes, merged));
    }
    const marks = values[SHARED.bookmarks] as Record<string, SharedBookmark> | undefined;
    if (marks !== undefined) {
      bookmarkMap = { ...marks };
      // lines deleted elsewhere leave (the first time, this computer's own lines join instead);
      // names and places follow the other computers
      const keep = (id: string) => first || marks[id] !== undefined;
      const drop = (order: string[]) => order.filter((t) => !isDivider(t) || keep(dividerId(t)));
      const names = { ...state.dividers };
      for (const [id, b] of Object.entries(marks)) names[id] = b.name;
      for (const id of Object.keys(names)) if (!keep(id)) delete names[id];
      setDividerNames(names);
      const wlOrder = placeBookmarks('wl', drop(state.customOrder));
      if (wlOrder.join() !== state.customOrder.join()) {
        set({ customOrder: wlOrder });
        later(() => d.kv.set(KEYS.order, wlOrder));
      }
      for (const [id, order] of Object.entries(state.listOrders)) {
        const next = placeBookmarks(id, drop(order));
        if (next.join() !== order.join()) {
          set({ listOrders: { ...state.listOrders, [id]: next } });
          later(() => d.kv.set(listOrderKey(id), next));
        }
      }
    }

    const orders = values[SHARED.orders] as Record<string, OrderMoves> | undefined;
    sharedReady = true;
    if (orders !== undefined) {
      // the first time, views sync has no order for keep this computer's (sent up below)
      const localOnly = first ? Object.keys(state.listOrders).concat('wl').filter((s) => orders[s] === undefined) : [];
      orderMoves = orders;
      applySyncedOrders();
      for (const scope of localOnly) pushOrder(scope);
    }
    if (first) {
      // what this computer adds goes up (each only when it differs from what sync has)
      pushShared(SHARED.settings, state.settings);
      pushShared(SHARED.viewPrefs, viewPrefs);
      pushShared(SHARED.listLayout, state.listLayout);
      pushShared(SHARED.importedLists, state.imported);
      pushShared(SHARED.watched, [...state.watched].slice(-MAX_SHARED_WATCHED));
      // only sent when it differs from what sync has (this computer's notes joined in)
      pushShared(SHARED.notes, state.notes);
      // the first time, also this computer's own lines (sync may have others already)
      pushBookmarks();
      later(() => d.kv.set(KEYS.syncJoined, true));
      if (orders === undefined) {
        // sync has no orders yet: this computer's go up
        if (state.list !== null) pushOrder('wl');
        for (const id of Object.keys(state.listOrders)) pushOrder(id);
      }
    } else if (starting) {
      // whatever sync doesn't have at all (new in this version, say) goes up from here
      if (!had.has(SHARED.settings)) pushShared(SHARED.settings, state.settings);
      if (!had.has(SHARED.viewPrefs)) pushShared(SHARED.viewPrefs, viewPrefs);
      if (!had.has(SHARED.listLayout)) pushShared(SHARED.listLayout, state.listLayout);
      if (!had.has(SHARED.importedLists)) pushShared(SHARED.importedLists, state.imported);
      if (!had.has(SHARED.watched)) pushShared(SHARED.watched, [...state.watched].slice(-MAX_SHARED_WATCHED));
      if (!had.has(SHARED.notes)) pushShared(SHARED.notes, state.notes);
      if (!had.has(SHARED.bookmarks)) pushBookmarks();
      if (!had.has(SHARED.orders)) {
        if (state.list !== null) pushOrder('wl');
        for (const id of Object.keys(state.listOrders)) pushOrder(id);
      }
    }
  }

  const viewKey = (s: Source) => (s.kind === 'wl' || s.kind === 'home' ? s.kind : s.id);
  const defaultPref = (s: Source): ViewPref => ({ sort: s.kind === 'wl' ? 'youtube' : 'custom', desc: false });
  const SORT_KEYS: SortKey[] = ['youtube', 'custom', 'title', 'channel', 'duration', 'published'];
  function prefFor(s: Source): ViewPref {
    const p = viewPrefs[viewKey(s)];
    return p !== undefined && SORT_KEYS.includes(p.sort) ? { sort: p.sort, desc: p.desc === true } : defaultPref(s);
  }

  function setListLayout(layout: ListLayout): void {
    if (layout === state.listLayout) return;
    set({ listLayout: layout });
    later(() => d.kv.set(KEYS.listLayout, layout));
    pushShared(SHARED.listLayout, layout);
  }

  function setDividerNames(names: Record<string, string>): void {
    set({ dividers: names });
    later(() => d.kv.set(KEYS.dividers, names));
    later(async () => pushBookmarks());
  }

  /** The order holding this divider: Watch Later's, or a list's. */
  function orderWithDivider(id: string): { listId: string | null; order: string[] } | null {
    const token = dividerToken(id);
    if (state.customOrder.includes(token)) return { listId: null, order: state.customOrder };
    for (const [listId, order] of Object.entries(state.listOrders)) if (order.includes(token)) return { listId, order };
    return null;
  }

  function putOrder(listId: string | null, order: string[]): void {
    if (listId === null) {
      set({ customOrder: order });
      void saveOrder(order);
    } else setListOrder(listId, order);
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
    const listOrders = Object.fromEntries(Object.entries(state.listOrders).filter(([id]) => !gone.has(id)));
    set({ listData, listOrders });
    if (state.imported.some((id) => gone.has(id))) {
      set({ imported: state.imported.filter((id) => !gone.has(id)) });
      later(() => d.kv.set(KEYS.importedLists, state.imported));
      pushShared(SHARED.importedLists, state.imported);
    }
    if (state.source.kind === 'list' && gone.has(state.source.id)) showSource({ kind: 'wl' });
    setKnown(known.filter((l) => !gone.has(l.id)));
  }

  /** Switches the view at once (loading is separate): clears the selection and uses the view's last sort. */
  function showSource(source: Source): void {
    let query = { ...state.query, ...prefFor(source) };
    if (state.source.kind === 'wl' && source.kind !== 'wl') wlOldestN = state.query.oldestN;
    query = { ...query, oldestN: source.kind === 'wl' ? (state.source.kind === 'wl' ? state.query.oldestN : wlOldestN) : null };
    set({ source, query, selection: emptySelection });
  }

  /** Discovery: lists keep their sidebar order; new ones go last; dropped ones leave. */
  async function refreshLists(full: boolean): Promise<void> {
    if (playlists === undefined) return;
    try {
      const knownAtStart = new Set(known.map((l) => l.id));
      // a full look reads every playlist again, but keeps the known lists (listings lag behind)
      const input = full ? Object.fromEntries(Object.entries(seen).filter(([, kind]) => kind === 'list')) : seen;
      const r = await discoverLists(playlists, input, new Set(state.imported));
      // lists created while it ran are lists, whatever it read during their creation
      for (const l of known) if (!knownAtStart.has(l.id)) r.seen[l.id] = 'list';
      seen = r.seen;
      const found = new Map(r.lists.map((l) => [l.id, l]));
      dropLists(known.filter((l) => knownAtStart.has(l.id) && !found.has(l.id)).map((l) => l.id));
      setKnown([...known.map((l) => found.get(l.id) ?? l), ...r.lists.filter((l) => !known.some((k) => k.id === l.id))]);
      noteAuth(null);
    } catch (e) {
      noteAuth(serializeError(e).name);
      set({ notice: `Couldn't refresh your lists: ${serializeError(e).message}` });
      return;
    }
    await syncLists();
  }

  /** Checks every list (or only the open one, if the setting is off): a quick check, a full load when changed. */
  async function syncLists(): Promise<void> {
    const open = state.source;
    const ids = state.settings.syncLists ? known.map((l) => l.id) : open.kind === 'list' ? [open.id] : [];
    if (ids.length === 0) return;
    const failed: Array<{ title: string; message: string }> = [];
    set({ listSync: { done: 0, total: ids.length } });
    try {
      for (const [i, id] of ids.entries()) {
        if (!known.some((l) => l.id === id)) continue;
        try {
          await exclusive(() => loadList(id, 'check'));
        } catch (e) {
          if (isNotFound(e)) dropLists([id]);
          else failed.push({ title: listTitle(id), message: serializeError(e).message });
        }
        set({ listSync: { done: i + 1, total: ids.length } });
      }
    } finally {
      set({ listSync: null });
    }
    if (failed.length > 0) set({ notice: `Couldn't sync ${failed.map((f) => f.title).join(', ')}: ${failed[0]!.message}` });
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
      const group = backupGroupOf.get(op.id);
      if (group !== undefined && backedUpGroups.has(group)) return;
      if (onWatchLater(op)) {
        if (state.list === null) return;
        await backups.save(state.list.entries, op.label);
      } else {
        const data = state.listData[op.playlistId!];
        if (data === undefined) return;
        await backups.save(data.entries, op.label);
      }
      if (group !== undefined) backedUpGroups.add(group);
      set({ backups: await backups.list() });
    },
    exclusive,
    isImported: (id) => state.imported.includes(id),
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
      if (op.kind !== 'remove' || !onWatchLater(op) || (op.status !== 'queued' && op.status !== 'running')) continue;
      for (const item of op.items) if ((item.state === 'queued' || item.state === 'sending') && item.entryId) pending.add(item.entryId);
    }
    set({ operations, pendingRemoval: pending, ...(playlists !== undefined ? { lists: sidebarLists() } : {}) });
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
    if (op.kind === 'create-list') await finishedCreate(op);
    else if (op.kind === 'rename-list') await finishedRename(op);
    else if (op.kind === 'delete-list') await finishedDelete(op);
    else if (op.kind === 'reorder-list') await finishedReorder(op);
    else if (!onWatchLater(op)) await finishedListEdit(op);
    else if (op.kind === 'remove') await finishedRemove(op);
    else await finishedAdd(op);
    set({ history: await history.list() });
  }

  const historyItems = (items: OpItem[]): HistoryItem[] =>
    items.map((i) => ({ videoId: i.videoId, entryId: i.entryId, title: i.title, customIndex: null }));

  /** A list add or removal: one history record, or the triage session's shared one. */
  async function recordListEdit(op: Operation, kind: 'list-add' | 'list-remove', items: HistoryItem[]): Promise<void> {
    const pid = op.playlistId!;
    const title = listTitle(pid);
    const group = groupOf.get(op.id);
    // a triage session keeps one record per list and kind
    const recordId = group !== undefined ? `${group}:${kind}:${pid}` : op.id;
    const prev = group !== undefined ? (await history.list()).find((r) => r.opId === recordId) : undefined;
    const all = [...(prev?.items ?? []), ...items];
    const label =
      group === undefined ? op.label : kind === 'list-add' ? `Add ${plural(all.length, 'video')} to ${title}` : `Remove ${plural(all.length, 'video')} from ${title}`;
    await history.put({
      opId: recordId,
      kind,
      at: d.now(),
      label,
      items: all,
      orderBefore: prev?.orderBefore ?? (kind === 'list-remove' ? (orderBeforeOf.get(op.id) ?? null) : null),
      ...(kind === 'list-remove' && (prev?.localOrderBefore ?? localOrderOf.get(op.id)) !== undefined
        ? { localOrderBefore: prev?.localOrderBefore ?? localOrderOf.get(op.id)! }
        : {}),
      undone: false,
      list: { playlistId: pid, title },
    });
  }

  /** Where re-added videos go: before the entry that followed each one, if it's still there. */
  function movesBack(rec: HistoryRecord, op: Operation, data: CachedList | undefined): ListMove[] {
    const before = rec.orderBefore ?? [];
    if (data === undefined) return [];
    const removed = new Set(rec.items.map((i) => i.entryId));
    const newIdOf = new Map(op.items.filter((i) => isDone(i.state) && i.entryId !== null).map((i) => [i.videoId, i.entryId!]));
    const present = new Set(data.entries.map((e) => e.entryId));
    const moves: ListMove[] = [];
    before.forEach((oldId, idx) => {
      const item = rec.items.find((i) => i.entryId === oldId);
      const newId = item && newIdOf.get(item.videoId);
      if (newId === undefined) return;
      const next = before.slice(idx + 1).find((x) => !removed.has(x) && present.has(x));
      if (next !== undefined) moves.push({ entryId: newId, before: next });
    });
    return moves;
  }

  /** Undoing a list removal: the re-added videos go back to their old places in the list's custom order. */
  function restoreLocalPlaces(rec: HistoryRecord, op: Operation, pid: string): void {
    const before = rec.localOrderBefore;
    const order = state.listOrders[pid];
    if (before === undefined || order === undefined) return;
    const newIdOf = new Map(op.items.filter((i) => isDone(i.state) && i.entryId !== null).map((i) => [i.videoId, i.entryId!]));
    const placed = new Map<string, string>();
    for (const item of rec.items) {
      const n = newIdOf.get(item.videoId);
      if (n !== undefined && item.entryId !== null) placed.set(item.entryId, n);
    }
    if (placed.size === 0) return;
    const moving = new Set(placed.values());
    const rest = order.filter((x) => !moving.has(x));
    const present = new Set(rest);
    // walk the old order: kept ids where they are, re-added ones in their old spots
    const out: string[] = [];
    for (const id of before) {
      if (placed.has(id)) out.push(placed.get(id)!);
      else if (present.has(id)) out.push(id);
    }
    // anything that came in since stays on top, in its order
    const inOut = new Set(out);
    setListOrder(pid, [...rest.filter((x) => !inOut.has(x)), ...out]);
    pushOrder(pid);
  }

  async function finishedListEdit(op: Operation): Promise<void> {
    const pid = op.playlistId!;
    const title = listTitle(pid);
    const isAdd = op.kind === 'add';
    const data = state.listData[pid];
    if (data !== undefined) {
      if (isAdd) {
        const have = new Set(data.entries.map((e) => e.entryId));
        const fresh = op.items.filter((i) => i.state === 'confirmed' && i.entryId !== null && !have.has(i.entryId));
        const details = fresh.map((i) => detailsFor(i.videoId));
        if (op.items.some((i) => i.state === 'already') || details.some((x) => x === undefined)) {
          await exclusive(() => loadList(pid, 'full')).catch(() => {});
        } else if (fresh.length > 0) {
          // new videos land at the bottom of a playlist
          const added = fresh.map((i, k) => ({ ...details[k]!, entryId: i.entryId!, position: data.entries.length + k }));
          await saveListCopy(pid, { ...data, entries: [...data.entries, ...added], totalCount: data.totalCount + added.length });
        }
      } else {
        const gone = new Set(op.items.filter((i) => isDone(i.state)).map((i) => i.entryId));
        const entries = data.entries.filter((e) => !gone.has(e.entryId)).map((e, i) => ({ ...e, position: i }));
        if (entries.length !== data.entries.length) {
          await saveListCopy(pid, { ...data, entries, totalCount: data.totalCount - (data.entries.length - entries.length) });
        }
      }
    }
    const confirmed = op.items.filter((i) => i.state === 'confirmed');
    if (op.undoOf === null) {
      if (confirmed.length > 0) await recordListEdit(op, isAdd ? 'list-add' : 'list-remove', historyItems(confirmed));
    } else {
      const rec = (await history.list()).find((r) => r.opId === op.undoOf);
      if (rec?.kind === 'list-remove' && isAdd) {
        restoreLocalPlaces(rec, op, pid);
        const moves = movesBack(rec, op, state.listData[pid]);
        if (moves.length > 0) queue.enqueueList({ kind: 'reorder-list', label: `Undo: reorder ${title}`, playlistId: pid, moves, undoOf: rec.opId });
      }
      if (op.status === 'done') await history.markUndone(op.undoOf);
    }
    const verb = op.undoOf !== null ? (isAdd ? 'Undo: restored' : 'Undo: removed') : isAdd ? 'Added' : 'Removed';
    const notice = outcomeMessage(op, verb, isAdd ? 'already in the list' : 'already gone', `${isAdd ? 'to' : 'from'} ${title}`);
    set({ notice: op.error?.details?.notFound === true ? `${title}: ${op.error.message}` : notice, noticeOpId: op.id });
  }

  async function finishedCreate(op: Operation): Promise<void> {
    const id = op.createdPlaylistId;
    const title = op.title!;
    const key = title.toLocaleLowerCase('tr');
    const draft =
      state.drafts.find((x) => x.creatingOpId === op.id) ??
      (id !== undefined ? state.drafts.find((x) => x.creatingOpId === undefined && x.name.toLocaleLowerCase('tr') === key) : undefined);
    // made, once YouTube confirmed it (name and marker), even if some of its videos still failed
    const ok = id !== undefined && (op.error === null || op.items.some((i) => isDone(i.state)));
    if (!ok) {
      // not made: the draft is a plain draft again
      if (draft !== undefined && id === undefined) setDrafts(state.drafts.map((x) => (x.id === draft.id ? { id: x.id, name: x.name } : x)));
      set({ notice: `Couldn't create ${title}: ${op.error?.message ?? 'not confirmed by YouTube'}`, noticeOpId: op.id });
      return;
    }
    seen[id] = 'list';
    const count = state.listData[id]?.totalCount ?? op.items.filter((i) => isDone(i.state)).length;
    setKnown([...known.filter((l) => l.id !== id), { id, title, privacy: 'PRIVATE', count }]);
    if (draft !== undefined) {
      setDrafts(state.drafts.filter((x) => x.id !== draft.id));
      if (state.source.kind === 'draft' && state.source.id === draft.id) set({ source: { kind: 'list', id } });
    }
    const done = op.items.filter((i) => isDone(i.state));
    if (op.undoOf === null) {
      await history.put({
        opId: op.id,
        kind: 'list-create',
        at: d.now(),
        label: op.label,
        items: historyItems(done),
        orderBefore: null,
        undone: false,
        list: { playlistId: id, title },
      });
    } else {
      await history.markUndone(op.undoOf);
    }
    set({ notice: `${op.undoOf !== null ? 'Undo: recreated' : 'Created'} ${title} with ${plural(done.length, 'video')}`, noticeOpId: op.id });
  }

  async function finishedRename(op: Operation): Promise<void> {
    const pid = op.playlistId!;
    if (op.status !== 'done') {
      set({ lists: sidebarLists(), notice: `Couldn't rename ${listTitle(pid)}: ${op.error?.message ?? 'not confirmed by YouTube'}`, noticeOpId: op.id });
      return;
    }
    const before = op.previousTitle ?? listTitle(pid);
    setKnown(known.map((l) => (l.id === pid ? { ...l, title: op.title! } : l)));
    if (op.undoOf === null) {
      await history.put({
        opId: op.id,
        kind: 'list-rename',
        at: d.now(),
        label: op.label,
        items: [],
        orderBefore: null,
        undone: false,
        list: { playlistId: pid, title: op.title!, previousTitle: before },
      });
    } else {
      await history.markUndone(op.undoOf);
    }
    set({ notice: `${op.undoOf !== null ? 'Undo: renamed' : 'Renamed'} ${before} to ${op.title!}`, noticeOpId: op.id });
  }

  async function finishedDelete(op: Operation): Promise<void> {
    const pid = op.playlistId!;
    const title = listTitle(pid);
    if (op.status !== 'done') {
      set({ lists: sidebarLists(), notice: `Couldn't delete ${title}: ${op.error?.message ?? 'not confirmed by YouTube'}`, noticeOpId: op.id });
      return;
    }
    const entries = state.listData[pid]?.entries ?? [];
    if (op.undoOf === null) {
      await history.put({
        opId: op.id,
        kind: 'list-delete',
        at: d.now(),
        label: op.label,
        items: entries.map((e) => ({ videoId: e.videoId, entryId: e.entryId, title: e.title, customIndex: null })),
        orderBefore: null,
        undone: false,
        list: { playlistId: pid, title },
      });
    } else {
      await history.markUndone(op.undoOf);
    }
    dropLists([pid]);
    set({ notice: `${op.undoOf !== null ? 'Undo: deleted' : 'Deleted'} ${title}`, noticeOpId: op.id });
  }

  async function finishedReorder(op: Operation): Promise<void> {
    const pid = op.playlistId!;
    if (op.status !== 'done') {
      set({ notice: `Couldn't reorder ${listTitle(pid)}: ${op.error?.message ?? 'not confirmed by YouTube'}`, noticeOpId: op.id });
      return;
    }
    const info = reorderOf.get(op.id);
    if (op.undoOf !== null) await history.markUndone(op.undoOf);
    else if (info !== undefined) {
      await history.put({
        opId: op.id,
        kind: 'list-reorder',
        at: d.now(),
        label: op.label,
        items: info.moved,
        orderBefore: info.before,
        undone: false,
        list: { playlistId: pid, title: listTitle(pid) },
      });
    }
  }

  /** Moves that turn a list's order into `target`, moving only the entries in `moved`. */
  function movesTo(target: string[], moved: Set<string>): ListMove[] {
    const firstFixed = target.find((id) => !moved.has(id));
    const moves: ListMove[] = [];
    target.forEach((id, i) => {
      if (!moved.has(id)) return;
      if (i > 0) moves.push({ entryId: id, after: target[i - 1]! });
      else if (firstFixed !== undefined) moves.push({ entryId: id, before: firstFixed });
    });
    return moves;
  }

  /** Queues a list reorder; recorded for undo unless it is an undo itself. */
  function reorderList(listId: string, target: string[], moved: Set<string>, label: string, undoOf?: string): boolean {
    const data = state.listData[listId];
    if (data === undefined) return false;
    const current = data.entries.map((e) => e.entryId);
    if (current.length === target.length && current.every((id, i) => id === target[i])) return false;
    const moves = movesTo(target, moved);
    if (moves.length === 0) return false;
    const op = queue.enqueueList({ kind: 'reorder-list', label, playlistId: listId, moves, ...(undoOf !== undefined ? { undoOf } : {}) });
    const byId = new Map(data.entries.map((e) => [e.entryId, e]));
    reorderOf.set(op.id, {
      before: current,
      moved: current.filter((id) => moved.has(id)).map((id) => ({ videoId: byId.get(id)!.videoId, entryId: id, title: byId.get(id)!.title, customIndex: null })),
    });
    return true;
  }

  /** Adds to Watch Later with the 5,000 check; videos already there (or on their way) are left. */
  function addVideoIds(ids: string[], notYouTube: string[], label: (n: number) => string, extra: { thenAddToList?: string } = {}): AddResult {
    const present = new Set(state.list?.entries.map((e) => e.videoId) ?? []);
    for (const op of state.operations) {
      if (op.kind === 'add' && onWatchLater(op) && (op.status === 'queued' || op.status === 'running')) for (const i of op.items) present.add(i.videoId);
    }
    const queued = ids.filter((id) => !present.has(id));
    const alreadyPresent = ids.filter((id) => present.has(id));
    const overCapacity = state.list !== null && projectedCount() + queued.length > WL_CAP;
    if (overCapacity) return { queued: [], alreadyPresent, notYouTube, overCapacity };
    if (queued.length > 0) {
      queue.enqueueList({
        kind: 'add',
        label: label(queued.length),
        items: queued.map((videoId) => ({ videoId, entryId: null, title: detailsFor(videoId)?.title ?? videoId, state: 'queued' })),
        ...extra,
      });
    }
    return { queued, alreadyPresent, notYouTube, overCapacity };
  }

  /** Backs the list up (loading it if needed), then queues its deletion. */
  async function deleteListNow(id: string, undoOf?: string): Promise<void> {
    const l = known.find((x) => x.id === id);
    if (l === undefined) return;
    try {
      const data = state.listData[id] ?? (await exclusive(() => loadList(id, 'check')));
      await backups.save(data.entries, `Delete list ${l.title}`);
      set({ backups: await backups.list() });
    } catch (e) {
      if (undoOf !== undefined) undoing.delete(undoOf);
      set({ notice: `Couldn't back up ${l.title}, so it wasn't deleted: ${serializeError(e).message}` });
      return;
    }
    queue.enqueueList({ kind: 'delete-list', label: `Delete list ${l.title}`, playlistId: id, ...(undoOf !== undefined ? { undoOf } : {}) });
  }

  /** Videos waiting to be added to a playlist. */
  function pendingAdds(playlistId: string): Set<string> {
    const ids = new Set<string>();
    for (const op of queue.operations()) {
      if (op.kind !== 'add' || (op.playlistId ?? 'WL') !== playlistId || !isActive(op)) continue;
      for (const i of op.items) if (i.state === 'queued' || i.state === 'sending') ids.add(i.videoId);
    }
    return ids;
  }

  /** A create-list for a new or drafted list; the draft shows "Creating…" meanwhile. */
  function createWithDraft(name: string, items: OpItem[], draftId: string | null, undoOf?: string): Operation {
    const op = queue.enqueueList({ kind: 'create-list', label: `Create list ${name}`, title: name, items, ...(undoOf !== undefined ? { undoOf } : {}) });
    setDrafts(
      draftId !== null
        ? state.drafts.map((x) => (x.id === draftId ? { ...x, creatingOpId: op.id } : x))
        : [...state.drafts, { id: `draft-${d.newId()}`, name, creatingOpId: op.id }],
    );
    return op;
  }

  function undoList(rec: HistoryRecord, nothing: () => void): void {
    const pid = rec.list!.playlistId;
    const title = known.find((l) => l.id === pid)?.title ?? rec.list!.title;
    const data = state.listData[pid];
    switch (rec.kind) {
      case 'list-add': {
        const ids = new Set(rec.items.map((i) => i.entryId));
        const source = data !== undefined ? data.entries.filter((e) => ids.has(e.entryId)) : rec.items.filter((i) => i.entryId !== null);
        const items: OpItem[] = source.map((e) => ({ videoId: e.videoId, entryId: e.entryId, title: e.title, state: 'queued' }));
        if (items.length === 0) return nothing();
        undoing.add(rec.opId);
        queue.enqueueList({ kind: 'remove', label: `Undo: remove ${plural(items.length, 'video')} from ${title}`, playlistId: pid, items, undoOf: rec.opId });
        return;
      }
      case 'list-remove': {
        const present = new Set((data?.entries ?? []).map((e) => e.videoId));
        const toAdd = rec.items.filter((i) => !present.has(i.videoId));
        if (toAdd.length === 0) return nothing();
        undoing.add(rec.opId);
        queue.enqueueList({
          kind: 'add',
          label: `Undo: re-add ${plural(toAdd.length, 'video')} to ${title}`,
          playlistId: pid,
          items: toAdd.map((i) => ({ videoId: i.videoId, entryId: null, title: i.title, state: 'queued' })),
          undoOf: rec.opId,
        });
        return;
      }
      case 'list-create':
        if (!known.some((l) => l.id === pid)) return nothing();
        undoing.add(rec.opId);
        later(() => deleteListNow(pid, rec.opId));
        return;
      case 'list-rename': {
        const back = rec.list!.previousTitle;
        if (back === undefined || title === back) return nothing();
        undoing.add(rec.opId);
        queue.enqueueList({ kind: 'rename-list', label: `Undo: rename list ${title} to ${back}`, playlistId: pid, title: back, previousTitle: title, undoOf: rec.opId });
        return;
      }
      case 'list-delete': {
        const error = validateName(rec.list!.title);
        if (error !== null) {
          set({ notice: `Can't bring back ${rec.list!.title}: ${error} Rename the other one first.` });
          return;
        }
        undoing.add(rec.opId);
        const items: OpItem[] = rec.items.map((i) => ({ videoId: i.videoId, entryId: null, title: i.title, state: 'queued' }));
        createWithDraft(rec.list!.title, items, null, rec.opId);
        return;
      }
      case 'list-reorder': {
        if (data === undefined) return nothing();
        const before = rec.orderBefore ?? [];
        const moved = new Set(rec.items.map((i) => i.entryId).filter((id): id is string => id !== null));
        const target = data.entries.map((e) => e.entryId).filter((id) => !moved.has(id));
        for (const m of before) {
          if (!moved.has(m) || !data.entries.some((e) => e.entryId === m)) continue;
          const prev = before.slice(0, before.indexOf(m)).reverse().find((x) => target.includes(x));
          target.splice(prev === undefined ? 0 : target.indexOf(prev) + 1, 0, m);
        }
        if (!reorderList(pid, target, moved, `Undo: reorder ${title}`, rec.opId)) return nothing();
        undoing.add(rec.opId);
        return;
      }
      case 'move': {
        // back to Watch Later first; the list entries are removed only once that is done
        const inWl = new Set((state.list?.entries ?? []).map((e) => e.videoId));
        const toAdd = rec.items.filter((i) => !inWl.has(i.videoId));
        if (projectedCount() + toAdd.length > WL_CAP) {
          set({ notice: `Undo would take Watch Later over ${num(WL_CAP)} videos — nothing re-added.` });
          return;
        }
        undoing.add(rec.opId);
        const back =
          toAdd.length > 0
            ? queue.enqueueAdd(toAdd.map((i) => ({ videoId: i.videoId, title: i.title })), `Undo: re-add ${plural(toAdd.length, 'video')}`, rec.opId)
            : null;
        for (const a of rec.list!.added ?? []) {
          const entries = state.listData[a.playlistId]?.entries ?? [];
          const items: OpItem[] = a.entryIds.map((entryId) => {
            const e = entries.find((x) => x.entryId === entryId);
            return { videoId: e?.videoId ?? '', entryId, title: e?.title ?? '', state: 'queued' };
          });
          queue.enqueueList({
            kind: 'remove',
            label: `Undo: remove ${plural(items.length, 'video')} from ${listTitle(a.playlistId)}`,
            playlistId: a.playlistId,
            items,
            undoOf: rec.opId,
            ...(back !== null ? { dependsOn: [back.id] } : {}),
          });
        }
        return;
      }
      default:
        return;
    }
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
      const move = moveOf.get(op.id);
      if (op.undoOf === null && removed.length > 0 && move !== undefined) {
        await recordMove(op, removed, move.adds);
      } else if (op.undoOf === null && removed.length > 0) {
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
    const move = moveOf.get(op.id);
    let notice = outcomeMessage(op, op.undoOf !== null ? 'Undo: removed' : 'Removed', 'already gone');
    if (op.error?.details?.dependency === true) notice = op.error.message;
    else if (move !== undefined) notice = outcomeMessage(op, 'Moved', 'already gone from Watch Later', `to ${move.where}`);
    set({ notice, noticeOpId: op.id });
  }

  /** One record for a whole move: the Watch Later removals, and what was added to which lists. */
  async function recordMove(op: Operation, removed: OpItem[], adds: string[]): Promise<void> {
    const ops = queue.operations();
    const added: Array<{ playlistId: string; entryIds: string[] }> = [];
    for (const id of adds) {
      const a = ops.find((o) => o.id === id);
      const playlistId = a?.kind === 'create-list' ? a.createdPlaylistId : a?.playlistId;
      if (a === undefined || playlistId === undefined) continue;
      const entryIds = a.items.filter((i) => i.state === 'confirmed' && i.entryId !== null).map((i) => i.entryId!);
      if (entryIds.length > 0) added.push({ playlistId, entryIds });
    }
    // the move's own record replaces those of its list adds
    await history.drop(adds);
    const first = added[0]?.playlistId ?? '';
    await history.put({
      opId: op.id,
      kind: 'move',
      at: d.now(),
      label: op.label,
      items: removed.map((i) => ({ videoId: i.videoId, entryId: i.entryId, title: i.title, customIndex: i.customIndex ?? null })),
      orderBefore: null,
      undone: false,
      list: { playlistId: first, title: first === '' ? '' : listTitle(first), added },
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
    // pasted while a list was open: the videos go to that list too
    const listId = op.thenAddToList;
    if (listId !== undefined && done.length > 0 && known.some((l) => l.id === listId)) {
      const r = await addToLists([...doneIds], [{ listId }]);
      if ('error' in r) set({ notice: r.error });
    }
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

  let memo: {
    list: CachedList | null;
    query: ViewQuery;
    order: string[];
    source: Source;
    data: CachedList | undefined;
    listOrder: string[] | undefined;
    watched: ReadonlySet<string>;
    notes: AppState['notes'];
    ops: Operation[];
    out: Row[];
  } | null = null;
  function visible(): Row[] {
    const { list, query, customOrder, source } = state;
    const data = source.kind === 'list' ? state.listData[source.id] : undefined;
    const ops = source.kind === 'list' ? state.operations : NO_OPS;
    const listOrder = source.kind === 'list' ? state.listOrders[source.id] : undefined;
    if (
      memo &&
      memo.list === list &&
      memo.query === query &&
      memo.order === customOrder &&
      memo.source === source &&
      memo.data === data &&
      memo.listOrder === listOrder &&
      memo.watched === state.watched &&
      memo.notes === state.notes &&
      memo.ops === ops
    ) {
      return memo.out;
    }
    let out: Row[] = [];
    if (source.kind === 'wl') {
      out = list === null ? [] : applyView(list.entries, query, customOrder, undefined, state.watched, state.notes).map(wlRow);
    } else if (source.kind === 'list' && data !== undefined) {
      const inWl = new Map((list?.entries ?? []).map((e) => [e.videoId, e.entryId]));
      const rows: Row[] = data.entries.map((e) => ({ ...e, wlEntryId: inWl.get(e.videoId) ?? null }));
      // videos on their way into this list show at its bottom until YouTube confirms them
      const there = new Set(data.entries.map((e) => e.videoId));
      for (const op of ops) {
        if (op.kind !== 'add' || op.playlistId !== source.id || !isActive(op)) continue;
        for (const i of op.items) {
          if ((i.state !== 'queued' && i.state !== 'sending') || there.has(i.videoId)) continue;
          there.add(i.videoId);
          const known = detailsFor(i.videoId);
          rows.push({
            ...(known ?? placeholderEntry(i.videoId, i.title)),
            entryId: `adding:${i.videoId}`,
            position: rows.length,
            wlEntryId: inWl.get(i.videoId) ?? null,
            adding: true,
          });
        }
      }
      // "Custom order" is the list's own (newest added on top); "YouTube order" is the playlist's
      out = applyView(rows, { ...query, oldestN: null }, listOrder ?? [], (e) => e.entryId, state.watched, state.notes);
    }
    memo = { list, query, order: customOrder, source, data, listOrder, watched: state.watched, notes: state.notes, ops, out };
    return out;
  }

  /** One refresh at a time; it waits for queued work and runs exclusively with queue batches. */
  function refresh(force = false): Promise<void> {
    refreshing ??= (async () => {
      let ok = false;
      // Refresh also picks up what the other computers synced, right away
      if (sharedReady) await pullShared();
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
      if (!onWatchLater(op) || (op.kind !== 'add' && op.kind !== 'remove')) continue;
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

  function removeFromListNow(listId: string, entryIds: string[], opts: { group?: string; dependsOn?: string[] } = {}): Operation | null {
    const data = state.listData[listId];
    const l = known.find((x) => x.id === listId);
    if (data === undefined || l === undefined) return null;
    const waiting = new Set<string>();
    for (const op of queue.operations()) {
      if (op.kind === 'remove' && op.playlistId === listId && isActive(op)) for (const i of op.items) if (i.entryId) waiting.add(i.entryId);
    }
    const byId = new Map(data.entries.map((e) => [e.entryId, e]));
    const items: OpItem[] = [...new Set(entryIds)]
      .filter((id) => byId.has(id) && !waiting.has(id))
      .map((id) => ({ videoId: byId.get(id)!.videoId, entryId: id, title: byId.get(id)!.title, state: 'queued' }));
    if (items.length === 0) return null;
    const taken = new Set(items.map((i) => i.entryId));
    set({ selection: { ids: new Set([...state.selection.ids].filter((id) => !taken.has(id))), anchor: state.selection.anchor } });
    const op = queue.enqueueList({
      kind: 'remove',
      label: `Remove ${plural(items.length, 'video')} from ${l.title}`,
      playlistId: listId,
      items,
      ...(opts.dependsOn !== undefined && opts.dependsOn.length > 0 ? { dependsOn: opts.dependsOn } : {}),
    });
    orderBeforeOf.set(op.id, data.entries.map((e) => e.entryId));
    if (state.listOrders[listId] !== undefined) localOrderOf.set(op.id, state.listOrders[listId]!);
    if (opts.group !== undefined) {
      groupOf.set(op.id, opts.group);
      backupGroupOf.set(op.id, opts.group);
    }
    return op;
  }

  /** Where watched videos go: the chosen list, a list named Watched, or a new one ('wait': it is being made). */
  function archiveTarget(): ListTarget | 'wait' {
    const chosen = state.settings.archiveListId;
    if (chosen !== null && known.some((l) => l.id === chosen)) return { listId: chosen };
    const key = ARCHIVE_NAME.toLocaleLowerCase('tr');
    const list = known.find((l) => l.title.toLocaleLowerCase('tr') === key);
    if (list !== undefined) return { listId: list.id };
    const draft = state.drafts.find((x) => x.name.toLocaleLowerCase('tr') === key);
    if (draft !== undefined) return draft.creatingOpId === undefined ? { draftId: draft.id } : 'wait';
    return { newName: ARCHIVE_NAME };
  }

  /** Watched videos move to the archive list, out of Watch Later and every other list. */
  async function archive(videoIds: string[], retried = false): Promise<void> {
    const target = archiveTarget();
    if (target === 'wait' && !retried) {
      // the Watched list is being made: once YouTube is done, its bookkeeping (queued meanwhile,
      // so ahead of this) makes it a list; then try again
      await queue.idle();
      later(() => archive(videoIds, true));
      return;
    }
    if (target === 'wait') {
      set({ notice: `Couldn't archive: the ${ARCHIVE_NAME} list isn't made yet (see Activity)` });
      return;
    }
    const r = await addToLists(videoIds, [target], { removeFromWatchLater: true, removeFromLists: true });
    if ('error' in r) set({ notice: `Couldn't archive: ${r.error}` });
  }

  async function addToLists(
    videoIds: string[],
    targets: ListTarget[],
    opts: { removeFromWatchLater?: boolean; removeFromLists?: boolean; group?: string } = {},
  ): Promise<{ queued: number } | { error: string }> {
    const ids = [...new Set(videoIds)];
    if (playlists === undefined || ids.length === 0) return { queued: 0 };
    const titleOf = (v: string) => detailsFor(v)?.title ?? v;
    const itemsFor = (vs: string[]): OpItem[] => vs.map((v) => ({ videoId: v, entryId: null, title: titleOf(v), state: 'queued' }));

    // check everything before anything is queued
    const plans: Array<{ kind: 'list'; id: string; title: string; add: string[] } | { kind: 'create'; name: string; draftId: string | null }> = [];
    for (const t of targets) {
      if ('listId' in t) {
        const l = known.find((x) => x.id === t.listId);
        if (l === undefined) return { error: 'That list is gone.' };
        // checked with YouTube first (a quick check, or a load the first time): another
        // computer or the phone may have added these videos, and YouTube would add a second copy
        let data: CachedList;
        try {
          data = await exclusive(() => loadList(l.id, 'check'));
        } catch (e) {
          return { error: isNotFound(e) ? `${l.title}: This list no longer exists on YouTube` : `Couldn't load ${l.title}: ${serializeError(e).message}` };
        }
        const inList = new Set(data.entries.map((e) => e.videoId));
        const waiting = pendingAdds(l.id);
        const add = ids.filter((v) => !inList.has(v) && !waiting.has(v));
        if (data.totalCount + waiting.size + add.length > LIST_CAP) return { error: `${l.title} would pass YouTube's ${num(LIST_CAP)}-video limit` };
        plans.push({ kind: 'list', id: l.id, title: l.title, add });
      } else if ('draftId' in t) {
        const draft = state.drafts.find((x) => x.id === t.draftId && x.creatingOpId === undefined);
        if (draft === undefined) return { error: 'That list is gone.' };
        plans.push({ kind: 'create', name: draft.name, draftId: draft.id });
      } else {
        const error = validateName(t.newName);
        if (error !== null) return { error };
        plans.push({ kind: 'create', name: t.newName.trim(), draftId: null });
      }
      if (ids.length > LIST_CAP) return { error: `That would pass YouTube's ${num(LIST_CAP)}-video limit` };
    }

    let queued = 0;
    const adds: string[] = [];
    for (const p of plans) {
      if (p.kind === 'create') {
        adds.push(createWithDraft(p.name, itemsFor(ids), p.draftId).id);
        queued += ids.length;
      } else if (p.add.length > 0) {
        const op = queue.enqueueList({ kind: 'add', label: `Add ${plural(p.add.length, 'video')} to ${p.title}`, playlistId: p.id, items: itemsFor(p.add) });
        if (opts.group !== undefined) groupOf.set(op.id, opts.group);
        adds.push(op.id);
        queued += p.add.length;
      }
    }
    if (opts.removeFromLists === true) {
      // out of every other list too, once the adds are done (lists not loaded are left alone)
      const targetIds = new Set(plans.flatMap((p) => (p.kind === 'list' ? [p.id] : [])));
      const wanted = new Set(ids);
      for (const l of known) {
        const data = state.listData[l.id];
        if (targetIds.has(l.id) || data === undefined) continue;
        const entryIds = data.entries.filter((e) => wanted.has(e.videoId)).map((e) => e.entryId);
        if (entryIds.length > 0) removeFromListNow(l.id, entryIds, { dependsOn: adds });
      }
    }
    if (opts.removeFromWatchLater === true && state.list !== null) {
      // a move: removed from Watch Later only once every list add is done
      const wanted = new Set(ids);
      const entries = state.list.entries.filter((e) => wanted.has(e.videoId) && !state.pendingRemoval.has(e.entryId));
      if (entries.length > 0) {
        const where = plans.length === 1 ? (plans[0]!.kind === 'list' ? plans[0]!.title : plans[0]!.name) : `${plans.length} lists`;
        const op = queue.enqueueList({
          kind: 'remove',
          label: `Move ${plural(entries.length, 'video')} to ${where}`,
          items: entries.map((e) => {
            const idx = state.customOrder.indexOf(e.videoId);
            return { videoId: e.videoId, entryId: e.entryId, title: e.title, state: 'queued', customIndex: idx === -1 ? null : idx };
          }),
          dependsOn: adds,
        });
        moveOf.set(op.id, { adds, where });
        const taken = new Set(entries.map((e) => e.entryId));
        set({ selection: { ids: new Set([...state.selection.ids].filter((id) => !taken.has(id))), anchor: state.selection.anchor } });
        return { queued };
      }
    }
    if (queued === 0) set({ notice: 'Already in that list' });
    return { queued };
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
      const [savedSettings, prefs, dividerNames, watched, notes] = await Promise.all([
        d.kv.get<Partial<Settings>>(KEYS.settings),
        d.kv.get<Record<string, ViewPref>>(KEYS.viewPrefs),
        d.kv.get<Record<string, string>>(KEYS.dividers),
        d.kv.get<string[]>(KEYS.watched),
        d.kv.get<Record<string, VideoNote>>(KEYS.notes),
      ]);
      if (notes !== undefined) set({ notes });
      if (watched !== undefined) set({ watched: new Set(watched) });
      if (savedSettings !== undefined) set({ settings: { ...DEFAULT_SETTINGS, ...savedSettings } });
      viewPrefs = prefs ?? {};
      set({ dividers: dividerNames ?? {}, query: { ...state.query, ...prefFor(state.source) } });
      if (playlists !== undefined) {
        const [lists, seenBefore, drafts, layout, imported] = await Promise.all([
          d.kv.get<KnownList[]>(KEYS.lists),
          d.kv.get<Seen>(KEYS.playlistsSeen),
          d.kv.get<ListDraft[]>(KEYS.listDrafts),
          d.kv.get<ListLayout>(KEYS.listLayout),
          d.kv.get<string[]>(KEYS.importedLists),
        ]);
        known = lists ?? [];
        seen = seenBefore ?? {};
        const copies = await Promise.all(known.map(async (l) => [l.id, await listSync(l.id).loadCached()] as const));
        const listData = Object.fromEntries(copies.filter((c): c is readonly [string, CachedList] => c[1] !== null));
        const orders = await Promise.all(known.map(async (l) => [l.id, (await d.kv.get<string[]>(listOrderKey(l.id))) ?? []] as const));
        set({
          lists: sidebarLists(),
          drafts: drafts ?? [],
          listData,
          listOrders: Object.fromEntries(orders),
          listLayout: { ...DEFAULT_LAYOUT, ...layout },
          imported: imported ?? [],
        });
        for (const [id, data] of Object.entries(listData)) reconcileListOrder(id, data);
      }
      // what the user's other computers synced: settings, sorts, lists layout, bookmarks, watched
      await pullShared();
      // and from now on, as they change (a little later, so a burst of changes is read once)
      let pending: ReturnType<typeof setTimeout> | null = null;
      d.shared?.onChange?.(() => {
        if (pending !== null) return;
        pending = setTimeout(() => {
          pending = null;
          later(() => pullShared());
        }, 800);
      });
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
      // back on the tab: pick up what changed on the other computers
      await pullShared();
      // while logged out, any visit to the tab checks again: the user may have just logged in
      if (state.list === null || state.loggedOut || d.now() - state.list.syncedAt > maxAgeMs) await refresh(false);
    },

    async openSource(source) {
      const exists =
        source.kind === 'wl' ||
        source.kind === 'home' ||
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

    addToLists,

    removeFromList: (listId, entryIds, opts = {}) => removeFromListNow(listId, entryIds, opts),

    renameList(id, name) {
      const l = state.lists.find((x) => x.id === id);
      if (l === undefined) return 'That list is gone.';
      const error = validateName(name, id);
      if (error !== null) return error;
      const title = name.trim();
      if (title === l.title) return null;
      queue.enqueueList({ kind: 'rename-list', label: `Rename list ${l.title} to ${title}`, playlistId: id, title, previousTitle: l.title });
      return null;
    },

    deleteList(id) {
      later(() => deleteListNow(id));
    },

    deleteImpact(id) {
      const data = state.listData[id];
      if (data === undefined) return { total: known.find((l) => l.id === id)?.count ?? 0, notInWatchLater: 0 };
      const inWl = new Set((state.list?.entries ?? []).map((e) => e.videoId));
      return { total: data.totalCount, notInWatchLater: data.entries.filter((e) => !inWl.has(e.videoId)).length };
    },

    setSettings(patch) {
      set({ settings: { ...state.settings, ...patch } });
      later(() => d.kv.set(KEYS.settings, state.settings));
      pushShared(SHARED.settings, state.settings);
    },

    deleteDraft(id) {
      setDrafts(state.drafts.filter((x) => x.id !== id));
      if (state.source.kind === 'draft' && state.source.id === id) showSource({ kind: 'wl' });
    },

    setQuery(patch) {
      set({ query: { ...state.query, ...patch } });
      if ('sort' in patch || 'desc' in patch) {
        viewPrefs = { ...viewPrefs, [viewKey(state.source)]: { sort: state.query.sort, desc: state.query.desc } };
        const saved = viewPrefs;
        later(() => d.kv.set(KEYS.viewPrefs, saved));
        pushShared(SHARED.viewPrefs, saved);
      }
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
      const src = state.source;
      const listId = src.kind === 'list' && known.some((l) => l.id === src.id) ? src.id : undefined;
      const r = addVideoIds(ids, notYouTube, (n) => `Add ${plural(n, 'video')}`, listId !== undefined ? { thenAddToList: listId } : {});
      // with a list open, videos already in Watch Later go straight to the list
      if (listId !== undefined && r.alreadyPresent.length > 0) {
        later(async () => {
          const added = await addToLists(r.alreadyPresent, [{ listId }]);
          if ('error' in added) set({ notice: added.error });
        });
      }
      return r;
    },

    addBack(videoIds) {
      const r = addVideoIds([...new Set(videoIds)], [], (n) => `Add back ${plural(n, 'video')}`);
      if (r.overCapacity) set({ notice: `Watch Later would pass ${num(WL_CAP)} videos — nothing added.` });
      return r;
    },

    moveInList(listId, entryIds, to) {
      const data = state.listData[listId];
      const l = known.find((x) => x.id === listId);
      if (data === undefined || l === undefined) return;
      const current = data.entries.map((e) => e.entryId);
      const moved = new Set(entryIds.filter((id) => current.includes(id)));
      if (moved.size === 0) return;
      const rest = current.filter((id) => !moved.has(id));
      const block = current.filter((id) => moved.has(id));
      let target: string[];
      if (to === 'top') target = [...block, ...rest];
      else if (to === 'bottom') target = [...rest, ...block];
      else {
        const at = rest.indexOf(to.before);
        if (at === -1) return;
        target = [...rest.slice(0, at), ...block, ...rest.slice(at)];
      }
      reorderList(listId, target, moved, `Reorder ${l.title}`);
    },

    moveInListOrder(listId, entryIds, to) {
      const before = state.listOrders[listId];
      const l = known.find((x) => x.id === listId);
      if (before === undefined || l === undefined) return;
      const order = moveIds(before, entryIds, to);
      if (order.every((x, i) => x === before[i])) return;
      setListOrder(listId, order);
      pushOrder(listId);
      later(async () => {
        await history.record({
          opId: d.newId(),
          kind: 'reorder',
          at: d.now(),
          label: `Reorder ${plural(entryIds.length, 'video')} in ${l.title}`,
          items: [],
          orderBefore: before,
          list: { playlistId: listId, title: l.title },
        });
        set({ history: await history.list() });
      });
    },

    addDivider(name, place) {
      const src = state.source;
      if (src.kind === 'draft') return null;
      const listId = src.kind === 'list' ? src.id : null;
      const order = listId === null ? state.customOrder : state.listOrders[listId];
      if (order === undefined) return null;
      const id = d.newId();
      const token = dividerToken(id);
      const at = place === 'top' ? 0 : place === 'bottom' ? order.length : order.indexOf(place.before);
      const next = [...order];
      next.splice(at === -1 ? 0 : at, 0, token);
      setDividerNames({ ...state.dividers, [id]: name.trim() || 'Bookmark' });
      putOrder(listId, next);
      return id;
    },

    renameDivider(id, name) {
      if (name.trim() === '') return;
      setDividerNames({ ...state.dividers, [id]: name.trim() });
    },

    deleteDivider(id) {
      const where = orderWithDivider(id);
      if (where !== null) putOrder(where.listId, where.order.filter((x) => x !== dividerToken(id)));
      const { [id]: _, ...rest } = state.dividers;
      delete bookmarkMap[id];
      setDividerNames(rest);
    },

    moveDivider(id, place) {
      const where = orderWithDivider(id);
      if (where === null) return;
      const token = dividerToken(id);
      if (typeof place === 'object' && place.before === token) return;
      putOrder(where.listId, moveIds(where.order, [token], place));
    },

    setListSort(sort, desc) {
      setListLayout({ ...state.listLayout, sort, desc });
    },

    toggleCollapsed(id) {
      const c = state.listLayout.collapsed;
      setListLayout({ ...state.listLayout, collapsed: c.includes(id) ? c.filter((x) => x !== id) : [...c, id] });
    },

    togglePinned(id) {
      const p = state.listLayout.pinned;
      setListLayout({ ...state.listLayout, pinned: p.includes(id) ? p.filter((x) => x !== id) : [...p, id] });
    },

    nestList(id, parent) {
      setListLayout(nest(state.listLayout, id, parent, new Set(known.map((l) => l.id))));
    },

    placeListBefore(id, before) {
      if (id === before) return;
      setListLayout(placeBefore(known, state.listLayout, id, before));
    },

    async importable() {
      if (playlists === undefined) return { error: 'Lists are off.' };
      try {
        const mine = await playlists.listMine();
        noteAuth(null);
        const have = new Set(known.map((l) => l.id));
        return mine.filter((p) => !have.has(p.id));
      } catch (e) {
        noteAuth(serializeError(e).name);
        return { error: `Couldn't read your playlists: ${serializeError(e).message}` };
      }
    },

    async importLists(ids) {
      if (playlists === undefined) return { error: 'Lists are off.' };
      const fresh = [...new Set(ids)].filter((id) => !known.some((l) => l.id === id));
      if (fresh.length === 0) return { imported: 0 };
      let listed: PlaylistSummary[] = [];
      try {
        listed = await playlists.listMine();
      } catch {
        // privacy is only a detail: go on without it
      }
      const added: KnownList[] = [];
      const failed: string[] = [];
      for (const id of fresh) {
        try {
          const meta = await playlists.playlist(id).readMeta();
          added.push({ id, title: meta.title, privacy: listed.find((p) => p.id === id)?.privacy ?? null, count: meta.count });
        } catch (e) {
          failed.push(`${listed.find((p) => p.id === id)?.title ?? id} (${serializeError(e).message})`);
        }
      }
      if (added.length > 0) {
        for (const l of added) seen[l.id] = 'list';
        set({ imported: [...state.imported, ...added.map((l) => l.id)] });
        later(() => d.kv.set(KEYS.importedLists, state.imported));
        pushShared(SHARED.importedLists, state.imported);
        setKnown([...known, ...added]);
      }
      if (failed.length > 0) set({ notice: `Couldn't import ${failed.join(', ')}` });
      else set({ notice: `Imported ${plural(added.length, 'list')}` });
      return { imported: added.length };
    },

    forgetList(id) {
      if (!state.imported.includes(id)) return;
      seen[id] = 'other';
      set({ imported: state.imported.filter((x) => x !== id) });
      later(() => d.kv.set(KEYS.importedLists, state.imported));
      pushShared(SHARED.importedLists, state.imported);
      const title = listTitle(id);
      dropLists([id]);
      // dropLists forgets what was seen of a list: it's a playlist the user keeps, just not here
      seen[id] = 'other';
      later(() => d.kv.set(KEYS.playlistsSeen, seen));
      set({ notice: `${title} is no longer shown here (it stays on YouTube)` });
    },

    markWatched(videoIds, on) {
      const ids = [...new Set(videoIds)];
      if (ids.length === 0) return;
      const mark = on ?? !ids.every((v) => state.watched.has(v));
      const next = new Set(state.watched);
      for (const v of ids) {
        if (mark) next.add(v);
        else next.delete(v);
      }
      set({ watched: next });
      later(() => d.kv.set(KEYS.watched, [...next]));
      pushShared(SHARED.watched, [...next].slice(-MAX_SHARED_WATCHED));
      if (mark && state.settings.archiveWatched && playlists !== undefined) later(() => archive(ids));
    },

    setNote(videoId, note) {
      const text = note.text?.trim() ?? '';
      const tags = [...new Set((note.tags ?? []).map(cleanTag).filter((t) => t !== ''))];
      const { [videoId]: _, ...rest } = state.notes;
      saveNotes(text === '' && tags.length === 0 ? rest : { ...rest, [videoId]: { ...(text ? { text } : {}), ...(tags.length ? { tags } : {}) } });
    },

    tagVideos(videoIds, tags, remove = false) {
      const clean = tags.map(cleanTag).filter((t) => t !== '');
      if (clean.length === 0) return;
      const next = { ...state.notes };
      for (const v of new Set(videoIds)) {
        const cur = next[v] ?? {};
        const have = new Set(cur.tags ?? []);
        for (const t of clean) {
          if (remove) have.delete(t);
          else have.add(t);
        }
        const n: VideoNote = { ...(cur.text ? { text: cur.text } : {}), ...(have.size ? { tags: [...have] } : {}) };
        if (n.text === undefined && n.tags === undefined) delete next[v];
        else next[v] = n;
      }
      saveNotes(next);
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
      if (rec.list !== undefined && (rec.kind === 'move' || rec.kind.startsWith('list-'))) {
        undoList(rec, nothing);
        return;
      }
      if (rec.kind === 'reorder' && rec.list !== undefined) {
        const pid = rec.list.playlistId;
        if (rec.orderBefore !== null && state.listOrders[pid] !== undefined) {
          // keep dividers added since: they aren't part of the reorder
          const now = state.listOrders[pid]!;
          const kept = rec.orderBefore.filter((x) => !isDivider(x) || now.includes(x));
          const extra = now.filter((x) => isDivider(x) && !kept.includes(x));
          setListOrder(pid, [...kept, ...extra]);
          const data = state.listData[pid];
          if (data !== undefined) reconcileListOrder(pid, data);
          pushOrder(pid);
        }
        later(async () => {
          await history.markUndone(rec.opId);
          set({ history: await history.list() });
        });
        return;
      }
      if (rec.kind === 'reorder') {
        const now = state.customOrder;
        const kept = (rec.orderBefore ?? now).filter((x) => !isDivider(x) || now.includes(x));
        const order = [...kept, ...now.filter((x) => isDivider(x) && !kept.includes(x))];
        set({ customOrder: order });
        pushOrder('wl');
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
      pushOrder('wl');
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
        const ops = queue.operations();
        await w;
        // bookkeeping may have queued more (an undo's reorder, a delete after its backup)
        if (w === work && queue.operations() === ops) return;
      }
    },

    runExclusive: (fn) => exclusive(fn),

    async syncUsage() {
      if (d.shared?.usage === undefined) return null;
      try {
        return await d.shared.usage();
      } catch {
        return null;
      }
    },
  };
}
