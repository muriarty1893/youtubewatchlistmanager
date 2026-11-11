// In-memory YouTube with Watch Later and several playlists, for tests and the preview of code
// that edits the user's lists. Behaves like the confirmed requests (spec: lists-as-playlists
// §3.1a): adds land at the bottom of a playlist and keep duplicates, a new playlist reads as
// "not found" for a while, and a deleted one reads as not found.

import { WlmError } from '../youtube/errors';
import { MARKER_TEXT, type PlaylistOps, type PlaylistSummary, type PlaylistsApi } from '../youtube/playlists';
import type { ParsedPage } from '../youtube/types';
import { FakeWatchLater, type FakeOptions } from './fakeWatchLater';

export type FakeYouTubeMethod = 'listMine' | 'create' | 'delete' | 'readMeta' | 'move' | 'rename' | 'describe';
type Privacy = NonNullable<PlaylistSummary['privacy']>;

export interface FakeYouTubeOptions {
  /** Watch Later's own fake options */
  wl?: FakeOptions;
  /** options for every other playlist's list (default: adds at the bottom, duplicates kept) */
  list?: FakeOptions;
  /** a new playlist reads (and edits) as "not found", and is missing from listMine, for this many reads */
  newVisibleAfter?: number;
  /** after a rename or description change, this many readMeta calls still show the old values */
  metaLagReads?: number;
  /** fail the Nth (1-based) call of a method, counted across playlists */
  failOn?: Array<{ method: FakeYouTubeMethod; call: number; error?: WlmError }>;
}

interface Pl {
  list: FakeWatchLater;
  title: string;
  description: string;
  privacy: Privacy;
  /** reads left before a new playlist shows up */
  hiddenReads: number;
  /** what readMeta shows while a change is still settling */
  stale: { title: string; description: string; reads: number } | null;
}

const notFound = (id: string, status = 200) =>
  new WlmError('Rejected', 'YouTube: The playlist does not exist.', { notFound: true, status, playlistId: id });

export class FakeYouTube implements PlaylistsApi {
  readonly wl: FakeWatchLater;
  /** every playlist-level call in order, e.g. "create:Podcasts:a,b", "rename:PL1:Talks" */
  readonly log: string[] = [];
  readonly calls: Record<FakeYouTubeMethod, number> = { listMine: 0, create: 0, delete: 0, readMeta: 0, move: 0, rename: 0, describe: 0 };
  private readonly pls = new Map<string, Pl>();
  private nextId = 1;

  constructor(wlVideoIds: string[] = [], private readonly o: FakeYouTubeOptions = {}) {
    this.wl = new FakeWatchLater(wlVideoIds, o.wl);
  }

  /** Adds an existing playlist; `marker` gives it the manager's description. */
  seedList(id: string, title: string, videoIds: string[], s: { marker?: boolean; privacy?: Privacy; description?: string; fake?: FakeOptions } = {}): FakeWatchLater {
    const list = this.newList(id, videoIds, s.fake);
    this.pls.set(id, {
      list,
      title,
      description: s.description ?? (s.marker ? MARKER_TEXT : ''),
      privacy: s.privacy ?? 'PRIVATE',
      hiddenReads: 0,
      stale: null,
    });
    return list;
  }

  /** The playlist's fake list (undefined once deleted). */
  list(id: string): FakeWatchLater | undefined {
    return id === 'WL' ? this.wl : this.pls.get(id)?.list;
  }

  /** The playlist's current title and description, as YouTube really has them. */
  meta(id: string): { title: string; description: string; privacy: Privacy } | undefined {
    const p = this.pls.get(id);
    return p && { title: p.title, description: p.description, privacy: p.privacy };
  }

  /** The user changed the description on YouTube itself. */
  setDescription(id: string, text: string): void {
    this.pls.get(id)!.description = text;
  }

  /** The user renamed the playlist on YouTube itself. */
  renameElsewhere(id: string, title: string): void {
    this.pls.get(id)!.title = title;
  }

  /** The playlist was deleted on YouTube itself. */
  deleteElsewhere(id: string): void {
    this.pls.delete(id);
  }

  private newList(id: string, videoIds: string[], extra?: FakeOptions): FakeWatchLater {
    return new FakeWatchLater(videoIds, { duplicates: true, addLandsAt: 'bottom', ...this.o.list, ...extra, idPrefix: `${id}:` });
  }

  private maybeFail(method: FakeYouTubeMethod): void {
    this.calls[method]++;
    const rule = this.o.failOn?.find((f) => f.method === method && f.call === this.calls[method]);
    if (rule) throw rule.error ?? new WlmError('RequestFailed', `fake: ${method} call ${rule.call} fails`, { status: 500 });
  }

  /** The playlist, if YouTube shows it now; a read uses up one of a new playlist's hidden reads. */
  private visible(id: string, read: boolean): Pl {
    const p = this.pls.get(id);
    if (p === undefined) throw notFound(id, 404);
    if (p.hiddenReads > 0) {
      if (read) p.hiddenReads--;
      throw notFound(id);
    }
    return p;
  }

  private settleMeta(p: Pl, change: () => void): void {
    const lag = this.o.metaLagReads ?? 0;
    if (lag > 0 && p.stale === null) p.stale = { title: p.title, description: p.description, reads: lag };
    change();
    if (p.stale) p.stale.reads = lag;
  }

  playlist(id: string): PlaylistOps {
    // eslint-disable-next-line @typescript-eslint/no-this-alias
    const yt = this;
    if (id === 'WL') {
      const wl = this.wl;
      const unsupported = () => Promise.reject(new WlmError('Rejected', 'fake: not for Watch Later', { status: 400 }));
      return {
        loadPage: (o) => wl.loadPage(o),
        addVideos: (v) => wl.addVideos(v),
        removeEntries: (e) => wl.removeEntries(e),
        move: unsupported,
        rename: unsupported,
        describe: unsupported,
        readMeta: unsupported,
      };
    }
    const edit = async (method: 'move' | 'rename' | 'describe', label: string, fn: (p: Pl) => void) => {
      yt.log.push(`${method}:${id}:${label}`);
      yt.maybeFail(method);
      fn(yt.visible(id, false));
      return { ok: true, status: 'STATUS_SUCCEEDED', addedSetVideoIds: {} };
    };
    return {
      async loadPage(o): Promise<ParsedPage> {
        const p = o.continuation === null ? yt.visible(id, true) : yt.visible(id, false);
        return p.list.loadPage(o);
      },
      async addVideos(videoIds) {
        return yt.visible(id, false).list.addVideos(videoIds);
      },
      async removeEntries(entryIds) {
        return yt.visible(id, false).list.removeEntries(entryIds);
      },
      move: (entryId, to) => edit('move', `${entryId}:${'before' in to ? `before:${to.before}` : `after:${to.after}`}`, (p) => p.list.moveEntry(entryId, to)),
      rename: (title) => edit('rename', title, (p) => yt.settleMeta(p, () => (p.title = title))),
      describe: (text) => edit('describe', text, (p) => yt.settleMeta(p, () => (p.description = text))),
      async readMeta() {
        yt.log.push(`readMeta:${id}`);
        yt.maybeFail('readMeta');
        const p = yt.visible(id, true);
        let shown = { title: p.title, description: p.description };
        if (p.stale !== null) {
          shown = { title: p.stale.title, description: p.stale.description };
          if (--p.stale.reads <= 0) p.stale = null;
        }
        return { ...shown, count: p.list.entries().length };
      },
    };
  }

  async listMine(): Promise<PlaylistSummary[]> {
    this.log.push('listMine');
    this.maybeFail('listMine');
    return [...this.pls.entries()]
      .filter(([id, p]) => id !== 'WL' && id !== 'LL' && p.hiddenReads === 0)
      .map(([id, p]) => ({ id, title: p.title, privacy: p.privacy }));
  }

  async create(title: string, videoIds: string[]): Promise<string> {
    this.log.push(`create:${title}:${videoIds.join(',')}`);
    this.maybeFail('create');
    const id = `PLfake${this.nextId++}`;
    this.pls.set(id, {
      list: this.newList(id, videoIds),
      title,
      description: '',
      privacy: 'PRIVATE',
      hiddenReads: this.o.newVisibleAfter ?? 0,
      stale: null,
    });
    return id;
  }

  async delete(id: string): Promise<void> {
    this.log.push(`delete:${id}`);
    this.maybeFail('delete');
    if (!this.pls.has(id)) throw notFound(id, 404);
    this.pls.delete(id);
  }
}
