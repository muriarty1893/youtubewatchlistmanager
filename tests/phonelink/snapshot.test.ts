// The phone's view of the app state (spec §5).
import { expect, test } from 'vitest';
import { dashboardOf } from '../../src/manager/dashboard';
import { isCommand, SNAPSHOT_SCHEMA } from '../../src/phonelink/protocol';
import { snapshotOf } from '../../src/phonelink/snapshot';
import { setupLists } from '../helpers/listController';

const META = { version: 7, extVersion: '0.8.0', now: 5000 };
const ID = 'a'.repeat(32);

async function world() {
  const t = setupLists({ wl: ['va', 'vb', 'vc'] });
  t.yt.seedList('PL1', 'Podcasts', ['vb', 'vz'], { marker: true });
  t.yt.seedList('PL2', 'Coding', ['vc'], { marker: true });
  await t.c.start();
  await t.c.idle();
  return t;
}

test('carries schema and meta', async () => {
  const { c } = await world();
  const s = snapshotOf(c.getState(), META);
  expect(s.schema).toBe(SNAPSHOT_SCHEMA);
  expect(s.schema).toBe(1);
  expect(s).toMatchObject({ version: 7, extVersion: '0.8.0', sentAt: 5000 });
});

test('Watch Later keeps YouTube order and counts copies across loaded lists', async () => {
  const { c } = await world();
  const s = snapshotOf(c.getState(), META);
  expect(s.wl.entries.map((e) => e.videoId)).toEqual(['va', 'vb', 'vc']);
  expect(s.wl.total).toBe(3);
  const copies = (id: string) => s.wl.entries.find((e) => e.videoId === id)!.copies;
  expect(copies('vb')).toBe(2);
  expect(copies('va')).toBe(1);
  expect(s.listEntries.PL1!.map((e) => e.videoId)).toEqual(['vb', 'vz']);
  expect(s.listEntries.PL1!.find((e) => e.videoId === 'vz')!.copies).toBe(1);
});

test('lists follow the tree, with depth, color and pins', async () => {
  const { c } = await world();
  c.nestList('PL2', 'PL1');
  c.togglePinned('PL1');
  const s = snapshotOf(c.getState(), META);
  expect(s.lists.map((l) => [l.id, l.depth])).toEqual([
    ['PL1', 0],
    ['PL2', 1],
  ]);
  expect(s.lists[0]).toMatchObject({ title: 'Podcasts', pinned: true, archive: false, color: 0 });
  expect(s.lists[1]!.color).toBe(1);
});

test('home holds video ids from the dashboard', async () => {
  const { c } = await world();
  const st = c.getState();
  const s = snapshotOf(st, META);
  const d = dashboardOf(st);
  expect(s.home.recent).toEqual(d.recent.map((e) => e.videoId));
  expect(s.home.quick).toEqual(d.quick.map((e) => e.videoId));
  expect(s.home.wlCount).toBe(d.wlCount);
  expect(s.home.lists.map((l) => l.id)).toEqual(d.lists.map((l) => l.id));
  expect(s.home.lists[0]!.thumbs).toEqual(d.lists[0]!.thumbs.map((e) => e.videoId));
});

test('watched marks and notes, with missing note fields defaulted', async () => {
  const { c } = await world();
  c.markWatched(['va']);
  c.setNote('vb', { text: 'later' });
  c.setNote('vc', { tags: ['music'] });
  const s = snapshotOf(c.getState(), META);
  expect(s.watched).toEqual(['va']);
  expect(s.notes.vb).toEqual({ text: 'later', tags: [] });
  expect(s.notes.vc).toEqual({ text: '', tags: ['music'] });
});

test('pending lists unfinished operations only', async () => {
  const { c, wlEntry } = await world();
  expect(snapshotOf(c.getState(), META).pending).toEqual([]);
  const op = c.remove([wlEntry('va')])!;
  const s = snapshotOf(c.getState(), META);
  expect(s.pending).toHaveLength(1);
  expect(s.pending[0]).toMatchObject({ opId: op.id, kind: 'remove', videoIds: ['va'], playlistId: 'WL' });
  await c.idle();
  expect(snapshotOf(c.getState(), META).pending).toEqual([]);
});

test('isCommand accepts the six kinds and rejects bad input', () => {
  const ok = [
    { id: ID, kind: 'remove', args: { entryIds: ['e1'] } },
    { id: ID, kind: 'add-to-lists', args: { videoIds: ['v'], listIds: ['PL1'], move: true } },
    { id: ID, kind: 'remove-from-list', args: { listId: 'PL1', entryIds: ['e1'] } },
    { id: ID, kind: 'mark-watched', args: { videoIds: ['v'], on: false } },
    { id: ID, kind: 'undo', args: {} },
    { id: ID, kind: 'undo', args: { opId: 'op1' } },
    { id: ID, kind: 'open-list', args: { listId: 'PL1' } },
  ];
  for (const x of ok) expect(isCommand(x), JSON.stringify(x)).toBe(true);
  const bad = [
    { id: ID, kind: 'delete-everything', args: {} },
    { id: 'not-hex', kind: 'remove', args: { entryIds: ['e1'] } },
    { id: ID, kind: 'remove', args: { entryIds: [1] } },
    { id: ID, kind: 'remove', args: { entryIds: Array.from({ length: 5001 }, (_, i) => `e${i}`) } },
    { id: ID, kind: 'mark-watched', args: { videoIds: ['v'] } },
    null,
    'remove',
  ];
  for (const x of bad) expect(isCommand(x), JSON.stringify(x)?.slice(0, 80)).toBe(false);
});

test('web thumbnail links are left out (the phone builds them from the id); inline images stay', async () => {
  const t = setupLists({ wl: ['va', 'vb'] });
  await t.c.start();
  await t.c.idle();
  const st = t.c.getState();
  const entries = st.list!.entries.map((e, i) => ({ ...e, thumbnailUrl: i === 0 ? 'https://i.ytimg.com/vi/va/hqdefault.jpg?sqp=-oaymwEcCNACELwBSFXyq4qpAw4IARUAAIhCGAFwAcABBg==&rs=AOn4CLD' : 'data:image/svg+xml,x' }));
  const s = snapshotOf({ ...st, list: { ...st.list!, entries } }, META);
  expect(s.wl.entries[0]!.thumbnailUrl).toBeNull();
  expect(s.wl.entries[1]!.thumbnailUrl).toBe('data:image/svg+xml,x');
});

test('a video on its way out is left out at once, before YouTube confirms it', async () => {
  const { c, wlEntry } = await world();
  c.remove([wlEntry('va')]);
  const pl1 = c.getState().listData['PL1']!.entries.find((e) => e.videoId === 'vb')!.entryId;
  c.removeFromList('PL1', [pl1]);
  const s = snapshotOf(c.getState(), META);
  expect(s.wl.entries.map((e) => e.videoId)).toEqual(['vb', 'vc']);
  expect(s.wl.total).toBe(2);
  expect(s.listEntries['PL1']!.map((e) => e.videoId)).toEqual(['vz']);
  await c.idle();
  expect(snapshotOf(c.getState(), META).wl.entries.map((e) => e.videoId)).toEqual(['vb', 'vc']);
});
