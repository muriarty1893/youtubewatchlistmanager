# Watch Later Manager — Plan 3a: New Host and Mantine UI (milestones 1–2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the manager into an extension page over the YouTube tab and rebuild every Plan 2 screen with Mantine (layout A), so the old `src/ui/` can be deleted.

**Architecture:**
- The content script becomes a thin host: it adds a full-tab iframe (`app.html`) and relays the existing bridge to it over a `MessagePort`.
- The iframe page runs the unchanged controller and a new Mantine UI in `src/manager/`.
- A preview build runs the same UI against the in-memory fake YouTube, so it can be published as a clickable link.

**Tech Stack:** WXT 0.21, React 19.3, Mantine 9.7.4 (`core`, `hooks`, `notifications`), `@tabler/icons-react` 3.49.0, `@tanstack/react-virtual`, Vitest 5 + happy-dom + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-09-wlm-redesign-design.md`. This plan covers milestones 1 and 2 (§9). Lists and polish (milestones 3–4) get their own plan, Plan 3b.

## Global Constraints

- **Pinned versions** (exact, `--save-exact`): `@mantine/core`, `@mantine/hooks` and `@mantine/notifications` at `9.7.4`; `@tabler/icons-react` at `3.49.0`; `@fontsource/plus-jakarta-sans` at `5.3.0`. Dev only: `vite` at `8.3.6` and `@vitejs/plugin-react` at `6.2.1`, already installed through WXT.
- **Theme:**
  - Dark only: `forceColorScheme="dark"`.
  - Font: `"Plus Jakarta Sans", ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`, bundled (no network font).
  - Font sizes: 14px base, 13px secondary, 11px minimum.
  - Radius: 8px for controls, 12px for cards and panels.
  - Icons: `@tabler/icons-react` only.
- **Color tokens** (exact values):
  - surfaces: bg `#0c0f14`, rail `#11151b`, card `#161b23`, raised `#1c222c`, border `#262e3a`, hover `#222a35`
  - text: `#e8ecf2`, secondary `#a3adbd`, muted `#8590a2` (the spec's `#7d8899` is only 4.45:1 on raised surfaces, so it was raised to meet §4's 4.5:1)
  - accents: teal `#2cc5b4`, red `#f2545b`, amber `#f2b54a`, green `#7ddc9a`
- **No raw hex in components.** Use tokens through the `--wlm-*` CSS variables (Task 1) or Mantine colors.
- **Accessibility:**
  - every icon-only button has an `aria-label` and a `Tooltip`
  - focus is visible on everything focusable
  - selection is shown by checkbox plus outline, never by color alone
- **YouTube writes:** the UI never calls `WatchLaterApi` writes directly. Everything goes through `Controller`. The only exception is the connection test, which runs inside `controller.runExclusive`.
- **The core stays untouched:** `src/queue`, `src/sync`, `src/history`, `src/youtube`, `src/view`, `src/order` and `src/links` don't change. `src/app/controller.ts` changes only in Task 13.
- **Copy kept from today:** every controller notice text, "Drop to add to Watch Later", and "Couldn't connect to YouTube's page. Reload this tab."
- **Test-first** for every behavior. At each commit, `npm test`, `npm run typecheck` and `npm run build` all pass.
- **Commit messages** end with the session's attribution lines.

## Review Focus

1. **YouTube's page never answers** (connector missing or slow): the app must show "Couldn't connect to YouTube's page. Reload this tab.", not a blank tab. Tests in Task 3 and Task 4.
2. **The content script is injected twice** (background retries): there must be one iframe and one relay. Test in Task 3.
3. **The window is resized:** the grid's column count follows the width, and selection and keyboard focus survive. Test in Task 9.
4. **Several changes finish in a row:** one notice notification is updated in place, not a growing stack. Test in Task 13.
5. **Very long titles and channel names:** clipped with an ellipsis, with the full text on hover (`title` attribute). Test in Task 9.

---

## File structure

```
entrypoints/
  manager.content.ts        (was .tsx) host: scroll lock, iframe, relay, beforeunload
  app/index.html            the extension page (WXT unlisted page → /app.html)
  app/main.tsx              imports CSS + fonts, calls bootApp()
src/bridge/protocol.ts      + messagePortAdapter()
src/host/messages.ts        PORT_MESSAGE, HostEvent (busy, host-error)
src/host/receivePort.ts     waitForHostPort() (iframe side)
src/host/startHost.ts       startHost() (content-script side)
src/manager/
  color.ts                  contrastRatio()
  theme.ts                  tokens, theme, cssVariablesResolver
  ManagerRoot.tsx           MantineProvider + Notifications + App
  boot.tsx                  bootApp(): port → bridge → controller → render; busy; visibility
  App.tsx                   layout + UI state (focus, view mode, overlays)
  Header.tsx                logo, search, CapacityMeter, SyncStatus, Activity button
  Sidebar.tsx               Watch Later item + filters
  Toolbar.tsx               count, filter pills, sort, Grid/List, Triage
  VideoGrid.tsx, VideoCard.tsx, VideoList.tsx, VideoRow.tsx
  useRowGestures.ts         click / shift-click / drag-select shared by grid and list
  useShortcuts.ts           app-level keyboard map
  BulkBar.tsx, ConfirmModal.tsx, Banners.tsx, useNoticeNotifications.ts
  ActivityDrawer.tsx, SelfTestModal.tsx
  TriageView.tsx, DropOverlay.tsx
  format.ts, download.ts, dnd.ts, keyboard.ts   (moved from src/ui)
src/dev/
  fakeWatchLater.ts         moved from tests/helpers (tests re-export it)
  seed.ts                   realistic example videos for previews
  preview.html, preview.tsx
vite.preview.config.ts
tests/setup/dom.ts          matchMedia / ResizeObserver / scrollIntoView stubs
tests/manager/render.tsx    renderManager() helper
tests/manager/*.test.ts(x), tests/host/*.test.ts
```

---

## Milestone 1: host and shell

### Task 1: Mantine, theme and test setup

**Files:**
- Modify: `package.json` (dependencies listed in Global Constraints)
- Modify: `vitest.config.ts` (add `setupFiles: ['tests/setup/dom.ts']`)
- Create: `src/manager/color.ts`, `src/manager/theme.ts`, `tests/setup/dom.ts`
- Test: `tests/manager/theme.test.ts`

**Interfaces:**
- Produces:
  - `contrastRatio(fg: string, bg: string): number` (WCAG 2.x, `#rrggbb` inputs)
  - `tokens` (an `as const` object with exactly the Global Constraints values: keys `bg rail card raised border hover text text2 text3 teal red amber green`)
  - `theme: MantineThemeOverride`
  - `cssVariablesResolver: CSSVariablesResolver`, which adds `--wlm-<key>` for every token, plus `--wlm-teal-soft: rgba(44,197,180,.14)` and `--wlm-red-soft: rgba(242,84,91,.14)`

- [ ] **Step 1: Install the pinned packages**

```bash
npm install --save-exact @mantine/core@9.7.4 @mantine/hooks@9.7.4 @mantine/notifications@9.7.4 @tabler/icons-react@3.49.0 @fontsource/plus-jakarta-sans@5.3.0
npm install --save-exact -D vite@8.3.6 @vitejs/plugin-react@6.2.1
```

Expected: both succeed, and `npm test` still reports 232 passed.

- [ ] **Step 2: Write the failing theme test** (node environment)

```ts
import { DEFAULT_THEME, getContrastColor, mergeMantineTheme } from '@mantine/core';
import { contrastRatio } from '../../src/manager/color';
import { theme, tokens } from '../../src/manager/theme';

test('contrastRatio matches WCAG reference values', () => {
  expect(contrastRatio('#ffffff', '#000000')).toBeCloseTo(21, 1);
  expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
});

const surfaces = ['bg', 'rail', 'card', 'raised'] as const;
test.each(surfaces.flatMap((s) => (['text', 'text2', 'text3', 'teal', 'red', 'amber'] as const).map((t) => [t, s])))(
  '%s text on %s is at least 4.5:1',
  (t, s) => expect(contrastRatio(tokens[t], tokens[s])).toBeGreaterThanOrEqual(4.5),
);

test('filled teal and red buttons get dark text that reads at 4.5:1', () => {
  const t = mergeMantineTheme(DEFAULT_THEME, theme);
  for (const color of ['teal', 'red']) {
    expect(getContrastColor({ color, theme: t, autoContrast: true })).toBe('var(--mantine-color-black)');
    expect(contrastRatio(t.black, t.colors[color]![6]!)).toBeGreaterThanOrEqual(4.5);
  }
});
```

- [ ] **Step 3: Run it to watch it fail**

Run `npx vitest run tests/manager/theme.test.ts`. Expected: FAIL, cannot find `src/manager/color`.

- [ ] **Step 4: Implement `color.ts` and `theme.ts`**

- `theme = createTheme({...})` with:
  - `fontFamily` and `headings.fontFamily` set to the stack above
  - `fontSizes { xs: '11px', sm: '13px', md: '14px', lg: '16px', xl: '20px' }`
  - `radius { sm: '6px', md: '8px', lg: '12px' }`, `defaultRadius: 'md'`
  - `primaryColor: 'teal'`, `primaryShade: { light: 6, dark: 6 }`
  - `autoContrast: true`, `luminanceThreshold: 0.25`, `black: '#0b0d10'`
  - `respectReducedMotion: true` (spec §4: nothing moves under `prefers-reduced-motion`)
- Colors:
  - `teal: ['#e6fbf8','#c4f3ec','#98e9de','#6cdecf','#47d3c2','#34ccba','#2cc5b4','#20a596','#178479','#0f645c']`
  - `red: ['#ffe9ea','#ffd1d3','#fba3a7','#f8797f','#f5636a','#f35a61','#f2545b','#d8454c','#c13b42','#a82f35']`
  - `dark: ['#e8ecf2','#c4cbd6','#a3adbd','#8590a2','#262e3a','#222a35','#161b23','#0c0f14','#11151b','#080a0e']`. Mantine reads dark[0] as text, [2] as dimmed, [4] as border, [5] as hover, [6] as the default background and [7] as the body.

- [ ] **Step 5: Add `tests/setup/dom.ts`**

It does nothing when `typeof window === 'undefined'`. Otherwise it defines:
- `window.matchMedia`, returning `{ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }`
- a no-op `ResizeObserver` class
- `Element.prototype.scrollIntoView` as a no-op

It only defines each one if missing. Register the file in `vitest.config.ts`.

- [ ] **Step 6: Run the theme test, then the full suite.** Expected: theme tests pass, and `npm test` passes (232 + new).

- [ ] **Step 7: Commit** with the message `feat(manager): Mantine theme, tokens and test setup`.

---

### Task 2: Bridge over a MessagePort, and the iframe's port handshake

**Files:**
- Modify: `src/bridge/protocol.ts`
- Create: `src/host/messages.ts`, `src/host/receivePort.ts`
- Test: `tests/host/relay.test.ts`, `tests/host/receivePort.test.ts`

**Interfaces:**
- Consumes:
  - `connectBridge(port: MessagePortLike, opts?): Promise<Transport>`
  - `startBridgeServer(port: MessagePortLike, transport: Transport): () => void`
- Produces:
  - `messagePortAdapter(port: MessagePort): MessagePortLike`. It calls `port.start()`, and `subscribe` uses `addEventListener('message')`, handing over `e.data`.
  - `PORT_MESSAGE = { ns: 'wlm', kind: 'port' } as const`
  - `type HostEvent = { ns: 'wlm'; kind: 'busy'; value: boolean } | { ns: 'wlm'; kind: 'host-error'; message: string }`
  - `isHostEvent(m: unknown): m is HostEvent`
  - `waitForHostPort(win: Window, opts: { parentOrigin: string; timeoutMs?: number }): Promise<MessagePort>`, with a default timeout of 5000. It rejects with a `WlmError('ConnectorUnavailable', "Couldn't connect to YouTube's page. Reload this tab.")`.

- [ ] **Step 1: Write the failing tests**

`relay.test.ts` (node; Node has `MessageChannel`):

```ts
test('a request crosses two bridges: iframe → host relay → page connector', async () => {
  // page side: a fake transport served with startBridgeServer over memoryPortPair() (tests/helpers/memoryPort.ts)
  // host: connectBridge(that port) → startBridgeServer(messagePortAdapter(ch.port1), upstream)
  // iframe: connectBridge(messagePortAdapter(ch.port2))
  const status = await iframeTransport.status();
  expect(status).toEqual(FAKE_STATUS);
  const res = await iframeTransport.post('browse', { browseId: 'VLWL' });
  expect(res).toEqual({ httpStatus: 200, json: { ok: 1 } });
  expect(calls).toEqual([{ endpoint: 'browse', body: { browseId: 'VLWL' } }]);
});

test('host events ride the same port and are ignored by the bridge', async () => {
  // after the handshake, post { ns:'wlm', kind:'busy', value:true } on port2;
  // a subscriber on port1 using isHostEvent receives it, and status() still works
});
```

`receivePort.test.ts` (happy-dom):
- `accepts the port posted by the parent from the expected origin`
- `ignores ports from other origins or other windows`
- `rejects after the timeout with the connection message`. Use `timeoutMs: 20` and expect `rejects.toThrow("Couldn't connect to YouTube's page. Reload this tab.")`.

Dispatch `new MessageEvent('message', { data: PORT_MESSAGE, origin, source, ports: [ch.port2] })` on `window`. Use `window.parent`, which is `window` itself in happy-dom, as the accepted source, and a fake object as a rejected one.

- [ ] **Step 2: Run them to watch them fail.** `npx vitest run tests/host`. Expected: FAIL, missing exports.

- [ ] **Step 3: Implement `messagePortAdapter`, `messages.ts` and `waitForHostPort`.** `waitForHostPort` removes its listener once it resolves or rejects.

- [ ] **Step 4: Run the host tests, then `npm test`.** Expected: PASS.

- [ ] **Step 5: Commit** with the message `feat(host): bridge over MessagePort and iframe port handshake`.

---

### Task 3: Host content script

**Files:**
- Create: `src/host/startHost.ts`
- Rename and rewrite: `entrypoints/manager.content.tsx` → `entrypoints/manager.content.ts`
- Test: `tests/host/startHost.test.ts` (happy-dom)

**Interfaces:**
- Consumes: Task 2's exports, `connectBridge`, `windowPort`, `startBridgeServer`.
- Produces:

```ts
export interface HostDeps {
  win: Window;
  doc: Document;
  appUrl: string;      // browser.runtime.getURL('/app.html')
  appOrigin: string;   // new URL(browser.runtime.getURL('/')).origin
  connectUpstream: () => Promise<Transport>;
  /** default: frame.contentWindow!.postMessage(PORT_MESSAGE, appOrigin, [port]) */
  sendPort?: (frame: HTMLIFrameElement, port: MessagePort) => void;
}
export function startHost(d: HostDeps): { frame: HTMLIFrameElement };
```

What `startHost` does:
1. Locks the page scroll: `overflow: hidden !important` on `documentElement` and `body`.
2. Reuses an existing `iframe#wlm-app`, or appends a new one to `documentElement` with:
   - `src = appUrl`
   - style `position:fixed; inset:0; width:100%; height:100%; border:0; z-index:2147483647; background:#0c0f14; color-scheme:dark`
3. Creates a `MessageChannel`. On the frame's `load` event, it calls `sendPort(frame, port2)` and `frame.focus()`.
4. Calls `connectUpstream()`. On success, it serves the result with `startBridgeServer(messagePortAdapter(port1), upstream)`. On failure, it posts `{ ns:'wlm', kind:'host-error', message }` on `port1`.
5. Tracks the `busy` host events received on `port1`. A `beforeunload` listener on `win` calls `preventDefault()` while busy is true.

- [ ] **Step 1: Write the failing tests**

```ts
test('adds one full-tab iframe and locks the page scroll');            // src, id, style.position === 'fixed'; html overflow 'hidden'
test('a second start reuses the iframe');                               // startHost twice → doc.querySelectorAll('#wlm-app').length === 1   (Review Focus 2)
test('sends the port when the frame loads');                            // frame.dispatchEvent(new Event('load')) → sendPort called once with a MessagePort
test('reports a failed upstream connection to the app');                // connectUpstream rejects WlmError('ConnectorUnavailable', '…') → the app side of the port receives { kind: 'host-error', message: '…' }   (Review Focus 1)
test('warns before leaving only while the app says it is busy');        // app side posts busy:true → dispatch beforeunload → defaultPrevented true; busy:false → false
```

To reach the app side of the port, capture the port given to `sendPort` and wrap it with `messagePortAdapter`.

- [ ] **Step 2: Run them to watch them fail.** `npx vitest run tests/host/startHost.test.ts`. Expected: FAIL.

- [ ] **Step 3: Implement `startHost`.** Then rewrite the entrypoint:
  - keep `defineContentScript({ matches: ['https://www.youtube.com/*'], registration: 'runtime' })` and the `window.__wlmManager` guard
  - call `startHost` with `connectUpstream: () => connectBridge(windowPort(window))`
  - delete the React mount, the self-test overlay and the keystroke `stopPropagation`

`src/ui/` stays in the repo, unused, until Task 17.

- [ ] **Step 4: Run `npm test` and `npm run typecheck`.** Expected: PASS.

- [ ] **Step 5: Commit** with the message `feat(host): content script hosts the app iframe and relays the bridge`.

---

### Task 4: The app page, its boot and the shell header

**Files:**
- Create: `entrypoints/app/index.html` (a `<div id="root">`, `<title>Watch Later Manager</title>`, and the script `./main.tsx`)
- Create: `entrypoints/app/main.tsx`. It imports `@mantine/core/styles.css`, `@mantine/notifications/styles.css` and `@fontsource/plus-jakarta-sans/{400,500,600,700}.css`, then calls `bootApp(window, document.getElementById('root')!)`.
- Create: `src/manager/boot.tsx`, `src/manager/ManagerRoot.tsx`, `src/manager/App.tsx` (shell only), `src/manager/Header.tsx`
- Modify: `wxt.config.ts`. Add `web_accessible_resources: [{ resources: ['app.html', 'chunks/*', 'assets/*'], matches: ['https://www.youtube.com/*'] }]`.
- Test: `tests/manager/render.tsx`, `tests/manager/header.test.tsx`, `tests/manager/boot.test.tsx`

**Interfaces:**
- Consumes: `createController`, `createWatchLaterApi`, `chromeKV`, Task 2's exports, `theme` and `cssVariablesResolver`.
- Produces:
  - `ManagerRoot(props: { controller: Controller; transport?: Transport; env?: 'default' | 'test'; initialRect?: { width: number; height: number } })`. It renders `MantineProvider` (`theme`, `cssVariablesResolver`, `forceColorScheme="dark"`, `env`), then `<Notifications position="bottom-right" />`, then `<App …/>`.
  - `App(props: { controller; transport?; initialRect? })`. In this task it lays out:
    - `<Header>` on top
    - a 252px `<aside aria-label="Sidebar">` that is empty for now
    - `<main>` holding a placeholder with the video count
    - full height, background `var(--wlm-bg)`
  - `Header(props: { controller: Controller; state: AppState; onActivity: () => void; searchRef: RefObject<HTMLInputElement> })`
  - `bootApp(win: Window, root: HTMLElement, deps?: { kv?: KV; now?: () => number }): Promise<void>`. It:
    1. waits for the port with `parentOrigin: 'https://www.youtube.com'`
    2. connects the bridge, then creates the api and the controller
    3. renders `ManagerRoot`, then calls `controller.start()`
    4. posts a `busy` event whenever "any operation queued or running" changes
    5. on `host-error`, or on a handshake failure, renders a centered Mantine `Alert` with the message
    6. calls `refreshIfStale()` on `visibilitychange` back to visible
  - `renderManager(videoIds, opts?: FakeOptions, wrapApi?, kv?, rootProps?)` in tests: it mirrors today's `renderApp`, renders `ManagerRoot` with `env="test"` and `initialRect={{ width: 1200, height: 3000 }}`, and returns `{ c, fake, entryOf, …render utils }`.

- [ ] **Step 1: Write the failing tests**

`header.test.tsx`:

```ts
test('shows the count, the free places and the sync status');   // 4,612 fake videos → "4,612 of 5,000" and "388 free"; "Synced just now"
test('the capacity bar turns amber above 90%');                 // 4,612 → [data-full="true"] on the meter; 30 videos → data-full="false"
test('typing in search filters the list');                      // type "x00000000" → c.getState().query.search === "x00000000"
test('Refresh reloads the whole list');                         // spy c.refresh; click "Refresh" (aria-label) → called with true
test('while loading it shows "Loading N of M"');                // gate loadPage continuations; text /Loading [\d,]+ of [\d,]+/
```

`boot.test.tsx`:

```ts
test('shows the connection message when no port arrives');   // bootApp with the default timeout shortened via fake timers (vi.useFakeTimers, advance 5000) → text "Couldn't connect to YouTube's page. Reload this tab."   (Review Focus 1)
test('shows a host error sent over the port');                 // post PORT_MESSAGE with a port whose other end then posts host-error "boom" → text "boom"
```

- [ ] **Step 2: Run them to watch them fail.** `npx vitest run tests/manager`. Expected: FAIL.

- [ ] **Step 3: Implement the header, the shell, `ManagerRoot` and `bootApp`.**
  - Header parts: logo (teal 28px square with `IconListDetails`), "Watch Later", search `TextInput` (placeholder "Search titles and channels", `/` shown as `Kbd` in the right section), the `CapacityMeter`, the sync text (from `syncedAgo`, Task 7's `format.ts`, or "Loading 1,200 of 4,612" with a `Progress`), a Refresh `ActionIcon`, and an "Activity" `Button` with a `Badge` showing the number of operations that are failed, partial or paused.
  - `CapacityMeter`: "4,612 of 5,000", "388 free", and a `Progress`. The bar is teal, or amber when the count is above 4,500.

`format.ts` moves in Task 7. Until then, import `syncedAgo` and `fmt` from `src/ui/format.ts`.

- [ ] **Step 4: Run `npm test`, `npm run typecheck` and `npm run build`.** Then check `.output/chrome-mv3/`:
  - `app.html` exists
  - every script and CSS file it references matches `chunks/*` or `assets/*`; if WXT puts them elsewhere, change the `resources` patterns to match
  - `manifest.json` has the `web_accessible_resources` entry

- [ ] **Step 5: Commit** with the message `feat(manager): app page, boot over the host port, and the header`.

---

### Task 5: Preview build with example data

**Files:**
- Move: `tests/helpers/fakeWatchLater.ts` → `src/dev/fakeWatchLater.ts`. Leave `tests/helpers/fakeWatchLater.ts` as `export * from '../../src/dev/fakeWatchLater';`.
- Modify: `src/dev/fakeWatchLater.ts`. Add `FakeOptions.details?: Record<string, Partial<Entry>>`, merged into each entry by `toEntry`.
- Create: `src/dev/seed.ts`, `src/dev/preview.html`, `src/dev/preview.tsx`, `vite.preview.config.ts`
- Modify: `package.json`. Add `"preview:build": "vite build --config vite.preview.config.ts"`.
- Test: `tests/dev/seed.test.ts`

**Interfaces:**
- Produces: `seedVideos(n: number, seed?: number): { videoIds: string[]; details: Record<string, Partial<Entry>> }`. It's deterministic for a given seed and draws from about 40 real-looking channel names (Turkish and English) and title templates:
  - durations: 2% Shorts (under 60 s), 60% 3–25 min, 30% 25–90 min, 8% over 90 min
  - `publishedText` in English or Turkish
  - 15% with `progressPct`
  - 3% unavailable (title "Private video" or "Deleted video", `channelName: null`)
  - 11-character ids
- `preview.tsx` renders `ManagerRoot` with:
  - `controller = createController({ api: new FakeWatchLater(ids, { pageSize: 100, details }), kv: memoryKV(), now: Date.now, sleep: (ms) => new Promise(r => setTimeout(r, Math.min(ms, 300))), newId: () => crypto.randomUUID() })`
  - `n = 4612`
  - no `transport`, so Activity hides the connection test

`vite.preview.config.ts` uses `root: 'src/dev'`, `base: './'`, `build.outDir: '../../.output/preview'`, `emptyOutDir: true` and `plugins: [react()]`.

- [ ] **Step 1: Write the failing seed tests**

```ts
test('the same seed gives the same videos');            // seedVideos(50, 7) deep-equals seedVideos(50, 7)
test('ids are unique 11-character YouTube ids');        // seedVideos(4612).videoIds: Set size 4612, all /^[\w-]{11}$/
test('the mix has Shorts, long videos and unavailable ones'); // some durationSec < 60, some > 5400, some available === false with channelName null
```

- [ ] **Step 2: Run them to watch them fail; implement `seedVideos`; run them to watch them pass.**

- [ ] **Step 3: Build the preview.** Run `npm run preview:build`. Expected: `.output/preview/preview.html` and its assets exist. Open it with a local static server, `python3 -m http.server` in the scratchpad directory, never the repo. The header should show "4,612 of 5,000".

- [ ] **Step 4: Run `npm test` and `npm run typecheck`, then commit** with the message `feat(dev): preview build over the fake YouTube with example videos`.

---

### Task 6: Checkpoint with the user, the real-page spike

No code. Before Task 7, confirm the hosting choice on the real page.

- [ ] **Step 1:** Run `npm run build`. Give the user the scp command (laptop `100.120.247.67`, folder `.output/chrome-mv3`) and the reload steps. Tell them to copy it to a **new** folder, so their working Plan 2 build stays loadable.
- [ ] **Step 2: The user checks:**
  - clicking the toolbar icon opens YouTube with the new dark shell over it
  - the header shows their real count and "Synced …"
  - typing in search works, and `/` doesn't jump to YouTube's search
  - links dragged from another tab onto the shell don't navigate the tab. The drop handler only arrives in Task 16; this checks that the drop reaches the frame.
  - closing the tab during the first load warns
- [ ] **Step 3: If the iframe is blocked** (blank tab, or a CSP error in the console): stop. Go back to the spec §3.1 fallback with the user before continuing.

---

## Milestone 2: every screen with today's features

From here on, port the named tests from `tests/ui/` into `tests/manager/`. Keep each test's behavior and expected values, and adapt only how elements are found: roles, labels and text in the new components. A ported test must fail first against the shell, then pass.

### Task 7: Sidebar with filters (and the shared helpers move)

**Files:**
- Move (`git mv`, then update `src/ui` imports so the old UI still compiles):
  - `src/ui/format.ts` → `src/manager/format.ts`
  - `src/ui/download.ts` → `src/manager/download.ts`
  - `isLinkDrag` and `ROW_DRAG_TYPE` → `src/manager/dnd.ts`
  - `src/ui/keyboard.ts` → `src/manager/keyboard.ts`
- Create: `src/manager/Sidebar.tsx`
- Test: `tests/manager/sidebar.test.tsx`

**Interfaces:**
- Consumes: `controller.setQuery`, `channelCounts(entries)`, `EMPTY_QUERY`, `isFiltered`.
- Produces: `Sidebar(props: { controller; state: AppState })`. It renders:
  - a **Watch Later** `NavLink` (active) with the total count
  - a "Filters" heading with a **Clear** button, shown when `isFiltered`
  - **Channels:** a search `TextInput` (placeholder "Find a channel"), then the top 5 channels as `Checkbox`es with counts, then a "Show all N channels" `Button` that opens a `Popover` listing all of them, filterable
  - **Length:** a `Chip.Group` (single select, clicking the active chip clears it) with Shorts / Under 20 min / 20–60 min / Over 1 h / Over 2 h / Custom. Custom opens a `Popover` with two `NumberInput`s, "Minimum minutes" and "Maximum minutes".
  - **Oldest:** a `NumberInput` labeled "Only the oldest", empty meaning all
  - a **Switch** labeled "Only unavailable videos"

Counts come from the whole list (`state.list.entries`), not the filtered view.

- [ ] **Step 1: Write the failing tests**
  - `checking a channel filters to it`: check "Chan" → `query.channels` equals `['Chan']`
  - `the channel search narrows the list of channels`
  - `length chips set the duration filter and clicking again clears it`
  - `Custom length uses the minute fields`: 10 and 30 → `{ minSec: 600, maxSec: 1800 }`
  - `Only the oldest sets oldestN`
  - `Only unavailable videos sets unavailableOnly`
  - `Clear resets every filter`: query equals `EMPTY_QUERY` except `sort` and `desc`
- [ ] **Step 2: Run them to watch them fail; implement; run them to watch them pass; run `npm test`.**
- [ ] **Step 3: Commit** with the message `feat(manager): sidebar with filters`.

---

### Task 8: Toolbar

**Files:** Create `src/manager/Toolbar.tsx`. Test: `tests/manager/toolbar.test.tsx`.

**Interfaces:**
- Produces: `Toolbar(props: { controller; state: AppState; matching: number; view: 'grid' | 'list'; onView: (v) => void; onTriage: () => void })`. It renders:
  - the count: "N of M match" when filtered, otherwise "M videos"
  - one removable `Pill` per active filter: channel names, the length label, "Oldest N", "Unavailable"; removing one clears just that filter
  - a Sort `Select` (aria-label "Sort") with YouTube order, Custom order, Title, Channel, Length, Published
  - a reverse `ActionIcon` (aria-label "Reverse sort")
  - a `SegmentedControl` with Grid and List
  - a "Triage N" `Button` (N = matching), disabled at 0

- [ ] **Step 1: Write the failing tests**
  - `shows "N of M match" only when filtered`
  - `removing a pill clears just that filter`
  - `Sort and Reverse change the query`
  - `Grid/List calls onView`
  - `Triage shows the matching count and is disabled when nothing matches`
- [ ] **Step 2: Fail, implement, pass, then run `npm test`.**
- [ ] **Step 3: Commit** with the message `feat(manager): toolbar`.

---

### Task 9: Virtualized grid of video cards

**Files:**
- Create: `src/manager/VideoGrid.tsx`, `src/manager/VideoCard.tsx`, `src/manager/useRowGestures.ts`
- Modify: `src/manager/App.tsx` (render the grid; hold `view` state, default `'grid'`; hold `focusedId`)
- Test: `tests/manager/grid.test.tsx`

**Interfaces:**
- Produces:
  - `gridColumns(width: number): number`: `Math.max(1, Math.floor((width + 16) / (240 + 16)))`. Cards are at least 240px wide with a 16px gap.
  - `VideoGrid(props: { controller; state; entries: Entry[]; focusedId: string | null; onFocusRow: (id: string) => void; initialRect? })`. It virtualizes rows of `gridColumns(width)` cards. Row height is `Math.round(cardWidth * 9 / 16) + 92`. Width comes from `useElementSize`, or `initialRect` in tests.
  - `VideoCard` (memoized). It renders:
    - a thumbnail (`loading="lazy"`, `draggable={false}`) with a duration badge and a progress bar
    - a `Checkbox` (aria-label `Select <title>`), visible on hover, focus or selected
    - the title in an `Anchor` to `watchUrl`, opening in a new tab, clamped to 2 lines, with `title={entry.title}`
    - "channel · published", one line with an ellipsis, with `title` set
    - chips: "Unavailable" with the position, "New", and "Removing…" (the card at 45% opacity while pending)
    - `data-selected` and `data-focused` attributes
    - a teal outline when selected, a grey one when focused
  - `useRowGestures(controller, entries, onFocusRow)` returns `{ onCheck(id, shift), onPointerDown, onPointerMove, onPointerUp, onPointerCancel }`. The logic comes from today's `VideoList`: a click without movement toggles, Shift-click calls `selectRange`, dragging across rows calls `dragSelect`, and the latest values are kept in a ref so the callbacks stay stable. Drag-select is enabled only in list view (Task 10). The grid uses click, Shift-click and the checkbox.

- [ ] **Step 1: Write the failing tests.** Port these from `tests/ui`:
  - `rows render with the count`
  - `unavailable and new chips render`
  - `pending rows show "removing…"` (the new text is "Removing…")
  - `shift-click selects a range`
  - `clicking a row … selects it, and clicking again unselects it` (on a card)
  - `shift-clicking a row selects a range` (on cards)

  New tests:

```ts
test('the column count follows the width', () => {
  expect(gridColumns(1000)).toBe(3); expect(gridColumns(1100)).toBe(4); expect(gridColumns(200)).toBe(1);
});
test('only the visible rows are rendered');  // 4,612 videos, initialRect 1000×800 → fewer than 60 cards in the DOM
test('resizing keeps the selection and the focus');  // select 2, focus one, rerender with initialRect width 600 → still 2 selected, same data-focused card   (Review Focus 3)
test('long titles and channels are clipped with the full text on hover');  // details title of 300 chars → the title element has title attribute equal to the full text   (Review Focus 5)
```

- [ ] **Step 2: Fail, implement, pass, then run `npm test`.**
- [ ] **Step 3: Commit** with the message `feat(manager): virtualized video grid`.

---

### Task 10: List view with drag-select and drag to reorder

**Files:** Create `src/manager/VideoList.tsx` and `src/manager/VideoRow.tsx`. Modify `App.tsx`, which renders the list when `view === 'list'`. Test: `tests/manager/list.test.tsx`.

**Interfaces:**
- Produces:
  - `VideoList`: the same props as `VideoGrid`. It virtualizes 64px rows.
  - `VideoRow` (memoized). Columns: drag handle (only when `canReorder`), checkbox, 120px thumbnail, title and channel, length, published, watched %.
  - `canReorder = state.query.sort === 'custom' && !isFiltered(state.query)`
  - Reordering uses native drag and drop with `ROW_DRAG_TYPE`, the same as today. Dropping on a row calls `controller.move(ids, { before })`. The drop target shows a teal line above it.
  - The list scrolls only when focus moves, never on list changes.

- [ ] **Step 1: Write the failing tests.** Port these:
  - `drag handles only in unfiltered custom order`
  - `dropping a row onto another moves it before`
  - `I4: thumbnails are not draggable and a cancelled pointer ends drag-select`
  - `dragging across rows does not also toggle the row it started on`
  - `M8: a list change does not scroll back to the focused row`

  Each one first switches to List view through the SegmentedControl.
- [ ] **Step 2: Fail, implement, pass, then run `npm test`.**
- [ ] **Step 3: Commit** with the message `feat(manager): list view with drag-select and reordering`.

---

### Task 11: Keyboard shortcuts and the confirm dialog

**Files:** Create `src/manager/useShortcuts.ts` and `src/manager/ConfirmModal.tsx`. Modify `App.tsx`:
- put `onKeyDown` on the app root (`tabIndex={0}`, focused on mount)
- add `requestRemove`, `requestUndo` and the confirm state, with the logic from today's `App`: removing more than one asks, and undoing an add of several asks

Test: `tests/manager/keyboard.test.tsx`.

**Interfaces:**
- Produces:
  - `ConfirmModal(props: { opened; title; body; confirmLabel; onConfirm; onCancel })`. Cancel gets `data-autofocus`, so Enter cancels.
  - `useShortcuts(args: { controller; state; entries; focusedId; setFocusedId; requestRemove: (ids: string[]) => void; requestUndo: (opId?: string) => void; searchRef; blocked: boolean }): (e: KeyboardEvent) => void`.
- Keys: `j`/`k`, `x`, `Shift+j`/`k` (extend from the focused row; the run ends when its start is unselected, or on `x`), `Ctrl+A`, `Esc`, `Delete` (repeats ignored), `/`, `Ctrl+Z`.
- It does nothing while typing in a field (`isTypingTarget`) or while `blocked`, meaning a modal, triage or the drawer is open.

- [ ] **Step 1: Write the failing tests.** Port these:
  - `j/k and x select the focused row`
  - `keys typed in the search box do not trigger shortcuts`
  - `Shift+J extends from the focused row, not from an earlier click`
  - `after Esc, Shift+J starts again from the focused row`
  - `Ctrl+A with a filter selects all matching, including rows not rendered`
  - `Delete with 3 selected asks first, then removes the 3`
  - `Delete with 1 selected removes without asking`
  - `I3: the confirm dialog focuses Cancel, and a held Delete does not open it`
  - `I2: Ctrl+Z on an add of several videos asks first`
- [ ] **Step 2: Fail, implement, pass, then run `npm test`.**
- [ ] **Step 3: Commit** with the message `feat(manager): keyboard shortcuts and confirm dialog`.

---

### Task 12: Bulk bar

**Files:** Create `src/manager/BulkBar.tsx`. Modify `App.tsx`: Remove goes through Task 11's `requestRemove`. Test: `tests/manager/bulk.test.tsx`.

**Interfaces:**
- Produces:
  - `BulkBar(props: { count: number; matching: number; onSelectAll; onRemove; onMoveTop; onMoveBottom; onClear })`. It uses Mantine `ActionBar`, `opened={count > 0}`, and contains:
    - "N selected"
    - "Select all M matching" (hidden when everything matching is already selected)
    - Move to top, Move to bottom
    - **Remove N** (filled red)
    - a close button (aria-label "Clear selection")

- [ ] **Step 1: Write the failing tests.** Port these:
  - `selection bar removes and moves`
  - `after Clear, Shift+J starts again from the focused row`

  New test: `Select all M matching selects every match and then hides`.
- [ ] **Step 2: Fail, implement, pass, then run `npm test`.**
- [ ] **Step 3: Commit** with the message `feat(manager): bulk bar`.

---

### Task 13: Notifications and banners

**Files:**
- Create: `src/manager/useNoticeNotifications.ts`, `src/manager/Banners.tsx`
- Modify: `src/app/controller.ts`. Add `noticeOpId: string | null` to `AppState`, set to `op.id` together with the notice in `finishedRemove` and `finishedAdd`, and to `null` everywhere else a notice is set or dismissed.
- Test: `tests/app/noticeOpId.test.ts`, `tests/manager/notices.test.tsx`

**Interfaces:**
- Produces:
  - `useNoticeNotifications(controller, state, onUndo: (opId: string) => void)`. It shows `state.notice` with `notifications.show`/`update` under the fixed id `'notice'`, so new notices replace the old one. It closes automatically after 6000 ms and calls `controller.dismissNotice()` on close. When `noticeOpId` names a history record that isn't undone yet, it adds an "Undo" button that calls `onUndo(noticeOpId)`.
  - `Banners(props: { controller; state })`, using Mantine `Alert`s at the top of `main`:
    - logged out ("You're logged out of YouTube in Brave.")
    - a sync error other than logged out (its message)
    - a paused operation (today's text, with Continue and Discard)
    - a count mismatch (today's warning text)

- [ ] **Step 1: Write the failing tests**
  - Controller test `a finished change names itself in noticeOpId; dismissing clears it`.
  - Port these:
    - `notice renders and dismisses`
    - `a failed op shows Retry and the logged-out banner` (only the banner part; Retry moves to Task 14)
    - `the logged-out banner goes away once YouTube answers again`
    - `paused banner continues the operation`
    - `count mismatch warning renders`
  - New test: `the result notification offers Undo for that change`.
  - New test: `two changes finishing in a row update one notification` (two removals → one element with the notification role, showing the second notice). Review Focus 4.
- [ ] **Step 2: Fail, implement, pass, then run `npm test`.**
- [ ] **Step 3: Commit** with the message `feat(manager): notifications with undo, and banners`.

---

### Task 14: Activity drawer and connection test

**Files:** Create `src/manager/ActivityDrawer.tsx` and `src/manager/SelfTestModal.tsx`. Modify `App.tsx` (the Activity button opens the drawer) and `Header.tsx` (the badge). Test: `tests/manager/activity.test.tsx`.

**Interfaces:**
- Produces:
  - `ActivityDrawer(props: { opened; onClose; controller; state; onUndo: (opId: string) => void; onRunSelfTest?: () => void })`. It's a Mantine `Drawer`, `position="right"`, `size={460}`, with `Tabs`:
    - **Changes:** for each operation, its label, a status `Badge` (In progress / Waiting / Stopped / Done / Partly done / Paused), a `Progress` of confirmed and already-done out of total, the error message, Retry or Continue, and Discard. "Waiting" adds "Starts once the stopped change above is retried or discarded" when an earlier operation failed.
    - **Undo history:** Undo buttons, disabled and labeled "Undone" once used.
    - **Backups:** Export, through `downloadText(\`wlm-backup-${stamp(at)}.json\`, controller.exportBackup(id))`.
    - **Connection test:** an explanation and a Run button, disabled while busy, with today's "Available when the current changes have finished." The tab is hidden when `onRunSelfTest` is missing.
  - `SelfTestModal(props: { opened; onClose; transport; controller })`. A Mantine `Modal`, `size="xl"`, whose body is a 70vh relative `div`. On open it calls `mountSelfTestPanel(div, { transport, exclusive: (fn) => controller.runExclusive(fn) })`.

- [ ] **Step 1: Write the failing tests.** Port these:
  - `a failed op shows Retry …` (the Retry part)
  - `history Undo calls controller.undo with the record`
  - `I2: Activity Undo on an add of several videos asks first`
  - `the connection test cannot be started while a change is running`

  New tests:
  - `a change waiting behind a stopped one says so`
  - `Export downloads the backup` (spy on `URL.createObjectURL`)
- [ ] **Step 2: Fail, implement, pass, then run `npm test`.**
- [ ] **Step 3: Commit** with the message `feat(manager): Activity drawer and connection test`.

---

### Task 15: Triage

**Files:** Create `src/manager/TriageView.tsx`. Modify `App.tsx` (the Toolbar's Triage opens it over a snapshot of `controller.visible()`). Test: `tests/manager/triage.test.tsx`.

**Interfaces:**
- Produces: `TriageView(props: { controller; entries: Entry[]; onExit: () => void })`. It's a full-screen layer (`role="dialog"`, aria-label "Triage") with:
  - a top bar with the progress
  - a large thumbnail, then the details and the big buttons with `Kbd` hints, as in spec §5.6 minus lists
  - a tally footer

The batching and decision logic is today's `TriageView` (BATCH 10, one backup group, a sent set, held `D` ignored). The end screen reads "Kept N · Removed M" with Done.

- [ ] **Step 1: Write the failing tests.** Port these:
  - `10 removals are sent as one batch`
  - `leaving sends what is pending`
  - `changing an unsent decision cancels it`
  - `counter and end screen` (the counter text is now "1 of 3")
  - `triage keys do not reach the list shortcuts`
  - `a held D in triage removes only one video`
  - `"keep" on a video already sent for removal keeps it counted as removed`
  - `I9: one triage session saves one backup`
- [ ] **Step 2: Fail, implement, pass, then run `npm test`.**
- [ ] **Step 3: Commit** with the message `feat(manager): triage`.

---

### Task 16: Adding by paste and drop

**Files:** Create `src/manager/DropOverlay.tsx`. Modify `App.tsx` (drag events, `onPaste`, and the result as a notification with id `'add-result'`). Test: `tests/manager/add.test.tsx`.

**Interfaces:**
- Produces: `DropOverlay()`, a full-app `Overlay` with a dashed teal box reading "Drop to add to Watch Later". The handlers come from today's `App` (`isLinkDrag`, drag depth counter). The result text is unchanged: "Added to queue: N · Already in Watch Later: N · Not YouTube links: N", the over-capacity refusal, or "No YouTube links found."

- [ ] **Step 1: Write the failing tests.** Port `dropping links adds them`, `paste adds links` and `over capacity shows the refusal`.
- [ ] **Step 2: Fail, implement, pass, then run `npm test`.**
- [ ] **Step 3: Commit** with the message `feat(manager): add videos by paste or drop`.

---

### Task 17: Remove the old UI, verify, and hand over

**Files:**
- Delete: `src/ui/` and `tests/ui/`, now fully ported. Check that no import of `src/ui` remains: `grep -rn "src/ui\|'\.\./ui/" src entrypoints tests` must return nothing.
- Modify: `README.md`. Replace the "Load it in Brave" and keyboard sections with the new layout and keys from spec §5.11, minus the list keys. The full README rewrite comes in Plan 3b.

- [ ] **Step 1: Delete, then run `npm test`, `npm run typecheck` and `npm run build`.** Expected: all pass. The test count is at least today's 232, minus the 42 old UI tests, plus every test added in this plan.
- [ ] **Step 2: Build the preview, `npm run preview:build`.** Take one screenshot over a local server in the scratchpad, fix anything visibly broken once, and publish `.output/preview` as an artifact, reusing the mockups' artifact or a new one.
- [ ] **Step 3: Commit** with the message `refactor: remove the old UI; README for the new screens`.
- [ ] **Step 4: Hand over.** Give the user the preview link, the scp command and reload steps, and a checklist: grid and list, filters, select all, remove with confirm, undo from the notification, triage, Activity, paste and drop, custom order drag, connection test. Wait for their feedback before writing Plan 3b (lists and polish).
