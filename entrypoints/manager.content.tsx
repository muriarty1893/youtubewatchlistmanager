// Isolated-world script, injected only into the manager tab. Mounts the manager in its own
// shadow root over the page. No innerHTML anywhere: YouTube enforces Trusted Types.
import { createRoot } from 'react-dom/client';
import { createController } from '../src/app/controller';
import { connectBridge } from '../src/bridge/client';
import { windowPort } from '../src/bridge/protocol';
import { mountSelfTestPanel } from '../src/selftest/panel';
import { chromeKV } from '../src/store/kv';
import { App } from '../src/ui/App';
import { createWatchLaterApi } from '../src/youtube/api';
import type { Transport } from '../src/youtube/transport';

export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  registration: 'runtime',
  main() {
    if (window.__wlmManager) return;
    window.__wlmManager = true;

    // The manager covers the whole page: YouTube's page must not scroll (and load more) underneath.
    for (const el of [document.documentElement, document.body]) el?.style.setProperty('overflow', 'hidden', 'important');

    const host = document.createElement('wlm-manager');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:block;';
    // Keep our keystrokes away from YouTube's own shortcuts ("/" focuses its search, etc.).
    for (const type of ['keydown', 'keyup', 'keypress'] as const) host.addEventListener(type, (e) => e.stopPropagation());
    const shadow = host.attachShadow({ mode: 'open' });
    const container = document.createElement('div');
    container.style.cssText = 'position:absolute;inset:0;';
    shadow.appendChild(container);
    document.documentElement.appendChild(host);

    container.textContent = 'Connecting to YouTube…';
    connectBridge(windowPort(window)).then(
      (transport) => {
        container.textContent = '';
        start(container, shadow, transport);
      },
      (e: unknown) => {
        container.textContent = e instanceof Error ? e.message : String(e);
      },
    );
  },
});

function start(container: HTMLElement, shadow: ShadowRoot, transport: Transport): void {
  const controller = createController({
    api: createWatchLaterApi(transport),
    kv: chromeKV(),
    now: () => Date.now(),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    newId: () => crypto.randomUUID(),
  });

  const runSelfTest = () => {
    const overlay = document.createElement('div');
    overlay.style.cssText = 'position:absolute;inset:0;z-index:40;';
    const close = document.createElement('button');
    close.textContent = 'Close';
    close.style.cssText = 'position:absolute;top:16px;right:24px;z-index:1;padding:6px 14px;border-radius:18px;border:0;cursor:pointer;';
    close.addEventListener('click', () => overlay.remove());
    const panel = document.createElement('div');
    overlay.append(panel, close);
    shadow.appendChild(overlay);
    // holds the manager's lock: no queued change or reload runs until the test ends
    mountSelfTestPanel(panel, { transport, exclusive: (fn) => controller.runExclusive(fn) });
  };

  createRoot(container).render(<App controller={controller} onRunSelfTest={runSelfTest} />);
  void controller.start();

  window.addEventListener('beforeunload', (e) => {
    if (controller.getState().operations.some((o) => o.status === 'running' || o.status === 'queued')) e.preventDefault();
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') void controller.refreshIfStale();
  });
}
