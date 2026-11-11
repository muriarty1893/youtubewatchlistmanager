// The controller's lists: discovery, sidebar order, drafts, opening a list (Plan 3b-2 Task 5).
import { expect, test } from 'vitest';
import { createController } from '../../src/app/controller';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { KEYS, memoryKV } from '../../src/store/kv';
import { setupLists } from '../helpers/listController';

test("lists made here appear in the sidebar order they were created; other playlists don't", async () => {
  const yt = new FakeYouTube(['w1']);
  yt.seedList('PL1', 'Podcasts', ['a', 'b'], { marker: true });
  yt.seedList('PL2', 'Music', ['c']);
  yt.seedList('PL3', 'Talks', ['d'], { marker: true });
  const { c, kv } = setupLists({ yt });
  await c.start();
  expect(c.getState().listsEnabled).toBe(true);
  expect(c.getState().lists).toEqual([
    { id: 'PL1', title: 'Podcasts', privacy: 'PRIVATE', count: 2, pending: null },
    { id: 'PL3', title: 'Talks', privacy: 'PRIVATE', count: 1, pending: null },
  ]);

  // YouTube lists them in another order now, and a new list was made on another computer
  const listMine = yt.listMine.bind(yt);
  yt.listMine = async () => (await listMine()).reverse();
  yt.seedList('PL4', 'New', ['e'], { marker: true });
  await c.refresh(true);
  expect(c.getState().lists.map((l) => l.title)).toEqual(['Podcasts', 'Talks', 'New']);

  // a restart shows the saved lists right away, before YouTube is asked
  const again = setupLists({ yt, kv });
  const started = again.c.start();
  await Promise.resolve();
  await started;
  expect(await kv.get(KEYS.lists)).toEqual([
    { id: 'PL1', title: 'Podcasts', privacy: 'PRIVATE', count: 2 },
    { id: 'PL3', title: 'Talks', privacy: 'PRIVATE', count: 1 },
    { id: 'PL4', title: 'New', privacy: 'PRIVATE', count: 1 },
  ]);
  expect(again.c.getState().lists.map((l) => l.id)).toEqual(['PL1', 'PL3', 'PL4']);
});

test("opening a list shows its videos in YouTube's playlist order, marks which are in Watch Later, and restores Watch Later's sort on return", async () => {
  const { c, yt, wlEntry } = setupLists({ wl: ['w1', 'w2', 'w3'] });
  const list = yt.seedList('PL1', 'Podcasts', ['w2', 'x9', 'w1'], { marker: true });
  await c.start();
  c.setQuery({ sort: 'title', desc: true, oldestN: 2 });
  c.toggle(wlEntry('w1'));

  await c.openSource({ kind: 'list', id: 'PL1' });
  const s = c.getState();
  expect(s.source).toEqual({ kind: 'list', id: 'PL1' });
  expect(s.selection.ids.size).toBe(0);
  expect(s.query).toMatchObject({ sort: 'custom', desc: false });
  const rows = c.visible();
  // custom order: the newest added on top
  expect(rows.map((r) => [r.videoId, r.wlEntryId])).toEqual([
    ['w1', wlEntry('w1')],
    ['x9', null],
    ['w2', wlEntry('w2')],
  ]);
  // rows are the playlist's own entries
  expect(rows.map((r) => r.entryId)).toEqual(list.entries().map((e) => e.entryId).reverse());
  c.setQuery({ sort: 'youtube' });
  expect(c.visible().map((r) => r.videoId)).toEqual(['w2', 'x9', 'w1']);
  expect(s.listData.PL1?.entries).toHaveLength(3);

  await c.openSource({ kind: 'wl' });
  expect(c.getState().query).toMatchObject({ sort: 'title', desc: true, oldestN: 2 });
  expect(c.visible().every((r) => r.wlEntryId === r.entryId)).toBe(true);

  // the second time it opens from the copy, with one quick check
  const reads = list.calls.loadPage;
  await c.openSource({ kind: 'list', id: 'PL1' });
  expect(list.calls.loadPage - reads).toBe(1);
  expect(c.visible()).toHaveLength(3);
});

test('a list changed elsewhere is reloaded when opened again', async () => {
  const { c, yt } = setupLists();
  const list = yt.seedList('PL1', 'Podcasts', ['a', 'b'], { marker: true });
  await c.start();
  await c.openSource({ kind: 'list', id: 'PL1' });
  await c.openSource({ kind: 'wl' });
  list.removeElsewhere('a');
  await c.openSource({ kind: 'list', id: 'PL1' });
  expect(c.visible().map((r) => r.videoId)).toEqual(['b']);
  expect(c.getState().lists[0]?.count).toBe(1);
});

test('a list dropped on refresh closes if it was open', async () => {
  const { c, yt } = setupLists();
  yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
  yt.seedList('PL2', 'Talks', ['b'], { marker: true });
  await c.start();
  await c.openSource({ kind: 'list', id: 'PL1' });
  yt.setDescription('PL1', 'someone removed the note');
  await c.refresh(true);
  const s = c.getState();
  expect(s.source).toEqual({ kind: 'wl' });
  expect(s.lists.map((l) => l.id)).toEqual(['PL2']);
  expect(s.listData.PL1).toBeUndefined();
  expect(c.visible().map((r) => r.videoId)).toEqual(['w1', 'w2', 'w3']);
});

test('drafts are local, named by the same rules, and empty', async () => {
  const { c, yt, kv } = setupLists();
  yt.seedList('PL1', 'İzlenecek', ['a'], { marker: true });
  await c.start();
  const made = c.createDraft('  Later  ');
  expect(made).toEqual({ id: expect.any(String) });
  const id = (made as { id: string }).id;
  expect(c.getState().drafts).toEqual([{ id, name: 'Later' }]);
  expect(c.createDraft('   ')).toEqual({ error: 'Give the list a name.' });
  expect(c.createDraft('x'.repeat(61))).toEqual({ error: 'Keep the name under 60 characters.' });
  expect(c.createDraft('x'.repeat(60))).toEqual({ id: expect.any(String) });
  expect(c.createDraft('LATER')).toEqual({ error: 'You already have a list with that name.' });
  expect(c.createDraft('izlenecek')).toEqual({ error: 'You already have a list with that name.' });

  await c.openSource({ kind: 'draft', id });
  expect(c.visible()).toEqual([]);
  expect(c.renameDraft(id, 'izlenecek')).toBe('You already have a list with that name.');
  expect(c.renameDraft(id, 'Later')).toBeNull();
  expect(c.renameDraft(id, 'Soon')).toBeNull();
  expect(c.getState().drafts[0]).toEqual({ id, name: 'Soon' });
  await c.idle();
  expect(await kv.get(KEYS.listDrafts)).toEqual(c.getState().drafts);

  c.deleteDraft(id);
  expect(c.getState().source).toEqual({ kind: 'wl' });
  expect(c.getState().drafts.map((d) => d.id)).not.toContain(id);
  expect(yt.calls.create).toBe(0);
});

test("without playlists, nothing about lists runs", async () => {
  const yt = new FakeYouTube(['w1']);
  yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
  const c = createController({ api: yt.wl, kv: memoryKV(), now: () => 1000, sleep: async () => {}, newId: () => 'id' });
  await c.start();
  await c.refresh(true);
  expect(yt.calls.listMine).toBe(0);
  expect(yt.calls.readMeta).toBe(0);
  expect(c.getState()).toMatchObject({ listsEnabled: false, lists: [], drafts: [], source: { kind: 'wl' } });
  expect(c.visible().map((r) => [r.videoId, r.wlEntryId === r.entryId])).toEqual([['w1', true]]);
});
