// Settings, and syncing the lists along with Watch Later.
import { expect, test } from 'vitest';
import { DEFAULT_SETTINGS } from '../../src/app/controller';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { KEYS, memoryKV } from '../../src/store/kv';
import { setupLists } from '../helpers/listController';

function threeLists() {
  const yt = new FakeYouTube(['w1', 'w2']);
  const a = yt.seedList('PL1', 'Podcasts', ['a1', 'a2'], { marker: true });
  const b = yt.seedList('PL2', 'Talks', ['b1'], { marker: true });
  yt.seedList('PL3', 'Never opened', ['c1', 'c2', 'c3'], { marker: true });
  return { yt, a, b };
}

test('settings start at their defaults, change, and survive a restart', async () => {
  const kv = memoryKV();
  const { c } = setupLists({ kv });
  await c.start();
  expect(c.getState().settings).toEqual(DEFAULT_SETTINGS);
  expect(DEFAULT_SETTINGS).toEqual({ syncLists: true, dragMoves: true, moveByDefault: false, view: 'grid', archiveWatched: true, archiveListId: null });
  c.setSettings({ moveByDefault: true, view: 'list' });
  expect(c.getState().settings).toMatchObject({ moveByDefault: true, view: 'list', syncLists: true });
  await c.idle();
  expect(await kv.get(KEYS.settings)).toEqual({ ...DEFAULT_SETTINGS, moveByDefault: true, view: 'list' });

  const again = setupLists({ kv });
  await again.c.start();
  expect(again.c.getState().settings).toEqual({ ...DEFAULT_SETTINGS, moveByDefault: true, view: 'list' });
});

test('settings saved by an older version get the new ones at their defaults', async () => {
  const kv = memoryKV();
  await kv.set(KEYS.settings, { dragMoves: false });
  const { c } = setupLists({ kv });
  await c.start();
  expect(c.getState().settings).toEqual({ ...DEFAULT_SETTINGS, dragMoves: false });
});

test('syncing Watch Later also syncs every list, including ones never opened', async () => {
  const { yt, a, b } = threeLists();
  const { c } = setupLists({ yt });
  await c.start();
  // the start-up sync already loaded every list
  expect(Object.keys(c.getState().listData).sort()).toEqual(['PL1', 'PL2', 'PL3']);
  a.removeElsewhere('a1');
  b.addElsewhere('b9');
  await c.refresh(true);
  const s = c.getState();
  expect(s.listData.PL1?.entries.map((e) => e.videoId)).toEqual(['a2']);
  expect(s.listData.PL2?.entries.map((e) => e.videoId).sort()).toEqual(['b1', 'b9']);
  expect(s.lists.map((l) => [l.title, l.count])).toEqual([
    ['Podcasts', 1],
    ['Talks', 2],
    ['Never opened', 3],
  ]);
  expect(s.listSync).toBeNull();
});

test('with list sync off, only the open list is checked', async () => {
  const { yt, a } = threeLists();
  const kv = memoryKV();
  await kv.set(KEYS.settings, { syncLists: false });
  const { c } = setupLists({ yt, kv });
  await c.start();
  expect(Object.keys(c.getState().listData)).toEqual([]);
  await c.openSource({ kind: 'list', id: 'PL2' });
  a.removeElsewhere('a1');
  await c.refresh(true);
  expect(Object.keys(c.getState().listData)).toEqual(['PL2']);
});

test('a list that fails to sync is named, and the others still sync', async () => {
  const { yt, b } = threeLists();
  const { c } = setupLists({ yt });
  await c.start();
  const list = yt.list('PL1')!;
  const load = list.loadPage.bind(list);
  list.loadPage = async () => {
    throw Object.assign(new Error('boom'), { name: 'RequestFailed' });
  };
  b.addElsewhere('b9');
  await c.refresh(true);
  expect(c.getState().notice).toMatch(/^Couldn't sync Podcasts/);
  expect(c.getState().listData.PL2?.entries).toHaveLength(2);
  list.loadPage = load;
});
