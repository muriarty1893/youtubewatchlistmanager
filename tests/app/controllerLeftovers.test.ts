import { expect, test } from 'vitest';
import { createController } from '../../src/app/controller';
import { KEYS, memoryKV, type KV } from '../../src/store/kv';
import type { WatchLaterApi } from '../../src/youtube/api';
import { WlmError } from '../../src/youtube/errors';
import { FakeWatchLater, type FakeOptions } from '../helpers/fakeWatchLater';

const vid = (i: number) => `x${String(i).padStart(10, '0')}`;
const vids = (n: number) => Array.from({ length: n }, (_, i) => vid(i));
const link = (id: string) => `https://youtu.be/${id}`;
const loggedOut = () => new WlmError('NotLoggedIn', 'logged out', { status: 401 });

function gate() {
  let open!: () => void;
  const p = new Promise<void>((r) => (open = r));
  return { p, open };
}

function setup(
  videoIds = vids(30),
  opts: FakeOptions = { pageSize: 10 },
  o: { kv?: KV; wrap?: (f: FakeWatchLater) => WatchLaterApi; clock?: { t: number } } = {},
) {
  const fake = new FakeWatchLater(videoIds, opts);
  const kv = o.kv ?? memoryKV();
  const clock = o.clock ?? { t: 1000 };
  let n = 0;
  const c = createController({ api: o.wrap ? o.wrap(fake) : fake, kv, now: () => clock.t, sleep: async () => {}, newId: () => `id${++n}` });
  const entryOf = (videoId: string) => c.getState().list!.entries.find((e) => e.videoId === videoId)!.entryId;
  return { c, fake, kv, clock, entryOf };
}

test('undoing a removal does not re-add videos that were already gone', async () => {
  const { c, fake, entryOf } = setup(vids(30), { pageSize: 10, rejectRemovalsOfMissing: true });
  await c.start();
  const ids = [entryOf(vid(1)), entryOf(vid(2)), entryOf(vid(3))];
  fake.removeElsewhere(vid(2));
  c.remove(ids);
  await c.idle();
  c.undo();
  await c.idle();
  expect(fake.addCalls).toEqual([[vid(1), vid(3)]]);
});

test('the removal message lists videos that were already gone separately', async () => {
  const { c, fake, entryOf } = setup(vids(30), { pageSize: 10, rejectRemovalsOfMissing: true });
  await c.start();
  const ids = [entryOf(vid(1)), entryOf(vid(2)), entryOf(vid(3))];
  fake.removeElsewhere(vid(2));
  c.remove(ids);
  await c.idle();
  expect(c.getState().notice).toBe('Removed 2 of 3 — confirmed by YouTube · 1 already gone');
});

test('the add message lists videos that were already there separately', async () => {
  const { c, fake } = setup();
  await c.start();
  // added from another device since the list was loaded
  fake.addElsewhere('BBBBBBBBBBB');
  c.addFromText(`${link('AAAAAAAAAAA')} ${link('BBBBBBBBBBB')}`);
  await c.idle();
  expect(c.getState().notice).toBe('Added 1 of 2 — confirmed by YouTube · 1 already in Watch Later');
});

test('a removal where every video was already gone does not claim YouTube confirmed it', async () => {
  const { c, fake, entryOf } = setup(vids(30), { pageSize: 10, rejectRemovalsOfMissing: true });
  await c.start();
  const id = entryOf(vid(4));
  fake.removeElsewhere(vid(4));
  c.remove([id]);
  await c.idle();
  expect(c.getState().notice).toBe('Removed 0 of 1 — 1 already gone');
});

test('the 5,000 cap counts adds that are still waiting', async () => {
  const { c, fake } = setup(vids(4998), { pageSize: 1000 });
  await c.start();
  expect(c.addFromText(link('AAAAAAAAAAA')).queued).toEqual(['AAAAAAAAAAA']);
  const r = c.addFromText(`${link('BBBBBBBBBBB')} ${link('CCCCCCCCCCC')}`);
  expect(r.overCapacity).toBe(true);
  await c.idle();
  expect(fake.addCalls).toEqual([['AAAAAAAAAAA']]);
});

test('the 5,000 cap counts removals that run first', async () => {
  const { c, fake, entryOf } = setup(vids(5000), { pageSize: 1000 });
  await c.start();
  c.remove([entryOf(vid(0))]);
  const r = c.addFromText(link('AAAAAAAAAAA'));
  expect(r.overCapacity).toBe(false);
  await c.idle();
  expect(fake.entries()).toHaveLength(5000);
  expect(fake.entries()[0]!.videoId).toBe('AAAAAAAAAAA');
});

test('undoing a removal is refused when it would go over 5,000', async () => {
  const { c, fake, entryOf } = setup(vids(5000), { pageSize: 1000 });
  await c.start();
  c.remove([entryOf(vid(0)), entryOf(vid(1))]);
  await c.idle();
  fake.addElsewhere('AAAAAAAAAAA');
  fake.addElsewhere('BBBBBBBBBBB');
  await c.refresh(true);
  c.undo();
  await c.idle();
  expect(fake.addCalls).toEqual([]);
  expect(c.getState().notice).toBe('Undo would take Watch Later over 5,000 videos — nothing re-added.');
  expect(c.getState().history.find((r) => r.kind === 'remove')?.undone).toBe(false);
});

test('the logged-out warning goes away once YouTube answers again', async () => {
  const { c, entryOf } = setup(vids(30), { pageSize: 10, failOn: [{ method: 'removeEntries', call: 1, error: loggedOut() }] });
  await c.start();
  c.remove([entryOf(vid(1))]);
  await c.idle();
  expect(c.getState().loggedOut).toBe(true);
  await c.refresh();
  expect(c.getState().loggedOut).toBe(false);
  expect(c.getState().operations[0]!.status).toBe('failed');
});

test('coming back to the tab while logged out checks again even if the list is fresh', async () => {
  const { c, fake, entryOf } = setup(vids(30), { pageSize: 10, failOn: [{ method: 'removeEntries', call: 1, error: loggedOut() }] });
  await c.start();
  c.remove([entryOf(vid(1))]);
  await c.idle();
  const before = fake.calls.loadPage;
  await c.refreshIfStale();
  expect(fake.calls.loadPage).toBeGreaterThan(before);
  expect(c.getState().loggedOut).toBe(false);
});

test('a refresh that finds you logged out shows the warning', async () => {
  const { c, fake } = setup(vids(30), { pageSize: 10 });
  await c.start();
  fake.loadPage = async () => {
    throw loggedOut();
  };
  await c.refresh();
  expect(c.getState().loggedOut).toBe(true);
});

test('a custom order that cannot be saved is reported', async () => {
  const inner = memoryKV();
  const kv: KV = {
    get: (k) => inner.get(k),
    set: (k, v) => (k === KEYS.order ? Promise.reject(new Error('storage full')) : inner.set(k, v)),
    setMany: (values) => inner.setMany(values),
  };
  const { c } = setup(vids(30), { pageSize: 10 }, { kv });
  await c.start();
  await c.idle();
  expect(c.getState().notice).toBe("Couldn't save your custom order: storage full");
});

test('exclusive work (the connection test) keeps changes from running until it ends', async () => {
  const { c, fake, entryOf } = setup();
  await c.start();
  const g = gate();
  const steps: string[] = [];
  const running = c.runExclusive(async () => {
    steps.push('test start');
    await g.p;
    steps.push('test end');
  });
  await new Promise((r) => setTimeout(r, 0));
  c.remove([entryOf(vid(1))]);
  await new Promise((r) => setTimeout(r, 0));
  expect(fake.removeCalls).toEqual([]);
  g.open();
  await running;
  await c.idle();
  expect(steps).toEqual(['test start', 'test end']);
  expect(fake.removeCalls).toHaveLength(1);
});

test('a retry that goes through clears the logged-out warning', async () => {
  const { c, entryOf } = setup(vids(30), { pageSize: 10, failOn: [{ method: 'removeEntries', call: 1, error: loggedOut() }] });
  await c.start();
  const op = c.remove([entryOf(vid(1))])!;
  await c.idle();
  expect(c.getState().loggedOut).toBe(true);
  c.retry(op.id);
  await c.idle();
  expect(c.getState().loggedOut).toBe(false);
});

test('discarding the failed change while still logged out keeps the warning', async () => {
  const { c, entryOf } = setup(vids(30), { pageSize: 10, failOn: [{ method: 'removeEntries', call: 1, error: loggedOut() }] });
  await c.start();
  const op = c.remove([entryOf(vid(1))])!;
  await c.idle();
  c.discard(op.id);
  await c.idle();
  expect(c.getState().loggedOut).toBe(true);
});
