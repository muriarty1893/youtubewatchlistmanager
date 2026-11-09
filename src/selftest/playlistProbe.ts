// Tolerant playlist requests for the playlist connection test (spec: lists-as-playlists §3, §5).
// Each request is the one YouTube's web client makes; what the lists need is pulled out by
// searching the response, and every exchange is reported, so the test's report shows exactly
// what YouTube answered. Strict parsers are written from these answers in Plan 3b-2.

import { createSender, type ApiHooks } from '../youtube/api';
import { formatChanged, WlmError } from '../youtube/errors';
import { assertLoggedIn, at, isObj, parseBrowsePage, parseCountText, parseEditResponse, textOf } from '../youtube/parse';
import type { Transport } from '../youtube/transport';
import type { EditOutcome, Entry } from '../youtube/types';

type Obj = Record<string, unknown>;

export interface PlaylistSummary {
  id: string;
  title: string;
  privacy: string | null;
  containsVideo: boolean | null;
}

export interface PlaylistHeader {
  title: string | null;
  description: string | null;
  privacy: string | null;
  count: number | null;
}

export interface PlaylistProbe {
  /** browse FEplaylist_aggregation (the library's Playlists page) */
  listViaLibrary(): Promise<PlaylistSummary[]>;
  /** playlist/get_add_to_playlist (the "Save to…" dialog) */
  listViaSaveDialog(videoId: string): Promise<PlaylistSummary[]>;
  /** playlist/create, private, with its first videos (as YouTube's own "new playlist" does) */
  create(title: string, videoIds: string[]): Promise<{ id: string | null }>;
  /** browse/edit_playlist on any playlist */
  edit(playlistId: string, actions: Array<Record<string, string>>): Promise<EditOutcome>;
  /** browse VL<id>, first page */
  read(playlistId: string): Promise<{ header: PlaylistHeader; entries: Entry[] }>;
  /** playlist/delete */
  deletePlaylist(playlistId: string): Promise<{ status: string | null }>;
}

/** Every object under `json` for which `match` holds, depth-first in document order. */
export function findAll(json: unknown, match: (o: Obj) => boolean): Obj[] {
  const out: Obj[] = [];
  const visit = (node: unknown) => {
    if (Array.isArray(node)) {
      for (const x of node) visit(x);
    } else if (isObj(node)) {
      if (match(node)) out.push(node);
      for (const v of Object.values(node)) visit(v);
    }
  };
  visit(json);
  return out;
}

const SPECIAL = new Set(['WL', 'LL']);

/** Playlists in a listing: renderers with `playlistId` + title, and playlist lockup view-models. */
function collectPlaylists(json: unknown): PlaylistSummary[] {
  const seen = new Map<string, PlaylistSummary>();
  findAll(json, (o) => {
    let id: string | null = null;
    let title: string | null = null;
    if (typeof o.playlistId === 'string' && o.playlistId !== '') {
      id = o.playlistId;
      title = textOf(o.title);
    } else if (typeof o.contentId === 'string' && typeof o.contentType === 'string' && o.contentType.includes('PLAYLIST')) {
      id = o.contentId;
      title = textOf(at(o, ['metadata', 'lockupMetadataViewModel', 'title']));
    }
    if (id === null || title === null || SPECIAL.has(id) || seen.has(id)) return false;
    const contains = o.containsSelectedVideos;
    seen.set(id, {
      id,
      title,
      privacy: typeof o.privacy === 'string' ? o.privacy : null,
      containsVideo: contains === 'ALL' ? true : contains === 'NONE' ? false : null,
    });
    return true;
  });
  return [...seen.values()];
}

function countFrom(text: string | null): number | null {
  if (text === null) return null;
  if (/^\s*no videos/i.test(text)) return 0;
  try {
    return parseCountText(text);
  } catch {
    return null;
  }
}

/** The first non-null value of each field across the header shapes YouTube uses. */
function readHeader(json: unknown): PlaylistHeader {
  const classic = at(json, ['header', 'playlistHeaderRenderer']);
  const vm = at(json, ['header', 'pageHeaderRenderer', 'content', 'pageHeaderViewModel']);
  const sidebar = findAll(at(json, ['sidebar']), (o) => isObj(o.playlistSidebarPrimaryInfoRenderer))[0]?.playlistSidebarPrimaryInfoRenderer;
  const pick = <T>(...xs: Array<T | null | undefined>): T | null => xs.find((x) => x !== null && x !== undefined) ?? null;
  return {
    title: pick(textOf(at(classic, ['title'])), textOf(at(vm, ['title', 'dynamicTextViewModel', 'text'])), textOf(at(sidebar, ['title']))),
    description: pick(
      textOf(at(classic, ['descriptionText'])),
      textOf(at(classic, ['description'])),
      textOf(at(vm, ['description', 'descriptionPreviewViewModel', 'description'])),
      textOf(at(sidebar, ['description'])),
    ),
    privacy: pick(typeof at(classic, ['privacy']) === 'string' ? (at(classic, ['privacy']) as string) : null),
    count: countFrom(textOf(at(classic, ['numVideosText']))),
  };
}

export function createPlaylistProbe(t: Transport, hooks: ApiHooks = {}): PlaylistProbe {
  const send = createSender(t, hooks);
  return {
    listViaLibrary: () =>
      send('browse', { browseId: 'FEplaylist_aggregation' }, (json) => {
        assertLoggedIn(json);
        return collectPlaylists(json);
      }),
    listViaSaveDialog: (videoId) =>
      send('playlist/get_add_to_playlist', { videoIds: [videoId] }, (json) => {
        assertLoggedIn(json);
        return collectPlaylists(json);
      }),
    create: (title, videoIds) =>
      send('playlist/create', { title, privacyStatus: 'PRIVATE', videoIds }, (json) => {
        assertLoggedIn(json);
        if (!isObj(json)) throw formatChanged('playlist/create', 'response is not an object');
        // only the response's own playlistId: a nested one may belong to anything (e.g. a WL watch link)
        return { id: typeof json.playlistId === 'string' && json.playlistId !== '' ? json.playlistId : null };
      }),
    edit: (playlistId, actions) =>
      send('browse/edit_playlist', { playlistId, actions }, (json) => {
        assertLoggedIn(json);
        const outcome = parseEditResponse(json);
        if (!outcome.ok) throw new WlmError('Rejected', `YouTube did not apply the change (${outcome.status}).`, { status: outcome.status });
        return outcome;
      }),
    read: (playlistId) =>
      send('browse', { browseId: `VL${playlistId}` }, (json) => {
        assertLoggedIn(json);
        const header = readHeader(json);
        try {
          const page = parseBrowsePage(json, 0);
          return { header: { ...header, count: page.totalCount ?? header.count }, entries: page.entries };
        } catch {
          // an empty playlist has no list part; only a page with neither a header nor a list is a changed format
          if (header.title === null && header.count === null) {
            // YouTube's "this playlist does not exist" page: an error alert and nothing else (any language)
            const alert = findAll(at(json, ['alerts']), (o) => isObj(o.alertRenderer) && o.alertRenderer.type === 'ERROR')[0];
            if (alert) {
              const text = textOf((alert.alertRenderer as Obj).text) ?? 'playlist not found';
              throw new WlmError('Rejected', `YouTube: ${text}`, { status: 200, notFound: true, playlistId });
            }
            throw formatChanged(`VL${playlistId}`, 'neither a playlist header nor a list');
          }
          return { header, entries: [] };
        }
      }),
    deletePlaylist: (playlistId) =>
      send('playlist/delete', { playlistId }, (json) => {
        assertLoggedIn(json);
        return { status: isObj(json) && typeof json.status === 'string' ? json.status : null };
      }),
  };
}
