// A controller over a fake YouTube with Watch Later and several playlists.
import { createController, type ControllerDeps } from '../../src/app/controller';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { memoryKV, type KV } from '../../src/store/kv';

export function setupLists(o: { wl?: string[]; kv?: KV; yt?: FakeYouTube; deps?: Partial<ControllerDeps> } = {}) {
  const yt = o.yt ?? new FakeYouTube(o.wl ?? ['w1', 'w2', 'w3'], { wl: { pageSize: 10 }, list: { pageSize: 10 } });
  const kv = o.kv ?? memoryKV();
  let n = 0;
  const c = createController({ api: yt.wl, playlists: yt, kv, now: () => 1000, sleep: async () => {}, newId: () => `id${++n}`, ...o.deps });
  const wlEntry = (videoId: string) => c.getState().list!.entries.find((e) => e.videoId === videoId)!.entryId;
  const listEntry = (listId: string, videoId: string) => yt.list(listId)!.entries().find((e) => e.videoId === videoId)!.entryId;
  return { c, yt, kv, wlEntry, listEntry };
}
