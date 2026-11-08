// Tracks the single "manager" tab and injects the extension's scripts into it only.

import { browser } from 'wxt/browser';

export const MANAGER_URL = 'https://www.youtube.com/playlist?list=WL';
const STATE_KEY = 'managerTab';

interface ManagerTabState {
  tabId: number;
  injected: boolean;
}

export function shouldInject(tabUrl: string | undefined): boolean {
  return typeof tabUrl === 'string' && tabUrl.startsWith('https://www.youtube.com/');
}

async function getState(): Promise<ManagerTabState | null> {
  const stored = await browser.storage.session.get(STATE_KEY);
  return (stored[STATE_KEY] as ManagerTabState | undefined) ?? null;
}

async function setState(state: ManagerTabState | null): Promise<void> {
  if (state === null) await browser.storage.session.remove(STATE_KEY);
  else await browser.storage.session.set({ [STATE_KEY]: state });
}

async function inject(tabId: number): Promise<void> {
  await browser.scripting.executeScript({ target: { tabId }, files: ['/connector.js'], world: 'MAIN' });
  await browser.scripting.executeScript({ target: { tabId }, files: ['/content-scripts/manager.js'] });
  await setState({ tabId, injected: true });
}

async function injectSafely(tabId: number): Promise<void> {
  try {
    await inject(tabId);
  } catch (e) {
    console.error('[Watch Later Manager] injection failed', e);
  }
}

/** Toolbar click: focus the existing manager tab, or open a new one. */
export async function openOrFocusManager(): Promise<void> {
  const state = await getState();
  if (state !== null) {
    try {
      const tab = await browser.tabs.get(state.tabId);
      await browser.tabs.update(state.tabId, { active: true });
      if (tab.windowId !== undefined) await browser.windows.update(tab.windowId, { focused: true });
      if (!state.injected && tab.status === 'complete' && shouldInject(tab.url)) await injectSafely(state.tabId);
      return;
    } catch {
      await setState(null); // the tab is gone
    }
  }
  const tab = await browser.tabs.create({ url: MANAGER_URL, active: true });
  if (tab.id !== undefined) await setState({ tabId: tab.id, injected: false });
}

export function registerManagerTabListeners(): void {
  browser.tabs.onUpdated.addListener((tabId, info, tab) => {
    void (async () => {
      const state = await getState();
      if (state === null || state.tabId !== tabId) return;
      if (info.status === 'loading') {
        await setState({ tabId, injected: false });
      } else if (info.status === 'complete' && !state.injected && shouldInject(tab.url)) {
        await injectSafely(tabId);
      }
    })();
  });
  browser.tabs.onRemoved.addListener((tabId) => {
    void (async () => {
      const state = await getState();
      if (state?.tabId === tabId) await setState(null);
    })();
  });
}
