// Two computers: separate local storage, one Chrome-synced storage.
import { expect, test } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { dividerToken } from '../../src/order/order';
import { memoryKV } from '../../src/store/kv';
import { setupLists } from '../helpers/listController';

function twoComputers() {
  const yt = new FakeYouTube(['w1', 'w2', 'w3']);
  yt.seedList('PL1', 'Podcasts', ['a', 'b', 'c'], { marker: true });
  yt.seedList('PL2', 'Music', ['m1']);
  const shared = memoryKV();
  const pc = () => setupLists({ yt, kv: memoryKV(), deps: { shared } });
  return { yt, pc };
}

test('bookmarks, sorts, list layout, pins, settings and watched marks follow to the other computer', async () => {
  const { yt, pc } = twoComputers();
  const a = pc();
  await a.c.start();
  a.c.setQuery({ sort: 'duration', desc: true });
  await a.c.openSource({ kind: 'list', id: 'PL1' });
  a.c.setQuery({ sort: 'title' });
  a.c.setQuery({ sort: 'custom' });
  const bEntry = a.listEntry('PL1', 'b');
  const id = a.c.addDivider('Later', { before: bEntry })!;
  a.c.togglePinned('PL1');
  a.c.setSettings({ archiveWatched: false, view: 'list' });
  await a.c.importLists(['PL2']);
  a.c.nestList('PL2', 'PL1');
  a.c.markWatched(['w3']);
  await a.c.idle();

  const b = pc();
  await b.c.start();
  await b.c.idle();
  const s = b.c.getState();
  expect(s.query).toMatchObject({ sort: 'duration', desc: true });
  expect(s.settings).toMatchObject({ archiveWatched: false, view: 'list' });
  expect(s.listLayout).toMatchObject({ pinned: ['PL1'], parent: { PL2: 'PL1' } });
  expect(s.lists.map((l) => l.id)).toEqual(['PL1', 'PL2']);
  expect([...s.watched]).toEqual(['w3']);
  expect(s.dividers[id]).toBe('Later');
  await b.c.openSource({ kind: 'list', id: 'PL1' });
  expect(b.c.getState().query.sort).toBe('custom');
  // newest on top: c, b, a — the line sits right above b
  expect(b.c.getState().listOrders.PL1).toEqual([a.listEntry('PL1', 'c'), dividerToken(id), bEntry, a.listEntry('PL1', 'a')]);
  expect(yt.list('PL1')).toBeTruthy();
});

test('moving, renaming and deleting a bookmark on one computer shows on the other when it comes back to the tab', async () => {
  const { pc } = twoComputers();
  const a = pc();
  await a.c.start();
  a.c.setQuery({ sort: 'custom' });
  const id = a.c.addDivider('Weekend', { before: 'w2' })!;
  await a.c.idle();
  const b = pc();
  await b.c.start();
  await b.c.idle();
  expect(b.c.getState().customOrder).toEqual(['w1', dividerToken(id), 'w2', 'w3']);

  b.c.moveDivider(id, { before: 'w3' });
  b.c.renameDivider(id, 'Sunday');
  await b.c.idle();
  await a.c.refreshIfStale();
  expect(a.c.getState().customOrder).toEqual(['w1', 'w2', dividerToken(id), 'w3']);
  expect(a.c.getState().dividers[id]).toBe('Sunday');

  a.c.deleteDivider(id);
  await a.c.idle();
  await b.c.refreshIfStale();
  expect(b.c.getState().customOrder).toEqual(['w1', 'w2', 'w3']);
  expect(b.c.getState().dividers).toEqual({});
});

test("the first time a computer syncs, its own bookmarks join the others' instead of being lost", async () => {
  const yt = new FakeYouTube(['w1', 'w2', 'w3']);
  const shared = memoryKV();
  const a = setupLists({ yt, kv: memoryKV(), deps: { shared } });
  await a.c.start();
  const fromA = a.c.addDivider('From A', { before: 'w2' })!;
  await a.c.idle();
  // B used the manager before sync existed
  const bLocal = memoryKV();
  let n = 0;
  const old = setupLists({ yt, kv: bLocal, deps: { newId: () => `b${++n}` } });
  await old.c.start();
  const fromB = old.c.addDivider('From B', { before: 'w3' })!;
  await old.c.idle();
  const b = setupLists({ yt, kv: bLocal, deps: { shared, newId: () => 'later-id' } });
  await b.c.start();
  await b.c.idle();
  expect(b.c.getState().customOrder).toEqual(['w1', dividerToken(fromA), 'w2', dividerToken(fromB), 'w3']);
  await a.c.refreshIfStale();
  expect(a.c.getState().dividers).toMatchObject({ [fromA]: 'From A', [fromB]: 'From B' });
});

test('custom orders and notes sync, small: only the moved videos are sent', async () => {
  const { pc } = twoComputers();
  const a = pc();
  await a.c.start();
  a.c.move(['w3'], 'top');
  await a.c.openSource({ kind: 'list', id: 'PL1' });
  a.c.moveInListOrder('PL1', [a.listEntry('PL1', 'a')], 'top');
  a.c.setNote('w1', { text: 'start at 12:00', tags: ['Rust', '#learn'] });
  a.c.tagVideos(['w2', 'w3'], ['learn']);
  await a.c.idle();

  const b = pc();
  await b.c.start();
  await b.c.idle();
  expect(b.c.getState().customOrder).toEqual(['w3', 'w1', 'w2']);
  await b.c.openSource({ kind: 'list', id: 'PL1' });
  expect(b.c.visible().map((r) => r.videoId)).toEqual(['a', 'c', 'b']);
  expect(b.c.getState().notes).toEqual({ w1: { text: 'start at 12:00', tags: ['rust', 'learn'] }, w2: { tags: ['learn'] }, w3: { tags: ['learn'] } });
  b.c.setQuery({ search: '12:00' });
  b.c.setQuery({ search: '' });
  await b.c.openSource({ kind: 'wl' });
  b.c.setQuery({ tags: ['rust'] });
  expect(b.c.visible().map((r) => r.videoId)).toEqual(['w1']);

  // B reorders; A sees it when it comes back
  b.c.move(['w1'], 'top');
  await b.c.idle();
  await a.c.refreshIfStale();
  expect(a.c.getState().customOrder).toEqual(['w1', 'w3', 'w2']);
});

test('notes and tags are searchable and filterable', async () => {
  const { pc } = twoComputers();
  const a = pc();
  await a.c.start();
  a.c.setNote('w2', { text: 'Recommended by Ali' });
  a.c.tagVideos(['w1', 'w3'], ['cooking']);
  a.c.setQuery({ search: 'ali' });
  expect(a.c.visible().map((r) => r.videoId)).toEqual(['w2']);
  a.c.setQuery({ search: '#cooking' });
  expect(a.c.visible().map((r) => r.videoId).sort()).toEqual(['w1', 'w3']);
  a.c.tagVideos(['w1'], ['cooking'], true);
  a.c.setQuery({ search: '', tags: ['cooking'] });
  expect(a.c.visible().map((r) => r.videoId)).toEqual(['w3']);
  a.c.setNote('w2', { text: '  ' });
  expect(a.c.getState().notes.w2).toBeUndefined();
});
