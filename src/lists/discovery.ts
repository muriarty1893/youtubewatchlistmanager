// Finds the user's lists among their playlists: only playlists made here, recognized by the
// marker in their description (spec: lists-as-playlists §3.2). Other playlists are read once
// and remembered as 'other'; known lists are read on every discovery, so a removed marker or a
// deleted playlist is noticed.

import type { KnownList } from '../app/types';
import { LIST_MARKER, isNotFound, type PlaylistMeta, type PlaylistsApi } from '../youtube/playlists';

export type Seen = Record<string, 'list' | 'other'>;

export interface Discovery {
  lists: KnownList[];
  seen: Seen;
  /** known lists that are no longer lists: deleted, or their marker removed */
  dropped: string[];
}

/** The playlist's details, or null when YouTube says it isn't there (now). */
async function readOrNull(api: PlaylistsApi, id: string): Promise<PlaylistMeta | null> {
  try {
    return await api.playlist(id).readMeta();
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
}

/** `imported`: playlists made elsewhere that the user made lists (no marker needed). */
export async function discoverLists(api: PlaylistsApi, seen: Seen, imported: ReadonlySet<string> = new Set()): Promise<Discovery> {
  const listed = await api.listMine();
  const listedIds = new Set(listed.map((p) => p.id));
  const lists: KnownList[] = [];
  const next: Seen = {};
  const dropped: string[] = [];

  for (const p of listed) {
    if (seen[p.id] === 'other' && !imported.has(p.id)) {
      next[p.id] = 'other';
      continue;
    }
    const meta = await readOrNull(api, p.id);
    if (meta === null) {
      // listed but not readable: new and still settling, or just deleted; look again next time
      if (seen[p.id] === 'list') dropped.push(p.id);
      continue;
    }
    if (meta.description.includes(LIST_MARKER) || imported.has(p.id)) {
      next[p.id] = 'list';
      lists.push({ id: p.id, title: meta.title, privacy: p.privacy, count: meta.count });
    } else {
      next[p.id] = 'other';
      if (seen[p.id] === 'list') dropped.push(p.id);
    }
  }

  // Known lists the listing left out: YouTube's listings lag behind, so read them directly.
  for (const [id, kind] of Object.entries(seen)) {
    if (kind !== 'list' || listedIds.has(id)) continue;
    const meta = await readOrNull(api, id);
    if (meta !== null && (meta.description.includes(LIST_MARKER) || imported.has(id))) {
      next[id] = 'list';
      lists.push({ id, title: meta.title, privacy: null, count: meta.count });
    } else {
      dropped.push(id);
    }
  }

  return { lists, seen: next, dropped };
}
