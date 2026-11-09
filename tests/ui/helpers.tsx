import { render } from '@testing-library/react';
import { createController, type Controller } from '../../src/app/controller';
import { memoryKV, type KV } from '../../src/store/kv';
import { App, type AppProps } from '../../src/ui/App';
import type { WatchLaterApi } from '../../src/youtube/api';
import { FakeWatchLater, type FakeOptions } from '../helpers/fakeWatchLater';

export const vid = (i: number) => `x${String(i).padStart(10, '0')}`;
export const vids = (n: number) => Array.from({ length: n }, (_, i) => vid(i));

/** A started controller over the fake YouTube, rendered with a fixed viewport. */
export async function renderApp(
  videoIds: string[],
  opts: FakeOptions = { pageSize: 50 },
  wrapApi: (fake: FakeWatchLater) => WatchLaterApi = (f) => f,
  kv: KV = memoryKV(),
  appProps: Partial<AppProps> = {},
) {
  const fake = new FakeWatchLater(videoIds, opts);
  let n = 0;
  const c: Controller = createController({
    api: wrapApi(fake),
    kv,
    now: () => Date.now(),
    sleep: async () => {},
    newId: () => `id${++n}`,
  });
  await c.start();
  const utils = render(<App controller={c} initialRect={{ width: 1200, height: 3000 }} {...appProps} />);
  const entryOf = (videoId: string) => c.getState().list!.entries.find((e) => e.videoId === videoId)!.entryId;
  return { ...utils, c, fake, entryOf };
}
