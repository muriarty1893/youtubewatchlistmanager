# Watch Later Manager — Plan 2: The Manager

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the self-test panel with the real manager: a fast view of all ~4,600
entries with search/filter/sort, bulk and triage removal confirmed by YouTube, adding by
drag/paste, local custom order, undo and backups.

**Architecture:** Plan 1's connector/bridge/API stay as they are. New, all in the
isolated-world content script: pure modules (links, order, view query, selection), a
`chrome.storage.local` store, a sync module (full load + cheap first-page check), the
operation queue (the only path for writes), history/backups, and a controller that owns
app state and actions. React renders the controller's state in the existing shadow root.

**Tech Stack:** TypeScript, WXT 0.21 + `@wxt-dev/module-react`, React 19,
`@tanstack/react-virtual` 3, Vitest 5 (+ `happy-dom`, `@testing-library/react` for UI tests).

**Spec:** `docs/superpowers/specs/2026-11-08-watch-later-manager-design.md`

**Facts from the live self-test (2026-11-08, binding for this plan):**
- **Loading:**
  - 4,625 videos.
  - The normal view lists 4,491. The "show unavailable" view (params `wgYCCAA%3D`, found in a menu item) lists all 4,625.
  - Private/deleted entries have no `isPlayable`, byline or length.
  - A full load is about 45 pages and takes about 50 s.
- **Adding:**
  - New entries land at the **top** (position 0).
  - The add response returns `playlistEditVideoAddedResultData.setVideoId`.
  - Adding a video that's already in Watch Later is a **no-op**: success, no result data.
- **Counts:** the first-page total count reflects writes **immediately**.
- **Removing:**
  - Batch remove of 3 in one request works. The upper limit on batch size is untested.
  - Removing an already-removed entry → HTTP 400 `FAILED_PRECONDITION`.
- **Consistency:** edit responses carry `responseContext.consistencyTokenJar`. It's not needed, since there's no lag.

**Deviation from spec §2:** drag-and-drop uses native HTML5 DnD instead of dnd-kit.
Reordering a virtualized list and dropping links from other tabs both go through
`dataTransfer`, and one mechanism avoids sensor conflicts with the drag-select gesture.

## Global Constraints

- Every write to YouTube goes through the operation queue. Nothing else calls `addVideos`/`removeEntries`.
- Nothing is reported as done until confirmed: YouTube OK **and** the first-page count equals the expected count, or a full reload proves it per item.
- Writes are never blindly retried. Retry only after reconciliation shows the item still needs it. `RateLimited` is the exception: it is retried, since the batch was refused.
- Treat HTTP 5xx, network errors and timeouts as **uncertain** (they might have applied) → reconcile.
- Watch Later cap: 5,000.
- Remove/add batch size: 50.
- ≥ 1000 ms between write requests.
- Full loads always use the "show unavailable" view when params are known.
- Storage: `chrome.storage.local` (permission `unlimitedStorage` already granted). Keys:
  - `wlm.cache`
  - `wlm.customOrder`
  - `wlm.history` (max 20)
  - `wlm.backups` (max 10)
  - `wlm.queue`
- No `innerHTML` / `dangerouslySetInnerHTML` (YouTube enforces Trusted Types).
- UI copy is English. Numbers are formatted `en-US` ("4,625").
- Every commit message ends with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. **Stale selection after a refresh.** Selected entryIds that no longer exist (removed
   elsewhere) must be dropped from the selection, never sent to YouTube. → Task 10 test
   `refresh prunes selection`.
2. **Removing during a background refresh.** A queue batch must not interleave with a
   full load. The refresh waits for the queue to go idle. → Task 10 test
   `refresh waits for running queue`.
3. **Tab closed mid-removal.** The persisted queue must reconcile against a fresh load on
   the next open and offer "continue", never resend items that are already gone.
   → Task 8 test `resume reconciles and pauses`.
4. **Undo after the list changed.** Undoing a removal whose video was re-added elsewhere
   must skip it ("already in Watch Later"), not create a no-op request. Undoing an add whose
   entry is already gone must not send a remove for it. → Task 10 tests.
5. **Turkish text.** Search must match `İstanbul` for `istanbul`, and `ışık` for `isik`.
   Turkish relative dates (`17 sa. önce`, `3 yıl önce`) must sort as published ages.
   → Task 4 tests.

---

## File Structure

```
src/app/types.ts            Operation, OpItem, CachedList, HistoryRecord, Backup
src/links/extract.ts        extractVideoIds()
src/store/kv.ts             KV, memoryKV(), chromeKV(), KEYS
src/order/order.ts          reconcileOrder(), moveIds(), restoreAt()
src/view/query.ts           ViewQuery, applyView(), normalizeText(), publishedAgeSec(), channelCounts()
src/view/selection.ts       Selection helpers
src/sync/sync.ts            createSync(): loadCached / fullRefresh / quickCheck
src/queue/queue.ts          createQueue(): the write path
src/history/history.ts      createHistory(), createBackups(), backupToJson()
src/app/controller.ts       createController(): state + actions
src/ui/*.tsx                App, TopBar, Filters, VideoList, Row, SelectionBar, ConfirmDialog,
                            ActivityPanel, TriageView, DropOverlay, styles.ts, useController.ts
entrypoints/manager.content.ts  mounts <App/> (self-test reachable from Activity panel)
tests/...                   mirrors src/
```

---

### Task 1: Link parsing

**Files:** Create `src/links/extract.ts`. Test `tests/links/extract.test.ts`.

**Interfaces:**
- Produces: `extractVideoIds(text: string): { ids: string[]; notYouTube: string[] }`.
  - Split on whitespace.
  - Accepted shapes, on hosts `youtube.com`, `www.`, `m.` and `music.`:
    - `/watch?v=ID`
    - `/shorts/ID`
    - `/embed/ID`
    - `youtu.be/ID`
  - `ID` matches `[A-Za-z0-9_-]{11}`.
  - `ids` are unique, in order of first appearance.
  - URL-looking tokens (start with `http` or contain a `.`) that yield no id go to `notYouTube`. Other tokens are ignored.

- [ ] **Step 1: Failing tests** (`test.each` table):

  ```ts
  ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=10s', ['dQw4w9WgXcQ'], []],
  ['https://youtu.be/jNQXAC9IVRw?si=x', ['jNQXAC9IVRw'], []],
  ['https://m.youtube.com/shorts/9bZkp7q19f0', ['9bZkp7q19f0'], []],
  ['https://music.youtube.com/watch?v=kJQP7kiw5Fk&list=RD', ['kJQP7kiw5Fk'], []],
  ['https://www.youtube.com/embed/OPf0YbXqDm0', ['OPf0YbXqDm0'], []],
  ['a https://youtu.be/jNQXAC9IVRw b\nhttps://youtu.be/jNQXAC9IVRw', ['jNQXAC9IVRw'], []],
  ['https://www.youtube.com/@channel https://example.com/x', [], ['https://www.youtube.com/@channel', 'https://example.com/x']],
  ['https://www.youtube.com/watch?v=short', [], ['https://www.youtube.com/watch?v=short']],
  ['hello world', [], []],
  ```

- [ ] **Step 2:** Run `npx vitest run tests/links`. Expected: FAIL (module missing).
- [ ] **Step 3:** Implement with `new URL()` inside a try/catch.
- [ ] **Step 4:** Run. Expected: PASS.
- [ ] **Step 5:** Commit `feat: extract video ids from dropped/pasted text`.

---

### Task 2: Shared types and key-value store

**Files:** Create `src/app/types.ts`, `src/store/kv.ts`. Test `tests/store/kv.test.ts`.

**Interfaces — Produces:**
```ts
// types.ts
type ItemState = 'queued' | 'sending' | 'confirmed' | 'already' | 'failed';
interface OpItem { videoId: string; entryId: string | null; title: string; state: ItemState; error?: string }
type OpStatus = 'queued' | 'running' | 'done' | 'partial' | 'failed' | 'paused';
interface Operation { id: string; kind: 'remove' | 'add'; label: string; items: OpItem[]; createdAt: number;
  status: OpStatus; error: SerializedWlmError | null; undoOf: string | null }
interface CachedList { entries: Entry[]; totalCount: number; countMatches: boolean; syncedAt: number;
  showUnavailableParams: string | null }
interface HistoryItem { videoId: string; entryId: string | null; title: string; customIndex: number | null }
interface HistoryRecord { opId: string; kind: 'remove' | 'add' | 'reorder'; at: number; label: string;
  items: HistoryItem[]; orderBefore: string[] | null; undone: boolean }
interface BackupEntry { videoId: string; entryId: string; title: string; channelName: string | null; position: number }
interface Backup { id: string; at: number; reason: string; entries: BackupEntry[] }
// kv.ts
interface KV { get<T>(key: string): Promise<T | undefined>; set(key: string, value: unknown): Promise<void> }
function memoryKV(): KV;                    // stores structuredClone copies
function chromeKV(): KV;                    // browser.storage.local
const KEYS = { cache: 'wlm.cache', order: 'wlm.customOrder', history: 'wlm.history',
  backups: 'wlm.backups', queue: 'wlm.queue' } as const;
```

- [ ] **Step 1: Failing tests:** `memoryKV` round-trips a value. Mutating the original object after `set` does not change what `get` returns. A missing key → `undefined`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: app types and key-value store`.

---

### Task 3: Custom order

**Files:** Create `src/order/order.ts`. Test `tests/order/order.test.ts`.

**Interfaces — Produces** (order = array of videoIds, unique):
```ts
function reconcileOrder(order: string[], entries: Entry[]): { order: string[]; newIds: string[] };
//  keeps known ids that still exist, in order; ids not in `order` are prepended in YouTube
//  order (position ascending) and returned as newIds; ids no longer present are dropped.
function moveIds(order: string[], ids: string[], to: 'top' | 'bottom' | { before: string }): string[];
//  moved ids keep their relative order; {before} a moved id or unknown id → append at end.
function restoreAt(order: string[], items: Array<{ videoId: string; index: number }>): string[];
//  re-inserts at old indexes, ascending by index, clamped to length; ids already present are skipped.
```

- [ ] **Step 1: Failing tests (literals):**

  ```ts
  reconcileOrder(['b','a'], E(['c','a','b'])) → { order: ['c','b','a'], newIds: ['c'] }  // E() builds entries in YouTube order
  reconcileOrder(['x','a'], E(['a'])) → { order: ['a'], newIds: [] }
  moveIds(['a','b','c','d'], ['c','a'], 'top') → ['a','c','b','d']
  moveIds(['a','b','c','d'], ['a'], 'bottom') → ['b','c','d','a']
  moveIds(['a','b','c','d'], ['d'], { before: 'b' }) → ['a','d','b','c']
  restoreAt(['b','d'], [{videoId:'a',index:0},{videoId:'c',index:2}]) → ['a','b','c','d']
  restoreAt(['b'], [{videoId:'b',index:0},{videoId:'z',index:9}]) → ['b','z']
  ```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: local custom order`.

---

### Task 4: View query (search, filters, sort)

**Files:** Create `src/view/query.ts`. Test `tests/view/query.test.ts`.

**Interfaces — Produces:**
```ts
type SortKey = 'youtube' | 'custom' | 'title' | 'channel' | 'duration' | 'published';
type DurationPreset = 'shorts' | 'under20' | '20to60' | 'over1h' | 'over2h';
interface ViewQuery { search: string; channels: string[]; duration: DurationPreset | { minSec: number; maxSec: number } | null;
  oldestN: number | null; unavailableOnly: boolean; sort: SortKey; desc: boolean }
const EMPTY_QUERY: ViewQuery;   // search '', channels [], duration null, oldestN null, unavailableOnly false, sort 'youtube', desc false
function normalizeText(s: string): string;      // NFD, strip combining marks, ı→i, lowercase, collapse spaces
function publishedAgeSec(text: string | null): number | null;
function applyView(entries: Entry[], q: ViewQuery, customOrder: string[]): Entry[];
function isFiltered(q: ViewQuery): boolean;      // any filter or search active
function channelCounts(entries: Entry[]): Array<{ channel: string; count: number }>; // desc by count, then name
```

**Rules:**
- **Channel:** `channels` matches `channelName`. The empty string `''` stands for entries without a channel.
- **Duration presets:**

  | Preset | Range |
  |---|---|
  | `shorts` | `isShort` or 0 < duration ≤ 60 |
  | `under20` | < 1200 s |
  | `20to60` | 1200–3600 s |
  | `over1h` | > 3600 s |
  | `over2h` | > 7200 s |

  Entries with a null duration only match `null` (no filter).
- **`oldestN`:** keep the N entries with the highest `position`, since new videos land at the top. It's applied before the other filters.
- **Search:** substring of `normalizeText(title + ' ' + channelName)`.
- **Sort:**
  - `youtube` = position.
  - `custom` = index in `customOrder`; unknown ids first.
  - `title` / `channel` use `localeCompare(…, 'tr')`.
  - `published` = `publishedAgeSec` ascending (newest first); null last.
  - `desc` reverses everything except nulls, which stay last.
- **`publishedAgeSec` units** (number then unit, Turkish or English):
  - `sn|saniye|second(s)` = 1 s
  - `dk|dakika|minute(s)` = 60 s
  - `sa|saat|hour(s)` = 3600 s
  - `gün|day(s)` = 86400 s
  - `hafta|week(s)` = 604800 s
  - `ay|month(s)` = 2592000 s
  - `yıl|year(s)` = 31536000 s

- [ ] **Step 1: Failing tests (literals):**

  ```ts
  normalizeText('İSTANBUL  Işık') → 'istanbul isik'
  publishedAgeSec('17 sa. önce') → 61200;  publishedAgeSec('3 yıl önce') → 94608000
  publishedAgeSec('2 months ago') → 5184000;  publishedAgeSec('1 hafta önce') → 604800;  publishedAgeSec('canlı') → null
  search 'istanbul' finds title 'İstanbul Vlog'; search 'isik' finds channel 'Işık TV'
  duration 'shorts' keeps isShort and 45 s, drops 61 s and null
  oldestN 2 on positions 0..4 → positions 3,4 (then sorted by youtube → [3,4])
  sort 'published' puts '17 sa. önce' before '3 yıl önce', null last; desc keeps null last
  sort 'custom' with order ['c','a'] on entries a,b,c → ['b','c','a']
  channelCounts → [{channel:'A',count:2},{channel:'B',count:1}]
  ```

- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: search, filters and sorting`.

---

### Task 5: Selection model

**Files:** Create `src/view/selection.ts`. Test `tests/view/selection.test.ts`.

**Interfaces — Produces** (immutable, keyed by entryId):
```ts
interface Selection { ids: ReadonlySet<string>; anchor: string | null }
const emptySelection: Selection;
function toggle(s: Selection, id: string): Selection;                       // sets anchor = id
function selectRange(s: Selection, visibleIds: string[], toId: string): Selection; // anchor..toId added; no anchor → toggle
function setRange(base: Selection, visibleIds: string[], fromId: string, toId: string): Selection; // drag-select: base ∪ range
function selectAll(s: Selection, ids: string[]): Selection;
function prune(s: Selection, existing: ReadonlySet<string>): Selection;     // drops missing ids (and anchor)
```

- [ ] **Step 1: Failing tests:**
  - `toggle` twice → empty.
  - Range from anchor `b` to `d` over `[a,b,c,d,e]` → `{b,c,d}`. Upward range works too.
  - `setRange` keeps the base ids.
  - `prune` drops the missing ids and clears an anchor that's gone.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: selection model`.

---

### Task 6: Sync (full load + quick check)

**Files:** Create `src/sync/sync.ts`. Modify `tests/helpers/fakeWatchLater.ts`. Test `tests/sync/sync.test.ts`.

**Interfaces:**
- Consumes: `loadAll`, `WatchLaterApi` (Plan 1); `KV`, `KEYS`, `CachedList` (Task 2).
- Produces:
  ```ts
  interface Sync {
    loadCached(): Promise<CachedList | null>;
    fullRefresh(onProgress?: (loaded: number, total: number) => void):
      Promise<{ list: CachedList; added: Entry[]; removedElsewhere: Entry[] }>;
    quickCheck(cached: CachedList): Promise<'unchanged' | 'changed'>;
  }
  function createSync(d: { api: WatchLaterApi; kv: KV; now: () => number; sleep?: (ms: number) => Promise<void> }): Sync;
  ```
- **`fullRefresh`:**
  - Runs `loadAll(api, { showUnavailable: true })` and saves `wlm.cache`.
  - `added` / `removedElsewhere` are computed by entryId against the previous cache. Both are empty when there was no previous cache.
- **`quickCheck`:**
  - Loads the first page with `cached.showUnavailableParams`.
  - Returns `'unchanged'` iff `totalCount` equals the cached total **and** the page's entryIds equal the first N cached entryIds in position order.
- **`FakeWatchLater` additions:**
  - option `unavailableParams?: string` (first page reports it as `showUnavailableParams`)
  - reads with matching params include `hidden` entries, marked `available: false`
  - a `browse(videoIds)` helper to simulate changes made elsewhere

- [ ] **Step 1: Failing tests:**
  - **`fullRefresh` saves the cache:**
    - With `hidden: ['p1']` and `unavailableParams: 'P'`: the cache holds all entries, `p1` is unavailable, `countMatches` is true.
    - `loadCached()` returns the same list.
  - **The second `fullRefresh` diffs** after the fake adds `n1` at the top and removes `v3` elsewhere: `added = [n1]` and `removedElsewhere = [v3]`.
  - **`quickCheck`:**
    - Returns `'unchanged'` and makes exactly 1 `loadPage` call.
    - Returns `'changed'` after an add elsewhere, and after a removal elsewhere that's beyond the first page (count differs).
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: sync with cache and quick check`.

---

### Task 7: Operation queue — happy path

**Files:** Create `src/queue/queue.ts`. Test `tests/queue/queue.test.ts`.

**Interfaces:**
- Consumes: `WatchLaterApi`; `KV`, `KEYS`, `Operation`, `OpItem` (Task 2).
- Produces:
  ```ts
  interface QueueDeps { api: WatchLaterApi; kv: KV;
    reconcileList: () => Promise<Entry[]>;            // full refresh; caller updates its state
    beforeRemove?: (op: Operation) => Promise<void>;  // backups
    now: () => number; sleep: (ms: number) => Promise<void>; newId: () => string;
    writeDelayMs?: number /*1000*/; batchSize?: number /*50*/; pollIntervalMs?: number /*2000*/ }
  interface Queue {
    enqueueRemove(items: Array<{ entryId: string; videoId: string; title: string }>, label: string, undoOf?: string): Operation;
    enqueueAdd(items: Array<{ videoId: string; title: string }>, label: string, undoOf?: string): Operation;
    operations(): Operation[];                 // newest first: unfinished + last 20 finished
    subscribe(fn: () => void): () => void;     // any change
    onFinished(fn: (op: Operation) => void): () => void;
    retry(opId: string): void; discard(opId: string): void; continueOp(opId: string): void;
    resume(): Promise<Operation[]>;            // Task 8
    idle(): Promise<void>;
  }
  function createQueue(d: QueueDeps): Queue;
  ```
- **Processing:**
  - Operations run FIFO, one at a time. Items go in batches of `batchSize`.
  - A remove op calls `beforeRemove` once, before its first batch.
  - **Per batch:**
    1. `before` = first-page `totalCount`.
    2. Mark items `sending` and persist.
    3. Send.
    4. Poll the first page up to 3 times, `pollIntervalMs` apart, until `totalCount === before ∓ n`.
    5. If it matches → items `confirmed`. Adds take their `entryId` from `addedSetVideoIds`.
  - Wait `writeDelayMs` between writes.
  - **When all items are confirmed or already:** op status `done` → `onFinished`.
  - **Before an add:** items whose videoId is in the latest known list are marked `already` without sending. The controller passes only the missing ones, but the queue still checks against the add response: a video without result data counts as "already present" only if the count didn't grow for it.
  - Persist `wlm.queue` on every state change.

- [ ] **Step 1: Failing tests** (`FakeWatchLater` + `memoryKV`, sleep no-op):
  - **`remove 120 entries`:**
    - Sends 3 requests (50/50/20).
    - All items end `confirmed`, status `done`.
    - The fake no longer has them.
    - `beforeRemove` was called once.
  - **`add 2 videos`:** status `done`, and the `entryId`s equal the ids the fake returned.
  - **`operations run one at a time`:** two ops enqueued back to back → the fake's call log shows every write of op 1 before any of op 2.
  - **`state is persisted`:** after `idle()`, `kv.get(KEYS.queue)` holds the op with status `done`.
  - **`subscribe fires on progress`:** the listener is called at least once per batch.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: operation queue with confirmed batches`.

---

### Task 8: Operation queue — failures, reconcile, resume

**Files:** Modify `src/queue/queue.ts`, `tests/helpers/fakeWatchLater.ts`. Test `tests/queue/queueFailures.test.ts`.

**Rules:**
- **Count mismatch, 5xx, network error or timeout** → **reconcile**:
  - Call `reconcileList()`.
  - A remove item whose entryId is absent → `confirmed`; present → `failed`.
  - An add item whose videoId is present → `confirmed` (with that entry's id); absent → `failed`.
- **`Rejected` on a remove batch** (an entry was already gone):
  - Reconcile. Absent items → `already`. Present items are re-sent **once** as a new batch.
  - Rejected again → `failed`.
- **`RateLimited`** → wait 5 s, 15 s, then 45 s, resending the same batch. A 4th refusal → op `failed`.
- **`NotLoggedIn`, `YouTubeFormatChanged`, `ConnectorUnavailable`, `Unknown`** → op `failed` with `error`. Remaining items stay `queued`.
- **Any `failed` item** → op `partial` or `failed`, and the **queue stops** (later ops stay `queued`).
  - `retry(opId)` re-runs the op's `failed` + `queued` items.
  - `discard(opId)` drops the op's remaining items (status `partial`) and continues the queue.
- **`resume()`** (on start):
  1. Load `wlm.queue`.
  2. If any op is `running`/`queued` with `sending`/`queued` items → `reconcileList()`, then settle the `sending` items as above.
  3. Mark those ops `paused` and return them.
  - `continueOp` re-queues a paused op.
- **`FakeWatchLater` additions:**
  - option `rejectRemovalsOfMissing: true` (400 `Rejected` if any entryId is absent)
  - `failOn` errors may carry `details.uncertain`
  - option `applyThenFail` (applies the write, then throws `RequestFailed {status: 0, uncertain: true}`)

- [ ] **Step 1: Failing tests:**
  - **`timeout after applying → confirmed via reconcile`:** with `applyThenFail` on remove: items `confirmed`, nothing re-sent (removeCalls length 1).
  - **`one entry already gone → others re-sent once`:** with `rejectRemovalsOfMissing`, 3 items, one already deleted elsewhere: `already` ×1, `confirmed` ×2, status `done`.
  - **`rate limit backs off then succeeds`:** 2× `RateLimited`, then OK: sleeps include 5000 and 15000, status `done`.
  - **`logged out stops the queue`:**
    - Op 1 `failed` with `error.name 'NotLoggedIn'`.
    - Op 2 still `queued`, and no write for op 2 was sent.
  - **`retry after failure`:** retry → `done`.
  - **`discard continues the queue`:** discard → op 2 runs to `done`.
  - **`resume reconciles and pauses`** (Review Focus 3):
    - Persisted op has items `sending` (already applied in the fake) + `queued`.
    - `resume()` → the sending items are `confirmed` and the op is `paused`.
    - `continueOp` → the queued items get sent, and the confirmed ones are not re-sent.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: queue failure handling, reconcile and resume`.

---

### Task 9: History and backups

**Files:** Create `src/history/history.ts`. Test `tests/history/history.test.ts`.

**Interfaces — Produces:**
```ts
function createHistory(kv: KV): { list(): Promise<HistoryRecord[]>; record(r: Omit<HistoryRecord, 'undone'>): Promise<void>;
  markUndone(opId: string): Promise<void> };                  // newest first, max 20
function createBackups(kv: KV, now: () => number, newId: () => string): {
  save(entries: Entry[], reason: string): Promise<Backup>; list(): Promise<Backup[]> };   // newest first, max 10
function backupToJson(b: Backup): string;                     // pretty JSON {exportedAt, reason, count, entries}
```

- [ ] **Step 1: Failing tests:**
  - The 21st record evicts the oldest.
  - `markUndone` flips only that record.
  - The 11th backup evicts the oldest.
  - A backup keeps only `BackupEntry` fields.
  - `backupToJson` parses back with `count === entries.length`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: undo history and backups`.

---

### Task 10: Controller (state + actions)

**Files:** Create `src/app/controller.ts`. Test `tests/app/controller.test.ts`.

**Interfaces:**
- Consumes: everything from Tasks 1–9.
- Produces:
  ```ts
  interface SyncState { phase: 'idle' | 'loading' | 'error'; loaded: number; total: number; error: SerializedWlmError | null }
  interface AppState { list: CachedList | null; sync: SyncState; query: ViewQuery; selection: Selection;
    customOrder: string[]; newIds: ReadonlySet<string>; pendingRemoval: ReadonlySet<string>;
    operations: Operation[]; history: HistoryRecord[]; backups: Backup[]; paused: Operation[];
    notice: string | null }
  interface Controller {
    getState(): AppState; subscribe(fn: () => void): () => void;
    visible(): Entry[];                                 // applyView(list, query, customOrder), memoized on inputs
    start(): Promise<void>; refresh(force?: boolean): Promise<void>;
    refreshIfStale(maxAgeMs?: number /* 300000 */): Promise<void>;   // spec §3: on tab focus
    setQuery(patch: Partial<ViewQuery>): void;
    toggle(id: string): void; selectRange(toId: string): void; dragSelect(base: Selection, fromId: string, toId: string): void;
    selectAllMatching(): void; clearSelection(): void;
    remove(entryIds: string[], label?: string): Operation | null;
    addFromText(text: string): { queued: string[]; alreadyPresent: string[]; notYouTube: string[]; overCapacity: boolean };
    undo(opId?: string): void;                          // no id → newest not-undone record
    move(ids: string[], to: 'top' | 'bottom' | { before: string }): void;   // custom order; records 'reorder' history
    retry(opId: string): void; discard(opId: string): void; continueOp(opId: string): void;
    exportBackup(id: string): string;
    dismissNotice(): void;
  }
  function createController(d: { api: WatchLaterApi; kv: KV; now: () => number; sleep: (ms: number) => Promise<void>;
    newId: () => string; writeDelayMs?: number; pollIntervalMs?: number }): Controller;
  ```
- **`start()`:**
  1. Load the cache, custom order, history and backups.
  2. Run `queue.resume()`, which fills `paused`.
  3. Refresh:
     - no cache → `fullRefresh`
     - cache → `quickCheck`, then `fullRefresh` if changed
  4. `reconcileOrder` → fills `newIds`. Prune the selection.
- **`refresh()`:** waits for `queue.idle()` first (Review Focus 2). `force` skips the quick check.
  - If a full refresh reports `removedElsewhere`, set the notice `"N videos were removed elsewhere"`.
- **`refreshIfStale()`:** refreshes only if `list.syncedAt` is older than `maxAgeMs`.
- **`remove()`:**
  - Drops ids that are already pending or unknown.
  - Adds the rest to `pendingRemoval` and clears them from the selection.
  - Enqueues. Label: `"Remove N videos"`.
- **When a remove op finishes:**
  - Confirmed/already entries leave `list` (and `totalCount`, then save the cache) and `pendingRemoval`.
  - History record with `customIndex` = the entry's index in the custom order before removal.
  - Failed entries leave `pendingRemoval` but stay in the list.
  - `notice` = `"Removed X of N — confirmed by YouTube"`. Partial: `"Removed X of N — F failed (Retry)"`.
- **`addFromText()`:**
  - `extractVideoIds`. Ids already in `list` → `alreadyPresent`.
  - `overCapacity` if `totalCount + new > 5000`; then nothing is queued.
  - Otherwise enqueue the add.
  - When the add finishes: one `loadPage` first page (new entries land at the top), merge its entries for those ids into `list`, record history, and set the notice `"Added X of N — confirmed by YouTube"`.
- **`undo()`:**
  - Undo of a remove → enqueue an add of the items **not currently in the list** (`undoOf` set). Once done, `restoreAt` their `customIndex`.
  - Undo of an add → enqueue a remove of the entries of those videos **currently in the list**.
  - Undo of a reorder → `orderBefore`.
  - Empty undo → `markUndone`, with notice `"Nothing to undo — already back"`.
- **`backupsBeforeRemove`:** `createBackups().save(list.entries, op.label)`.
- **Selection:** `prune` after every list change (Review Focus 1).

- [ ] **Step 1: Failing tests** (`FakeWatchLater` with 30 entries, `memoryKV`, sleep no-op):
  - **`start loads all and caches`:** a second controller on the same kv → `start()` makes exactly 1 `loadPage` call (quick check).
  - **`remove confirmed updates list, history, backup, notice`:** notice `'Removed 3 of 3 — confirmed by YouTube'`.
  - **`refresh prunes selection`:** select 2, delete one in the fake, `refresh(true)` → selection has 1.
  - **`refresh waits for running queue`:** a remove in flight → no `loadPage` interleaves between its write and its count check (assert on the fake's call log order).
  - **`undo remove restores custom order slot`:** move `v5` to top, remove `v5`, undo → `v5` back in the fake **and** at index 0 of `customOrder`.
  - **`undo remove skips videos re-added elsewhere`:** after the remove, the fake re-adds the video elsewhere, then refresh → undo makes no add call and shows notice `'Nothing to undo — already back'`.
  - **`undo add does not remove what is already gone`.**
  - **`addFromText`:** mixed text → `{ queued: [new], alreadyPresent: [v1], notYouTube: [url] }`. After idle, the new video is in `list` at position 0.
  - **`addFromText over capacity queues nothing`:** fake with 4,999 entries + 2 new links → `overCapacity: true`, 0 add calls.
  - **`selectAllMatching selects every filtered entry`:** query channel 'A' → `selection.ids.size` equals `visible().length`.
  - **`refreshIfStale` only refreshes old caches:**
    - `now` 1 minute after sync → 0 `loadPage` calls.
    - 6 minutes after → 1 call.
  - **`removed elsewhere notice`:** the fake deletes 2 entries, then `refresh(true)` → notice `'2 videos were removed elsewhere'`.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat: app controller`.

---

### Task 11: UI shell, list and top bar

**Files:**
- Create `src/ui/useController.ts`, `src/ui/App.tsx`, `src/ui/TopBar.tsx`, `src/ui/VideoList.tsx`, `src/ui/Row.tsx`, `src/ui/styles.ts`.
- Modify `wxt.config.ts` (`modules: ['@wxt-dev/module-react']`), `package.json` deps.
- Test `tests/ui/list.test.tsx`.

**Setup:** `npm i react react-dom @tanstack/react-virtual`.
`npm i -D @wxt-dev/module-react @types/react @types/react-dom happy-dom @testing-library/react`.
UI test files start with `// @vitest-environment happy-dom`. Include `tests/**/*.test.tsx` in vitest.

**Interfaces:**
- `useController(c: Controller): AppState`, via `useSyncExternalStore`.
- `<App controller={c} initialRect?={{width,height}} />`.
- `VideoList` uses `useVirtualizer`:
  - row height 72
  - `overscan` 10
  - `initialRect` passed through so tests render rows without layout
- **Row:**
  - checkbox
  - position (`#` + position+1)
  - 120×68 lazy thumbnail (`loading="lazy"`)
  - title as a link to `https://www.youtube.com/watch?v=ID` (`target=_blank`)
  - channel, duration `h:mm:ss` / `m:ss`
  - `publishedText`
  - a red progress bar when `progressPct`
  - an "unavailable" chip when `!available`
  - a "new" chip for `newIds`
  - greyed "removing…" when in `pendingRemoval`
- **TopBar:**
  - count text `"4,625 videos · 375 free"`
  - sync status: `"Loading 1,200 / 4,625…"` | `"Synced N min ago"` | the error message
  - `"Synced just now"` under 60 s
  - **Refresh** button
  - When `!list.countMatches`: a warning `"Loaded X of Y — some entries couldn't be loaded"`
- Styles: one CSS string in `styles.ts`, injected as a `<style>` in the shadow root by `App`.

- [ ] **Step 1: Failing tests:**
  - **Rows render from a controller** with 3 cached entries: titles visible; text `'3 videos · 4,997 free'`.
  - **Unavailable and new chips render.**
  - **Pending rows show "removing…".**
  - **The count-mismatch warning renders** when `countMatches` is false.
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS. `npm run build` succeeds.
- [ ] **Step 5:** Commit `feat(ui): list and top bar`.

---

### Task 12: Search/filter/sort controls, selection interactions, bulk remove

**Files:**
- Create `src/ui/Filters.tsx`, `src/ui/SelectionBar.tsx`, `src/ui/ConfirmDialog.tsx`, `src/ui/keyboard.ts`.
- Modify `App.tsx`, `VideoList.tsx`, `Row.tsx`.
- Test `tests/ui/selection.test.tsx`.

**Behavior:**
- **Filters** (all controlled through `controller.setQuery`):
  - search input (`/` focuses it)
  - channel popover with its own search box and counts
  - duration select (presets + custom min/max minutes)
  - "Oldest N" number input
  - "Unavailable only" toggle
  - sort select + direction toggle
  - "Clear filters"
- **Shown when filtered:** `"312 matching"` and a **Select all 312 matching** button.
- **Row selection:**
  - Click the checkbox → `toggle`. Shift-click → `selectRange`.
  - Pointer-down on a row's empty space (not on the checkbox, link or drag handle), then move across rows → `dragSelect`.
  - The list auto-scrolls when the pointer is within 40 px of an edge.
- **Keyboard** (on the app root, not when an input is focused):

  | Key | Action |
  |---|---|
  | `j` / `k` | move focus |
  | `x` | toggle |
  | `Shift+j` / `Shift+k` | extend |
  | `Ctrl+A` | select all matching |
  | `Esc` | clear the selection / close the dialog |
  | `Delete` | remove selected |
  | `Ctrl+Z` | undo |
- **SelectionBar** (when the selection isn't empty): `"N selected"` · **Remove** · **Move to top** · **Move to bottom** · **Clear**.
- **Remove:**
  - More than 1 video → `ConfirmDialog`: `"Remove N videos from Watch Later?"` with the line `"A backup of your list is saved first."` and **Remove** / **Cancel**.
  - Exactly 1 → no dialog.

- [ ] **Step 1: Failing tests:**
  - **Shift-click selects a range.**
  - **`Ctrl+A` with a filter selects all matching**, including rows not rendered.
  - **Delete with 3 selected opens the confirm dialog**, and the text names 3. Confirm → `controller.remove` called with the 3 ids.
  - **Delete with 1 selected skips the dialog.**
  - **Typing in search filters the rows.**
  - **Keys typed in the search box don't trigger shortcuts.**
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(ui): filters, selection and bulk remove`.

---

### Task 13: Activity panel, notices, paused operations

**Files:** Create `src/ui/ActivityPanel.tsx`. Modify `App.tsx`, `TopBar.tsx`. Test `tests/ui/activity.test.tsx`.

**Behavior:**
- **Activity button** in the top bar, with a badge showing the count of unfinished ops.
- **The panel lists:**
  - **Operations:**
    - label
    - progress `"120 / 312"` (confirmed + already)
    - status
    - error message
    - **Retry** / **Discard** on `partial` / `failed`
    - **Continue** on `paused`
  - **History:** each record's label and time, with **Undo** (disabled when `undone`).
  - **Backups:** time, reason and count, with **Export**, which downloads `wlm-backup-YYYYMMDD-HHmmss.json` via a Blob link.
  - **Run connection test:** opens Plan 1's self-test panel in a modal.
- **Notice banner** (`state.notice`) at the top with a dismiss button.
- **Error banner** for `NotLoggedIn`: `"You're logged out of YouTube in Brave."`
- **Paused ops** found on start show a banner: `"An unfinished removal was found: N of M done. Continue?"` with **Continue** / **Discard**.

- [ ] **Step 1: Failing tests:**
  - **A failed op shows Retry**, and clicking it calls `controller.retry`.
  - **History Undo calls `controller.undo(opId)`.**
  - **The notice text renders and dismisses.**
  - **The paused banner renders, and Continue calls `continueOp`.**
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(ui): activity panel`.

---

### Task 14: Triage mode

**Files:** Create `src/ui/TriageView.tsx`. Modify `App.tsx`. Test `tests/ui/triage.test.tsx`.

**Behavior:**
- A **Triage** button starts triage over `controller.visible()`, as it is at that moment.
- **The card shows:**
  - a large thumbnail (`hqdefault` URL derived from the videoId when `thumbnailUrl` is null)
  - title, channel, duration, published, progress
  - `"37 / 312"`
- **Keys:**

  | Key | Action |
  |---|---|
  | `d` / `Backspace` | remove |
  | `k` / `Space` | keep |
  | `←` | back |
  | `o` | open in a new tab |
  | `Esc` | exit |
- **Remove decisions:**
  - Collected and sent with `controller.remove(ids, 'Triage: remove N videos')` every 10 removals, and on exit.
  - Going back to an unsent decision changes it. Going back to a sent removal calls `controller.undo(opId)` for that op only if every item in it is that one video; otherwise it shows `"Already sent — use Undo in Activity"`.
- **End screen:** `"Kept K · Removed R"` with a **Done** button.

- [ ] **Step 1: Failing tests:**
  - **10 `d` presses → `remove` called once with 10 ids.**
  - **3 `d` then `Esc` → `remove` called with 3.**
  - **`d`, `←`, `k` → no remove call on exit.**
  - **Counter text updates.**
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(ui): triage mode`.

---

### Task 15: Drag/paste to add, custom order drag

**Files:** Create `src/ui/DropOverlay.tsx`. Modify `App.tsx`, `Row.tsx`, `VideoList.tsx`. Test `tests/ui/dnd.test.tsx`.

**Behavior:**
- **Dragging links in:** a `dragenter` whose `dataTransfer.types` includes `text/uri-list` or `text/plain` (and isn't an internal row drag) shows an overlay `"Drop to add to Watch Later"`.
  - On drop: join `getData('text/uri-list')` and `getData('text/plain')` and pass them to `controller.addFromText`.
- **Pasting:** `paste` on the app root (not in inputs) does the same with the clipboard text.
- **Result toast:**
  - `"Added to queue: N · Already in Watch Later: A · Not YouTube links: X"`
  - or `"Watch Later would exceed 5,000 videos — nothing added."`
- **Custom order drag:**
  - A drag handle shows only when `sort === 'custom'` and `!isFiltered(query)`. The handle is the only `draggable` element.
  - The row drag carries `application/x-wlm-entry` data.
  - On hover, a drop indicator line shows above the row.
  - On drop → `controller.move(draggedIds, { before: targetVideoId })`. `draggedIds` is the selection if the dragged row is selected, otherwise the single row.

- [ ] **Step 1: Failing tests** (fire `dragenter` / `drop` with a fake `dataTransfer`):
  - **Dropping text with two YouTube links calls `addFromText`** with text containing both.
  - **The overlay appears on `dragenter`** and hides on `drop`.
  - **Paste triggers `addFromText`.**
  - **The drag handle is absent when filtered** and present in an unfiltered custom sort.
  - **Dropping a row onto another calls `move` with `{before}`.**
- [ ] **Step 2:** Run → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Run → PASS.
- [ ] **Step 5:** Commit `feat(ui): drag/paste to add and custom order`.

---

### Task 16: Wire into the extension, README, manual check

**Files:** Modify `entrypoints/manager.content.ts`, `README.md`.

- **Content script:**
  1. Connect the bridge.
  2. Create the controller with `createWatchLaterApi(transport)`, `chromeKV()`, `Date.now`, a real `sleep`, and `crypto.randomUUID`.
  3. Mount React with `createRoot(container).render(<App controller={c} />)`.
  4. Call `controller.start()`.
  - A `ConnectorUnavailable` error still shows the reload message.
  - `beforeunload` warns while any op is running.
  - `visibilitychange` to visible → `controller.refreshIfStale()`.
- **README:**
  - Replace "Status" with what the manager does.
  - Usage: filters, selection, shortcuts, triage, drag/paste, Activity panel.
  - Keep the limitations.

- [ ] **Step 1: Verify:** `npm test` all pass, `npm run typecheck` clean, `npm run build` ok, built bundles contain no `innerHTML` (`grep -c innerHTML` → 0 in `content-scripts/manager.js`, excluding React's internal string constants — if non-zero, inspect).
- [ ] **Step 2: Manual check in Brave** (user):
  1. Open → list loads with progress, about 50 s the first time.
  2. Reopen → instant from cache, then "Synced just now".
  3. Search and filter → Select all matching → remove 2 test videos you added yourself → notice confirms.
  4. Undo → they come back.
  5. Triage a few → remove 1 → Activity shows it.
  6. Drag a YouTube link from another tab → added at the top.
  7. Custom sort → drag a row.
- [ ] **Step 3:** Commit `feat: manager UI in the extension`.
