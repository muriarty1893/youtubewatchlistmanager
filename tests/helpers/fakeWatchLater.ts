import type { WatchLaterApi } from '../../src/youtube/api';
import { WlmError } from '../../src/youtube/errors';
import type { EditOutcome, Entry, ParsedPage } from '../../src/youtube/types';

type Method = 'loadPage' | 'addVideos' | 'removeEntries';

export interface FakeOptions {
  pageSize?: number;
  addLandsAt?: 'top' | 'bottom';
  /** adding a video that's already present creates a second entry */
  duplicates?: boolean;
  /** fail the Nth (1-based) call of a method */
  failOn?: Array<{ method: Method; call: number; error?: WlmError }>;
  /** every call of these methods fails */
  alwaysFail?: Method[];
}

/** In-memory Watch Later with YouTube-like paging, for testing code that edits the real list. */
export class FakeWatchLater implements WatchLaterApi {
  readonly removeCalls: string[][] = [];
  readonly addCalls: string[][] = [];
  readonly calls: Record<Method, number> = { loadPage: 0, addVideos: 0, removeEntries: 0 };
  private list: Array<{ entryId: string; videoId: string }>;
  private nextSet = 1;

  constructor(videoIds: string[], private readonly o: FakeOptions = {}) {
    this.list = videoIds.map((videoId, i) => ({ entryId: `orig-${i}`, videoId }));
  }

  get totalCalls(): number {
    return this.calls.loadPage + this.calls.addVideos + this.calls.removeEntries;
  }

  entries(): Entry[] {
    return this.list.map((x, position) => ({
      entryId: x.entryId,
      videoId: x.videoId,
      position,
      title: `Title ${x.videoId}`,
      channelName: 'Chan',
      channelId: 'UC',
      durationSec: 60,
      publishedText: '1 year ago',
      progressPct: null,
      thumbnailUrl: null,
      isShort: false,
      available: true,
    }));
  }

  private maybeFail(method: Method): void {
    this.calls[method]++;
    if (this.o.alwaysFail?.includes(method)) throw new WlmError('RequestFailed', `fake: ${method} always fails`, { status: 500 });
    const rule = this.o.failOn?.find((f) => f.method === method && f.call === this.calls[method]);
    if (rule) throw rule.error ?? new WlmError('RequestFailed', `fake: ${method} call ${rule.call} fails`, { status: 500 });
  }

  async loadPage(o: { continuation: string | null; startPosition: number }): Promise<ParsedPage> {
    this.maybeFail('loadPage');
    const size = this.o.pageSize ?? 100;
    const offset = o.continuation === null ? 0 : Number(o.continuation.replace('page:', ''));
    const all = this.entries();
    const slice = all.slice(offset, offset + size).map((e, i) => ({ ...e, position: o.startPosition + i }));
    const next = offset + size < all.length ? `page:${offset + size}` : null;
    return {
      entries: slice,
      continuation: next,
      totalCount: o.continuation === null ? all.length : null,
      showUnavailableParams: null,
      hiddenUnavailableNotice: null,
    };
  }

  async addVideos(videoIds: string[]): Promise<EditOutcome> {
    this.maybeFail('addVideos');
    this.addCalls.push([...videoIds]);
    const added: Record<string, string> = {};
    for (const videoId of videoIds) {
      if (!this.o.duplicates && this.list.some((x) => x.videoId === videoId)) continue;
      const entry = { entryId: `fake-set-${this.nextSet++}`, videoId };
      if ((this.o.addLandsAt ?? 'top') === 'top') this.list.unshift(entry);
      else this.list.push(entry);
      added[videoId] = entry.entryId;
    }
    return { ok: true, status: 'STATUS_SUCCEEDED', addedSetVideoIds: added };
  }

  async removeEntries(entryIds: string[]): Promise<EditOutcome> {
    this.maybeFail('removeEntries');
    this.removeCalls.push([...entryIds]);
    this.list = this.list.filter((x) => !entryIds.includes(x.entryId));
    return { ok: true, status: 'STATUS_SUCCEEDED', addedSetVideoIds: {} };
  }
}
