import { browser } from 'wxt/browser';

export interface KV {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  /** Writes several keys in one storage call. */
  setMany(values: Record<string, unknown>): Promise<void>;
  /** Calls `fn` when another computer changed something (synced storage only). */
  onChange?(fn: () => void): () => void;
  /** Bytes in use and the quota (synced storage only). */
  usage?(): Promise<{ used: number; quota: number }>;
}

export const KEYS = {
  cache: 'wlm.cache',
  order: 'wlm.customOrder',
  history: 'wlm.history',
  backups: 'wlm.backups',
  /** unfinished operations, rewritten on every change */
  queue: 'wlm.queue',
  /** the last finished operations, rewritten only when that list changes */
  queueFinished: 'wlm.queueFinished',
  /** the user's lists (playlists made here), in the order they were created */
  lists: 'wlm.lists',
  /** every playlist read once: Record<id, 'list' | 'other'> */
  playlistsSeen: 'wlm.playlistsSeen',
  /** lists named here but not created on YouTube yet (no videos) */
  listDrafts: 'wlm.listDrafts',
  /** the user's settings */
  settings: 'wlm.settings',
  /** each view's last sort: Record<'wl' | listId | draftId, { sort, desc }> */
  viewPrefs: 'wlm.viewPrefs',
  /** divider names: Record<dividerId, name> (their places are in the orders) */
  dividers: 'wlm.dividers',
  /** how My lists is arranged: sublists, collapsed, sort */
  listLayout: 'wlm.listLayout',
  /** playlists made elsewhere that the user imported as lists */
  importedLists: 'wlm.importedLists',
  /** videos the user marked as watched (videoIds) */
  watched: 'wlm.watched',
  /** the user's notes and tags on videos: Record<videoId, { text, tags }> */
  notes: 'wlm.notes',
  /** this computer has joined sync once (later starts take what sync has, deletions included) */
  syncJoined: 'wlm.syncJoined',
} as const;

/** A list's own custom order (its entryIds and dividers). */
export const listOrderKey = (playlistId: string) => `wlm.listOrder.${playlistId}`;

/** Where a list's own copy of its videos is kept. */
export const listKey = (playlistId: string) => `wlm.list.${playlistId}`;

/** In-memory store for tests; values are copied in and out like real storage. */
export function memoryKV(): KV {
  const data = new Map<string, unknown>();
  return {
    async get<T>(key: string) {
      return data.has(key) ? (structuredClone(data.get(key)) as T) : undefined;
    },
    async set(key, value) {
      data.set(key, structuredClone(value));
    },
    async setMany(values) {
      for (const [key, value] of Object.entries(values)) data.set(key, structuredClone(value));
    },
  };
}

/** Extension-owned storage (survives clearing YouTube's site data). */
export function chromeKV(): KV {
  return {
    async get<T>(key: string) {
      const r = await browser.storage.local.get(key);
      return r[key] as T | undefined;
    },
    async set(key, value) {
      await browser.storage.local.set({ [key]: value });
    },
    async setMany(values) {
      await browser.storage.local.set(values);
    },
  };
}
