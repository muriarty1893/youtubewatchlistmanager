// The manager over an in-memory fake YouTube with example videos and lists: a clickable preview, no
// extension needed.
import '@mantine/core/styles.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '../manager/global.css';
import { createRoot } from 'react-dom/client';
import { createController } from '../app/controller';
import { ManagerRoot } from '../manager/ManagerRoot';
import { memoryKV } from '../store/kv';
import { FakeYouTube } from './fakeYouTube';
import { seedVideos } from './seed';

const WL_SIZE = 4612;
const { videoIds, details } = seedVideos(WL_SIZE + 40);
const inWl = videoIds.slice(0, WL_SIZE);
// videos that already left Watch Later but are still in a list
const elsewhere = videoIds.slice(WL_SIZE);

const yt = new FakeYouTube(inWl, { wl: { pageSize: 100, details }, list: { pageSize: 100, details } });
const every = (step: number, from: number, n: number) => Array.from({ length: n }, (_, i) => inWl[from + i * step]!);
yt.seedList('PLpreview1', 'Podcasts', [...every(37, 3, 14), ...elsewhere.slice(0, 5)], { marker: true });
yt.seedList('PLpreview2', 'Coding', every(53, 11, 22), { marker: true });
yt.seedList('PLpreview3', 'Watch tonight', every(101, 7, 6), { marker: true });
yt.seedList('PLpreview4', 'Cooking', [...every(71, 19, 8), ...elsewhere.slice(5, 9)], { marker: true });
// a playlist not made in the manager: never shown
yt.seedList('PLpreview5', 'Old mixtape', every(97, 2, 10), { privacy: 'PUBLIC' });

const controller = createController({
  api: yt.wl,
  playlists: yt,
  kv: memoryKV(),
  now: () => Date.now(),
  // real pauses, shortened: the preview should feel live but not slow
  sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 60))),
  newId: () => crypto.randomUUID(),
});

createRoot(document.getElementById('root')!).render(<ManagerRoot controller={controller} />);
// the app opens on Home
void controller.openSource({ kind: 'home' });
void controller.start();
