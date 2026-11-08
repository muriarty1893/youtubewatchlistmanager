// Isolated-world script, injected only into the manager tab. Mounts the UI in its own
// shadow root over the page. Built with createElement/textContent only: YouTube enforces
// Trusted Types, so innerHTML is off-limits.
import { connectBridge } from '../src/bridge/client';
import { windowPort } from '../src/bridge/protocol';
import { mountSelfTestPanel } from '../src/selftest/panel';

export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  registration: 'runtime',
  main() {
    if (window.__wlmManager) return;
    window.__wlmManager = true;

    const host = document.createElement('wlm-manager');
    host.style.cssText = 'position:fixed;inset:0;z-index:2147483647;display:block;';
    const shadow = host.attachShadow({ mode: 'open' });
    const container = document.createElement('div');
    shadow.appendChild(container);
    document.documentElement.appendChild(host);

    container.textContent = 'Connecting to YouTube…';
    connectBridge(windowPort(window)).then(
      (transport) => {
        container.textContent = '';
        mountSelfTestPanel(container, { transport });
      },
      (e: unknown) => {
        container.textContent = e instanceof Error ? e.message : String(e);
      },
    );
  },
});
