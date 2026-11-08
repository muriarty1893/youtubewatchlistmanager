// Runs in YouTube's own page context (MAIN world), injected only into the manager tab.
import { windowPort } from '../src/bridge/protocol';
import { startBridgeServer } from '../src/bridge/server';
import { createTransport, readYtConfig } from '../src/youtube/transport';

export default defineUnlistedScript(() => {
  if (window.__wlmConnector) return;
  window.__wlmConnector = true;
  const transport = createTransport({
    getConfig: () => readYtConfig((key) => window.ytcfg?.get(key)),
    getCookieString: () => document.cookie,
    fetch: window.fetch.bind(window),
    nowSec: () => Math.floor(Date.now() / 1000),
    origin: location.origin,
  });
  startBridgeServer(windowPort(window), transport);
});
