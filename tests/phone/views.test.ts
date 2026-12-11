// Which videos a place on the phone has: Watch Later or one loaded list, in YouTube's order.
import { expect, test } from 'vitest';
import { entriesFor } from '../../src/phone/views';
import { snapshotWith, video } from './stubClient';

const s = snapshotWith({
  wl: { total: 3, entries: [video('v1'), video('v2'), video('v3')] },
  listEntries: { PL1: [video('v3'), video('vz', { title: 'Only in the list' })] },
});
const ids = (view: Parameters<typeof entriesFor>[1]) => entriesFor(s, view)?.map((v) => v.videoId) ?? null;

test("Watch Later: YouTube's order", () => {
  expect(ids({ kind: 'wl' })).toEqual(['v1', 'v2', 'v3']);
});

test('a list shows its own videos, including ones no longer in Watch Later; an unloaded list is null', () => {
  expect(ids({ kind: 'list', id: 'PL1' })).toEqual(['v3', 'vz']);
  expect(ids({ kind: 'list', id: 'PLnot-loaded' })).toBeNull();
});
