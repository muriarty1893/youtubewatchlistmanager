// Starts the hub (systemd user service wlm-hub). Settings from the environment:
//   WLM_HUB_PORT (8792), WLM_HUB_STATIC (the built phone app), WLM_HUB_DATA (~/.local/share/wlm-hub)
import { spawn } from 'node:child_process';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { HUB_PORT } from '../phonelink/protocol';
import { createHub } from './server';

const port = Number(process.env.WLM_HUB_PORT ?? HUB_PORT);
const hub = await createHub({
  port,
  staticDir: process.env.WLM_HUB_STATIC ?? null,
  dataDir: process.env.WLM_HUB_DATA ?? join(homedir(), '.local/share/wlm-hub'),
  // the video id was checked before this is called; passed as one argument, never through a shell
  openUrl: (url) => spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref(),
  // the PhoneBox agent on this computer turns the panel like a swipe would
  panelStep: (dir) => void fetch(`http://127.0.0.1:${process.env['PHONEBOX_PORT'] ?? 8765}/api/goto/${dir}`, { method: 'POST' }).catch(() => {}),
});
console.log(`wlm-hub on ${hub.url}`);
const stop = () => void hub.close().then(() => process.exit(0));
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
