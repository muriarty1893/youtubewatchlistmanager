// Keeps a local copy of a whole playlist (Watch Later, or one of the user's lists). Full loads
// use the "show unavailable" view so private/deleted entries are included; a cheap first-page
// check avoids needless reloads (additions and removals change the count).

import type { CachedList } from '../app/types';
import { KEYS, type KV } from '../store/kv';
import type { WatchLaterApi } from '../youtube/api';
import { loadAll } from '../youtube/loadAll';
import type { Entry } from '../youtube/types';

export interface Sync {
  loadCached(): Promise<CachedList | null>;
  fullRefresh(
    onProgress?: (loaded: number, total: number) => void,
  ): Promise<{ list: CachedList; added: Entry[]; removedElsewhere: Entry[] }>;
  quickCheck(cached: CachedList): Promise<'unchanged' | 'changed'>;
}

export function createSync(d: {
  api: WatchLaterApi;
  kv: KV;
  now: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** where the copy is kept (default: Watch Later's) */
  cacheKey?: string;
}): Sync {
  const cacheKey = d.cacheKey ?? KEYS.cache;
  const loadCached = async () => (await d.kv.get<CachedList>(cacheKey)) ?? null;

  return {
    loadCached,

    async fullRefresh(onProgress) {
      const prev = await loadCached();
      const r = await loadAll(d.api, { showUnavailable: true, ...(onProgress ? { onProgress } : {}), ...(d.sleep ? { sleep: d.sleep } : {}) });
      const list: CachedList = {
        entries: r.entries,
        totalCount: r.totalCount,
        countMatches: r.countMatches,
        syncedAt: d.now(),
        showUnavailableParams: r.showUnavailableParams,
      };
      await d.kv.set(cacheKey, list);
      if (prev === null) return { list, added: [], removedElsewhere: [] };
      const before = new Set(prev.entries.map((e) => e.entryId));
      const after = new Set(list.entries.map((e) => e.entryId));
      return {
        list,
        added: list.entries.filter((e) => !before.has(e.entryId)),
        removedElsewhere: prev.entries.filter((e) => !after.has(e.entryId)),
      };
    },

    async quickCheck(cached) {
      const page = await d.api.loadPage({
        continuation: null,
        startPosition: 0,
        showUnavailableParams: cached.showUnavailableParams,
      });
      if (page.totalCount !== cached.totalCount) return 'changed';
      const top = [...cached.entries].sort((a, b) => a.position - b.position).slice(0, page.entries.length);
      return page.entries.every((e, i) => e.entryId === top[i]?.entryId) ? 'unchanged' : 'changed';
    },
  };
}
