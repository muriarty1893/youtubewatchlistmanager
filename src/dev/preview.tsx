// The manager over an in-memory fake YouTube with example videos: a clickable preview, no extension needed.
import '@mantine/core/styles.css';
import '@mantine/notifications/styles.css';
import '@fontsource/plus-jakarta-sans/400.css';
import '@fontsource/plus-jakarta-sans/500.css';
import '@fontsource/plus-jakarta-sans/600.css';
import '@fontsource/plus-jakarta-sans/700.css';
import '../manager/global.css';
import { createRoot } from 'react-dom/client';
import { createController } from '../app/controller';
import { ManagerRoot } from '../manager/ManagerRoot';
import { memoryKV } from '../store/kv';
import { FakeWatchLater } from './fakeWatchLater';
import { seedVideos } from './seed';

const { videoIds, details } = seedVideos(4612);
const controller = createController({
  api: new FakeWatchLater(videoIds, { pageSize: 100, details }),
  kv: memoryKV(),
  now: () => Date.now(),
  // real pauses, shortened: the preview should feel live but not slow
  sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 60))),
  newId: () => crypto.randomUUID(),
});

createRoot(document.getElementById('root')!).render(<ManagerRoot controller={controller} />);
void controller.start();
