// Isolated-world script, injected only into the manager tab. A thin host: it covers YouTube's page
// with the app iframe (app.html) and relays the page connector's bridge to it. The app runs there.
import { browser } from 'wxt/browser';
import { connectBridge } from '../src/bridge/client';
import { windowPort } from '../src/bridge/protocol';
import { startHost } from '../src/host/startHost';

export default defineContentScript({
  matches: ['https://www.youtube.com/*'],
  registration: 'runtime',
  main() {
    if (window.__wlmManager) return;
    window.__wlmManager = true;
    startHost({
      win: window,
      doc: document,
      // WXT types getURL with the generated public paths; app.html joins them in Task 4 (cast removed there)
      appUrl: (browser.runtime.getURL as (path: string) => string)('/app.html'),
      appOrigin: new URL(browser.runtime.getURL('/')).origin,
      connectUpstream: () => connectBridge(windowPort(window)),
    });
  },
});
