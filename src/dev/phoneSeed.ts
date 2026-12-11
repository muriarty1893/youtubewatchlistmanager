// The phone preview's data: the same example world as src/dev/preview.tsx (4,612 videos, four lists),
// run through the real controller and snapshotOf. Run directly, it writes .output/phone-preview/snapshot.json
// for the hub to serve (npm run preview:phone).

import { mkdir, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { createController } from '../app/controller';
import { snapshotOf } from '../phonelink/snapshot';
import type { Snapshot } from '../phonelink/protocol';
import { memoryKV } from '../store/kv';
import { FakeYouTube } from './fakeYouTube';
import { seedVideos } from './seed';

export async function seededSnapshot(n = 4612): Promise<Snapshot> {
  const seeded = seedVideos(n + 40);
  const videoIds = seeded.videoIds;
  // like real videos: no inline thumbnails (the desktop preview draws its own); the phone uses YouTube's by id
  const details = Object.fromEntries(Object.entries(seeded.details).map(([id, d]) => [id, { ...d, thumbnailUrl: null }]));
  const inWl = videoIds.slice(0, n);
  const elsewhere = videoIds.slice(n);
  const yt = new FakeYouTube(inWl, { wl: { pageSize: 100, details }, list: { pageSize: 100, details } });
  const every = (step: number, from: number, count: number) => Array.from({ length: count }, (_, i) => inWl[(from + i * step) % inWl.length]!);
  yt.seedList('PLpreview1', 'Podcasts', [...new Set(every(37, 3, 14))].concat(elsewhere.slice(0, 5)), { marker: true });
  yt.seedList('PLpreview2', 'Coding', [...new Set(every(53, 11, 22))], { marker: true });
  yt.seedList('PLpreview3', 'Watch tonight', [...new Set(every(101, 7, 6))], { marker: true });
  yt.seedList('PLpreview4', 'Cooking', [...new Set(every(71, 19, 8))].concat(elsewhere.slice(5, 9)), { marker: true });
  let id = 0;
  const c = createController({ api: yt.wl, playlists: yt, kv: memoryKV(), now: () => Date.now(), sleep: async () => {}, newId: () => `seed${++id}` });
  await c.start();
  await c.idle();
  c.togglePinned('PLpreview1');
  c.markWatched(inWl.slice(5, 40));
  return snapshotOf(c.getState(), { version: Date.now(), extVersion: 'preview', now: Date.now() });
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const out = '.output/phone-preview';
  await mkdir(out, { recursive: true });
  await writeFile(`${out}/snapshot.json`, JSON.stringify(await seededSnapshot()));
  console.log(`wrote ${out}/snapshot.json`);
}
