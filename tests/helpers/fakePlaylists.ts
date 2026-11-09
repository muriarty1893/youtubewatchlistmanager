import type { PlaylistHeader, PlaylistProbe, PlaylistSummary } from '../../src/selftest/playlistProbe';
import { WlmError } from '../../src/youtube/errors';
import type { EditOutcome, Entry } from '../../src/youtube/types';

type Method = keyof PlaylistProbe;
interface Pl { title: string; description: string; privacy: string; entries: Array<{ entryId: string; videoId: string }> }

export interface FakePlaylistOptions {
  /** create applies but its response carries no id */
  createNoId?: boolean;
  /** which listing requests work (default both) */
  listings?: 'both' | 'library' | 'saveDialog' | 'none';
  /** throw on the Nth (1-based) call of a method */
  failOn?: Array<{ method: Method; call: number; error?: Error }>;
  /** YouTube keeps duplicate videos (default true) */
  duplicates?: boolean;
  /** delete answers OK but the playlist stays */
  deleteDoesNothing?: boolean;
  /** create answers with this id (an existing playlist), whatever it really created */
  createReturnsId?: string;
  /** reads return the header but no entries (the list part didn't parse) */
  hideEntries?: boolean;
  /** listings keep showing deleted playlists */
  staleListings?: boolean;
}

/** In-memory YouTube playlists for testing the playlist test. */
export class FakePlaylists implements PlaylistProbe {
  readonly playlists = new Map<string, Pl>();
  readonly calls: string[] = [];
  private n: Record<string, number> = {};
  private nextId = 1;
  private nextEntry = 1;
  constructor(private readonly o: FakePlaylistOptions = {}) {}

  seed(id: string, title: string, videoIds: string[] = []): void {
    this.playlists.set(id, { title, description: '', privacy: 'PRIVATE', entries: videoIds.map((videoId) => ({ entryId: `e${this.nextEntry++}`, videoId })) });
  }

  private hit(method: Method): void {
    this.calls.push(method);
    this.n[method] = (this.n[method] ?? 0) + 1;
    const rule = this.o.failOn?.find((f) => f.method === method && f.call === this.n[method]);
    if (rule) throw rule.error ?? new WlmError('RequestFailed', `fake: ${method} fails`, { status: 500 });
  }

  private list(which: 'library' | 'saveDialog'): PlaylistSummary[] {
    const ok = this.o.listings ?? 'both';
    if (ok === 'none' || (ok !== 'both' && ok !== which)) throw new WlmError('Rejected', `fake: ${which} listing unavailable`, { status: 400 });
    const all = this.o.staleListings ? [...this.playlists, ...this.gone] : [...this.playlists];
    return all.map(([id, p]) => ({ id, title: p.title, privacy: p.privacy, containsVideo: null }));
  }

  async listViaLibrary() {
    this.hit('listViaLibrary');
    return this.list('library');
  }
  async listViaSaveDialog(_videoId: string) {
    this.hit('listViaSaveDialog');
    return this.list('saveDialog');
  }
  readonly createdVideoIds: string[][] = [];
  private gone = new Map<string, Pl>();
  async create(title: string, videoIds: string[]) {
    this.hit('create');
    this.createdVideoIds.push([...videoIds]);
    const id = `PLfake${this.nextId++}`;
    this.playlists.set(id, { title, description: '', privacy: 'PRIVATE', entries: videoIds.map((videoId) => ({ entryId: `e${this.nextEntry++}`, videoId })) });
    return { id: this.o.createNoId ? null : (this.o.createReturnsId ?? id) };
  }
  async edit(playlistId: string, actions: Array<Record<string, string>>): Promise<EditOutcome> {
    this.hit('edit');
    const p = this.playlists.get(playlistId);
    if (!p) throw new WlmError('Rejected', 'fake: no such playlist', { status: 400 });
    const added: Record<string, string> = {};
    for (const a of actions) {
      const at = (entryId: string | undefined) => p.entries.findIndex((e) => e.entryId === entryId);
      switch (a.action) {
        case 'ACTION_ADD_VIDEO': {
          if (this.o.duplicates === false && p.entries.some((e) => e.videoId === a.addedVideoId)) break;
          const entryId = `e${this.nextEntry++}`;
          p.entries.push({ entryId, videoId: a.addedVideoId! });
          added[a.addedVideoId!] = entryId;
          break;
        }
        case 'ACTION_REMOVE_VIDEO':
          p.entries = p.entries.filter((e) => e.entryId !== a.setVideoId);
          break;
        case 'ACTION_MOVE_VIDEO_BEFORE':
        case 'ACTION_MOVE_VIDEO_AFTER': {
          const [moving] = p.entries.splice(at(a.setVideoId), 1);
          const anchor = at(a.action === 'ACTION_MOVE_VIDEO_BEFORE' ? a.movedSetVideoIdSuccessor : a.movedSetVideoIdPredecessor);
          p.entries.splice(a.action === 'ACTION_MOVE_VIDEO_BEFORE' ? anchor : anchor + 1, 0, moving!);
          break;
        }
        case 'ACTION_SET_PLAYLIST_NAME':
          p.title = a.playlistName!;
          break;
        case 'ACTION_SET_PLAYLIST_DESCRIPTION':
          p.description = a.playlistDescription!;
          break;
        default:
          throw new WlmError('Rejected', `fake: unknown action ${a.action}`, { status: 400 });
      }
    }
    return { ok: true, status: 'STATUS_SUCCEEDED', addedSetVideoIds: added };
  }
  async read(playlistId: string): Promise<{ header: PlaylistHeader; entries: Entry[] }> {
    this.hit('read');
    const p = this.playlists.get(playlistId);
    if (!p) throw new WlmError('RequestFailed', 'fake: playlist not found', { status: 404 });
    const entries = p.entries.map((e, position) => ({
      entryId: e.entryId, videoId: e.videoId, position, title: e.videoId, channelName: null, channelId: null,
      durationSec: null, publishedText: null, progressPct: null, thumbnailUrl: null, isShort: false, available: true,
    }));
    return { header: { title: p.title, description: p.description, privacy: p.privacy, count: p.entries.length }, entries: this.o.hideEntries ? [] : entries };
  }
  async deletePlaylist(playlistId: string) {
    this.hit('deletePlaylist');
    const p = this.playlists.get(playlistId);
    if (!this.o.deleteDoesNothing && p) {
      this.gone.set(playlistId, p);
      this.playlists.delete(playlistId);
    }
    return { status: 'STATUS_SUCCEEDED' };
  }
}

