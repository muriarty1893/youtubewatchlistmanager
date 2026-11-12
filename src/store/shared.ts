// What follows the user to their other computers: Chrome's synced extension storage (the same
// Google account signed in to Chrome, with sync on). Its items are small (8 KB each, 100 KB in all),
// so each value is written as JSON split over numbered items.

import { browser } from 'wxt/browser';
import type { KV } from './kv';

export const SHARED = {
  settings: 'wlm.s.settings',
  viewPrefs: 'wlm.s.viewPrefs',
  listLayout: 'wlm.s.listLayout',
  importedLists: 'wlm.s.imported',
  /** bookmark lines: their names and where they go */
  bookmarks: 'wlm.s.bookmarks',
  watched: 'wlm.s.watched',
  notes: 'wlm.s.notes',
  /** custom orders, as the moves away from each view's default order */
  orders: 'wlm.s.orders',
} as const;

export type SharedKey = (typeof SHARED)[keyof typeof SHARED];

/** Under Chrome's 8 KB per item, with room for the key and quoting. */
const CHUNK = 6000;
/** Watched marks kept in sync (the newest); the rest stay on this computer. */
export const MAX_SHARED_WATCHED = 3000;

/** A bookmark line as synced: its name, the view it's in, and the video it sits above (null: the end). */
export interface SharedBookmark {
  name: string;
  /** 'wl' or a list's id */
  scope: string;
  /** the order id of the video right below it (Watch Later: videoId; a list: entryId) */
  before: string | null;
}

export async function getShared<T>(kv: KV, key: SharedKey): Promise<T | undefined> {
  const n = await kv.get<number>(`${key}.n`);
  if (typeof n !== 'number' || n < 1) return undefined;
  const parts = await Promise.all(Array.from({ length: n }, (_, i) => kv.get<string>(`${key}.${i}`)));
  if (parts.some((p) => typeof p !== 'string')) return undefined;
  try {
    return JSON.parse(parts.join('')) as T;
  } catch {
    return undefined;
  }
}

/** Chrome measures an item as its key plus its value's JSON, in UTF-8 bytes. */
const itemBytes = (part: string) => new TextEncoder().encode(JSON.stringify(part)).length;

/**
 * `text` in parts that each fit in a synced item: at most CHUNK characters, fewer when quotes,
 * accents or other scripts make them bigger, and never splitting an emoji (half of one is lost).
 */
export function chunkText(text: string): string[] {
  const parts: string[] = [];
  let i = 0;
  while (i < text.length || parts.length === 0) {
    let end = Math.min(i + CHUNK, text.length);
    while (end > i + 1 && itemBytes(text.slice(i, end)) > CHUNK) end = i + Math.floor((end - i) * 0.8);
    const code = text.charCodeAt(end - 1);
    if (end < text.length && end - i > 1 && code >= 0xd800 && code <= 0xdbff) end--;
    parts.push(text.slice(i, end));
    i = end;
  }
  return parts;
}

export async function setShared(kv: KV, key: SharedKey, value: unknown): Promise<void> {
  const items: Record<string, unknown> = {};
  let n = 0;
  for (const part of chunkText(JSON.stringify(value))) items[`${key}.${n++}`] = part;
  // the count last, so a reader never sees a new count with old parts
  await kv.setMany(items);
  await kv.set(`${key}.n`, n);
}

/** Chrome's synced storage for this extension. */
export function chromeSyncKV(): KV {
  return {
    async get<T>(key: string) {
      const r = await browser.storage.sync.get(key);
      return r[key] as T | undefined;
    },
    async set(key, value) {
      await browser.storage.sync.set({ [key]: value });
    },
    async setMany(values) {
      await browser.storage.sync.set(values);
    },
    onChange(fn) {
      const listener = (_changes: unknown, area: string) => {
        if (area === 'sync') fn();
      };
      browser.storage.onChanged.addListener(listener);
      return () => browser.storage.onChanged.removeListener(listener);
    },
    async usage() {
      return { used: await browser.storage.sync.getBytesInUse(null), quota: browser.storage.sync.QUOTA_BYTES ?? 102400 };
    },
  };
}
