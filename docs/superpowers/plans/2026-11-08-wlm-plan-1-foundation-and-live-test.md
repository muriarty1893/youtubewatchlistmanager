# Watch Later Manager — Plan 1: Foundation and Live Test

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A loadable Brave extension that talks to the user's real Watch Later through
YouTube's own page context, plus a self-test the user runs to confirm how YouTube's
internal endpoints behave today.

**Architecture:** WXT MV3 extension. A background launcher opens/focuses one
`youtube.com/playlist?list=WL` tab and injects two scripts into it only: a MAIN-world
connector (reads `ytcfg`, signs and sends requests) and an isolated-world content
script (for now: the self-test panel). They talk over a `window.postMessage` bridge.
All YouTube knowledge (request shapes, parsing) lives in `src/youtube/`.

**Tech Stack:** TypeScript (strict), WXT 0.21, Vitest 5, Node 26.

**Spec:** `docs/superpowers/specs/2026-11-08-watch-later-manager-design.md`

**Scope:** Spec §2 (launcher, connector, bridge), §2.2 data model, §3 full load +
integrity check, §4 request building and error typing, §7.1 first real test, §8 README.
**Plan 2** (written after the self-test report): store, operation queue, undo/backups,
link parsing, the React manager UI (§3 caching/refresh, §4 queue, §5, §6, §7.2 queue
and UI tests).

## Global Constraints

- Brave/Chromium, Manifest V3 only.
- `host_permissions`: exactly `["https://www.youtube.com/*"]`. Permissions:
  `scripting`, `storage`, `unlimitedStorage`.
- **No manifest `content_scripts`.** Extension code is injected at runtime into the
  manager tab only; other YouTube tabs never receive extension code.
- All YouTube internals live under `src/youtube/`.
- Strict parsing: unexpected response shapes throw `YouTubeFormatChanged` with the
  failing path. Never guess, never silently drop entries.
- Error names (exact): `NotLoggedIn`, `RateLimited`, `YouTubeFormatChanged`,
  `RequestFailed`, `Rejected`, `ConnectorUnavailable`, `Unknown`.
- Network failures and timeouts carry `details.uncertain = true` (the request may have
  reached YouTube).
- Pacing: ≥ 1000 ms between write requests, ≥ 250 ms between read requests.
- Watch Later cap: 5,000.
- `tests/fixtures/` is git-ignored (contains the user's real list).
- Every commit message ends with:
  `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`

## Review Focus

1. **Non-English locale.** The user may run YouTube in Turkish or another locale. Count
   text like `4.512 video` or `4 512 vidéos` must parse to 4512. → Task 3 test
   `parseCountText handles locales`.
2. **Multiple Google accounts / brand account.** `X-Goog-AuthUser` and `X-Goog-PageId`
   must come from `ytcfg`, or requests hit the wrong account's Watch Later. → Task 4
   test `sends account headers from ytcfg`.
3. **Logged out.** A logged-out response must raise `NotLoggedIn`, never parse as an
   empty Watch Later. A response without the playlist list must raise
   `YouTubeFormatChanged`, not return zero entries. → Task 3 tests.
4. **Deleted/private entries** lack byline, length and info. They must parse with
   `available: false` and nulls, not throw. → Task 3 test `parses unavailable entry`.
5. **Pagination that never ends** (repeated continuation token, runaway page count, or
   duplicate entries across pages) must stop with an error, not loop or double-count.
   → Task 6 tests.

---

## File Structure

```
package.json, tsconfig.json, wxt.config.ts, vitest.config.ts, .gitignore, README.md
entrypoints/
  background.ts            launcher: toolbar click → open/focus manager tab, inject
  connector.ts             MAIN-world unlisted script: transport + bridge server
  manager.content.ts       isolated-world runtime content script: mounts self-test panel
src/
  background/managerTab.ts tab tracking + shouldInject()
  youtube/errors.ts        WlmError, (de)serialization, formatChanged()
  youtube/types.ts         Entry, ParsedPage, EditOutcome
  youtube/cookies.ts       readCookie()
  youtube/auth.ts          sha1Hex(), buildAuthorization()
  youtube/transport.ts     YtConfig, readYtConfig(), createTransport()
  youtube/parse.ts         parseBrowsePage(), parseEditResponse(), parseCountText()
  youtube/api.ts           createWatchLaterApi()
  youtube/loadAll.ts       loadAll()
  youtube/globals.d.ts     window.ytcfg typing
  bridge/protocol.ts       message types, MessagePortLike, windowPort()
  bridge/server.ts         startBridgeServer()
  bridge/client.ts         connectBridge()
  selftest/run.ts          runSelfTest()
  selftest/panel.ts        mountSelfTestPanel()
tests/
  helpers/ytFixtures.ts    builders for synthetic YouTube responses
  helpers/fakeTransport.ts scripted Transport
  helpers/fakeWatchLater.ts in-memory WatchLaterApi
  helpers/memoryPort.ts    in-memory MessagePortLike pair
  youtube/*.test.ts, bridge/*.test.ts, selftest/*.test.ts, background/*.test.ts
```

---

### Task 1: Project scaffold and error type

**Files:**
- Create: `package.json`, `tsconfig.json`, `wxt.config.ts`, `vitest.config.ts`, `.gitignore`,
  `entrypoints/background.ts` (stub), `src/youtube/errors.ts`
- Test: `tests/youtube/errors.test.ts`

**Interfaces:**
- Produces:
  ```ts
  type WlmErrorName = 'NotLoggedIn' | 'RateLimited' | 'YouTubeFormatChanged'
    | 'RequestFailed' | 'Rejected' | 'ConnectorUnavailable' | 'Unknown';
  class WlmError extends Error {
    constructor(name: WlmErrorName, message: string, details?: Record<string, unknown>);
    readonly name: WlmErrorName; readonly details?: Record<string, unknown>;
  }
  interface SerializedWlmError { name: WlmErrorName; message: string; details?: Record<string, unknown> }
  function serializeError(e: unknown): SerializedWlmError;
  function deserializeError(s: SerializedWlmError): WlmError;
  function formatChanged(path: string, note?: string): WlmError; // details: { path }
  ```

- [ ] **Step 1: Write project files by hand (no interactive init)**

  `package.json`: `"type": "module"`, `"private": true`; scripts
  `dev: "wxt"`, `build: "wxt build"`, `test: "vitest run"`, `typecheck: "tsc --noEmit"`,
  `postinstall: "wxt prepare"`. Dev deps: `wxt`, `typescript`, `vitest`.
  `tsconfig.json`: `{ "extends": "./.wxt/tsconfig.json", "compilerOptions": { "strict": true } }`.
  `wxt.config.ts`: manifest `name: "Watch Later Manager"`,
  `description: "A better interface for your YouTube Watch Later list."`,
  `permissions` and `host_permissions` per Global Constraints,
  `action: { default_title: "Open Watch Later Manager" }`.
  `vitest.config.ts`: `include: ["tests/**/*.test.ts"]`, environment `node`.
  `.gitignore`: `node_modules/`, `.output/`, `.wxt/`, `tests/fixtures/`.
  `entrypoints/background.ts`: `export default defineBackground(() => {});`
  Run `npm install`. If `wxt prepare` or `npm run typecheck` fails because of
  TypeScript 7, pin `typescript@^6` and reinstall.

- [ ] **Step 2: Write the failing tests**

  ```ts
  test('round-trips name, message, details', () => {
    const back = deserializeError(serializeError(new WlmError('Rejected', 'nope', { status: 400, reason: 'bad' })));
    expect(back).toBeInstanceOf(WlmError);
    expect([back.name, back.message, back.details]).toEqual(['Rejected', 'nope', { status: 400, reason: 'bad' }]);
  });
  test('foreign errors serialize as Unknown', () => {
    expect(serializeError(new TypeError('boom'))).toEqual({ name: 'Unknown', message: 'boom' });
    expect(serializeError('str')).toEqual({ name: 'Unknown', message: 'str' });
  });
  test('formatChanged carries the path', () => {
    const e = formatChanged('contents.x', 'missing');
    expect(e.name).toBe('YouTubeFormatChanged');
    expect(e.details).toEqual({ path: 'contents.x' });
    expect(e.message).toContain('contents.x');
  });
  ```

- [ ] **Step 3: Run `npm test` — expect FAIL (module not found)**
- [ ] **Step 4: Implement `src/youtube/errors.ts`**
- [ ] **Step 5: Verify**

  `npm test` → 3 passed. `npm run build` → succeeds;
  `.output/chrome-mv3/manifest.json` has the host permission and **no** `content_scripts` key.

- [ ] **Step 6: Commit** — `chore: scaffold WXT extension and error type`

---

### Task 2: Cookie reading and auth header

**Files:**
- Create: `src/youtube/cookies.ts`, `src/youtube/auth.ts`
- Test: `tests/youtube/auth.test.ts`

**Interfaces:**
- Consumes: `WlmError` (Task 1)
- Produces:
  ```ts
  function readCookie(cookieString: string, name: string): string | null;
  interface ApisidCookies { sapisid: string | null; sapisid1p: string | null; sapisid3p: string | null }
  // cookie names: SAPISID, __Secure-1PAPISID, __Secure-3PAPISID
  function sha1Hex(input: string): Promise<string>;           // WebCrypto
  function buildAuthorization(c: ApisidCookies, origin: string, nowSec: number): Promise<string>;
  ```
  Each hash is `sha1Hex(\`${nowSec} ${cookie} ${origin}\`)`; parts are emitted in order
  `SAPISIDHASH`, `SAPISID1PHASH`, `SAPISID3PHASH`, space-separated, only for cookies present.
  All three null → reject with `NotLoggedIn`.

- [ ] **Step 1: Write the failing tests**

  ```ts
  const jar = 'a=1; SAPISID=TESTSAPISID/abc; __Secure-3PAPISID=x=y';
  test('readCookie', () => {
    expect(readCookie(jar, 'SAPISID')).toBe('TESTSAPISID/abc');
    expect(readCookie(jar, '__Secure-3PAPISID')).toBe('x=y');
    expect(readCookie('SAPISIDX=1', 'SAPISID')).toBeNull();
  });
  test('builds all three hashes', async () => {
    expect(await buildAuthorization(
      { sapisid: 'TESTSAPISID/abc', sapisid1p: 'TEST1P/abc', sapisid3p: 'TEST3P/abc' },
      'https://www.youtube.com', 1700000000)).toBe(
      'SAPISIDHASH 1700000000_023c6b8ea0fa22f57f2b51573aba7e268ac00e9d ' +
      'SAPISID1PHASH 1700000000_831ee5daddee89e773db08b2917a65934c95edb6 ' +
      'SAPISID3PHASH 1700000000_caa08d140a31019d3c5a5bd12e3cca82db22f33c');
  });
  test('only present cookies', async () => {
    expect(await buildAuthorization({ sapisid: 'TESTSAPISID/abc', sapisid1p: null, sapisid3p: null },
      'https://www.youtube.com', 1700000000))
      .toBe('SAPISIDHASH 1700000000_023c6b8ea0fa22f57f2b51573aba7e268ac00e9d');
  });
  test('no cookies → NotLoggedIn', async () => {
    await expect(buildAuthorization({ sapisid: null, sapisid1p: null, sapisid3p: null }, 'https://www.youtube.com', 1))
      .rejects.toMatchObject({ name: 'NotLoggedIn' });
  });
  ```

- [ ] **Step 2: Run — expect FAIL**
- [ ] **Step 3: Implement both files**
- [ ] **Step 4: Run — expect PASS**
- [ ] **Step 5: Commit** — `feat: SAPISID auth header`

---

### Task 3: Response parser

**Files:**
- Create: `src/youtube/types.ts`, `src/youtube/parse.ts`, `tests/helpers/ytFixtures.ts`
- Test: `tests/youtube/parse.test.ts`

**Interfaces:**
- Consumes: `WlmError`, `formatChanged` (Task 1)
- Produces:
  ```ts
  interface Entry { entryId: string; videoId: string; position: number; title: string;
    channelName: string | null; channelId: string | null; durationSec: number | null;
    publishedText: string | null; progressPct: number | null; thumbnailUrl: string | null;
    isShort: boolean; available: boolean }               // exactly spec §2.2
  interface ParsedPage { entries: Entry[]; continuation: string | null;
    totalCount: number | null;            // first page: required; continuation pages: null
    showUnavailableParams: string | null; hiddenUnavailableNotice: string | null }
  interface EditOutcome { ok: boolean; status: string; addedSetVideoIds: Record<string, string> }
  function parseBrowsePage(json: unknown, startPosition: number): ParsedPage;
  function parseEditResponse(json: unknown): EditOutcome;
  function parseCountText(text: string): number;
  function assertLoggedIn(json: unknown): void;
  ```

**Shapes to parse** (each missing required node → `formatChanged(<dotted path>)`):
- `assertLoggedIn`: `responseContext.mainAppWebResponseContext.loggedOut === true` → `NotLoggedIn`.
  `parseBrowsePage` calls it first.
- First page: under `contents.twoColumnBrowseResultsRenderer.tabs[0].tabRenderer.content.sectionListRenderer.contents[*].itemSectionRenderer.contents[*]`
  find exactly one `playlistVideoListRenderer`; items = its `contents`.
- Continuation page: the `onResponseReceivedActions[*]` element holding
  `appendContinuationItemsAction.continuationItems`.
- Neither root shape → `formatChanged('root')`.
- Item: `playlistVideoRenderer` → Entry; `continuationItemRenderer` → token = first
  `continuationCommand.token` found anywhere under its `continuationEndpoint` (covers the
  direct and `commandExecutorCommand`-wrapped forms). Any other key →
  `formatChanged('items[i].<key>')`.
- `playlistVideoRenderer` → Entry: `videoId` and `setVideoId` (→ `entryId`) required;
  `title` from `runs[*].text` joined or `simpleText`, required; `shortBylineText.runs[0]`
  → `channelName` and `.navigationEndpoint.browseEndpoint.browseId` → `channelId`;
  `Number(lengthSeconds)`; `publishedText` = last of `videoInfo.runs` texts after
  dropping `•` separators, if ≥ 2 remain, else null; `progressPct` from
  `thumbnailOverlays[*].thumbnailOverlayResumePlaybackRenderer.percentDurationWatched`;
  `thumbnailUrl` = last `thumbnail.thumbnails[].url`; `isShort` if any
  `thumbnailOverlayTimeStatusRenderer.style === 'SHORTS'`; `available = isPlayable !== false`;
  `position = startPosition + index within page`.
- `totalCount` (first page), first match wins:
  `sidebar.playlistSidebarRenderer.items[*].playlistSidebarPrimaryInfoRenderer.stats[0]`;
  `header.playlistHeaderRenderer.numVideosText`;
  `header.pageHeaderRenderer.content.pageHeaderViewModel.metadata.contentMetadataViewModel.metadataRows[*].metadataParts[*].text.content`
  (first part whose text starts with a digit). Text nodes are `runs` joined or `simpleText`.
  None on a first page → `formatChanged('totalCount')`.
- `parseCountText`: remove every char that is not `0-9`; no digits → `formatChanged('countText')`.
- `showUnavailableParams`: first object anywhere in the first page with
  `browseEndpoint.browseId === 'VLWL'` and a string `browseEndpoint.params`.
- `hiddenUnavailableNotice`: text of the first `alerts[*].<anyRenderer>.text`, else null.
- `parseEditResponse`: `status` (string) required; `ok = status === 'STATUS_SUCCEEDED'`;
  `addedSetVideoIds` from `playlistEditResults[*].playlistEditVideoAddedResultData.{videoId,setVideoId}`.

- [ ] **Step 1: Write fixture builders in `tests/helpers/ytFixtures.ts`**

  `pvr(o)` → `{ playlistVideoRenderer: {...} }` built from
  `{ videoId, setVideoId?, title, channel?, channelId?, lengthSeconds?, videoInfo?: string[], progress?, thumbs?: string[], style?, isPlayable? }`;
  `firstPage({ items, token?, countText, countAt: 'sidebar' | 'header' | 'pageHeader', alerts?, unavailableParams?, loggedOut? })`;
  `contPage({ items, token?, wrapped?: boolean })`.

- [ ] **Step 2: Write the failing tests**

  ```ts
  test('parses a full entry', () => {
    const p = parseBrowsePage(firstPage({ countAt: 'sidebar', countText: ['2', ' videos'], items: [
      pvr({ videoId: 'vid1', setVideoId: 'set1', title: 'Hello', channel: 'Chan', channelId: 'UC1',
            lengthSeconds: '754', videoInfo: ['1.2M views', ' • ', '3 years ago'], progress: 40,
            thumbs: ['s.jpg', 'l.jpg'] }) ] }), 0);
    expect(p.entries[0]).toEqual({ entryId: 'set1', videoId: 'vid1', position: 0, title: 'Hello',
      channelName: 'Chan', channelId: 'UC1', durationSec: 754, publishedText: '3 years ago',
      progressPct: 40, thumbnailUrl: 'l.jpg', isShort: false, available: true });
    expect(p.totalCount).toBe(2);
  });
  test('parses unavailable entry', () => {           // Review Focus 4
    const e = parseBrowsePage(contPage({ items: [pvr({ videoId: 'v', setVideoId: 's',
      title: '[Private video]', isPlayable: false })] }), 0).entries[0];
    expect(e).toMatchObject({ available: false, channelName: null, channelId: null,
      durationSec: null, publishedText: null, progressPct: null });
  });
  test('shorts', ...)                                 // style 'SHORTS' → isShort true
  test('positions start at startPosition', ...)       // contPage 2 items, start 100 → [100, 101]
  test('continuation token: direct and wrapped', ...) // both → 'TOKEN'; none → null
  test('totalCount from header and pageHeader', ...)  // header '4,512 videos' → 4512;
                                                      // pageHeader parts ['Murat', '4 512 vidéos', 'No views'] → 4512
  test('parseCountText handles locales', () => {      // Review Focus 1
    expect(['4,512 videos', '4.512 video', '4 512 vidéos', '4 512 Videos', '1 video']
      .map(parseCountText)).toEqual([4512, 4512, 4512, 4512, 1]);
    expect(() => parseCountText('No videos')).toThrow(expect.objectContaining({ name: 'YouTubeFormatChanged' }));
  });
  test('unknown item renderer → YouTubeFormatChanged naming it', ...)   // { lockupViewModel: {} }
  test('missing setVideoId → YouTubeFormatChanged with path ending setVideoId', ...)
  test('loggedOut → NotLoggedIn, not empty', ...)                       // Review Focus 3
  test('first page without playlistVideoListRenderer → YouTubeFormatChanged', ...) // Review Focus 3
  test('first page without any count → YouTubeFormatChanged totalCount', ...)
  test('unavailable params and notice', ...)  // params 'wgYCCAA%3D'; alert '12 unavailable videos are hidden'
  test('parseEditResponse', () => {
    expect(parseEditResponse({ status: 'STATUS_SUCCEEDED', playlistEditResults: [
      { playlistEditVideoAddedResultData: { videoId: 'v', setVideoId: 's' } }] }))
      .toEqual({ ok: true, status: 'STATUS_SUCCEEDED', addedSetVideoIds: { v: 's' } });
    expect(parseEditResponse({ status: 'STATUS_FAILED' }).ok).toBe(false);
    expect(() => parseEditResponse({})).toThrow(expect.objectContaining({ name: 'YouTubeFormatChanged' }));
  });
  ```
  (The `...` tests: write the one-line assertion stated in each comment.)

- [ ] **Step 3: Run — expect FAIL**
- [ ] **Step 4: Implement `types.ts` and `parse.ts`** (a small internal `at(obj, path)` getter and a deep-find helper)
- [ ] **Step 5: Run — expect PASS**
- [ ] **Step 6: Commit** — `feat: strict Watch Later response parser`

---

### Task 4: Transport (runs in YouTube's page)

**Files:**
- Create: `src/youtube/transport.ts`, `src/youtube/globals.d.ts`
- Test: `tests/youtube/transport.test.ts`

**Interfaces:**
- Consumes: `readCookie`, `buildAuthorization` (Task 2); `WlmError`, `formatChanged` (Task 1)
- Produces:
  ```ts
  interface YtConfig { loggedIn: boolean; context: Record<string, unknown>; apiKey: string | null;
    clientName: string; clientVersion: string; sessionIndex: string;
    delegatedSessionId: string | null; visitorData: string | null }
  function readYtConfig(get: (key: string) => unknown): YtConfig;
  type Endpoint = 'browse' | 'browse/edit_playlist';
  interface TransportResponse { httpStatus: number; json: unknown }
  interface SessionStatus { loggedIn: boolean; clientVersion: string; hl: string | null;
    gl: string | null; authUser: string; hasDelegatedSession: boolean }
  interface Transport { status(): Promise<SessionStatus>;
    post(endpoint: Endpoint, body: Record<string, unknown>): Promise<TransportResponse> }
  interface TransportDeps { getConfig: () => YtConfig; getCookieString: () => string;
    fetch: typeof fetch; nowSec: () => number; origin: string }
  function createTransport(deps: TransportDeps): Transport;
  ```
- `readYtConfig` keys: `LOGGED_IN`, `INNERTUBE_CONTEXT` (required, else
  `formatChanged('ytcfg.INNERTUBE_CONTEXT')`), `INNERTUBE_API_KEY`,
  `INNERTUBE_CONTEXT_CLIENT_NAME` (stringified), `INNERTUBE_CLIENT_VERSION`,
  `SESSION_INDEX` (default `'0'`), `DELEGATED_SESSION_ID`, `VISITOR_DATA`.
- `post`: reads config on every call. Then:
  - not `loggedIn`, or no APISID cookies → `NotLoggedIn` without fetching
  - POST `${origin}/youtubei/v1/${endpoint}?prettyPrint=false`, plus `&key=<apiKey>` when set, `credentials: 'include'`
  - body `JSON.stringify({ context, ...body })`
  - headers: `Content-Type: application/json`, `Authorization`, `X-Origin: origin`,
    `X-Goog-AuthUser: sessionIndex`, `X-Goog-PageId` (only if delegated),
    `X-Goog-Visitor-Id` (only if set), `X-Youtube-Client-Name`, `X-Youtube-Client-Version`
  - fetch rejection → `RequestFailed {status: 0, uncertain: true}`
  - unparseable body → `RequestFailed {status}`

- [ ] **Step 1: Write the failing tests** (fake `fetch` records `(url, init)`; config
  `{ loggedIn: true, context: CTX, apiKey: 'KEY', clientName: '1', clientVersion: '2.20261101.00.00',
  sessionIndex: '2', delegatedSessionId: 'DELEG', visitorData: 'VIS' }`; cookie jar from Task 2; `nowSec: () => 1700000000`)

  ```ts
  test('builds the request', ...)   // url '…/youtubei/v1/browse?prettyPrint=false&key=KEY', method POST,
                                    // credentials 'include', JSON body { context: CTX, browseId: 'VLWL' },
                                    // Authorization starts 'SAPISIDHASH 1700000000_023c6b8e'
  test('sends account headers from ytcfg', () => …)  // Review Focus 2: X-Goog-AuthUser '2',
                                    // X-Goog-PageId 'DELEG', X-Goog-Visitor-Id 'VIS', client name/version
  test('omits key and PageId when absent', ...)
  test('not logged in → NotLoggedIn, fetch not called', ...)
  test('no APISID cookies → NotLoggedIn', ...)
  test('fetch rejects → RequestFailed uncertain', ...) // details { status: 0, uncertain: true }
  test('non-JSON → RequestFailed', ...)
  test('status()', ...)             // { loggedIn: true, clientVersion, hl/gl from CTX.client, authUser: '2', hasDelegatedSession: true }
  test('readYtConfig maps keys and defaults', ...)  // number client name 1 → '1'; no SESSION_INDEX → '0';
                                                    // no INNERTUBE_CONTEXT → YouTubeFormatChanged
  ```

- [ ] **Step 2: Run — expect FAIL**
- [ ] **Step 3: Implement.** `globals.d.ts`: `interface Window { ytcfg?: { get(key: string): unknown } }`.
- [ ] **Step 4: Run — expect PASS**
- [ ] **Step 5: Commit** — `feat: in-page transport for youtubei requests`

---

### Task 5: Bridge between the two worlds

**Files:**
- Create: `src/bridge/protocol.ts`, `src/bridge/server.ts`, `src/bridge/client.ts`, `tests/helpers/memoryPort.ts`
- Test: `tests/bridge/bridge.test.ts`

**Interfaces:**
- Consumes: `Transport`, `SessionStatus`, `TransportResponse` (Task 4);
  `serializeError`, `deserializeError` (Task 1)
- Produces:
  ```ts
  interface MessagePortLike { post(msg: unknown): void; subscribe(h: (msg: unknown) => void): () => void }
  function windowPort(win: Window): MessagePortLike;  // postMessage(msg, win.location.origin); only event.source === win
  function startBridgeServer(port: MessagePortLike, transport: Transport): () => void;
  function connectBridge(port: MessagePortLike,
    opts?: { handshakeTimeoutMs?: number /* 5000 */; requestTimeoutMs?: number /* 60000 */ }): Promise<Transport>;
  ```
- Messages (all carry `ns: 'wlm'`):
  - `{kind:'hello', channel}` — the client resends it every 100 ms until it gets `ready`
  - `{kind:'ready', channel}`
  - `{kind:'req', channel, id, method: 'status'|'post', args}`
  - `{kind:'res', channel, id, ok:true, value}` or `{kind:'res', channel, id, ok:false, error: SerializedWlmError}`
  - The client's channel is `crypto.randomUUID()`.
  - The server adopts the first `hello`'s channel and ignores all other channels.
  - Handshake timeout → `ConnectorUnavailable`.
  - Request timeout → `RequestFailed {status: 0, uncertain: true, timeout: true}`.
- `memoryPortPair()` returns `[a, b, inject]`. Delivery is async (`queueMicrotask`), and `inject(msg)` delivers a message to both sides.

- [ ] **Step 1: Write the failing tests**

  ```ts
  test('status and post round-trip', ...)
  test('typed errors survive the bridge', ...)       // server transport throws WlmError('Rejected', 'x', {status: 400})
                                                     // → client rejects with WlmError name 'Rejected', same details
  test('ignores foreign channel and namespace', ...) // inject a 'res' with matching id but another channel
                                                     // → request still resolves with the real value
  test('handshake timeout → ConnectorUnavailable', ...)  // no server, handshakeTimeoutMs: 50
  test('request timeout → RequestFailed uncertain', ...) // transport never resolves, requestTimeoutMs: 50
  test('server ignores a second channel', ...)       // second client's connectBridge rejects ConnectorUnavailable
  ```

- [ ] **Step 2: Run — expect FAIL**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run — expect PASS**
- [ ] **Step 5: Commit** — `feat: postMessage bridge between page and extension worlds`

---

### Task 6: Watch Later API and full load

**Files:**
- Create: `src/youtube/api.ts`, `src/youtube/loadAll.ts`, `tests/helpers/fakeTransport.ts`
- Test: `tests/youtube/api.test.ts`, `tests/youtube/loadAll.test.ts`

**Interfaces:**
- Consumes: `Transport`, `Endpoint` (Task 4); `parseBrowsePage`, `parseEditResponse`, `assertLoggedIn`, types (Task 3)
- Produces:
  ```ts
  interface WatchLaterApi {
    loadPage(o: { continuation: string | null; startPosition: number; showUnavailableParams?: string | null }): Promise<ParsedPage>;
    addVideos(videoIds: string[]): Promise<EditOutcome>;
    removeEntries(entryIds: string[]): Promise<EditOutcome>;
  }
  interface RawExchange { endpoint: Endpoint; body: Record<string, unknown>; httpStatus: number; json: unknown }
  function createWatchLaterApi(t: Transport, hooks?: { onRaw?: (x: RawExchange) => void }): WatchLaterApi;
  interface LoadAllResult { entries: Entry[]; totalCount: number; pages: number; countMatches: boolean;
    showUnavailableParams: string | null; hiddenUnavailableNotice: string | null }
  function loadAll(api: WatchLaterApi, o: { showUnavailable: boolean; delayMs?: number /* 250 */;
    maxPages?: number /* 200 */; onProgress?: (loaded: number, total: number) => void;
    sleep?: (ms: number) => Promise<void> }): Promise<LoadAllResult>;
  ```
- Request bodies:
  - first page: `{browseId:'VLWL'}`, plus `params` when given
  - next pages: `{continuation}`
  - add: `{playlistId:'WL', actions: ids.map(id => ({action:'ACTION_ADD_VIDEO', addedVideoId:id}))}`
  - remove: `{playlistId:'WL', actions: ids.map(s => ({action:'ACTION_REMOVE_VIDEO', setVideoId:s}))}`
  - empty id list → no request; returns `{ok:true, status:'NOOP', addedSetVideoIds:{}}`
- HTTP mapping (before parsing):
  - 401 or 403 → `NotLoggedIn`
  - 429 → `RateLimited`
  - 400 → `Rejected {status:400, reason: json.error.message}`
  - any other non-2xx → `RequestFailed {status}`
  - edit response with `ok === false` → `Rejected {status: outcome.status}`
- `loadAll`:
  - If `showUnavailable` is set and the first page offers params, re-request the first page with them and continue from that one.
  - Positions run 0..n-1.
  - Sleep `delayMs` between pages.
  - Fail with `formatChanged('continuation')` on a repeated token or when pages exceed `maxPages`.
  - Fail with `formatChanged('entries')` on a duplicate `entryId`.
  - `countMatches = entries.length === totalCount`. A mismatch does not throw.

- [ ] **Step 1: Write the failing tests**

  ```ts
  // api.test.ts — fakeTransport(script) returns scripted {httpStatus, json} and records calls
  test('first, params and continuation bodies', ...)
  test('add and remove bodies', ...)          // exact bodies above
  test('empty lists send nothing', ...)
  test('edit not ok → Rejected', ...)
  test.each([[401,'NotLoggedIn'],[403,'NotLoggedIn'],[429,'RateLimited'],[503,'RequestFailed']])('HTTP %i → %s', ...)
  test('400 → Rejected with reason', ...)     // json { error: { message: 'Bad setVideoId' } }
  test('onRaw sees every exchange', ...)
  // loadAll.test.ts — pages built with ytFixtures
  test('loads 3 pages', ...)   // 2+2+1 entries, total 5 → positions [0..4], pages 3, countMatches true,
                               // onProgress (2,5),(4,5),(5,5), sleep called twice with 250
  test('count mismatch is reported, not thrown', ...)    // total 6, parsed 5 → countMatches false
  test('repeated token stops', ...)                      // Review Focus 5 → YouTubeFormatChanged 'continuation'
  test('maxPages stops', ...)                            // maxPages 2, endless tokens → same error
  test('duplicate entryId stops', ...)                   // → YouTubeFormatChanged 'entries'
  test('showUnavailable re-requests first page with params', ...)
  ```

- [ ] **Step 2: Run — expect FAIL**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run — expect PASS**
- [ ] **Step 5: Commit** — `feat: Watch Later API and paged full load`

---

### Task 7: Self-test runner

**Files:**
- Create: `src/selftest/run.ts`, `tests/helpers/fakeWatchLater.ts`
- Test: `tests/selftest/run.test.ts`

**Interfaces:**
- Consumes: `WatchLaterApi`, `loadAll` (Task 6); `SessionStatus` (Task 4); `serializeError` (Task 1)
- Produces:
  ```ts
  const TEST_VIDEO_CANDIDATES = ['jNQXAC9IVRw', 'dQw4w9WgXcQ', '9bZkp7q19f0',
                                 'kJQP7kiw5Fk', 'OPf0YbXqDm0', 'RgKAFK5djSk'] as const;
  interface SelfTestStep { name: string; status: 'pass' | 'fail' | 'skip' | 'info'; detail: string; ms: number }
  interface SelfTestReport { startedAt: string; session: SessionStatus | null; steps: SelfTestStep[];
    findings: Record<string, unknown>; leftovers: string[] }
  function runSelfTest(d: { api: WatchLaterApi; getStatus: () => Promise<SessionStatus>;
    log: (line: string) => void; sleep?: (ms: number) => Promise<void>; writeDelayMs?: number /* 1000 */ }): Promise<SelfTestReport>;
  ```
- **Step sequence** (step names exact). Any failure skips the remaining write steps and goes to cleanup:
  1. `session`: not logged in → fail, stop. No API calls.
  2. `load-all`: findings `total`, `parsed`, `pages`, `loadMs`, `hiddenUnavailableNotice`, `showUnavailableParams`.
  3. `load-unavailable`: only if params were found. Findings `unavailableParsed`, `unavailableCount` (entries with `available === false`). Otherwise skip.
  4. `pick-test-videos`: the first 3 candidates not in Watch Later. Fewer than 3 → skip all write steps.
  5. `add-one` (video A): findings `addReturnsSetVideoId`, `addedAt` (`'top'` if at position 0, otherwise `'position:N'`; check the first page, fall back to `loadAll`), `countImmediate` (first-page `totalCount === before + 1`).
  6. `remove-one`: remove A's entry; passes when the count is back to `before`.
  7. `remove-again`: remove A's old entryId again. Info finding `removeAgain`: `'ok'`, `'rejected:<status>'` or `'error:<name>'`.
  8. `add-batch`: add B, C and D in one request, then locate all 3. Finding `batchAddOk`.
  9. `add-duplicate`: add B again, reload, count B's entries. Finding `addDuplicate`: `'no-op'`, `'creates-duplicate'`, `'rejected'` or `'error:<name>'`.
  10. `remove-batch`: remove every entry of B, C and D (duplicates included) in one request. Finding `batchRemoveOk`; passes when the count is back to `before`.
  11. `cleanup` (always runs in `finally` if anything was added): `loadAll`, then remove every entry whose videoId is one of the 3 chosen. Try one batch first, then one at a time. Anything still present goes in `leftovers` (videoIds) and the step fails.
- **Safety invariant:** `removeEntries` is only ever called with entryIds whose videoId is one of the 3 chosen. Wrap it in a guard that throws before sending otherwise.
- Wait `writeDelayMs` between write calls.
- `FakeWatchLater` is an in-memory `WatchLaterApi` with these options:
  - `pageSize`
  - `addLandsAt: 'top' | 'bottom'`
  - `duplicates: boolean`
  - `failOn: { method, call, error }[]`
  - `alwaysFail(method)`

  It records `removeCalls: string[][]` and exposes `entries()`.

- [ ] **Step 1: Write the failing tests**

  ```ts
  // initial WL: 10 entries incl. 'dQw4w9WgXcQ'; sleep is a no-op
  test('happy path leaves the list exactly as it was', ...)
    // steps session…remove-batch all 'pass' (remove-again/add-duplicate 'info'); chosen
    // ['jNQXAC9IVRw','9bZkp7q19f0','kJQP7kiw5Fk']; fake.entries() deep-equals initial (videoId order); leftovers []
  test('never removes a non-test entry', ...)
    // across every scenario in this file: every id in fake.removeCalls.flat() maps to a chosen videoId
  test('not enough free candidates → write steps skipped, no edits', ...)
  test('failure mid-way still cleans up', ...)   // failOn addVideos call 2 → 'add-batch' fail, final == initial, leftovers []
  test('cleanup failure reports leftovers', ...) // alwaysFail removeEntries after add-one → leftovers ['jNQXAC9IVRw'], cleanup 'fail'
  test('logged out → only session step, no API calls', ...)
  test('records addedAt for bottom insertion', ...)  // pageSize 3, addLandsAt 'bottom' → addedAt 'position:10'
  test('duplicates are detected and removed', ...)   // duplicates true → addDuplicate 'creates-duplicate', final == initial
  ```

- [ ] **Step 2: Run — expect FAIL**
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run — expect PASS**
- [ ] **Step 5: Commit** — `feat: live self-test runner with cleanup and safety guard`

---

### Task 8: Extension wiring, self-test panel, README

**Files:**
- Create: `src/background/managerTab.ts`, `entrypoints/connector.ts`, `entrypoints/manager.content.ts`,
  `src/selftest/panel.ts`, `README.md`
- Modify: `entrypoints/background.ts`
- Test: `tests/background/managerTab.test.ts`

**Interfaces:**
- Consumes: everything above
- Produces:
  ```ts
  const MANAGER_URL = 'https://www.youtube.com/playlist?list=WL';
  function shouldInject(tabUrl: string | undefined): boolean; // true iff it starts with 'https://www.youtube.com/'
  function openOrFocusManager(): Promise<void>;
  function mountSelfTestPanel(root: HTMLElement, deps: { transport: Transport }): void;
  ```
- **Background.**
  - Store `{tabId, injected}` in `browser.storage.session` under key `managerTab`.
  - On a toolbar click: if the stored tab still exists, focus it (and its window). Otherwise create a tab at `MANAGER_URL`.
  - On `tabs.onUpdated` for that tab:
    - `status === 'loading'` → set `injected = false`
    - `status === 'complete'` and `shouldInject(url)` → inject
  - Inject = `scripting.executeScript` with `files: ['/connector.js'], world: 'MAIN'`, then `files: ['/content-scripts/manager.js']`. Then set `injected = true`.
  - On `tabs.onRemoved` for that tab → clear state.
- **Connector entrypoint.**
  - `defineUnlistedScript`, guarded by `window.__wlmConnector`.
  - `createTransport` with:
    - `readYtConfig(k => window.ytcfg?.get(k))`
    - `document.cookie`
    - `window.fetch.bind(window)`
    - `Math.floor(Date.now() / 1000)`
    - `location.origin`
  - Then `startBridgeServer(windowPort(window), transport)`.
- **Content entrypoint.**
  - `defineContentScript({ matches: ['https://www.youtube.com/*'], registration: 'runtime', main })`, guarded by `window.__wlmManager`.
  - Calls `connectBridge(windowPort(window))`.
  - Mounts the panel with `createShadowRootUi` (`name: 'wlm-manager'`, `position: 'modal'`, `zIndex: 2147483647`).
  - On `ConnectorUnavailable`, shows "Couldn't connect to YouTube's page. Reload this tab."
- **Panel** (plain DOM; it gets replaced in Plan 2):
  - Shows session status from `transport.status()`.
  - Explanation text: "This test loads your Watch Later list, then adds and removes up to 3 public test videos that aren't already in it. Nothing else is removed. Takes a few minutes."
  - **Run test** button, which disables itself while running.
  - A live log (`<pre>`).
  - **Download report**: a Blob download named `wlm-selftest-YYYYMMDD-HHmmss.json`, containing `{ report, raw }`. `raw` holds, from the `onRaw` hook: the first first-page exchange, the first first-page-with-params exchange, the first continuation exchange, and every `browse/edit_playlist` exchange.
  - Note next to the button: "The report includes part of your list. It stays on your computer."
- **README.**
  - What it is.
  - How to build: `npm install && npm run build`.
  - How to load: Brave → `brave://extensions` → Developer mode → Load unpacked → `.output/chrome-mv3`.
  - How to run the self-test.
  - The spec §8 limitations list, verbatim in substance.

- [ ] **Step 1: Write the failing test**

  ```ts
  test('shouldInject', () => {
    expect(shouldInject('https://www.youtube.com/playlist?list=WL')).toBe(true);
    expect(shouldInject('https://www.youtube.com/watch?v=x')).toBe(true);
    expect(shouldInject('https://example.com/')).toBe(false);
    expect(shouldInject(undefined)).toBe(false);
  });
  ```

- [ ] **Step 2: Run — expect FAIL**
- [ ] **Step 3: Implement the background, entrypoints, panel and README**
- [ ] **Step 4: Verify**

  `npm test` → all pass. `npm run typecheck` → no errors. `npm run build` → succeeds.
  `.output/chrome-mv3/` contains `connector.js` and `content-scripts/manager.js`.
  The manifest has no `content_scripts`.

- [ ] **Step 5: Commit** — `feat: launcher, connector injection and self-test panel`

---

### Task 9: User runs the live test (handoff)

- [ ] **Step 1:** User loads `.output/chrome-mv3` in Brave as an unpacked extension.
- [ ] **Step 2:** User clicks the toolbar icon. A Watch Later tab opens with the panel
  showing "logged in".
- [ ] **Step 3:** User clicks **Run test**, waits for it to finish, then clicks **Download report**.
- [ ] **Step 4:** The report file is read from `~/Downloads/`. Real responses are copied
  into `tests/fixtures/` (git-ignored). Then **Plan 2** is written: parser adjustments
  plus real-fixture tests, the store, queue, undo/backups, link parsing and the manager UI.
