import type { Operation } from '../../src/app/types';
import { createQueue } from '../../src/queue/queue';
import { memoryKV, type KV } from '../../src/store/kv';
import { loadAll } from '../../src/youtube/loadAll';
import { FakeWatchLater, type FakeOptions } from '../helpers/fakeWatchLater';

export const ids = (n: number, prefix = 'v') => Array.from({ length: n }, (_, i) => `${prefix}${i}`);

export function setupQueue(
  videoIds: string[],
  opts: FakeOptions = {},
  kv: KV = memoryKV(),
  exclusive?: <T>(fn: () => Promise<T>) => Promise<T>,
) {
  const fake = new FakeWatchLater(videoIds, opts);
  const sleeps: number[] = [];
  const backups: Operation[] = [];
  let n = 0;
  const queue = createQueue({
    api: fake,
    kv,
    reconcileList: async () => (await loadAll(fake, { showUnavailable: false, sleep: async () => {} })).entries,
    beforeRemove: async (op) => {
      backups.push(op);
    },
    now: () => 0,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    newId: () => `op${++n}`,
    ...(exclusive ? { exclusive } : {}),
  });
  const removeItems = (count: number, from = 0) =>
    fake
      .entries()
      .slice(from, from + count)
      .map((e) => ({ entryId: e.entryId, videoId: e.videoId, title: e.title }));
  return { fake, kv, queue, sleeps, backups, removeItems };
}
