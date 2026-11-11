// List changes through the queue, with undo (Plan 3b-2 Task 6).
import { expect, test } from 'vitest';
import type { HistoryRecord } from '../../src/app/types';
import { createHistory } from '../../src/history/history';
import { LIST_GONE } from '../../src/queue/queue';
import { KEYS, memoryKV } from '../../src/store/kv';
import { MARKER_TEXT } from '../../src/youtube/playlists';
import { setupLists } from '../helpers/listController';

const order = (yt: { list(id: string): { entries(): Array<{ videoId: string }> } | undefined }, id: string) =>
  yt.list(id)!.entries().map((e) => e.videoId);
const record = (s: { history: HistoryRecord[] }, kind: HistoryRecord['kind']) => s.history.find((r) => r.kind === kind)!;

test('history.put replaces the record with the same opId, or adds it at the top', async () => {
  const h = createHistory(memoryKV());
  const r = (opId: string, label: string): HistoryRecord => ({ opId, kind: 'list-add', at: 1, label, items: [], orderBefore: null, undone: false });
  await h.put(r('a', 'one'));
  await h.put(r('b', 'two'));
  await h.put(r('a', 'one again'));
  expect((await h.list()).map((x) => [x.opId, x.label])).toEqual([
    ['b', 'two'],
    ['a', 'one again'],
  ]);
});

test('adding to a list skips videos already in it and loads it first if needed', async () => {
  // with list sync off, a list isn't loaded until it is needed
  const kv = memoryKV();
  await kv.set(KEYS.settings, { syncLists: false });
  const { c, yt } = setupLists({ wl: ['w1', 'w2'], kv });
  yt.seedList('PL1', 'Podcasts', ['w1'], { marker: true });
  await c.start();
  expect(c.getState().listData.PL1).toBeUndefined();
  expect(await c.addToLists(['w1', 'w2'], [{ listId: 'PL1' }])).toEqual({ queued: 1 });
  await c.idle();
  expect(order(yt, 'PL1')).toEqual(['w1', 'w2']);
  const s = c.getState();
  expect(s.listData.PL1?.entries.map((e) => e.videoId)).toEqual(['w1', 'w2']);
  expect(s.lists[0]?.count).toBe(2);
  expect(record(s, 'list-add')).toMatchObject({ label: 'Add 1 video to Podcasts', list: { playlistId: 'PL1', title: 'Podcasts' } });
  expect(record(s, 'list-add').items.map((i) => i.videoId)).toEqual(['w2']);
  expect(s.notice).toBe('Added 1 of 1 to Podcasts — confirmed by YouTube');

  expect(await c.addToLists(['w1', 'w2'], [{ listId: 'PL1' }])).toEqual({ queued: 0 });
  expect(c.getState().notice).toBe('Already in that list');
  expect(yt.list('PL1')!.addCalls).toHaveLength(1);
});

test('an add that would pass 5,000 in a list is refused with the limit message', async () => {
  const { c, yt } = setupLists({ wl: ['w1', 'w2'] });
  yt.seedList('PL1', 'Podcasts', ['a'], { marker: true, fake: { frozenCount: 4999 } });
  yt.seedList('PL2', 'Talks', [], { marker: true });
  await c.start();
  expect(await c.addToLists(['w1', 'w2'], [{ listId: 'PL2' }, { listId: 'PL1' }])).toEqual({
    error: "Podcasts would pass YouTube's 5,000-video limit",
  });
  await c.idle();
  expect(yt.list('PL1')!.addCalls).toEqual([]);
  expect(yt.list('PL2')!.addCalls).toEqual([]);
});

test('New list in the menu creates the playlist with the videos and the marker', async () => {
  const { c, yt } = setupLists({ wl: ['w1', 'w2'] });
  await c.start();
  expect(await c.addToLists(['w1', 'w2'], [{ newName: '  ' }])).toEqual({ error: 'Give the list a name.' });
  expect(await c.addToLists(['w1', 'w2'], [{ newName: 'Later' }])).toEqual({ queued: 2 });
  // while YouTube creates it, the name waits in the sidebar
  expect(c.getState().drafts).toEqual([{ id: expect.any(String), name: 'Later', creatingOpId: expect.any(String) }]);
  await c.idle();
  const s = c.getState();
  expect(s.drafts).toEqual([]);
  expect(s.lists).toEqual([{ id: 'PLfake1', title: 'Later', privacy: 'PRIVATE', count: 2, pending: null }]);
  expect(yt.meta('PLfake1')).toEqual({ title: 'Later', description: MARKER_TEXT, privacy: 'PRIVATE' });
  expect(order(yt, 'PLfake1')).toEqual(['w1', 'w2']);
  expect(record(s, 'list-create')).toMatchObject({ label: 'Create list Later', list: { playlistId: 'PLfake1', title: 'Later' } });
  // known as a list from now on, even before YouTube's listing shows it
  await c.refresh(true);
  expect(c.getState().lists.map((l) => l.id)).toEqual(['PLfake1']);
});

test('a draft becomes a list when videos are first added', async () => {
  const { c, yt } = setupLists({ wl: ['w1'] });
  await c.start();
  const { id } = c.createDraft('Soon') as { id: string };
  await c.openSource({ kind: 'draft', id });
  expect(await c.addToLists(['w1'], [{ draftId: id }])).toEqual({ queued: 1 });
  await c.idle();
  const s = c.getState();
  expect(s.drafts).toEqual([]);
  expect(s.lists.map((l) => l.title)).toEqual(['Soon']);
  expect(s.source).toEqual({ kind: 'list', id: 'PLfake1' });
  expect(c.visible().map((r) => r.videoId)).toEqual(['w1']);
  expect(yt.calls.create).toBe(1);
});

test('removing from a list saves a backup first, and undo puts the videos back in place', async () => {
  const { c, yt, listEntry } = setupLists();
  yt.seedList('PL1', 'Podcasts', ['a', 'b', 'c', 'd'], { marker: true });
  await c.start();
  await c.openSource({ kind: 'list', id: 'PL1' });
  c.removeFromList('PL1', [listEntry('PL1', 'b'), listEntry('PL1', 'c')]);
  await c.idle();
  let s = c.getState();
  expect(s.backups[0]?.reason).toBe('Remove 2 videos from Podcasts');
  expect(s.backups[0]?.entries.map((e) => e.videoId)).toEqual(['a', 'b', 'c', 'd']);
  expect(order(yt, 'PL1')).toEqual(['a', 'd']);
  // a list's custom order starts with the newest added on top
  expect(c.visible().map((r) => r.videoId)).toEqual(['d', 'a']);
  const rec = record(s, 'list-remove');
  expect(rec.items.map((i) => i.videoId)).toEqual(['b', 'c']);

  c.undo(rec.opId);
  await c.idle();
  expect(order(yt, 'PL1')).toEqual(['a', 'b', 'c', 'd']);
  s = c.getState();
  expect(s.history.find((r) => r.opId === rec.opId)?.undone).toBe(true);
  // back in their places in the custom order (newest on top), and in YouTube's order
  expect(c.visible().map((r) => r.videoId)).toEqual(['d', 'c', 'b', 'a']);
  c.setQuery({ sort: 'youtube' });
  expect(c.visible().map((r) => r.videoId)).toEqual(['a', 'b', 'c', 'd']);
});

test('rename and its undo; delete and its undo (recreated from the backup)', async () => {
  const { c, yt } = setupLists({ wl: ['w1'] });
  yt.seedList('PL1', 'Podcasts', ['w1', 'x9', 'x8'], { marker: true });
  await c.start();
  await c.openSource({ kind: 'list', id: 'PL1' });
  expect(c.deleteImpact('PL1')).toEqual({ total: 3, notInWatchLater: 2 });

  expect(c.renameList('PL1', ' Podcasts ')).toBeNull();
  expect(c.getState().lists[0]?.pending).toBeNull();
  expect(c.renameList('PL1', '')).toBe('Give the list a name.');
  expect(c.renameList('PL1', 'Talks')).toBeNull();
  expect(c.getState().lists[0]).toMatchObject({ title: 'Talks', pending: 'renaming' });
  await c.idle();
  expect(c.getState().lists[0]).toMatchObject({ title: 'Talks', pending: null });
  expect(yt.meta('PL1')?.title).toBe('Talks');
  const renamed = record(c.getState(), 'list-rename');
  expect(renamed).toMatchObject({ label: 'Rename list Podcasts to Talks', list: { playlistId: 'PL1', title: 'Talks', previousTitle: 'Podcasts' } });
  c.undo(renamed.opId);
  await c.idle();
  expect(yt.meta('PL1')?.title).toBe('Podcasts');
  expect(c.getState().lists[0]?.title).toBe('Podcasts');

  c.deleteList('PL1');
  await c.idle();
  let s = c.getState();
  expect(s.lists).toEqual([]);
  expect(s.source).toEqual({ kind: 'wl' });
  expect(yt.list('PL1')).toBeUndefined();
  expect(s.backups[0]).toMatchObject({ reason: 'Delete list Podcasts' });
  expect(s.backups[0]?.entries.map((e) => e.videoId)).toEqual(['w1', 'x9', 'x8']);
  const deleted = record(s, 'list-delete');
  expect(deleted).toMatchObject({ label: 'Delete list Podcasts', list: { playlistId: 'PL1', title: 'Podcasts' } });

  c.undo(deleted.opId);
  await c.idle();
  s = c.getState();
  expect(s.lists.map((l) => [l.id, l.title, l.count])).toEqual([['PLfake1', 'Podcasts', 3]]);
  expect(order(yt, 'PLfake1')).toEqual(['w1', 'x9', 'x8']);
  expect(yt.meta('PLfake1')?.description).toBe(MARKER_TEXT);
  expect(s.history.find((r) => r.opId === deleted.opId)?.undone).toBe(true);
});

test('undoing a new list deletes it', async () => {
  const { c, yt } = setupLists({ wl: ['w1'] });
  await c.start();
  await c.addToLists(['w1'], [{ newName: 'Later' }]);
  await c.idle();
  const created = record(c.getState(), 'list-create');
  c.undo(created.opId);
  await c.idle();
  expect(yt.list('PLfake1')).toBeUndefined();
  expect(c.getState().lists).toEqual([]);
  expect(c.getState().history.find((r) => r.opId === created.opId)?.undone).toBe(true);
});

test('a list deleted elsewhere makes its queued change fail with the clear message', async () => {
  const { c, yt } = setupLists({ wl: ['w1'] });
  yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
  await c.start();
  await c.openSource({ kind: 'list', id: 'PL1' });
  yt.deleteElsewhere('PL1');
  // an add checks the list first, and says so at once
  expect(await c.addToLists(['w1'], [{ listId: 'PL1' }])).toEqual({ error: 'Podcasts: This list no longer exists on YouTube' });
  // a change already queued fails with the same message
  c.renameList('PL1', 'Talks');
  await c.idle();
  const op = c.getState().operations.find((o) => o.playlistId === 'PL1')!;
  expect(op.status).toBe('failed');
  expect(op.error?.message).toBe(LIST_GONE);
});

test("a triage session's adds to one list are one undo step", async () => {
  const { c, yt } = setupLists({ wl: ['w1', 'w2', 'w3'] });
  yt.seedList('PL1', 'Podcasts', [], { marker: true });
  await c.start();
  await c.addToLists(['w1'], [{ listId: 'PL1' }], { group: 'g1' });
  await c.addToLists(['w2'], [{ listId: 'PL1' }], { group: 'g1' });
  await c.idle();
  const recs = c.getState().history.filter((r) => r.kind === 'list-add');
  // one record per session, list and kind
  expect(recs.map((r) => [r.opId, r.items.map((i) => i.videoId)])).toEqual([['g1:list-add:PL1', ['w1', 'w2']]]);
  c.undo('g1:list-add:PL1');
  await c.idle();
  expect(order(yt, 'PL1')).toEqual([]);
});
