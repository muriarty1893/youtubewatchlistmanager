import { browser } from 'wxt/browser';

export interface KV {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
  /** Writes several keys in one storage call. */
  setMany(values: Record<string, unknown>): Promise<void>;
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
} as const;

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
