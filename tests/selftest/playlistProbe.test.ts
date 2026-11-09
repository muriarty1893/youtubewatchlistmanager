import { expect, test, vi } from 'vitest';
import { createPlaylistProbe, findAll } from '../../src/selftest/playlistProbe';
import { fakeTransport, ok } from '../helpers/fakeTransport';
import { firstPage, pvr } from '../helpers/ytFixtures';

const runs = (...t: string[]) => ({ runs: t.map((text) => ({ text })) });

test('the save dialog listing gives ids, titles, privacy and whether the video is in each', async () => {
  const { transport, calls } = fakeTransport([
    ok({
      contents: [
        {
          addToPlaylistRenderer: {
            playlists: [
              { playlistAddToOptionRenderer: { playlistId: 'WL', title: { simpleText: 'Watch later' }, privacy: 'PRIVATE', containsSelectedVideos: 'NONE' } },
              { playlistAddToOptionRenderer: { playlistId: 'PLaaa', title: { simpleText: 'Music' }, privacy: 'PUBLIC', containsSelectedVideos: 'ALL' } },
              { playlistAddToOptionRenderer: { playlistId: 'PLbbb', title: runs('Coding'), privacy: 'PRIVATE', containsSelectedVideos: 'NONE' } },
            ],
          },
        },
      ],
    }),
  ]);
  const list = await createPlaylistProbe(transport).listViaSaveDialog('jNQXAC9IVRw');
  expect(calls[0]).toEqual({ endpoint: 'playlist/get_add_to_playlist', body: { videoIds: ['jNQXAC9IVRw'] } });
  expect(list).toEqual([
    { id: 'PLaaa', title: 'Music', privacy: 'PUBLIC', containsVideo: true },
    { id: 'PLbbb', title: 'Coding', privacy: 'PRIVATE', containsVideo: false },
  ]);
});

test('the library listing finds playlists in renderer and view-model shapes, without WL/LL and duplicates', async () => {
  const lockup = (id: string, title: string) => ({
    lockupViewModel: { contentId: id, contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST', metadata: { lockupMetadataViewModel: { title: { content: title } } } },
  });
  const { transport, calls } = fakeTransport([
    ok({
      contents: {
        items: [
          { gridPlaylistRenderer: { playlistId: 'PLaaa', title: runs('Music') } },
          lockup('PLbbb', 'Coding'),
          lockup('PLaaa', 'Music'),
          lockup('WL', 'Watch later'),
          { gridPlaylistRenderer: { playlistId: 'LL', title: runs('Liked videos') } },
          { lockupViewModel: { contentId: 'dQw4w9WgXcQ', contentType: 'LOCKUP_CONTENT_TYPE_VIDEO', metadata: { lockupMetadataViewModel: { title: { content: 'A video' } } } } },
        ],
      },
    }),
  ]);
  const list = await createPlaylistProbe(transport).listViaLibrary();
  expect(calls[0]).toEqual({ endpoint: 'browse', body: { browseId: 'FEplaylist_aggregation' } });
  expect(list.map((p) => [p.id, p.title])).toEqual([
    ['PLaaa', 'Music'],
    ['PLbbb', 'Coding'],
  ]);
});

test('create sends the first video like YouTube’s own dialog, and returns the new id or null', async () => {
  const { transport, calls } = fakeTransport([ok({ playlistId: 'PLnew', status: 'STATUS_SUCCEEDED' }), ok({ status: 'STATUS_SUCCEEDED' })]);
  const probe = createPlaylistProbe(transport);
  expect(await probe.create('WLM test — safe to delete', ['jNQXAC9IVRw'])).toEqual({ id: 'PLnew' });
  expect(calls[0]).toEqual({ endpoint: 'playlist/create', body: { title: 'WLM test — safe to delete', privacyStatus: 'PRIVATE', videoIds: ['jNQXAC9IVRw'] } });
  expect(await probe.create('x', ['jNQXAC9IVRw'])).toEqual({ id: null });
});

test('create only trusts a playlistId at the top of the response', async () => {
  const { transport } = fakeTransport([
    ok({ responseContext: {}, actions: [{ openPopupAction: { popup: { watchEndpoint: { playlistId: 'WL' } } } }] }),
    ok({ playlistId: '' }),
  ]);
  const probe = createPlaylistProbe(transport);
  expect(await probe.create('x', ['jNQXAC9IVRw'])).toEqual({ id: null });
  expect(await probe.create('x', ['jNQXAC9IVRw'])).toEqual({ id: null });
});

test('read gives the header’s title, description, privacy and count, and the entries', async () => {
  const page = firstPage({ items: [pvr({ videoId: 'jNQXAC9IVRw', title: 'Me at the zoo' })], countText: ['1', ' video'], countAt: 'header' });
  (page.header as { playlistHeaderRenderer: Record<string, unknown> }).playlistHeaderRenderer = {
    ...(page.header as { playlistHeaderRenderer: Record<string, unknown> }).playlistHeaderRenderer,
    title: { simpleText: 'WLM test — safe to delete' },
    descriptionText: { simpleText: 'Made with Watch Later Manager — keep this line to keep the list in the manager.' },
    privacy: 'PRIVATE',
  };
  const { transport, calls } = fakeTransport([ok(page)]);
  const { header, entries } = await createPlaylistProbe(transport).read('PLnew');
  expect(calls[0]).toEqual({ endpoint: 'browse', body: { browseId: 'VLPLnew' } });
  expect(header).toEqual({
    title: 'WLM test — safe to delete',
    description: 'Made with Watch Later Manager — keep this line to keep the list in the manager.',
    privacy: 'PRIVATE',
    count: 1,
  });
  expect(entries.map((e) => [e.videoId, e.entryId])).toEqual([['jNQXAC9IVRw', 'set-jNQXAC9IVRw']]);
});

test('an empty playlist reads as its header with no entries', async () => {
  const { transport } = fakeTransport([
    ok({ header: { playlistHeaderRenderer: { title: { simpleText: 'Empty' }, numVideosText: runs('No videos'), privacy: 'PRIVATE' } }, contents: {} }),
  ]);
  const { header, entries } = await createPlaylistProbe(transport).read('PLe');
  expect(header).toMatchObject({ title: 'Empty', privacy: 'PRIVATE', count: 0 });
  expect(entries).toEqual([]);
});

test('a read with neither a header nor a list throws YouTubeFormatChanged', async () => {
  const { transport } = fakeTransport([ok({ contents: {} })]);
  await expect(createPlaylistProbe(transport).read('PLx')).rejects.toMatchObject({ name: 'YouTubeFormatChanged' });
});

test('a 401 becomes NotLoggedIn and a 400 becomes Rejected, with the exchange reported', async () => {
  const onFailure = vi.fn();
  const { transport } = fakeTransport([
    { httpStatus: 401, json: {} },
    { httpStatus: 400, json: { error: { message: 'Precondition check failed.' } } },
  ]);
  const probe = createPlaylistProbe(transport, { onFailure });
  await expect(probe.deletePlaylist('PLx')).rejects.toMatchObject({ name: 'NotLoggedIn' });
  await expect(probe.edit('PLx', [{ action: 'ACTION_SET_PLAYLIST_NAME', playlistName: 'y' }])).rejects.toMatchObject({ name: 'Rejected' });
  expect(onFailure).toHaveBeenCalledTimes(2);
  expect(onFailure.mock.calls[0]![0]).toMatchObject({ endpoint: 'playlist/delete', body: { playlistId: 'PLx' }, httpStatus: 401 });
});

test('delete reports the status YouTube gave', async () => {
  const { transport } = fakeTransport([ok({ status: 'STATUS_SUCCEEDED' })]);
  expect(await createPlaylistProbe(transport).deletePlaylist('PLx')).toEqual({ status: 'STATUS_SUCCEEDED' });
});

test('findAll returns every matching object, depth-first', () => {
  const json = { a: [{ k: 1 }, { b: { k: 2 } }], k: 0 };
  expect(findAll(json, (o) => 'k' in o && typeof o.k === 'number' && o.k > 0).map((o) => o.k)).toEqual([1, 2]);
});

test('a page with only an error alert reads as "not found", in any language', async () => {
  const { transport } = fakeTransport([
    ok({ alerts: [{ alertRenderer: { type: 'ERROR', text: runs('Oynatma listesi mevcut değil.') } }], topbar: {}, microformat: {} }),
  ]);
  await expect(createPlaylistProbe(transport).read('PLnew')).rejects.toMatchObject({
    name: 'Rejected',
    message: 'YouTube: Oynatma listesi mevcut değil.',
    details: { notFound: true },
  });
});
