// Strict requests for the user's own playlists (spec: lists-as-playlists §3.1a, confirmed on the
// user's account). `playlist(id)` gives the Watch Later operations for any playlist, so the
// loader, sync and queue work on lists too; 'WL' is exactly the Watch Later api.

import { createSender, type ApiHooks, type WatchLaterApi } from './api';
import { WlmError, formatChanged } from './errors';
import { assertLoggedIn, at, isObj, parseBrowsePage, parseEditResponse, readTotalCount, textOf } from './parse';
import type { Transport } from './transport';
import type { EditOutcome } from './types';

/** A playlist is one of the user's lists only if its description contains this. */
export const LIST_MARKER = 'Made with Watch Later Manager';
/** The description the manager gives every list it creates. */
export const MARKER_TEXT = 'Made with Watch Later Manager — keep this line to keep the list in the manager.';
/** Any public video: the "Save to…" dialog needs one to list the user's playlists. */
export const LISTING_PROBE_VIDEO = 'jNQXAC9IVRw';

export interface PlaylistSummary {
  id: string;
  title: string;
  privacy: 'PRIVATE' | 'PUBLIC' | 'UNLISTED' | null;
}

export interface PlaylistMeta {
  title: string;
  description: string;
  /** null when the page shows no count (an empty playlist) */
  count: number | null;
}

export interface PlaylistOps extends WatchLaterApi {
  move(entryId: string, to: { before: string } | { after: string }): Promise<EditOutcome>;
  rename(title: string): Promise<EditOutcome>;
  describe(text: string): Promise<EditOutcome>;
  /** One browse of the first page. */
  readMeta(): Promise<PlaylistMeta>;
}

export interface PlaylistsApi {
  /** 'WL' behaves exactly like createWatchLaterApi. */
  playlist(id: string): PlaylistOps;
  /** The user's playlists from the "Save to…" dialog; Watch Later and Liked are left out. */
  listMine(): Promise<PlaylistSummary[]>;
  /** A private playlist with its first videos; resolves to the new playlist's id. */
  create(title: string, videoIds: string[]): Promise<string>;
  delete(id: string): Promise<void>;
}

/** YouTube's "this playlist does not exist" (a new playlist for a moment, or a deleted one). */
export const isNotFound = (e: unknown): boolean => e instanceof WlmError && e.details?.notFound === true;

const notFound = (message: string, status: number, playlistId: string) =>
  new WlmError('Rejected', `YouTube: ${message}`, { notFound: true, status, playlistId });

const SPECIAL = new Set(['WL', 'LL']);
const PRIVACY = new Set(['PRIVATE', 'PUBLIC', 'UNLISTED']);

/** The page YouTube answers for a playlist that isn't there: an ERROR alert and no page. */
function notFoundAlert(json: unknown): string | null {
  if (!isObj(json) || json.contents !== undefined || json.metadata !== undefined || !Array.isArray(json.alerts)) return null;
  for (const a of json.alerts) {
    const r = at(a, ['alertRenderer']);
    if (isObj(r) && r.type === 'ERROR') return textOf(r.text) ?? 'The playlist does not exist.';
  }
  return null;
}

function parseSaveDialog(json: unknown): PlaylistSummary[] {
  assertLoggedIn(json);
  const contents = at(json, ['contents']);
  const dialog = Array.isArray(contents) ? contents.map((c) => at(c, ['addToPlaylistRenderer'])).find(isObj) : undefined;
  if (dialog === undefined) throw formatChanged('contents[*].addToPlaylistRenderer');
  if (!Array.isArray(dialog.playlists)) throw formatChanged('addToPlaylistRenderer.playlists');
  const out: PlaylistSummary[] = [];
  dialog.playlists.forEach((item, i) => {
    const path = `addToPlaylistRenderer.playlists[${i}]`;
    const r = at(item, ['playlistAddToOptionRenderer']);
    if (!isObj(r)) throw formatChanged(path, 'unknown item type');
    const id = r.playlistId;
    if (typeof id !== 'string' || id === '') throw formatChanged(`${path}.playlistId`);
    const title = textOf(r.title);
    if (title === null) throw formatChanged(`${path}.title`);
    if (SPECIAL.has(id)) return;
    const privacy = typeof r.privacy === 'string' && PRIVACY.has(r.privacy) ? (r.privacy as PlaylistSummary['privacy']) : null;
    out.push({ id, title, privacy });
  });
  return out;
}

export function createPlaylistsApi(t: Transport, hooks: ApiHooks = {}): PlaylistsApi {
  const send = createSender(t, hooks);

  function playlist(id: string): PlaylistOps {
    const wl = id === 'WL';
    const browseId = `VL${id}`;

    /** Lists only: HTTP 404 and the "does not exist" page both mean the playlist isn't there. */
    async function guard<T>(fn: () => Promise<T>): Promise<T> {
      if (wl) return fn();
      try {
        return await fn();
      } catch (e) {
        if (e instanceof WlmError && e.details?.status === 404) throw notFound('Requested entity was not found.', 404, id);
        throw e;
      }
    }
    const checkPage = (json: unknown) => {
      if (wl) return;
      const alert = notFoundAlert(json);
      if (alert !== null) throw notFound(alert, 200, id);
    };

    function edit(actions: Array<Record<string, string>>): Promise<EditOutcome> {
      return guard(() =>
        send('browse/edit_playlist', { playlistId: id, actions }, (json) => {
          assertLoggedIn(json);
          checkPage(json);
          const outcome = parseEditResponse(json);
          if (!outcome.ok) {
            throw new WlmError('Rejected', `YouTube did not apply the change (${outcome.status}).`, { status: outcome.status });
          }
          return outcome;
        }),
      );
    }
    const noop = (): EditOutcome => ({ ok: true, status: 'NOOP', addedSetVideoIds: {} });

    return {
      loadPage({ continuation, startPosition, showUnavailableParams }) {
        const body: Record<string, unknown> =
          continuation !== null ? { continuation } : { browseId, ...(showUnavailableParams ? { params: showUnavailableParams } : {}) };
        return guard(() =>
          send('browse', body, (json) => {
            assertLoggedIn(json);
            checkPage(json);
            return parseBrowsePage(json, startPosition, { browseId, allowEmpty: !wl });
          }),
        );
      },
      async addVideos(videoIds) {
        if (videoIds.length === 0) return noop();
        return edit(videoIds.map((v) => ({ action: 'ACTION_ADD_VIDEO', addedVideoId: v })));
      },
      async removeEntries(entryIds) {
        if (entryIds.length === 0) return noop();
        return edit(entryIds.map((e) => ({ action: 'ACTION_REMOVE_VIDEO', setVideoId: e })));
      },
      move(entryId, to) {
        return edit([
          'before' in to
            ? { action: 'ACTION_MOVE_VIDEO_BEFORE', setVideoId: entryId, movedSetVideoIdSuccessor: to.before }
            : { action: 'ACTION_MOVE_VIDEO_AFTER', setVideoId: entryId, movedSetVideoIdPredecessor: to.after },
        ]);
      },
      rename(title) {
        return edit([{ action: 'ACTION_SET_PLAYLIST_NAME', playlistName: title }]);
      },
      describe(text) {
        return edit([{ action: 'ACTION_SET_PLAYLIST_DESCRIPTION', playlistDescription: text }]);
      },
      readMeta() {
        return guard(() =>
          send('browse', { browseId }, (json) => {
            assertLoggedIn(json);
            checkPage(json);
            const meta = at(json, ['metadata', 'playlistMetadataRenderer']);
            if (!isObj(meta)) throw formatChanged('metadata.playlistMetadataRenderer');
            if (typeof meta.title !== 'string') throw formatChanged('metadata.playlistMetadataRenderer.title');
            const description = meta.description;
            if (description !== undefined && typeof description !== 'string') {
              throw formatChanged('metadata.playlistMetadataRenderer.description');
            }
            return { title: meta.title, description: description ?? '', count: readTotalCount(json) };
          }),
        );
      },
    };
  }

  return {
    playlist,
    listMine: () => send('playlist/get_add_to_playlist', { videoIds: [LISTING_PROBE_VIDEO] }, parseSaveDialog),
    create: (title, videoIds) =>
      send('playlist/create', { title, privacyStatus: 'PRIVATE', videoIds }, (json) => {
        assertLoggedIn(json);
        // only the response's own playlistId: nested ones belong to links in the answer
        if (!isObj(json) || typeof json.playlistId !== 'string' || json.playlistId === '') throw formatChanged('playlist/create.playlistId');
        return json.playlistId;
      }),
    delete: async (id) => {
      // YouTube answers with commands only (no status): any 2xx that isn't a logout is done
      await send('playlist/delete', { playlistId: id }, (json: unknown) => {
        assertLoggedIn(json);
        if (!isObj(json)) throw formatChanged('playlist/delete', 'response is not an object');
      });
    },
  };
}
