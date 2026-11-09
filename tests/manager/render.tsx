import { render } from '@testing-library/react';
import { createController, type Controller } from '../../src/app/controller';
import { ManagerRoot, type ManagerRootProps } from '../../src/manager/ManagerRoot';
import { memoryKV, type KV } from '../../src/store/kv';
import type { WatchLaterApi } from '../../src/youtube/api';
import { FakeWatchLater, type FakeOptions } from '../helpers/fakeWatchLater';

export const vid = (i: number) => `x${String(i).padStart(10, '0')}`;
export const vids = (n: number) => Array.from({ length: n }, (_, i) => vid(i));

export function makeController(fake: FakeWatchLater, wrapApi: (f: FakeWatchLater) => WatchLaterApi = (f) => f, kv: KV = memoryKV()): Controller {
  let n = 0;
  return createController({ api: wrapApi(fake), kv, now: () => Date.now(), sleep: async () => {}, newId: () => `id${++n}` });
}

/** A started controller over the fake YouTube, rendered in the Mantine shell with a fixed viewport. */
export async function renderManager(
  videoIds: string[],
  opts: FakeOptions = { pageSize: 100 },
  wrapApi: (fake: FakeWatchLater) => WatchLaterApi = (f) => f,
  kv: KV = memoryKV(),
  rootProps: Partial<ManagerRootProps> = {},
) {
  const fake = new FakeWatchLater(videoIds, opts);
  const c = makeController(fake, wrapApi, kv);
  await c.start();
  const utils = render(<ManagerRoot controller={c} env="test" initialRect={{ width: 1200, height: 3000 }} {...rootProps} />);
  const entryOf = (videoId: string) => c.getState().list!.entries.find((e) => e.videoId === videoId)!.entryId;
  return { ...utils, c, fake, entryOf };
}
