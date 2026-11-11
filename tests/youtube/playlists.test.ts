// Strict playlist requests (spec: lists-as-playlists §3.1a). Real responses from the user's
// playlist test live in the git-ignored tests/fixtures/pl-*.json; those tests are skipped
// when the files are missing, and synthetic variants cover the same shapes.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { createWatchLaterApi } from '../../src/youtube/api';
import { WlmError } from '../../src/youtube/errors';
import {
  LISTING_PROBE_VIDEO,
  MARKER_TEXT,
  createPlaylistsApi,
  isNotFound,
} from '../../src/youtube/playlists';
import type { TransportResponse } from '../../src/youtube/transport';
import { fakeTransport, ok } from '../helpers/fakeTransport';
import { firstPage, simpleItems } from '../helpers/ytFixtures';

const dir = new URL('../fixtures/', import.meta.url);
const has = (name: string) => existsSync(new URL(name, dir));
/** A captured exchange's answer, as the transport gave it. */
const answer = (name: string): TransportResponse => {
  const x = JSON.parse(readFileSync(new URL(name, dir), 'utf8')) as { httpStatus: number; json: unknown };
  return { httpStatus: x.httpStatus, json: x.json };
};
const succeeded = { status: 'STATUS_SUCCEEDED' };

const option = (playlistId: string, title: string, privacy?: string) => ({
  playlistAddToOptionRenderer: {
    playlistId,
    title: { simpleText: title },
    ...(privacy !== undefined ? { privacy } : {}),
    containsSelectedVideos: 'NONE',
  },
});
const saveDialog = (options: unknown[]) => ({
  responseContext: { mainAppWebResponseContext: { loggedOut: false } },
  contents: [{ addToPlaylistRenderer: { playlists: options, actions: [] } }],
});
const notYet = { alerts: [{ alertRenderer: { type: 'ERROR', text: { runs: [{ text: 'The playlist does not exist.' }] } } }] };
const deleted404: TransportResponse = {
  httpStatus: 404,
  json: { error: { code: 404, message: 'Requested entity was not found.', status: 'NOT_FOUND' } },
};

describe('listMine', () => {
  test('listMine reads the save dialog and leaves out WL and LL (synthetic)', async () => {
    const { transport, calls } = fakeTransport([
      ok(saveDialog([option('WL', 'Watch later', 'PRIVATE'), option('LL', 'Liked'), option('PL1', 'Podcasts', 'PRIVATE'), option('PL2', 'Go', 'PUBLIC'), option('PL3', 'Odd', 'SOMETHING_NEW')])),
    ]);
    const lists = await createPlaylistsApi(transport).listMine();
    expect(calls).toEqual([{ endpoint: 'playlist/get_add_to_playlist', body: { videoIds: [LISTING_PROBE_VIDEO] } }]);
    expect(lists).toEqual([
      { id: 'PL1', title: 'Podcasts', privacy: 'PRIVATE' },
      { id: 'PL2', title: 'Go', privacy: 'PUBLIC' },
      { id: 'PL3', title: 'Odd', privacy: null },
    ]);
  });

  test.skipIf(!has('pl-save-dialog.json'))('listMine reads the save dialog and leaves out WL and LL (real)', async () => {
    const { transport } = fakeTransport([answer('pl-save-dialog.json')]);
    const lists = await createPlaylistsApi(transport).listMine();
    expect(lists).toHaveLength(6);
    expect(lists.map((l) => l.id)).not.toContain('WL');
    expect(lists[0]).toEqual({ id: 'PLi6Ws7JkYLw7Hku9bCeuriP-OAKH6Uq5C', title: 'go', privacy: 'PUBLIC' });
    expect(lists.filter((l) => l.privacy === 'PRIVATE')).toHaveLength(5);
  });

  test.each([
    ['no dialog', { contents: [{ somethingElse: {} }] }],
    ['an option without an id', saveDialog([{ playlistAddToOptionRenderer: { title: { simpleText: 'x' } } }])],
    ['an option without a title', saveDialog([{ playlistAddToOptionRenderer: { playlistId: 'PL1' } }])],
    ['an unknown item', saveDialog([option('PL1', 'a'), { somethingNew: {} }])],
  ])('a save dialog with %s is a format change', async (_name, json) => {
    const { transport } = fakeTransport([ok(json)]);
    await expect(createPlaylistsApi(transport).listMine()).rejects.toMatchObject({ name: 'YouTubeFormatChanged' });
  });
});

describe('create', () => {
  test('create sends the first videos and returns the new id (synthetic)', async () => {
    const { transport, calls } = fakeTransport([ok({ playlistId: 'PLnew', actions: [{ x: { playlistId: 'WL' } }] })]);
    const id = await createPlaylistsApi(transport).create('Podcasts', ['a', 'b']);
    expect(id).toBe('PLnew');
    expect(calls).toEqual([{ endpoint: 'playlist/create', body: { title: 'Podcasts', privacyStatus: 'PRIVATE', videoIds: ['a', 'b'] } }]);
  });

  test.skipIf(!has('pl-create.json'))('create sends the first videos and returns the new id (real)', async () => {
    const { transport } = fakeTransport([answer('pl-create.json')]);
    expect(await createPlaylistsApi(transport).create('WLM test — safe to delete', ['jNQXAC9IVRw'])).toBe('PLW6gUgImnMt8');
  });

  test('create without a root playlistId is a format change', async () => {
    // a nested playlistId (e.g. in a snackbar's link) is not the new playlist
    const { transport } = fakeTransport([ok({ actions: [{ browseEndpoint: { playlistId: 'PLother' } }] })]);
    await expect(createPlaylistsApi(transport).create('x', ['a'])).rejects.toMatchObject({ name: 'YouTubeFormatChanged' });
  });
});

describe('readMeta', () => {
  test('readMeta gives the title and the marker description (synthetic)', async () => {
    const page = firstPage({ items: simpleItems('a', 3), countText: ['3 videos'], browseId: 'VLPL1', meta: { title: 'Podcasts', description: MARKER_TEXT } });
    const noDescription = firstPage({ items: simpleItems('a', 1), countText: ['1 video'], browseId: 'VLPL1', meta: { title: 'Other' } });
    const { transport, calls } = fakeTransport([ok(page), ok(noDescription)]);
    const api = createPlaylistsApi(transport);
    expect(await api.playlist('PL1').readMeta()).toEqual({ title: 'Podcasts', description: MARKER_TEXT, count: 3 });
    expect(await api.playlist('PL1').readMeta()).toEqual({ title: 'Other', description: '', count: 1 });
    expect(calls[0]).toEqual({ endpoint: 'browse', body: { browseId: 'VLPL1' } });
  });

  test.skipIf(!has('pl-page-4.json'))('readMeta gives the title and the marker description (real)', async () => {
    const { transport } = fakeTransport([answer('pl-page-4.json'), answer('pl-page-1.json')]);
    const api = createPlaylistsApi(transport);
    expect(await api.playlist('PLW6gUgImnMt8').readMeta()).toEqual({ title: 'WLM test — safe to delete', description: MARKER_TEXT, count: 2 });
    expect(await api.playlist('PLW6gUgImnMt8').readMeta()).toEqual({ title: 'WLM test — safe to delete', description: '', count: 1 });
  });

  test('a page without playlist metadata is a format change', async () => {
    const { transport } = fakeTransport([ok(firstPage({ items: simpleItems('a', 1), countText: ['1 video'] }))]);
    await expect(createPlaylistsApi(transport).playlist('PL1').readMeta()).rejects.toMatchObject({ name: 'YouTubeFormatChanged' });
  });

  test('an empty playlist reads with no count', async () => {
    const { transport } = fakeTransport([ok(firstPage({ items: [], omitList: true, countAt: 'none', meta: { title: 'Empty', description: MARKER_TEXT } }))]);
    expect(await createPlaylistsApi(transport).playlist('PL1').readMeta()).toEqual({ title: 'Empty', description: MARKER_TEXT, count: null });
  });
});

describe('not found', () => {
  test('a new playlist that is not there yet, and a deleted one, both read as not found (synthetic)', async () => {
    const { transport } = fakeTransport([ok(notYet), deleted404, ok(notYet), deleted404, deleted404]);
    const pl = createPlaylistsApi(transport).playlist('PL1');
    const errors: unknown[] = [];
    for (const call of [
      () => pl.readMeta(),
      () => pl.readMeta(),
      () => pl.loadPage({ continuation: null, startPosition: 0 }),
      () => pl.loadPage({ continuation: null, startPosition: 0 }),
      () => pl.addVideos(['a']),
    ]) {
      errors.push(await call().catch((e: unknown) => e));
    }
    for (const e of errors) {
      expect(isNotFound(e)).toBe(true);
      expect(e).toMatchObject({ name: 'Rejected' });
      expect((e as Error).message).toMatch(/^YouTube: /);
    }
    expect((errors[0] as Error).message).toBe('YouTube: The playlist does not exist.');
  });

  test.skipIf(!has('pl-not-yet.json') || !has('pl-read-deleted.json'))(
    'a new playlist that is not there yet, and a deleted one, both read as not found (real)',
    async () => {
      const { transport } = fakeTransport([answer('pl-not-yet.json'), answer('pl-read-deleted.json')]);
      const pl = createPlaylistsApi(transport).playlist('PLW6gUgImnMt8');
      expect(isNotFound(await pl.readMeta().catch((e: unknown) => e))).toBe(true);
      expect(isNotFound(await pl.readMeta().catch((e: unknown) => e))).toBe(true);
    },
  );

  test('other errors are not "not found", and Watch Later keeps its own mapping', async () => {
    const { transport } = fakeTransport([{ httpStatus: 503, json: {} }, deleted404, ok(notYet)]);
    const api = createPlaylistsApi(transport);
    const e503 = await api.playlist('PL1').readMeta().catch((e: unknown) => e);
    expect(isNotFound(e503)).toBe(false);
    expect(e503).toMatchObject({ name: 'RequestFailed' });
    const wl404 = await api.playlist('WL').loadPage({ continuation: null, startPosition: 0 }).catch((e: unknown) => e);
    expect(wl404).toMatchObject({ name: 'RequestFailed', details: { status: 404 } });
    const wlAlert = await api.playlist('WL').loadPage({ continuation: null, startPosition: 0 }).catch((e: unknown) => e);
    expect(wlAlert).toMatchObject({ name: 'YouTubeFormatChanged' });
    expect(isNotFound(new Error('x'))).toBe(false);
    expect(isNotFound(new WlmError('Rejected', 'x'))).toBe(false);
  });
});

describe('edits', () => {
  test('move, rename and describe send the confirmed actions', async () => {
    const { transport, calls } = fakeTransport([ok(succeeded), ok(succeeded), ok(succeeded), ok(succeeded), ok(succeeded), ok(succeeded)]);
    const pl = createPlaylistsApi(transport).playlist('PL1');
    await pl.move('s3', { before: 's1' });
    await pl.move('s1', { after: 's2' });
    await pl.rename('Talks');
    await pl.describe(MARKER_TEXT);
    await pl.addVideos(['v1']);
    await pl.removeEntries(['s2']);
    expect(calls.map((c) => c.body)).toEqual([
      { playlistId: 'PL1', actions: [{ action: 'ACTION_MOVE_VIDEO_BEFORE', setVideoId: 's3', movedSetVideoIdSuccessor: 's1' }] },
      { playlistId: 'PL1', actions: [{ action: 'ACTION_MOVE_VIDEO_AFTER', setVideoId: 's1', movedSetVideoIdPredecessor: 's2' }] },
      { playlistId: 'PL1', actions: [{ action: 'ACTION_SET_PLAYLIST_NAME', playlistName: 'Talks' }] },
      { playlistId: 'PL1', actions: [{ action: 'ACTION_SET_PLAYLIST_DESCRIPTION', playlistDescription: MARKER_TEXT }] },
      { playlistId: 'PL1', actions: [{ action: 'ACTION_ADD_VIDEO', addedVideoId: 'v1' }] },
      { playlistId: 'PL1', actions: [{ action: 'ACTION_REMOVE_VIDEO', setVideoId: 's2' }] },
    ]);
    expect(calls.every((c) => c.endpoint === 'browse/edit_playlist')).toBe(true);
  });

  test('an edit YouTube did not apply is rejected', async () => {
    const { transport } = fakeTransport([ok({ status: 'STATUS_FAILED' })]);
    await expect(createPlaylistsApi(transport).playlist('PL1').rename('x')).rejects.toMatchObject({ name: 'Rejected', details: { status: 'STATUS_FAILED' } });
  });

  test.skipIf(!has('pl-edit-add.json'))('a real add answer reports the new entry id', async () => {
    const { transport } = fakeTransport([answer('pl-edit-add.json')]);
    const out = await createPlaylistsApi(transport).playlist('PLW6gUgImnMt8').addVideos(['dQw4w9WgXcQ']);
    expect(out.ok).toBe(true);
    expect(out.addedSetVideoIds.dQw4w9WgXcQ).toEqual(expect.any(String));
  });
});

describe('reading a playlist', () => {
  test('playlist(id).loadPage reads any playlist with the Watch Later parser (synthetic)', async () => {
    const page = firstPage({ items: simpleItems('a', 2), countText: ['2 videos'], browseId: 'VLPL1', unavailableParams: 'U1', meta: { title: 'P' } });
    const { transport, calls } = fakeTransport([ok(page), ok(page)]);
    const pl = createPlaylistsApi(transport).playlist('PL1');
    const p = await pl.loadPage({ continuation: null, startPosition: 0 });
    expect(p.entries.map((e) => e.videoId)).toEqual(['a0', 'a1']);
    expect(p.totalCount).toBe(2);
    expect(p.showUnavailableParams).toBe('U1');
    await pl.loadPage({ continuation: null, startPosition: 0, showUnavailableParams: 'U1' });
    expect(calls.map((c) => c.body)).toEqual([{ browseId: 'VLPL1' }, { browseId: 'VLPL1', params: 'U1' }]);
  });

  test.skipIf(!has('pl-page-4.json'))('playlist(id).loadPage reads any playlist with the Watch Later parser (real)', async () => {
    const { transport } = fakeTransport([answer('pl-page-4.json')]);
    const p = await createPlaylistsApi(transport).playlist('PLW6gUgImnMt8').loadPage({ continuation: null, startPosition: 0 });
    expect(p.entries).toHaveLength(2);
    expect(p.totalCount).toBe(2);
    expect(p.entries.map((e) => e.videoId)).toEqual(['jNQXAC9IVRw', 'dQw4w9WgXcQ']);
  });

  test('an empty playlist reads as no entries and count 0', async () => {
    const empty = firstPage({ items: [], omitList: true, countAt: 'none', meta: { title: 'Empty' } });
    const { transport } = fakeTransport([ok(empty), ok(empty)]);
    const api = createPlaylistsApi(transport);
    const p = await api.playlist('PL1').loadPage({ continuation: null, startPosition: 0 });
    expect(p).toMatchObject({ entries: [], continuation: null, totalCount: 0 });
    // Watch Later keeps its strict reading: no list there is a changed format
    await expect(api.playlist('WL').loadPage({ continuation: null, startPosition: 0 })).rejects.toMatchObject({ name: 'YouTubeFormatChanged' });
  });

  test("Watch Later's show-unavailable item is not taken for another playlist's", async () => {
    const page = firstPage({ items: simpleItems('a', 1), countText: ['1 video'], unavailableParams: 'WLPARAMS', meta: { title: 'P' } });
    const { transport } = fakeTransport([ok(page)]);
    expect((await createPlaylistsApi(transport).playlist('PL1').loadPage({ continuation: null, startPosition: 0 })).showUnavailableParams).toBeNull();
  });

  test('playlist("WL") is the Watch Later api', async () => {
    const page = firstPage({ items: simpleItems('a', 1), countText: ['1 video'], unavailableParams: 'P' });
    const a = fakeTransport([ok(page), ok(succeeded)]);
    const b = fakeTransport([ok(page), ok(succeeded)]);
    const viaPlaylists = createPlaylistsApi(a.transport).playlist('WL');
    const direct = createWatchLaterApi(b.transport);
    expect(await viaPlaylists.loadPage({ continuation: null, startPosition: 0 })).toEqual(await direct.loadPage({ continuation: null, startPosition: 0 }));
    await viaPlaylists.addVideos(['x']);
    await direct.addVideos(['x']);
    expect(a.calls).toEqual(b.calls);
  });
});

describe('delete', () => {
  test("delete accepts YouTube's command-only answer (synthetic)", async () => {
    const { transport, calls } = fakeTransport([ok({ command: { commandExecutorCommand: { commands: [] } } })]);
    await createPlaylistsApi(transport).delete('PL1');
    expect(calls).toEqual([{ endpoint: 'playlist/delete', body: { playlistId: 'PL1' } }]);
  });

  test.skipIf(!has('pl-delete.json'))("delete accepts YouTube's command-only answer (real)", async () => {
    const { transport } = fakeTransport([answer('pl-delete.json')]);
    await expect(createPlaylistsApi(transport).delete('PLW6gUgImnMt8')).resolves.toBeUndefined();
  });

  test('a refused delete still fails', async () => {
    const { transport } = fakeTransport([{ httpStatus: 403, json: {} }, { httpStatus: 200, json: { responseContext: { mainAppWebResponseContext: { loggedOut: true } } } }]);
    const api = createPlaylistsApi(transport);
    await expect(api.delete('PL1')).rejects.toMatchObject({ name: 'NotLoggedIn' });
    await expect(api.delete('PL1')).rejects.toMatchObject({ name: 'NotLoggedIn' });
  });
});
