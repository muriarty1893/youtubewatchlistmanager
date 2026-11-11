// Live updates: the synced storage tells the other computer, which picks the change up by itself.
import { expect, test } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { dividerToken } from '../../src/order/order';
import { memoryKV, type KV } from '../../src/store/kv';
import { setupLists } from '../helpers/listController';

/** Like Chrome's synced storage: every write is announced to every computer's listeners. */
function liveShared(): KV {
  const kv = memoryKV();
  const fns = new Set<() => void>();
  const tell = () => queueMicrotask(() => fns.forEach((f) => f()));
  return {
    get: (k) => kv.get(k),
    async set(k, v) {
      await kv.set(k, v);
      tell();
    },
    async setMany(v) {
      await kv.setMany(v);
      tell();
    },
    onChange(fn) {
      fns.add(fn);
      return () => fns.delete(fn);
    },
  };
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

test('a bookmark added on one computer shows on the other without touching it', async () => {
  const yt = new FakeYouTube(['w1', 'w2', 'w3']);
  const shared = liveShared();
  const a = setupLists({ yt, kv: memoryKV(), deps: { shared } });
  const b = setupLists({ yt, kv: memoryKV(), deps: { shared } });
  await a.c.start();
  await b.c.start();
  a.c.setQuery({ sort: 'custom' });
  const id = a.c.addDivider('Live', { before: 'w2' })!;
  await a.c.idle();
  await wait(1200);
  await b.c.idle();
  expect(b.c.getState().dividers[id]).toBe('Live');
  expect(b.c.getState().customOrder).toEqual(['w1', dividerToken(id), 'w2', 'w3']);
  // the view follows too: B now shows Watch Later in Custom order, where lines show
  expect(b.c.getState().query.sort).toBe('custom');
}, 10_000);
