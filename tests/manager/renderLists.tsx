import { render } from '@testing-library/react';
import { createController } from '../../src/app/controller';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { ManagerRoot } from '../../src/manager/ManagerRoot';
import { memoryKV, type KV } from '../../src/store/kv';

/** A started controller with lists over a fake YouTube, rendered in the Mantine shell. */
export async function renderLists(yt: FakeYouTube, kv: KV = memoryKV()) {
  let n = 0;
  const c = createController({ api: yt.wl, playlists: yt, kv, now: () => Date.now(), sleep: async () => {}, newId: () => `id${++n}` });
  await c.start();
  const utils = render(<ManagerRoot controller={c} env="test" initialRect={{ width: 1200, height: 3000 }} />);
  return { ...utils, c, yt };
}
