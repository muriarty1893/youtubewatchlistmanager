import { expect, test } from 'vitest';
import { createController } from '../../src/app/controller';
import { memoryKV, type KV } from '../../src/store/kv';
import { FakeWatchLater, type FakeOptions } from '../helpers/fakeWatchLater';

/** 11-character ids so they work in YouTube links. */
const vid = (i: number) => `x${String(i).padStart(10, '0')}`;
const vids = (n: number) => Array.from({ length: n }, (_, i) => vid(i));
const link = (id: string) => `https://youtu.be/${id}`;

function setup(videoIds = vids(30), opts: FakeOptions = { pageSize: 10 }, kv: KV = memoryKV(), fake = new FakeWatchLater(videoIds, opts)) {
  const clock = { t: 1000 };
  let n = 0;
  const c = createController({ api: fake, kv, now: () => clock.t, sleep: async () => {}, newId: () => `id${++n}` });
  const entryOf = (videoId: string) => c.getState().list!.entries.find((e) => e.videoId === videoId)!.entryId;
  return { c, fake, kv, clock, entryOf };
}

test('start loads all and caches; next start is one request', async () => {
  const a = setup();
  await a.c.start();
  expect(a.c.getState().list!.entries).toHaveLength(30);
  const b = setup(undefined, undefined, a.kv, a.fake);
  const before = a.fake.calls.loadPage;
  await b.c.start();
  expect(a.fake.calls.loadPage - before).toBe(1);
  expect(b.c.getState().list!.entries).toHaveLength(30);
});

test('remove confirmed updates list, history, backup, notice', async () => {
  const { c, entryOf } = setup();
  await c.start();
  c.remove([vid(1), vid(2), vid(3)].map(entryOf));
  await c.idle();
  const s = c.getState();
  expect(s.list!.entries).toHaveLength(27);
  expect(s.list!.totalCount).toBe(27);
  expect(s.history[0]).toMatchObject({ kind: 'remove', undone: false });
  expect(s.history[0]!.items).toHaveLength(3);
  expect(s.backups).toHaveLength(1);
  expect(s.notice).toBe('Removed 3 of 3 — confirmed by YouTube');
  expect(s.pendingRemoval.size).toBe(0);
});

test('refresh prunes selection', async () => {
  const { c, fake, entryOf } = setup();
  await c.start();
  c.toggle(entryOf(vid(1)));
  c.toggle(entryOf(vid(2)));
  fake.removeElsewhere(vid(1));
  await c.refresh(true);
  expect([...c.getState().selection.ids]).toEqual([entryOf(vid(2))]);
});

test('refresh waits for running queue', async () => {
  const { c, fake, entryOf } = setup();
  await c.start();
  const logStart = fake.log.length;
  c.remove([entryOf(vid(5))]);
  await c.refresh(true);
  await c.idle();
  const log = fake.log.slice(logStart);
  const lastWrite = log.map((l) => l.startsWith('remove:')).lastIndexOf(true);
  const firstCont = log.indexOf('load:cont');
  expect(lastWrite).toBeGreaterThanOrEqual(0);
  expect(firstCont).toBeGreaterThan(lastWrite);
});

test('undo remove restores custom order slot', async () => {
  const { c, fake, entryOf } = setup();
  await c.start();
  c.move([vid(5)], 'bottom');
  expect(c.getState().customOrder.at(-1)).toBe(vid(5));
  c.remove([entryOf(vid(5))]);
  await c.idle();
  expect(c.getState().customOrder).not.toContain(vid(5));
  c.undo();
  await c.idle();
  expect(fake.entries().some((e) => e.videoId === vid(5))).toBe(true);
  expect(c.getState().customOrder.at(-1)).toBe(vid(5));
  expect(c.getState().history.find((r) => r.kind === 'remove')!.undone).toBe(true);
});

test('undo remove skips videos re-added elsewhere', async () => {
  const { c, fake, entryOf } = setup();
  await c.start();
  c.remove([entryOf(vid(5))]);
  await c.idle();
  fake.addElsewhere(vid(5));
  await c.refresh(true);
  const adds = fake.addCalls.length;
  c.undo();
  await c.idle();
  expect(fake.addCalls.length).toBe(adds);
  expect(c.getState().notice).toBe('Nothing to undo — already back');
});

test('undo add does not remove what is already gone', async () => {
  const { c, fake } = setup();
  await c.start();
  c.addFromText(link('AAAAAAAAAAA'));
  await c.idle();
  fake.removeElsewhere('AAAAAAAAAAA');
  await c.refresh(true);
  const removes = fake.log.filter((l) => l.startsWith('remove:')).length;
  c.undo();
  await c.idle();
  expect(fake.log.filter((l) => l.startsWith('remove:')).length).toBe(removes);
  expect(c.getState().notice).toBe('Nothing to undo — already back');
});

test('addFromText queues new ids only and the new video shows at the top', async () => {
  const { c } = setup();
  await c.start();
  const r = c.addFromText(`${link('BBBBBBBBBBB')} ${link(vid(1))} https://example.com/x`);
  expect(r).toEqual({ queued: ['BBBBBBBBBBB'], alreadyPresent: [vid(1)], notYouTube: ['https://example.com/x'], overCapacity: false });
  await c.idle();
  const s = c.getState();
  expect(s.list!.entries[0]).toMatchObject({ videoId: 'BBBBBBBBBBB', position: 0 });
  expect(s.list!.totalCount).toBe(31);
  expect(s.notice).toBe('Added 1 of 1 — confirmed by YouTube');
});

test('addFromText over capacity queues nothing', async () => {
  const { c, fake } = setup(vids(4999), { pageSize: 1000 });
  await c.start();
  const r = c.addFromText(`${link('CCCCCCCCCCC')} ${link('DDDDDDDDDDD')}`);
  expect(r.overCapacity).toBe(true);
  await c.idle();
  expect(fake.addCalls).toHaveLength(0);
});

test('selectAllMatching selects every filtered entry', async () => {
  const { c } = setup();
  await c.start();
  c.setQuery({ search: 'x000000001' });
  c.selectAllMatching();
  expect(c.getState().selection.ids.size).toBe(c.visible().length);
  expect(c.visible()).toHaveLength(10);
});

test('refreshIfStale only refreshes old caches', async () => {
  const { c, fake, clock } = setup();
  await c.start();
  clock.t += 60_000;
  let before = fake.calls.loadPage;
  await c.refreshIfStale();
  expect(fake.calls.loadPage - before).toBe(0);
  clock.t += 300_000;
  before = fake.calls.loadPage;
  await c.refreshIfStale();
  expect(fake.calls.loadPage - before).toBe(1);
});

test('removed elsewhere notice', async () => {
  const { c, fake } = setup();
  await c.start();
  fake.removeElsewhere(vid(3));
  fake.removeElsewhere(vid(4));
  await c.refresh(true);
  expect(c.getState().notice).toBe('2 videos were removed elsewhere');
});

test('idle() returns when the queue stopped with work left (e.g. logged out)', async () => {
  const { WlmError } = await import('../../src/youtube/errors');
  const loggedOut = new WlmError('NotLoggedIn', 'logged out', { status: 401 });
  const { c, entryOf } = setup(vids(30), { pageSize: 10, failOn: [{ method: 'removeEntries', call: 1, error: loggedOut }] });
  await c.start();
  c.remove([entryOf(vid(1))]);
  c.remove([entryOf(vid(2))]);
  await c.idle();
  const ops = c.getState().operations;
  expect(ops.map((o) => o.status).sort()).toEqual(['failed', 'queued']);
});
