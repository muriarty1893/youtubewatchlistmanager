// Phone commands applied through the controller (spec §6).
import { expect, test } from 'vitest';
import { applyCommand } from '../../src/phonelink/commands';
import type { Command } from '../../src/phonelink/protocol';
import { KEYS, memoryKV } from '../../src/store/kv';
import { setupLists } from '../helpers/listController';

let n = 0;
const id = () => (++n).toString(16).padStart(32, '0');
const cmd = <K extends Command['kind']>(kind: K, args: Extract<Command, { kind: K }>['args']) => ({ id: id(), kind, args }) as Command;

async function world(opts: { syncLists?: boolean } = {}) {
  const kv = memoryKV();
  if (opts.syncLists === false) await kv.set(KEYS.settings, { syncLists: false });
  const t = setupLists({ wl: ['va', 'vb', 'vc'], kv });
  t.yt.seedList('PL1', 'Podcasts', ['vb', 'vz'], { marker: true });
  t.yt.seedList('PL2', 'Coding', ['vc'], { marker: true });
  await t.c.start();
  await t.c.idle();
  return t;
}
const wlIds = (t: Awaited<ReturnType<typeof world>>) => t.c.getState().list!.entries.map((e) => e.videoId);
const listIds = (t: Awaited<ReturnType<typeof world>>, l: string) => t.yt.list(l)!.entries().map((e) => e.videoId);

test('remove goes through the queue and reports its operation', async () => {
  const t = await world();
  const r = await applyCommand(t.c, cmd('remove', { entryIds: [t.wlEntry('va')] }));
  expect(r.state).toBe('accepted');
  await t.c.idle();
  expect(wlIds(t)).toEqual(['vb', 'vc']);
  expect(r.opId).toBe(t.c.getState().history[0]!.opId);
});

test('a remove for a video the desktop already removed is rejected, not sent', async () => {
  const t = await world();
  const entry = t.wlEntry('va');
  t.c.remove([entry]);
  await t.c.idle();
  const ops = t.c.getState().operations.length;
  const r = await applyCommand(t.c, cmd('remove', { entryIds: [entry] }));
  expect(r).toMatchObject({ state: 'rejected', message: 'No longer in Watch Later' });
  expect(t.c.getState().operations).toHaveLength(ops);
});

test('a move adds to the list and leaves Watch Later; undo of its operation brings it back', async () => {
  const t = await world();
  const r = await applyCommand(t.c, cmd('add-to-lists', { videoIds: ['vb'], listIds: ['PL2'], move: true }));
  expect(r.state).toBe('accepted');
  expect(r.opId).toBeTruthy();
  await t.c.idle();
  expect(wlIds(t)).toEqual(['va', 'vc']);
  expect(listIds(t, 'PL2')).toContain('vb');
  const u = await applyCommand(t.c, cmd('undo', { opId: r.opId! }));
  expect(u.state).toBe('accepted');
  await t.c.idle();
  expect(wlIds(t)).toContain('vb');
  expect(listIds(t, 'PL2')).not.toContain('vb');
});

test('adding to a list that no longer exists is rejected', async () => {
  const t = await world();
  const r = await applyCommand(t.c, cmd('add-to-lists', { videoIds: ['va'], listIds: ['PLgone'], move: false }));
  expect(r).toMatchObject({ state: 'rejected', message: 'That list no longer exists' });
});

test('remove-from-list takes the entry out of that list', async () => {
  const t = await world();
  const r = await applyCommand(t.c, cmd('remove-from-list', { listId: 'PL1', entryIds: [t.listEntry('PL1', 'vz')] }));
  expect(r.state).toBe('accepted');
  expect(r.opId).toBeTruthy();
  await t.c.idle();
  expect(listIds(t, 'PL1')).toEqual(['vb']);
  const again = await applyCommand(t.c, cmd('remove-from-list', { listId: 'PL1', entryIds: ['nope'] }));
  expect(again).toMatchObject({ state: 'rejected', message: 'No longer in this list' });
});

test('mark-watched sets and clears the mark', async () => {
  const t = await world();
  expect((await applyCommand(t.c, cmd('mark-watched', { videoIds: ['va'], on: true }))).state).toBe('accepted');
  expect(t.c.getState().watched.has('va')).toBe(true);
  await applyCommand(t.c, cmd('mark-watched', { videoIds: ['va'], on: false }));
  expect(t.c.getState().watched.has('va')).toBe(false);
});

test('undo with nothing to undo is rejected', async () => {
  const t = await world();
  expect(await applyCommand(t.c, cmd('undo', {}))).toMatchObject({ state: 'rejected', message: 'Nothing to undo' });
});

test('open-list loads a list that was never loaded', async () => {
  const t = await world({ syncLists: false });
  expect(t.c.getState().listData.PL1).toBeUndefined();
  expect((await applyCommand(t.c, cmd('open-list', { listId: 'PL1' }))).state).toBe('accepted');
  expect(t.c.getState().listData.PL1?.entries.map((e) => e.videoId)).toEqual(['vb', 'vz']);
  expect(await applyCommand(t.c, cmd('open-list', { listId: 'PLgone' }))).toMatchObject({ state: 'rejected', message: 'That list no longer exists' });
});

test('a controller error becomes a rejection with its message', async () => {
  const t = await world();
  const broken = { ...t.c, markWatched: () => { throw new Error('storage is full'); } };
  expect(await applyCommand(broken, cmd('mark-watched', { videoIds: ['va'], on: true }))).toMatchObject({ state: 'rejected', message: 'storage is full' });
});

test('open-list does not move the desktop view', async () => {
  const t = await world({ syncLists: false });
  await t.c.openSource({ kind: 'wl' });
  await applyCommand(t.c, cmd('open-list', { listId: 'PL1' }));
  expect(t.c.getState().source).toEqual({ kind: 'wl' });
  expect(t.c.getState().listData.PL1).toBeDefined();
});
