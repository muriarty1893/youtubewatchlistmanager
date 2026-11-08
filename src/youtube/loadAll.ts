import type { WatchLaterApi } from './api';
import { formatChanged } from './errors';
import type { Entry } from './types';

export interface LoadAllResult {
  entries: Entry[];
  totalCount: number;
  pages: number;
  /** entries.length === totalCount; a mismatch is reported, never hidden. */
  countMatches: boolean;
  showUnavailableParams: string | null;
  hiddenUnavailableNotice: string | null;
}

export interface LoadAllOptions {
  showUnavailable: boolean;
  delayMs?: number;
  maxPages?: number;
  onProgress?: (loaded: number, total: number) => void;
  sleep?: (ms: number) => Promise<void>;
}

const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/** Loads every Watch Later entry, page by page, with loop and duplicate guards. */
export async function loadAll(api: WatchLaterApi, o: LoadAllOptions): Promise<LoadAllResult> {
  const delayMs = o.delayMs ?? 250;
  const maxPages = o.maxPages ?? 200;
  const sleep = o.sleep ?? defaultSleep;

  let page = await api.loadPage({ continuation: null, startPosition: 0 });
  const showUnavailableParams = page.showUnavailableParams;
  const hiddenUnavailableNotice = page.hiddenUnavailableNotice;
  if (o.showUnavailable && showUnavailableParams !== null) {
    await sleep(delayMs);
    page = await api.loadPage({ continuation: null, startPosition: 0, showUnavailableParams });
  }
  if (page.totalCount === null) throw formatChanged('totalCount', 'first page has no count');
  const totalCount = page.totalCount;

  const entries: Entry[] = [];
  const seenEntryIds = new Set<string>();
  const seenTokens = new Set<string>();
  let pages = 0;

  for (;;) {
    pages++;
    for (const e of page.entries) {
      if (seenEntryIds.has(e.entryId)) throw formatChanged('entries', `duplicate entry ${e.entryId}`);
      seenEntryIds.add(e.entryId);
      entries.push(e);
    }
    o.onProgress?.(entries.length, totalCount);

    const token = page.continuation;
    if (token === null) break;
    if (seenTokens.has(token)) throw formatChanged('continuation', 'YouTube repeated a page token');
    if (pages >= maxPages) throw formatChanged('continuation', `more than ${maxPages} pages`);
    seenTokens.add(token);
    await sleep(delayMs);
    page = await api.loadPage({ continuation: token, startPosition: entries.length });
  }

  return {
    entries,
    totalCount,
    pages,
    countMatches: entries.length === totalCount,
    showUnavailableParams,
    hiddenUnavailableNotice,
  };
}
