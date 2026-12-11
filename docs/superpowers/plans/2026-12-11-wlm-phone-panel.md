# Watch Later Manager Phone Panel: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task by task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Watch Later" page in PhoneBox on the user's desk phone that shows the extension's Watch Later and lists, and acts on them through the extension's existing controller.

**Architecture:** The extension's new *phone link* (in the manager's app iframe) sends a snapshot of the app state to a local Node *hub* (127.0.0.1:8792). It also long-polls the hub for commands, which it applies through the controller. The hub serves a React *phone app* that PhoneBox loads by URL over `adb reverse`. "Play on laptop" is the hub's job alone (`xdg-open`).

**Tech Stack:** TypeScript 7, React 19, Mantine 9, @tanstack/react-virtual, Vite 8, WXT 0.21, Vitest 5 (happy-dom), Node 26 (`node:http`, no new runtime dependencies).

**Spec:** `docs/superpowers/specs/2026-12-11-wlm-phone-panel-design.md`

## Global Constraints

- Hub binds **127.0.0.1:8792** only. Hub URL in code: `http://127.0.0.1:8792`.
- Snapshot `schema: 1`. The phone refuses any other schema.
- No new runtime dependencies. Phone app libraries: react, react-dom, @mantine/core, @mantine/hooks, @tabler/icons-react, @tanstack/react-virtual, @fontsource/plus-jakarta-sans (all already in `package.json`).
- The phone app runs in a **non-secure context**. No `crypto.randomUUID`, `crypto.subtle`, service workers, AudioWorklet or clipboard. Command ids come from `crypto.getRandomValues` (16 bytes, hex).
- Every command needs the manager open. While it is closed: hub answers `409 {"error":"manager-closed"}`. Manager "open" = a long-poll is active or ended < 35 s ago.
- Play: video id must match `^[A-Za-z0-9_-]{11}$`. Open `https://www.youtube.com/watch?v=<id>` with `xdg-open`, passed as an argv element (no shell).
- Phone link debounces snapshots by 500 ms. Long-poll `wait=25`. Backoff when the hub is down: 2 s doubling to 60 s.
- Dedupe: the hub keeps the last 500 command ids. The extension keeps the last 500 applied ids (memory + `storage.session` key `phoneLinkApplied`).
- The extension manifest adds only `http://127.0.0.1:8792/*` to `host_permissions`. Version becomes **0.8.0** (`package.json`).
- Phone layout: landscape, about **873×393 CSS px**; 64 px left rail; video panel about 45% wide.
- Theme: reuse `src/manager/theme.ts` (dark, teal, Plus Jakarta Sans, Tabler icons).
- "Move" is offered only in the Watch Later view. A list view offers Add to list and Remove from this list.
- Phone UI copy is English, like the desktop manager.
- Existing suite baseline: 517 tests. 2–4 triage tests can time out at 5 s under full-parallel load on this laptop but pass alone; that is not a regression.

## Review Focus

1. **A command for a video the desktop already removed** (phone shows a stale snapshot). The extension must answer `rejected` with "No longer in Watch Later", and must not call the controller. Test in Task 2.
2. **The hub restarts while the phone app is open.** The phone must reconnect to the event stream and refetch the snapshot without a reload. Test in Task 5.
3. **The manager tab reloads after a command was delivered but before its result was posted.** The hub redelivers the command; the extension must apply it once (dedupe survives the reload via `storage.session`). Test in Task 3.
4. **Entries with missing fields** (`thumbnailUrl`, `durationSec`, `channelName` null; `available: false`). The rows render a placeholder thumb, "—" for duration, "Unavailable video" styling, and never throw. Test in Task 6.
5. **Turkish and accented search** ("İstanbul" found by "istanbul", "Çay" by "cay"). The phone must use the desktop's `applyView`/`normalizeText`, not its own matcher. Test in Task 6.

---

## File Structure

```
src/phonelink/protocol.ts     shared types + constants + isCommand()       (extension, hub, phone)
src/phonelink/snapshot.ts     snapshotOf(state, meta): Snapshot            (extension)
src/phonelink/commands.ts     applyCommand(controller, state, cmd): CommandResult (extension)
src/phonelink/link.ts         startPhoneLink(deps): { stop }               (extension)
src/manager/boot.tsx          + start the phone link                        (modify)
wxt.config.ts                 + host permission                             (modify)
src/hub/server.ts             createHub(opts): Hub                          (Node)
src/hub/main.ts               reads env, starts createHub                   (Node)
vite.hub.config.ts            bundles src/hub/main.ts → dist/hub/hub.mjs
src/phone/index.html, main.tsx                                          phone app entry
src/phone/ids.ts              newCommandId()
src/phone/hubClient.ts        createHubClient(base, deps): HubClient   (snapshot + events + commands + play)
src/phone/useHub.ts           useHub(client): HubView                  (React state over the client)
src/phone/App.tsx             rail, banner, screen switch, full-screen states
src/phone/views.ts            videosFor(snapshot, view, query): PhoneVideo[] (applyView wrapper)
src/phone/VideoList.tsx       virtualized rows + selection
src/phone/VideoRow.tsx
src/phone/VideoPanel.tsx      side panel + actions
src/phone/ListPicker.tsx      choose lists for add/move
src/phone/BulkBar.tsx
src/phone/Toasts.tsx
src/phone/HomeScreen.tsx
src/phone/ListsScreen.tsx
src/phone/QueryBar.tsx        search, chips, sort
src/phone/phone.css
vite.phone.config.ts          builds src/phone → dist/phone
src/dev/phoneSeed.ts          writes a seeded snapshot.json (preview)
scripts/install-phone-panel.sh
tests/phonelink/*.test.ts, tests/hub/*.test.ts, tests/phone/*.test.tsx
```

---

### Task 1: Protocol types and `snapshotOf`

**Files:**
- Create: `src/phonelink/protocol.ts`, `src/phonelink/snapshot.ts`
- Test: `tests/phonelink/snapshot.test.ts`

**Interfaces:**
- Consumes: `AppState`, `archiveListOf` (`src/app/controller.ts`), `dashboardOf` (`src/manager/dashboard.ts`), `treeRows` (`src/lists/tree.ts`), `Entry` (`src/youtube/types.ts`), `OpKind`, `OpStatus` (`src/app/types.ts`).
- Produces (`protocol.ts`):
  ```ts
  export const SNAPSHOT_SCHEMA = 1;
  export const HUB_PORT = 8792;
  export const HUB_URL = 'http://127.0.0.1:8792';
  export type PhoneVideo = Entry & { copies: number };
  export interface PhoneList { id: string; title: string; count: number | null; depth: number; pinned: boolean; color: number; archive: boolean }
  export interface PhoneListTile { id: string; title: string; count: number | null; seconds: number | null; pinned: boolean; color: number; thumbs: string[] }
  export interface PhoneHome { wlCount: number; wlSeconds: number; listCount: number; watchedCount: number;
    recent: string[]; continueWatching: string[]; quick: string[]; lists: PhoneListTile[] }   // video ids
  export interface PendingOp { opId: string; kind: OpKind; label: string; status: OpStatus; videoIds: string[]; playlistId: string }
  export interface Snapshot { schema: 1; version: number; extVersion: string; sentAt: number;
    wl: { total: number; entries: PhoneVideo[] }; lists: PhoneList[]; listEntries: Record<string, PhoneVideo[]>;
    home: PhoneHome; watched: string[]; notes: Record<string, { text: string; tags: string[] }>; pending: PendingOp[] }
  export type Command =
    | { id: string; kind: 'remove'; args: { entryIds: string[] } }
    | { id: string; kind: 'add-to-lists'; args: { videoIds: string[]; listIds: string[]; move: boolean } }
    | { id: string; kind: 'remove-from-list'; args: { listId: string; entryIds: string[] } }
    | { id: string; kind: 'mark-watched'; args: { videoIds: string[]; on: boolean } }
    | { id: string; kind: 'undo'; args: { opId?: string } }
    | { id: string; kind: 'open-list'; args: { listId: string } };
  export interface CommandResult { commandId: string; state: 'accepted' | 'rejected'; opId?: string; message?: string }
  export function isCommand(x: unknown): x is Command;   // id: /^[0-9a-f]{32}$/, kind known, args arrays of strings, ≤ 5000 ids
  export const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/;
  ```
- Produces (`snapshot.ts`): `export function snapshotOf(s: AppState, meta: { version: number; extVersion: string; now: number }): Snapshot`

- [ ] **Step 1: Write the failing tests** in `tests/phonelink/snapshot.test.ts`. Build the states with `setupLists()` from `tests/helpers/listController.ts`. Seed WL `[a,b,c]` and list `L1` with `[b, z]` (z not in WL), load L1 with `openSource({kind:'list', id})`, mark `a` watched, set a note on `b`, then:
  - `snapshotOf(...).schema === 1`, `version`/`extVersion`/`sentAt` copied from `meta`
  - `wl.entries.map(e => e.videoId)` equals `['a','b','c']` in YouTube order, `wl.total === 3`
  - `copies` of `b` is 2, of `a` is 1; `listEntries.L1` holds `b` and `z`, and `z` has `copies` 1
  - `lists` follows `treeRows` order, with `depth` from nesting (nest L2 under L1 with `nestList`, so L2 has `depth === 1`); `color` equals the row's `index`; the archive list (if `archiveListOf` returns one) is last with `archive: true`
  - `home.recent` etc. are video ids, equal to `dashboardOf(state).recent.map(e => e.videoId)`
  - `watched` equals `['a']`; `notes.b` equals `{ text: …, tags: [...] }` with missing fields defaulted to `''`/`[]`
  - with one remove queued (a fake that never confirms), `pending[0]` has `kind: 'remove'`, the op's id and its items' video ids; done operations are not listed
  - `isCommand` accepts each of the six kinds and rejects an unknown kind, a non-hex id, a number in `entryIds`, and 5001 ids

- [ ] **Step 2: Run them and see them fail**
  Run: `npx vitest run tests/phonelink/snapshot.test.ts`. Expected: FAIL, cannot find module `src/phonelink/snapshot`.

- [ ] **Step 3: Implement `protocol.ts` and `snapshotOf`.** `pending` lists operations whose status is `queued`, `running`, `paused` or `partial`, with `playlistId` defaulting to `'WL'`. List tree: `treeRows(lists without archive, { ...listLayout, collapsed: [] })`, then the archive list appended at depth 0.

- [ ] **Step 4: Run them and see them pass**, plus `npx tsc --noEmit`.

- [ ] **Step 5: Commit**: `git add src/phonelink tests/phonelink && git commit -m "feat(phonelink): snapshot of the app state for the phone"`

---

### Task 2: Applying phone commands

**Files:**
- Create: `src/phonelink/commands.ts`
- Test: `tests/phonelink/commands.test.ts`

**Interfaces:**
- Consumes: `Controller` (`src/app/controller.ts`), `Command`, `CommandResult` (Task 1).
- Produces: `export async function applyCommand(c: Controller, cmd: Command): Promise<CommandResult>`

Mapping (from the spec §6):

| kind | re-check against `c.getState()` | call | result |
|---|---|---|---|
| `remove` | every entryId in `state.list.entries` and not in `pendingRemoval` | `c.remove(entryIds)` | `accepted` + `opId` of the returned op; null op → rejected "Nothing to remove" |
| `add-to-lists` | every listId in `state.lists` | `await c.addToLists(videoIds, listIds.map(id => ({ listId: id })), { removeFromWatchLater: move })` | `{error}` → rejected with that text |
| `remove-from-list` | list known, entryIds in `listData[listId]` | `c.removeFromList(listId, entryIds)` | `opId` from the op |
| `mark-watched` | none | `c.markWatched(videoIds, on)` | accepted |
| `undo` | `c.undoTarget(opId)` not null | `c.undo(opId)` | accepted; null target → rejected "Nothing to undo" |
| `open-list` | list known | `await c.openSource({ kind: 'list', id: listId })` | accepted |

Rejection messages (exact): `"No longer in Watch Later"`, `"No longer in this list"`, `"That list no longer exists"`, `"Nothing to undo"`, `"Nothing to remove"`.

- [ ] **Step 1: Write the failing tests** with `setupLists()`, one per row of the table. Each asserts the controller effect (for example, after `remove` + `await c.idle()`, the entry is gone and `result.opId === state.history[0].opId`) and the result. Also add the **Review Focus #1** test: remove `a` on the "desktop" (`c.remove`, `await c.idle()`), then apply a phone `remove` for `a`'s entryId. Expect `{ state: 'rejected', message: 'No longer in Watch Later' }`, and `c.getState().operations` length unchanged.
- [ ] **Step 2: Run and see them fail**: `npx vitest run tests/phonelink/commands.test.ts`.
- [ ] **Step 3: Implement `applyCommand`.** Exceptions from the controller become `rejected` with `serializeError(e).message` (`src/youtube/errors.ts`).
- [ ] **Step 4: Run and see them pass**, then run `npx tsc --noEmit`.
- [ ] **Step 5: Commit**: `feat(phonelink): apply phone commands through the controller`

---

### Task 3: The phone link loop, wired into the extension

**Files:**
- Create: `src/phonelink/link.ts`
- Modify: `src/manager/boot.tsx` (after `createController`), `wxt.config.ts` (`host_permissions`), `package.json` (`"version": "0.8.0"`)
- Test: `tests/phonelink/link.test.ts`

**Interfaces:**
- Consumes: `snapshotOf` (Task 1), `applyCommand` (Task 2), `HUB_URL`, `isCommand`.
- Produces:
  ```ts
  export interface PhoneLinkDeps {
    controller: Controller; base: string; extVersion: string;
    fetch: typeof fetch; now: () => number; sleep: (ms: number) => Promise<void>;
    session: { get(key: string): Promise<unknown>; set(key: string, value: unknown): Promise<void> };
    debounceMs?: number;   // default 500
  }
  export function startPhoneLink(deps: PhoneLinkDeps): { stop(): void };
  ```
  Behaviour:
  - A snapshot `PUT ${base}/api/ext/snapshot` goes out 500 ms after the last controller change, and once at start. `version` starts at `now()` and increases by 1 for each snapshot sent.
  - A loop runs `GET ${base}/api/ext/commands?wait=25`, applies each valid command whose id is not in the applied set, posts `POST ${base}/api/ext/results`, and adds the id to the set (capped at 500, oldest dropped, persisted to `session` key `phoneLinkApplied`).
  - A command whose id is already applied gets its result re-posted as `accepted` with no controller call.
  - On a fetch failure it waits 2 s, then 4 s, doubling to 60 s. It resets to 2 s after a success.

- [ ] **Step 1: Write the failing tests** with a fake `fetch` (a small in-test hub: records PUTs, serves queued commands, records results), `sleep` resolving immediately, and `setupLists()`'s controller:
  - one snapshot at start; three quick `markWatched` calls produce one more PUT (debounce); `version` increases
  - a delivered `mark-watched` command → controller state changes, and a result is posted with `state: 'accepted'`
  - **Review Focus #3:** deliver command X; stop the link before the result POST (make the fake fail that POST once); start a new link with the **same `session` store**; redeliver X. The controller applied it once (watched set toggled once, not twice), and the second link posts `accepted`.
  - hub down: fetch rejects 3 times, so the sleeps are 2000, 4000, 8000; after a success the next failure sleeps 2000
  - an invalid command (`isCommand` false) is answered `rejected` "Bad command" and never reaches the controller
- [ ] **Step 2: Run and see them fail**: `npx vitest run tests/phonelink/link.test.ts`.
- [ ] **Step 3: Implement `startPhoneLink`.** In `boot.tsx`, after the controller is created, call `startPhoneLink({ controller, base: HUB_URL, extVersion: __WLM_VERSION__, fetch: win.fetch.bind(win), now: Date.now, sleep, session: { get: (k) => browser.storage.session.get(k).then(r => r[k]), set: (k, v) => browser.storage.session.set({ [k]: v }) } })`. Import `browser` from `wxt/browser`; check that the app iframe can use `storage.session` (it is an extension page). Add `'http://127.0.0.1:8792/*'` to `host_permissions`. Bump the version to 0.8.0.
- [ ] **Step 4: Run them and see them pass.** Run `npx tsc --noEmit` and `npx vitest run tests/manager/boot*` if a boot test exists (`ls tests/manager | grep -i boot`). Then `npm run build`, and check the manifest: `grep -o '127.0.0.1:8792' .output/chrome-mv3/manifest.json`.
- [ ] **Step 5: Commit**: `feat(phonelink): send snapshots to the hub and apply its commands (0.8.0)`

---

### Task 4: The hub

**Files:**
- Create: `src/hub/server.ts`, `src/hub/main.ts`, `vite.hub.config.ts`
- Modify: `package.json` scripts: `"build:hub": "vite build --config vite.hub.config.ts"`, and `"build"` becomes `"wxt build && npm run build:phone && npm run build:hub"` (`build:phone` comes in Task 5; until then, chain only `build:hub`)
- Test: `tests/hub/hub.test.ts` (environment `node`, real HTTP on port 0)

**Interfaces:**
- Consumes: `Snapshot`, `Command`, `CommandResult`, `isCommand`, `VIDEO_ID`, `SNAPSHOT_SCHEMA` (Task 1).
- Produces:
  ```ts
  export interface HubOptions {
    host?: string; port: number;                  // 0 in tests
    staticDir: string | null; dataDir: string;
    openUrl: (url: string) => void;               // main.ts: spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref()
    now?: () => number; managerGraceMs?: number;  // default 35000
    pollMs?: number;                              // long-poll cap; default 25000, tests use 200
  }
  export interface Hub { url: string; close(): Promise<void> }
  export async function createHub(o: HubOptions): Promise<Hub>;
  ```
  The endpoints are exactly those in spec §4.1.
  - `GET /api/snapshot`: `ETag: "<version>"`, `304` on a match, gzip when `Accept-Encoding` allows, `204` when there is no snapshot yet.
  - `GET /api/events`: `text/event-stream`. Events are `snapshot` `{version}`, `manager` `{open}` and `result` `CommandResult`, with a `:ping` comment every 15 s. On connect it sends the current `manager` and `snapshot` events.
  - Snapshots persist to `<dataDir>/snapshot.json` (written atomically: tmp file + rename) and are loaded at start.
  - `POST /api/commands`: `400` for a non-command, `409 manager-closed` while closed, `200 {duplicate:true}` for a seen id, otherwise `202 {accepted:true}`.
  - `GET /api/ext/commands?wait=N`: returns the queued commands and keeps them as *delivered* until a result arrives. If no result arrives within 60 s, they are redelivered on the next poll.
  - Static files: `index.html` for `/`; `Cache-Control: no-cache` for html and `immutable` for `/assets/*`; the path is resolved inside `staticDir` (reject `..`).
  - Body limit: 16 MB.

- [ ] **Step 1: Write the failing tests:**
  - PUT a snapshot, GET it back (same JSON), a second GET with `If-None-Match` gives `304`; a new hub on the same `dataDir` serves it after restart
  - PUT with `schema: 2` → `400`
  - POST a command with no poller → `409 {"error":"manager-closed"}`
  - start a long-poll, POST a command → the poll returns `[cmd]`; POST the same id again → `{duplicate:true}`; POST a result → an SSE client receives `event: result` with it
  - delivered command with no result: after the redelivery timeout (inject `now`), the next poll returns it again
  - manager closes: last poll ended, then advance `now` by 35 001 ms → SSE `manager {open:false}` (checked on a 1 s timer; tests call an exposed tick or use a short interval)
  - play: `POST /api/play {videoId:'dQw4w9WgXcQ'}` → `openUrl` called with `https://www.youtube.com/watch?v=dQw4w9WgXcQ`; `videoId:'x; rm -rf'` → `400` and `openUrl` not called; works with the manager closed
  - static: `GET /` serves `index.html` from a temp `staticDir`; `GET /../package.json` → `404`
- [ ] **Step 2: Run and see them fail**: `npx vitest run tests/hub/hub.test.ts`.
- [ ] **Step 3: Implement `createHub`** with `node:http`, `node:zlib` and `node:fs/promises`. `main.ts` reads `WLM_HUB_PORT` (default 8792), `WLM_HUB_STATIC`, `WLM_HUB_DATA` (default `~/.local/share/wlm-hub`). `vite.hub.config.ts`: `build.ssr: 'src/hub/main.ts'`, `outDir: 'dist/hub'`, output file `hub.mjs`, `target: 'node22'`.
- [ ] **Step 4: Run them and see them pass.** Then run `npm run build:hub && node dist/hub/hub.mjs & sleep 1; curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8792/api/snapshot; kill %1`. Expected: `204`.
- [ ] **Step 5: Commit**: `feat(hub): local hub between the phone and the extension`

---

### Task 5: Phone app foundation: client, shell, states, build

**Files:**
- Create: `src/phone/index.html`, `src/phone/main.tsx`, `src/phone/ids.ts`, `src/phone/hubClient.ts`, `src/phone/useHub.ts`, `src/phone/App.tsx`, `src/phone/phone.css`, `vite.phone.config.ts`
- Modify: `package.json` (`"build:phone": "vite build --config vite.phone.config.ts"`, chained into `build`)
- Test: `tests/phone/hubClient.test.ts`, `tests/phone/App.test.tsx`

**Interfaces:**
- Consumes: `Snapshot`, `Command`, `CommandResult`, `SNAPSHOT_SCHEMA` (Task 1); the hub endpoints (Task 4); `theme`/`tokens` (`src/manager/theme.ts`).
- Produces:
  ```ts
  // ids.ts
  export function newCommandId(): string;   // 32 hex chars from crypto.getRandomValues
  // hubClient.ts
  export type Connection = 'connecting' | 'online' | 'offline';
  export interface HubClient {
    subscribe(fn: () => void): () => void;
    get(): { connection: Connection; snapshot: Snapshot | null; managerOpen: boolean; schemaError: string | null };
    send(kind: Command['kind'], args: Command['args']): Promise<{ ok: true; id: string } | { ok: false; error: 'manager-closed' | 'offline' | 'bad' }>;
    onResult(fn: (r: CommandResult) => void): () => void;
    play(videoId: string): Promise<boolean>;
    close(): void;
  }
  export function createHubClient(base: string, deps?: { fetch?: typeof fetch; EventSource?: typeof EventSource; setTimeout?: typeof setTimeout }): HubClient;
  // useHub.ts
  export function useHub(client: HubClient): ReturnType<HubClient['get']>;   // useSyncExternalStore
  // App.tsx
  export type Screen = { kind: 'home' } | { kind: 'wl' } | { kind: 'lists' } | { kind: 'list'; id: string };
  export function App(props: { client: HubClient }): JSX.Element;
  ```
  Client behaviour:
  - Fetch the snapshot; open `EventSource(base + '/api/events')`; refetch on a `snapshot` event with a newer version.
  - On EventSource error: `connection = 'offline'`, then retry the whole connect every 3 s.
  - `send` retries a network failure once with the **same id**.
  - A snapshot whose `schema !== 1` sets `schemaError` to `"The laptop runs a different version (schema N). Update the extension and the hub."`.

- [ ] **Step 1: Write the failing tests.** `hubClient.test.ts` uses fake fetch and fake EventSource classes:
  - initial load sets `snapshot` and `connection: 'online'`; a `manager` event updates `managerOpen`
  - **Review Focus #2:** the fake EventSource errors (hub restarts) → `offline`; after the 3 s timer (fake `setTimeout`), the client reconnects, fetches the snapshot again (fetch called a second time), and returns to `online`
  - `send` posts `{id, kind, args}`; a first network error → the retry uses the same id; `409` → `{ok:false, error:'manager-closed'}`
  - a schema 2 snapshot → `schemaError` set, `snapshot` stays null
  - `newCommandId()` matches `/^[0-9a-f]{32}$/` and two calls differ

  `App.test.tsx` (happy-dom, a stub client): renders the rail with "Home", "Watch Later", "Lists"; `connection: 'offline'` shows "Can't reach the laptop"; `schemaError` shows its text; `managerOpen: false` shows the banner "Manager closed · view only"; the status dot has `data-state` `open`, `busy` (when `snapshot.pending.length > 0`, with the count) or `closed`.
- [ ] **Step 2: Run and see them fail**: `npx vitest run tests/phone`.
- [ ] **Step 3: Implement.** `main.tsx` imports the Mantine styles and fonts the same way `src/dev/preview.tsx` does, wraps in `MantineProvider` with the manager's theme (`defaultColorScheme="dark"`), and renders `<App client={createHubClient(location.origin)} />`. `App` uses the rail and screen switch; screens other than the states are placeholders until Tasks 6–8. `vite.phone.config.ts`: like `vite.preview.config.ts` with `root: src/phone`, `outDir: dist/phone`, `base: './'`.
- [ ] **Step 4: Run them and see them pass.** Run `npm run build:phone`, and check that `ls dist/phone/index.html dist/phone/assets` exists.
- [ ] **Step 5: Commit**: `feat(phone): phone app shell, hub client and connection states`

---

### Task 6: Watch Later, list views and the Lists screen

**Files:**
- Create: `src/phone/views.ts`, `src/phone/QueryBar.tsx`, `src/phone/VideoList.tsx`, `src/phone/VideoRow.tsx`, `src/phone/ListsScreen.tsx`
- Modify: `src/phone/App.tsx` (screens `wl`, `lists`, `list`)
- Test: `tests/phone/views.test.ts`, `tests/phone/lists.test.tsx`

**Interfaces:**
- Consumes: `applyView`, `EMPTY_QUERY`, `ViewQuery`, `channelCounts` (`src/view/query.ts`); `formatDuration`, `thumbFor` (`src/manager/format.ts`); `LIST_COLORS` (`src/manager/theme.ts`); `Snapshot`, `PhoneVideo`.
- Produces:
  ```ts
  export type PhoneView = { kind: 'wl' } | { kind: 'list'; id: string };
  export interface PhoneQuery { search: string; duration: 'short' | 'long' | null; unwatched: boolean; channel: string | null;
    sort: 'youtube' | 'title' | 'channel' | 'duration' | 'published'; desc: boolean }
  export const DEFAULT_QUERY: PhoneQuery;   // all off, sort 'youtube', desc false
  export function videosFor(s: Snapshot, view: PhoneView, q: PhoneQuery): PhoneVideo[];
  //  maps PhoneQuery onto ViewQuery: short → duration {minSec:0,maxSec:599}, long → {minSec:1200,maxSec:1e9},
  //  unwatched → watched:'hide', channel → channels:[channel]; then applyView(entries, vq, [], e => e.videoId, new Set(s.watched), notes)
  export function VideoList(props: { videos: PhoneVideo[]; watched: ReadonlySet<string>; pendingIds: ReadonlySet<string>;
    selection: ReadonlySet<string> | null; onOpen(v: PhoneVideo): void; onLongPress(v: PhoneVideo): void; onToggle(v: PhoneVideo): void }): JSX.Element;
  export function ListsScreen(props: { lists: PhoneList[]; onOpen(id: string): void }): JSX.Element;
  ```
  - A list view whose list is not in `listEntries` sends `open-list` once and shows "Loading list…". If the manager is closed, it shows "Not loaded yet. Open the manager on the laptop".
  - Rows (72 px tall) show: thumb 128×72 (`thumbFor`), title (2 lines max), `channel · published`, duration chip, a watched tick, a copies badge when `copies > 1`, and an "Adding…/Removing…" label when the id is in `pendingIds`.
  - Long press = 450 ms without moving more than 8 px.

- [ ] **Step 1: Write the failing tests.** `views.test.ts`:
  - search "cay" finds the title "Çay demlemek"; **Review Focus #5:** "istanbul" finds "İSTANBUL turu"; "inception" finds "Inception review"
  - `short` keeps 9:59 and drops 10:00; `long` keeps 20:00; `unwatched` hides watched ids; `channel` keeps only that channel
  - sort `title` asc/desc; `youtube` keeps snapshot order
  - a list view returns `listEntries[id]`

  `lists.test.tsx`:
  - VideoList renders only the visible rows for 5000 videos (count `[data-row]` < 30)
  - **Review Focus #4:** a video with `thumbnailUrl: null, durationSec: null, channelName: null, available: false` renders a placeholder thumb, "—" and the label "Unavailable video" without throwing
  - long press (fake timers 450 ms) calls `onLongPress`; a move > 8 px cancels it; a tap calls `onOpen`, or `onToggle` when `selection` is set
  - ListsScreen indents by `depth` (`style.paddingLeft` = 16 + depth × 18 px) and shows counts
- [ ] **Step 2: Run and see them fail**: `npx vitest run tests/phone/views.test.ts tests/phone/lists.test.tsx`.
- [ ] **Step 3: Implement.** Use `@tanstack/react-virtual`'s `useVirtualizer` with a fixed 72 px size and overscan 6. QueryBar: a Mantine `TextInput` (search, debounced 150 ms), `Chip`s for Short, Long and Unwatched, a channel `Select` fed from `channelCounts` (top 50), and a sort `Menu`.
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: Commit**: `feat(phone): Watch Later and list views with search, filters and sort`

---

### Task 7: Video panel, actions, selection, list picker, toasts

**Files:**
- Create: `src/phone/VideoPanel.tsx`, `src/phone/ListPicker.tsx`, `src/phone/BulkBar.tsx`, `src/phone/Toasts.tsx`
- Modify: `src/phone/App.tsx`
- Test: `tests/phone/actions.test.tsx`

**Interfaces:**
- Consumes: `HubClient.send/onResult/play` (Task 5), `VideoList` (Task 6), `Snapshot.pending`, `PhoneList`.
- Produces: `VideoPanel(props: { video: PhoneVideo; view: PhoneView; snapshot: Snapshot; canWrite: boolean; onAction(a: Action): void; onClose(): void })`, where
  `type Action = { kind: 'play' } | { kind: 'remove' } | { kind: 'watched'; on: boolean } | { kind: 'add' | 'move'; listIds: string[] }`, and `App` turns actions into commands:
  - Watch Later view: `remove` → `{kind:'remove', args:{entryIds}}`; `move` → `add-to-lists` with `move: true`.
  - List view: `remove` → `remove-from-list` (entryIds from `listEntries[id]`); no Move button.
  - `play` → `client.play(videoId)`; a toast "Playing on the laptop".
  - Toasts: on `accepted` with `opId` → "N videos removed · Undo" / "Moved N videos to <list>" / "Added N videos to <list>" / "Marked N watched", with an **Undo** button that sends `{kind:'undo', args:{opId}}`. On `rejected` → a red toast with `message`. `manager-closed` from `send` → "Manager closed on the laptop". Toasts stay 6 s, and 3 at most are shown.
  - The panel is about 45% of the width, slides from the right, and closes on a tap outside. When `canWrite` is false, the write buttons are disabled but Play is enabled.
  - Selection: long press enters it with that video selected; BulkBar shows "N selected" with Remove · Move to list (WL) / Add to list (list) · Watched · Cancel; an action exits selection mode.

- [ ] **Step 1: Write the failing tests** with a stub client that records `send`/`play` and lets the test emit results:
  - the panel's Play calls `client.play('<id>')` even with `managerOpen: false`, while Remove is disabled then
  - Remove in the WL view sends `remove` with that video's entryId; emitting `accepted` + `opId` shows "1 video removed" and an Undo that sends `undo` with that `opId`
  - Remove in a list view sends `remove-from-list` with `listId` and the list entry's entryId; the panel has no "Move to list" button there
  - Move → ListPicker → choose "Coding" → sends `add-to-lists` `{videoIds:[id], listIds:['PL2'], move:true}`
  - selection: long press row 1, tap rows 2 and 3, then BulkBar Watched → one `mark-watched` with 3 ids and `on: true`; selection cleared
  - `rejected` "No longer in Watch Later" → a red toast with that text
- [ ] **Step 2: Run and see them fail**: `npx vitest run tests/phone/actions.test.tsx`.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: Commit**: `feat(phone): video panel, bulk actions, list picker and undo toasts`

---

### Task 8: Home screen

**Files:**
- Create: `src/phone/HomeScreen.tsx`
- Modify: `src/phone/App.tsx` (default screen `home`)
- Test: `tests/phone/home.test.tsx`

**Interfaces:**
- Consumes: `Snapshot.home`, `wl.entries`, `listEntries`, `totalTime`/`fmt` (`src/view/query.ts`, `src/manager/format.ts`), `VideoPanel` (opening a card = the same panel as a row).
- Produces: `HomeScreen(props: { snapshot: Snapshot; onOpenVideo(v: PhoneVideo): void; onOpenList(id: string): void })`
  - Summary line: `"4,612 videos · 812 h waiting · 92% full"` (full = wlCount / 5000, rounded).
  - Rows in this order, each a horizontal scroller of 160×90 cards, shown only when not empty: **Continue**, **Short** (`home.quick`), **Recently added**; then one row per tile in `home.lists`, titled with the list name and its color dot. Tapping the row title opens that list.
  - Ids not found in `wl.entries` (or in the tile's `listEntries`) are skipped.

- [ ] **Step 1: Write the failing tests:** the summary text for a snapshot with `wlCount 4612, wlSeconds 2923200`; the row order and the hidden empty rows; a card tap calls `onOpenVideo` with the full video; a list row title tap calls `onOpenList`; an unknown id is skipped without throwing.
- [ ] **Step 2: Run and see them fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run them and see them pass.**
- [ ] **Step 5: Commit**: `feat(phone): Home screen`

---

### Task 9: Seeded preview end to end (hub + phone app + real snapshot)

**Files:**
- Create: `src/dev/phoneSeed.ts`
- Modify: `package.json` (`"preview:phone": "vite-node src/dev/phoneSeed.ts && WLM_HUB_DATA=.output/phone-preview WLM_HUB_STATIC=dist/phone node dist/hub/hub.mjs"`; if `vite-node` is not present, use `npx tsx`, and add neither as a dependency, because `npx` fetches it)
- Test: `tests/dev/phoneSeed.test.ts`

**Interfaces:**
- Consumes: `seedVideos`, `FakeYouTube` (`src/dev`), `createController`, `snapshotOf` (Task 1).
- Produces: `export async function seededSnapshot(n?: number): Promise<Snapshot>`. It builds the same 4,612-video and 4-list world as `src/dev/preview.tsx`, loads the lists, and returns `snapshotOf(...)`. Running the file writes `.output/phone-preview/snapshot.json`.

- [ ] **Step 1: Write the failing test:** `seededSnapshot(200)` → `schema 1`, 200 WL entries, 4 lists, every `home` id resolvable, and the JSON size for the full 4,612 under 2 MB (`JSON.stringify(await seededSnapshot()).length < 2_000_000`).
- [ ] **Step 2: Run and see it fail.**
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run it and see it pass.** Then run `npm run build:phone && npm run build:hub && npm run preview:phone` in the background. Open `http://127.0.0.1:8792/` with Playwright at viewport 873×393, and take screenshots of Home, Watch Later (search "a"), a list, the video panel, and selection mode. Expected: no console errors; the scroll through Watch Later is smooth (no blank rows after a fast scroll); the layout fits 873×393 with no horizontal scroll. Fix and re-run until true. Stop the preview hub.
- [ ] **Step 5: Commit**: `feat(dev): seeded phone preview served by the real hub`

---

### Task 10: Install on this machine and verify on the phone

**Files:**
- Create: `scripts/install-phone-panel.sh`
- Modify (outside the repo, by the script): `~/.config/systemd/user/wlm-hub.service`, `~/.local/bin/phone-usb-hook`, PhoneBox settings via `http://127.0.0.1:8765/api/settings`

**Interfaces:**
- Consumes: `dist/hub/hub.mjs`, `dist/phone/` (Tasks 4–5); PhoneBox `GET`/`PUT /api/settings` (`pages[]`, widget `{id,type:'html',x,y,w,h,options:{html:'',url,transparent}}`); adb at `~/Android/Sdk/platform-tools/adb`, the phone's serial (from `adb devices`).
- Produces: script behaviour (idempotent; re-running changes nothing):
  1. `npm run build`
  2. Write the unit `wlm-hub.service`: `ExecStart=/usr/bin/node <repo>/dist/hub/hub.mjs`, `Environment=WLM_HUB_STATIC=<repo>/dist/phone`, `Restart=on-failure`, `WantedBy=default.target`. Then `daemon-reload`, `enable --now`, and `restart` if already running.
  3. Insert `  a reverse tcp:8792 tcp:8792 >/dev/null 2>&1   # Watch Later phone panel (wlm-hub)` after the existing `a reverse tcp:8791` line of `phone-usb-hook`, only if absent. Restart `phone-usb-hook`, and run the reverse now if the phone is connected.
  4. PhoneBox: if no page `wlm` exists, insert it after `overview`: `{id:'wlm', title:'Watch Later', icon:'📺', enabled:true, widgets:[{id:'wlm-app', type:'html', x:0, y:0, w:12, h:6, options:{html:'', url:'http://127.0.0.1:8792/', transparent:true}}]}`.
  5. Print `curl` health: `http://127.0.0.1:8792/api/snapshot` status.

- [ ] **Step 1: Write the script** (`set -euo pipefail`, no sudo, `python3 -I` for the JSON edit of PhoneBox settings).
- [ ] **Step 2: Run it twice.** Expected: the second run reports nothing changed; `systemctl --user is-active wlm-hub` prints `active`; the PhoneBox pages are `overview, wlm, ai, procs` (plus the disabled ones).
- [ ] **Step 3: Verify on the devices.**
  - Ask the user to reload the extension in Brave (`brave://extensions` → reload) and open the manager from the toolbar.
  - Then check `curl -s http://127.0.0.1:8792/api/snapshot | head -c 200`: it shows `"schema":1` and the real WL count.
  - On the phone, open the Watch Later page (adb tap on the page grid, as before) and take a screenshot (`adb exec-out screencap -p`): Home with real data, the green status dot.
  - Tap a video → panel → **Play on laptop**: `playerctl -l` or the active Brave tab title shows the video.
  - Mark one video watched from the phone, then undo; the desktop manager shows the same.
  - Unplug and replug: the page comes back and reconnects.
- [ ] **Step 4: Commit**: `chore: install script for the phone panel`. Then run the full suite once: `npx vitest run` (expect 517 + new tests; triage timeouts only as described in Global Constraints) and `npx tsc --noEmit`.
