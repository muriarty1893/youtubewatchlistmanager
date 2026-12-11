// The app page's start-up: take the host's port, reach YouTube through it, then run the manager.

import { createRoot } from 'react-dom/client';
import { browser } from 'wxt/browser';
import { createController } from '../app/controller';
import { connectBridge } from '../bridge/client';
import { NS, messagePortAdapter } from '../bridge/protocol';
import { isHostEvent } from '../host/messages';
import { startPhoneLink } from '../phonelink/link';
import { HUB_URL } from '../phonelink/protocol';
import { waitForHostPort } from '../host/receivePort';
import { chromeSyncKV } from '../store/shared';
import { chromeKV, type KV } from '../store/kv';
import { serializeError } from '../youtube/errors';
import { createPlaylistsApi } from '../youtube/playlists';
import type { Transport } from '../youtube/transport';
import { BootError, ManagerRoot } from './ManagerRoot';

export const YOUTUBE_ORIGIN = 'https://www.youtube.com';

export interface BootDeps {
  kv?: KV;
  now?: () => number;
  portTimeoutMs?: number;
  bridgeTimeoutMs?: number;
  /** false: don't start the phone link (tests) */
  phoneLink?: boolean;
}

export async function bootApp(win: Window, rootEl: HTMLElement, deps: BootDeps = {}): Promise<void> {
  const root = createRoot(rootEl);
  let failed = false;
  const fail = (message: string) => {
    failed = true;
    root.render(<BootError message={message} />);
  };

  let port: MessagePort;
  try {
    port = await waitForHostPort(win, { parentOrigin: YOUTUBE_ORIGIN, ...(deps.portTimeoutMs !== undefined ? { timeoutMs: deps.portTimeoutMs } : {}) });
  } catch (e) {
    fail(serializeError(e).message);
    return;
  }

  const appSide = messagePortAdapter(port);
  appSide.subscribe((m) => {
    if (isHostEvent(m) && m.kind === 'host-error') fail(m.message);
  });

  let transport: Transport;
  try {
    transport = await connectBridge(appSide, deps.bridgeTimeoutMs !== undefined ? { handshakeTimeoutMs: deps.bridgeTimeoutMs } : {});
  } catch (e) {
    if (!failed) fail(serializeError(e).message);
    return;
  }
  if (failed) return;

  const playlists = createPlaylistsApi(transport);
  const controller = createController({
    api: playlists.playlist('WL'),
    playlists,
    kv: deps.kv ?? chromeKV(),
    // what follows the user to their other computers (absent in tests that pass their own storage)
    ...(deps.kv === undefined ? { shared: chromeSyncKV() } : {}),
    now: deps.now ?? (() => Date.now()),
    sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    newId: () => crypto.randomUUID(),
  });

  // The host owns the tab: tell it when closing the tab would interrupt changes.
  let busy = false;
  controller.subscribe(() => {
    const now = controller.getState().operations.some((o) => o.status === 'queued' || o.status === 'running');
    if (now === busy) return;
    busy = now;
    appSide.post({ ns: NS, kind: 'busy', value: busy });
  });
  win.document.addEventListener('visibilitychange', () => {
    if (win.document.visibilityState === 'visible') void controller.refreshIfStale();
  });

  // the phone panel (docs/superpowers/specs/2026-12-11-wlm-phone-panel-design.md): quiet when no hub runs
  if (deps.phoneLink !== false) {
    startPhoneLink({
      controller,
      base: HUB_URL,
      extVersion: typeof __WLM_VERSION__ === 'string' ? __WLM_VERSION__ : 'dev',
      fetch: win.fetch.bind(win),
      now: () => Date.now(),
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
      session: {
        get: async (k) => (await browser.storage.session.get(k))[k],
        set: (k, v) => browser.storage.session.set({ [k]: v }),
      },
    });
  }

  root.render(<ManagerRoot controller={controller} transport={transport} />);
  // the app opens on Home
  void controller.openSource({ kind: 'home' });
  void controller.start();
}
