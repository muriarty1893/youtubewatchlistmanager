import type { WatchLaterApi } from '../youtube/api';
import { WlmError } from '../youtube/errors';
import type { EditOutcome, Entry, ParsedPage } from '../youtube/types';

type Method = 'loadPage' | 'addVideos' | 'removeEntries';
type Item = { entryId: string; videoId: string };

export interface FakeOptions {
  pageSize?: number;
  addLandsAt?: 'top' | 'bottom';
  /** where a second entry of an already-present video lands (default: addLandsAt) */
  duplicateLandsAt?: 'top' | 'bottom';
  /** adding a video that's already present creates a second entry */
  duplicates?: boolean;
  /** fail the Nth (1-based) call of a method */
  failOn?: Array<{ method: Method; call: number; error?: WlmError }>;
  /** every call of these methods fails */
  alwaysFail?: Method[];
  /** videoIds that are counted in the total but never listed by reads (e.g. hidden unavailable videos) */
  hidden?: string[];
  /** the first page carries "<n> unavailable videos are hidden" for the hidden entries */
  hiddenNotice?: boolean;
  /** after each write, this many full reads still see the pre-write state (Infinity: never catch up) */
  lagReads?: number;
  /** add responses include the new setVideoId (default true) */
  addReturnsSetVideoId?: boolean;
  /** add responses report this id instead of the real one */
  bogusAddResult?: string;
  /** the first page always reports this total */
  frozenCount?: number;
  /** first pages offer these "show unavailable" params; reads with them include `hidden` entries */
  unavailableParams?: string;
  /** removing an entry that isn't there fails the whole request with 400, like YouTube */
  rejectRemovalsOfMissing?: boolean;
  /** apply the Nth (1-based) call of a method, then throw an uncertain network error */
  applyThenFail?: { method: 'addVideos' | 'removeEntries'; call: number; error?: WlmError };
  /** per-video details merged into every entry (titles, channels, durations…) */
  details?: Record<string, Partial<Entry>>;
  /** put before every entry id, so ids are unique across several fake playlists */
  idPrefix?: string;
}

/** In-memory Watch Later with YouTube-like paging, for tests and previews of code that edits the real list. */
export class FakeWatchLater implements WatchLaterApi {
  readonly removeCalls: string[][] = [];
  readonly addCalls: string[][] = [];
  readonly calls: Record<Method, number> = { loadPage: 0, addVideos: 0, removeEntries: 0 };
  /** every call in order, e.g. "load", "add:a,b", "remove:s1" */
  readonly log: string[] = [];
  private list: Item[];
  private snapshot: Item[] = [];
  private staleLeft = 0;
  private currentStale = false;
  private nextSet = 1;

  constructor(videoIds: string[], private readonly o: FakeOptions = {}) {
    this.list = videoIds.map((videoId, i) => ({ entryId: `${o.idPrefix ?? ''}orig-${i}`, videoId }));
  }

  get totalCalls(): number {
    return this.calls.loadPage + this.calls.addVideos + this.calls.removeEntries;
  }

  /** The true current state, hidden entries included. */
  entries(): Entry[] {
    return this.list.map((x, position) => toEntry(x, position, this.o.details));
  }

  private maybeFail(method: Method): void {
    this.calls[method]++;
    if (this.o.alwaysFail?.includes(method)) throw new WlmError('RequestFailed', `fake: ${method} always fails`, { status: 500 });
    const rule = this.o.failOn?.find((f) => f.method === method && f.call === this.calls[method]);
    if (rule) throw rule.error ?? new WlmError('RequestFailed', `fake: ${method} call ${rule.call} fails`, { status: 500 });
  }

  private maybeFailAfterApply(method: 'addVideos' | 'removeEntries'): void {
    const rule = this.o.applyThenFail;
    if (rule && rule.method === method && rule.call === this.calls[method]) {
      throw rule.error ?? new WlmError('RequestFailed', 'fake: connection dropped after applying', { status: 0, uncertain: true });
    }
  }

  private beforeWrite(): void {
    const lag = this.o.lagReads ?? 0;
    if (lag === 0) return;
    if (this.staleLeft === 0) this.snapshot = this.list.map((x) => ({ ...x }));
    this.staleLeft = lag;
  }

  /** Simulates a video added from another device (lands at the top, like YouTube). */
  addElsewhere(videoId: string): void {
    this.list.unshift({ entryId: `${this.o.idPrefix ?? ''}elsewhere-${this.nextSet++}`, videoId });
  }

  /** Simulates a removal made from another device. */
  removeElsewhere(videoId: string): void {
    this.list = this.list.filter((x) => x.videoId !== videoId);
  }

  async loadPage(o: { continuation: string | null; startPosition: number; showUnavailableParams?: string | null }): Promise<ParsedPage> {
    this.log.push(o.continuation === null ? 'load:first' : 'load:cont');
    this.maybeFail('loadPage');
    const first = o.continuation === null;
    if (first) {
      this.currentStale = this.staleLeft > 0;
      if (this.currentStale && this.staleLeft !== Infinity) this.staleLeft--;
    }
    const [offsetText, mode] = first ? ['0', o.showUnavailableParams ? 'all' : 'visible'] : o.continuation!.replace('page:', '').split(':');
    const includeHidden = mode === 'all' && this.o.unavailableParams !== undefined;
    const state = this.currentStale ? this.snapshot : this.list;
    const hidden = new Set(this.o.hidden ?? []);
    const visible = includeHidden ? state : state.filter((x) => !hidden.has(x.videoId));
    const size = this.o.pageSize ?? 100;
    const offset = Number(offsetText);
    const slice = visible
      .slice(offset, offset + size)
      .map((x, i) => {
        const e = toEntry(x, o.startPosition + i, this.o.details);
        return hidden.has(x.videoId) ? { ...e, available: false } : e;
      });
    const hiddenCount = state.length - state.filter((x) => !hidden.has(x.videoId)).length;
    return {
      entries: slice,
      continuation: offset + size < visible.length ? `page:${offset + size}:${mode}` : null,
      totalCount: first ? (this.o.frozenCount ?? state.length) : null,
      showUnavailableParams: first ? (this.o.unavailableParams ?? null) : null,
      hiddenUnavailableNotice:
        first && this.o.hiddenNotice && hiddenCount > 0 ? `${hiddenCount} unavailable videos are hidden` : null,
    };
  }

  async addVideos(videoIds: string[]): Promise<EditOutcome> {
    this.log.push(`add:${videoIds.join(',')}`);
    this.maybeFail('addVideos');
    this.addCalls.push([...videoIds]);
    this.beforeWrite();
    const added: Record<string, string> = {};
    for (const videoId of videoIds) {
      const present = this.list.some((x) => x.videoId === videoId);
      if (present && !this.o.duplicates) continue;
      const entry = { entryId: `${this.o.idPrefix ?? ''}fake-set-${this.nextSet++}`, videoId };
      const landsAt = present ? (this.o.duplicateLandsAt ?? this.o.addLandsAt ?? 'top') : (this.o.addLandsAt ?? 'top');
      if (landsAt === 'top') this.list.unshift(entry);
      else this.list.push(entry);
      if (this.o.addReturnsSetVideoId !== false) added[videoId] = this.o.bogusAddResult ?? entry.entryId;
    }
    this.maybeFailAfterApply('addVideos');
    return { ok: true, status: 'STATUS_SUCCEEDED', addedSetVideoIds: added };
  }

  /** Moves an entry before or after another (a playlist reorder); unknown ids are refused like YouTube. */
  moveEntry(entryId: string, to: { before: string } | { after: string }): void {
    const target = 'before' in to ? to.before : to.after;
    this.log.push(`move:${entryId}:${'before' in to ? 'before' : 'after'}:${target}`);
    const item = this.list.find((x) => x.entryId === entryId);
    if (item === undefined || !this.list.some((x) => x.entryId === target) || target === entryId) {
      throw new WlmError('Rejected', 'Precondition check failed.', { status: 400, reason: 'Precondition check failed.' });
    }
    this.beforeWrite();
    this.list = this.list.filter((x) => x !== item);
    const at = this.list.findIndex((x) => x.entryId === target);
    this.list.splice('before' in to ? at : at + 1, 0, item);
  }

  async removeEntries(entryIds: string[]): Promise<EditOutcome> {
    this.log.push(`remove:${entryIds.join(',')}`);
    this.maybeFail('removeEntries');
    this.removeCalls.push([...entryIds]);
    if (this.o.rejectRemovalsOfMissing && entryIds.some((id) => !this.list.some((x) => x.entryId === id))) {
      throw new WlmError('Rejected', 'Precondition check failed.', { status: 400, reason: 'Precondition check failed.' });
    }
    this.beforeWrite();
    this.list = this.list.filter((x) => !entryIds.includes(x.entryId));
    this.maybeFailAfterApply('removeEntries');
    return { ok: true, status: 'STATUS_SUCCEEDED', addedSetVideoIds: {} };
  }
}

function toEntry(x: Item, position: number, details?: Record<string, Partial<Entry>>): Entry {
  const base: Entry = {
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
  };
  return { ...base, ...details?.[x.videoId], entryId: x.entryId, videoId: x.videoId, position };
}
