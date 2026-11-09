# Watch Later Manager — Plan 3b-2: Lists as Private YouTube Playlists Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The user's personal lists, stored as private YouTube playlists made by the manager: discovered by their marker, shown in the sidebar, opened in their own order, changed only through the confirmed queue, with undo, and usable in triage.

**Architecture:**
- `src/youtube/playlists.ts` turns the confirmed requests (spec §3.1a) into a strict `PlaylistsApi`. Its `playlist(id)` gives the same `WatchLaterApi` shape, so the loader, sync and queue work for any playlist.
- The queue names a playlist per operation and gains the single-step kinds `create-list`, `rename-list`, `delete-list` and `reorder-list`, plus `dependsOn` for moves.
- `src/lists/` adds discovery by marker and per-list caches.
- The controller adds lists, sources and list actions with undo.
- The Mantine UI adds the sidebar lists, the list view, the Add to list menu and the triage keys.

**Tech Stack:** As Plan 3a.

**Spec:** `docs/superpowers/specs/2026-11-09-wlm-lists-as-playlists-design.md` (all of it; §3.1a is the confirmed request table) plus the screens of `2026-11-09-wlm-redesign-design.md` §5 with that spec's §6 changes.

## Global Constraints

- Plan 3a's Global Constraints hold. Commit only when the typecheck passes, with commands chained by `&&`.
- **Only playlists made here are touched.** A playlist is a list only if its description contains `Made with Watch Later Manager` (`LIST_MARKER`). The manager never writes to any other playlist, and never to `WL` except through the existing Watch Later paths.
- **The marker description is exactly** `Made with Watch Later Manager — keep this line to keep the list in the manager.` (`MARKER_TEXT`).
- **Lists are created with their first videos**, as YouTube's own dialog does. Sidebar "+ New list" makes a *local draft* that is created on YouTube when the first videos are added.
- **No duplicates:** never add a video to a list that already contains it (YouTube would add a second copy).
- **YouTube shows changes after a moment.** Confirmations retry reads with pauses of `[1000, 2000, 4000, 8000, 15000]` ms (about 30 s). A new playlist reads as "not found" at first.
- **Pacing:** one write per second across all playlists (the existing queue pacing).
- **Backups:** before videos are removed from a list or a list is deleted, the whole list is saved with the existing `Backups`, reason "Before: Remove 3 videos from Podcasts" / "Before: Delete list Podcasts".
- **Storage keys:** `wlm.lists` (known lists), `wlm.playlistsSeen` (`Record<id, 'list' | 'other'>`), `wlm.listDrafts` (local drafts), and `wlm.list.<playlistId>` (each list's `CachedList`).
- **Limit:** a list holds at most 5,000 videos. An add that would pass it is refused with "Podcasts would pass YouTube's 5,000-video limit".
- **Operation labels** (Activity → Changes): "Add 3 videos to Podcasts", "Remove 3 videos from Podcasts", "Create list Podcasts", "Rename list Podcasts to Talks", "Delete list Podcasts", "Reorder Podcasts", "Move 3 videos to Podcasts". A single video says "1 video".
- **History kinds** added to `HistoryRecord.kind`: `'list-add' | 'list-remove' | 'list-create' | 'list-rename' | 'list-delete' | 'list-reorder' | 'move'`, with an optional `list?: { playlistId: string; title: string; previousTitle?: string; added?: Array<{ playlistId: string; entryIds: string[] }> }`.
- Watch Later's own behavior (sync, queue, undo, triage) does not change. All 356 existing tests keep passing.

## Review Focus

1. **A playlist made here gets its marker removed on YouTube** (or deleted on YouTube): the next refresh drops it from the sidebar. If it's open, the view returns to Watch Later, and queued operations on it fail with "This list no longer exists on YouTube". Tests in Task 4 and Task 6.
2. **Moving out of Watch Later when the add to the list fails or is discarded:** nothing is removed from Watch Later, because the dependent removal fails with "Not run: adding to Podcasts didn't finish". Test in Task 3.
3. **Adding videos to a list whose contents were never loaded:** the list is loaded first, so the duplicate check sees its real contents. Test in Task 7.
4. **Two computers change the same list:** the queue's count check and reload settle it, as for Watch Later, and the list's cache is replaced by the reload. Test in Task 3.
5. **A list with unavailable (private or deleted) videos:** it loads with the "show unavailable" view like Watch Later, and those rows show as Unavailable. Test in Task 4.

---

## File structure

```
src/youtube/playlists.ts      PlaylistsApi: playlist(id) ops, listMine, create, delete; strict parsers; isNotFound
src/youtube/errors.ts         (unchanged names; not-found = Rejected with details.notFound)
src/dev/fakeYouTube.ts        several FakeWatchLater playlists + create/delete/rename/describe/move/listMine/readMeta, propagation delay
src/queue/queue.ts            Operation.playlistId/dependsOn/title/moves/createdPlaylistId; apiFor; single-step kinds
src/app/types.ts              Operation fields, KnownList, ListDraft, Source, HistoryRecord list kinds + payloads
src/sync/sync.ts              createSync takes `cacheKey` (default KEYS.cache)
src/lists/discovery.ts        discoverLists()
src/app/controller.ts         lists, drafts, per-list data, source, list actions, undo kinds
src/manager/*                 ListsSection, ListHeader, ListModals, AddToListMenu; list-aware views, bulk bar, triage
```

---

### Task 1: Strict playlist requests

**Files:** Create `src/youtube/playlists.ts`. Test: `tests/youtube/playlists.test.ts`, using the git-ignored `tests/fixtures/pl-*.json` (skip a fixture test when its file is missing, as the existing parse tests do) plus synthetic variants.

**Interfaces:**
- Produces:

```ts
export const LIST_MARKER = 'Made with Watch Later Manager';
export const MARKER_TEXT = 'Made with Watch Later Manager — keep this line to keep the list in the manager.';
export const LISTING_PROBE_VIDEO = 'jNQXAC9IVRw';
export interface PlaylistSummary { id: string; title: string; privacy: 'PRIVATE' | 'PUBLIC' | 'UNLISTED' | null }
export interface PlaylistOps extends WatchLaterApi {
  move(entryId: string, to: { before: string } | { after: string }): Promise<EditOutcome>;
  rename(title: string): Promise<EditOutcome>;
  describe(text: string): Promise<EditOutcome>;
  readMeta(): Promise<{ title: string; description: string; count: number | null }>; // one browse of the first page
}
export interface PlaylistsApi {
  playlist(id: string): PlaylistOps;          // id 'WL' behaves exactly like createWatchLaterApi
  listMine(): Promise<PlaylistSummary[]>;     // save dialog with LISTING_PROBE_VIDEO; WL/LL excluded
  create(title: string, videoIds: string[]): Promise<string>; // the response's root playlistId, else formatChanged
  delete(id: string): Promise<void>;
}
export function createPlaylistsApi(t: Transport, hooks?: ApiHooks): PlaylistsApi;
export const isNotFound: (e: unknown) => boolean;  // WlmError with details.notFound
```
- Behavior:
  - `readMeta` reads `metadata.playlistMetadataRenderer.{title, description}` (a missing description means `''`) and the count the way `parseBrowsePage` does. With no metadata it throws `formatChanged`.
  - "Not found" is either the ERROR-alert page or HTTP 404. Both become `WlmError('Rejected', 'YouTube: …', { notFound: true })`.
  - `delete` accepts any 2xx response (spec §3.1a: there's no status).
  - `move` sends `ACTION_MOVE_VIDEO_BEFORE` with `movedSetVideoIdSuccessor`, or `ACTION_MOVE_VIDEO_AFTER` with `movedSetVideoIdPredecessor`.
  - `createWatchLaterApi` becomes `createPlaylistsApi(t).playlist('WL')`. Its behavior is unchanged, and its existing tests stay green.

- [ ] **Step 1: Write the failing tests**
  - `listMine reads the save dialog and leaves out WL and LL` (fixture `pl-save-dialog.json`, plus a synthetic copy)
  - `create sends the first videos and returns the new id` (`pl-create.json`)
  - `create without a root playlistId is a format change`
  - `readMeta gives the title and the marker description` (`pl-page-4.json`)
  - `a new playlist that is not there yet, and a deleted one, both read as not found` (`pl-not-yet.json`, `pl-read-deleted.json`)
  - `move, rename and describe send the confirmed actions` (body equality)
  - `playlist(id).loadPage reads any playlist with the Watch Later parser` (`pl-page-4.json` → 4 entries, count 4)
  - `delete accepts YouTube's command-only answer` (`pl-delete.json`)
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(youtube): strict playlist requests`.

---

### Task 2: Fake YouTube with several playlists

**Files:** Create `src/dev/fakeYouTube.ts`. Test: `tests/dev/fakeYouTube.test.ts`.

**Interfaces:**
- Produces: `class FakeYouTube implements PlaylistsApi`, which:
  - holds a `FakeWatchLater` per playlist id (`WL` always exists), with `title`, `description` and `privacy` per playlist
  - offers `seedList(id, title, videoIds, { marker?: boolean })`
  - has a `newVisibleAfter` option: reads of a new playlist answer not-found for that many reads, and the playlist is missing from `listMine` until then
  - has `failOn` per method, like `FakeWatchLater`
  - `playlist(id).move` reorders the underlying `FakeWatchLater` list; this needs a small `moveEntry` added there
- `tests/helpers/fakeWatchLater.ts` stays as it is.

- [ ] **Step 1: Write the failing tests**
  - `create, describe, read and delete a playlist, with the not-found delay`
  - `listMine shows only visible playlists other than WL and LL`
  - `move before and after reorders entries`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(dev): fake YouTube with several playlists`.

---

### Task 3: The queue, per playlist, with list operations

**Files:** Modify `src/app/types.ts` and `src/queue/queue.ts`. Test: `tests/queue/playlists.test.ts`.

**Interfaces:**
- Produces, in `Operation`:
  - `playlistId?: string`. Absent means `'WL'`, so stored operations from before keep working.
  - `kind`, which adds `'create-list' | 'rename-list' | 'delete-list' | 'reorder-list'`
  - `title?: string` (create, rename)
  - `moves?: Array<{ entryId: string; before?: string; after?: string }>` (reorder)
  - `dependsOn?: string[]`
  - `createdPlaylistId?: string`
- Produces, in `QueueDeps`:
  - `playlists?: PlaylistsApi`. When it's present, `apiFor(id) = playlists.playlist(id)`; `WL` still uses `d.api`.
  - `reconcileList: (playlistId: string) => Promise<Entry[]>`, so the controller can reload any playlist
- Produces: `enqueueList(op: Pick<Operation, 'kind' | 'label' | 'playlistId' | 'title' | 'moves' | 'dependsOn'> & { items?: OpItem[] }): Operation`
- **Running:**
  - `add`/`remove` with a `playlistId` use that playlist's api for the count check, the send and the reconcile.
  - `create-list`: `create(title, items' videoIds)`, then `describe(MARKER_TEXT)` on the new id. Confirmation is `readMeta` with retries until the title matches and the marker is there, plus a read of the entries. It sets `createdPlaylistId`, the items' `entryId`s and `confirmed`.
  - `rename-list`: confirmed by `readMeta` showing the new title.
  - `delete-list`: confirmed by a read that's not-found. A rate limit, logout or 5xx is inconclusive and leaves the operation failed.
  - `reorder-list`: one `move` per entry, in order, confirmed by the read order.
  - A not-found during any list operation fails it with "This list no longer exists on YouTube".
  - `dependsOn`: when an operation is about to run, all its dependencies must be `done`. Otherwise it fails with "Not run: <dependency label> didn't finish" and sends nothing.

- [ ] **Step 1: Write the failing tests**
  - `add and remove on a list use that playlist and its count`
  - `create-list waits for the new playlist to appear, then confirms it with its marker and videos` (`newVisibleAfter: 2`)
  - `rename-list and delete-list are confirmed by reading back`
  - `a rate-limited read after delete leaves delete-list failed, not done`
  - `reorder-list applies the moves in order`
  - `a removal that depends on a failed add sends nothing` (Review Focus 2)
  - `operations stored without playlistId still run on Watch Later`
  - `a list changed elsewhere between batches is settled by the reload` (Review Focus 4)
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(queue): operations per playlist; create, rename, delete and reorder lists`.

---

### Task 4: Discovering lists and keeping them current

**Files:**
- Create: `src/lists/discovery.ts`
- Modify: `src/sync/sync.ts` (`createSync` takes `cacheKey?: string`) and `src/store/kv.ts` (`KEYS.lists`, `KEYS.playlistsSeen`, `KEYS.listDrafts`, and `listKey(id) = 'wlm.list.' + id`)
- Test: `tests/lists/discovery.test.ts`, `tests/sync/listSync.test.ts`

**Interfaces:**
- Produces:
  - `KnownList = { id: string; title: string; privacy: string | null; count: number | null }` (the count from `readMeta`, so the sidebar shows counts before a list is opened)
  - `discoverLists(api: PlaylistsApi, seen: Record<string, 'list' | 'other'>): Promise<{ lists: KnownList[]; seen: Record<string, 'list' | 'other'>; dropped: string[] }>`:
    1. `listMine()`
    2. For every id not marked `'other'`, `readMeta`. The marker in the description makes it `'list'`, otherwise `'other'`. Known lists are re-read on every discovery, so a removed marker is noticed.
    3. A known list missing from `listMine` or reading not-found goes to `dropped`.
  - Each list's data: `createSync({ api: playlists.playlist(id), kv, now, sleep, cacheKey: listKey(id) })`. Full loads use the "show unavailable" view; that already happens inside `loadAll`.

- [ ] **Step 1: Write the failing tests**
  - `only playlists with the marker are lists; others are read once and remembered`
  - `a list whose marker was removed, or that was deleted on YouTube, is dropped` (Review Focus 1)
  - `a list's videos load and are cached under its own key, including unavailable ones` (Review Focus 5)
  - `the quick check on a list notices a change made elsewhere`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(lists): discovery by marker; per-list sync`.

---

### Task 5: Controller: lists, drafts, sources and rows

**Files:** Modify `src/app/controller.ts` and `src/app/types.ts`. Test: `tests/app/playlistLists.test.ts`.

**Interfaces:**
- `ControllerDeps` gains `playlists?: PlaylistsApi`. Without it, lists are off: the tests and preview without it behave as today.
- `AppState` gains:
  - `lists: Array<KnownList & { pending: 'creating' | 'renaming' | 'deleting' | null }>`, sidebar order = creation order (`wlm.lists`)
  - `drafts: ListDraft[]`, where `ListDraft = { id: string; name: string }` (local, `wlm.listDrafts`)
  - `listData: Record<string, CachedList>`
  - `source: Source`, where `Source = { kind: 'wl' } | { kind: 'list'; id: string } | { kind: 'draft'; id: string }`
- **Behavior:**
  - `start()`/`refresh()` also run discovery and save the lists. Dropped lists are removed; if the open one is dropped, the view goes to Watch Later.
  - `openSource(source)`:
    - clears the selection
    - opening a list loads it the first time, from the cache with a quick check after that
    - Watch Later's sort is remembered, and lists open in `sort: 'custom'` ("List order")
  - `visible(): Row[]` in a list view gives that list's entries, with `wlEntryId` taken from Watch Later by `videoId`. A draft view is empty.
  - Names follow spec §2's rules: 1–60 characters, unique among lists and drafts compared with `toLocaleLowerCase('tr')`, and the error texts from Plan 3b's Global Constraints.
  - `createDraft(name): { id } | { error }`, `renameDraft`, `deleteDraft`.

- [ ] **Step 1: Write the failing tests**
  - `lists made here appear in the sidebar order they were created; other playlists don't`
  - `opening a list shows its videos in YouTube's playlist order, marks which are in Watch Later, and restores Watch Later's sort on return`
  - `a list dropped on refresh closes if it was open` (Review Focus 1)
  - `drafts are local, named by the same rules, and empty`
  - `without playlists, nothing about lists runs` (no `listMine` calls)
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(app): lists, drafts, sources and list rows`.

---

### Task 6: Controller: create, rename, delete, add and remove, with undo

**Files:** Modify `src/app/controller.ts`. Test: `tests/app/listActions.test.ts`.

**Interfaces:**
- **Produces:**
  - `addToLists(videoIds: string[], targets: Array<{ listId: string } | { draftId: string } | { newName: string }>, opts?: { removeFromWatchLater?: boolean; group?: string }): { queued: number } | { error: string }`. For each target:
    - **list:** load it if never loaded (Review Focus 3), drop videos already in it, then `enqueueAdd` on that playlist
    - **draft or new name:** `enqueueList({ kind: 'create-list', title, items })`; a draft is removed once its create is confirmed
    - when every target already has every video, it returns `{ queued: 0 }` with the notice "Already in that list"
  - `removeFromList(listId, entryIds, opts?)`: a backup, then `enqueueRemove` on that playlist
  - `renameList(id, name)`: a `rename-list` operation; the sidebar shows the new name as pending
  - `deleteList(id)`: a backup, then a `delete-list` operation
  - `deleteImpact(id): { total: number; notInWatchLater: number }` for the dialog
- **History kinds and undo**, all through the queue:
  - `list-add`: removes those entries; the record keeps `playlistId`, `entryId`s and `videoId`s
  - `list-remove`: re-adds them, then a `reorder-list` puts each back before the entry that followed it, if that one is still there
  - `list-create`: deletes the list, after the UI's confirmation
  - `list-rename`: renames back
  - `list-delete`: a `create-list` from the backup (title and videos in order)
- **Triage:** with a `group`, a session's list adds or removes on the same list share one history record. `history.put(r: HistoryRecord)` (added here) replaces the record with the same `opId`, or adds it at the top; the group id is that record's `opId`.

- [ ] **Step 1: Write the failing tests**
  - `adding to a list skips videos already in it and loads it first if needed` (Review Focus 3)
  - `an add that would pass 5,000 in a list is refused with the limit message`
  - `New list in the menu creates the playlist with the videos and the marker`
  - `a draft becomes a list when videos are first added`
  - `removing from a list saves a backup first, and undo puts the videos back in place`
  - `rename and its undo; delete and its undo (recreated from the backup)`
  - `a list deleted elsewhere makes its queued change fail with the clear message` (Review Focus 1)
  - `a triage session's adds to one list are one undo step`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(app): list changes through the queue, with undo`.

---

### Task 7: Controller: move out of Watch Later, Add back, paste into a list, reorder

**Files:** Modify `src/app/controller.ts`. Test: `tests/app/listFlows2.test.ts`.

**Interfaces:**
- **Produces:**
  - `addToLists(…, { removeFromWatchLater: true })`, the move: the list adds are enqueued as in Task 6. The Watch Later removal of the videos in Watch Later is enqueued with `dependsOn` = those adds' ids and the label "Move 3 videos to Podcasts". When the removal finishes, one `move` history record is written: `items` = the confirmed removals, plus `lists.added` per list. Undo: re-add to Watch Later, then remove those entries from the lists.
  - `addBack(videoIds)`: Watch Later adds, through the existing `addVideoIds` path with the 5,000 check.
  - `addFromText` with a list open: the Watch Later add carries `thenAddToList`. When it finishes, an add to the list is enqueued for every video that is confirmed or already there and not yet in the list. Videos already in Watch Later go straight to the list add.
  - `moveInList(listId, entryIds, to: 'top' | 'bottom' | { before: string })`: one `reorder-list` operation (moves relative to neighbors), recorded as `list-reorder` with the previous order. Undo is a reorder back.

- [ ] **Step 1: Write the failing tests**
  - `moving adds to the list first, then removes from Watch Later, and one undo reverses both`
  - `a move whose list add fails removes nothing from Watch Later` (Review Focus 2)
  - `Add back re-adds to Watch Later and refuses over 5,000`
  - `pasting with a list open adds to Watch Later and then to the list`
  - `reordering a list sends the moves, and undo restores the order`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(app): move to lists, add back, paste into a list, reorder`.

---

### Task 8: Sidebar lists, list header, rename and delete dialogs

**Files:** Create `src/manager/ListsSection.tsx`, `ListHeader.tsx` and `ListModals.tsx`. Modify `Sidebar.tsx` and `App.tsx`. Test: `tests/manager/listsUi.test.tsx`.

**Interfaces:**
- **`ListsSection`:**
  - a "My lists" heading with a ⋯ menu (aria-label "Lists menu") holding **Refresh lists**
  - one item per list: color square (from a fixed 8-color palette by sidebar index), name, count, and "Creating…" / "Renaming…" / "Deleting…" while pending
  - drafts in italics with "Empty"
  - **+ New list**: inline `TextInput` (aria-label "New list name"), Enter creates a draft, Esc cancels, the error shows under the field
  - list items accept dropped `ROW_DRAG_TYPE` payloads → `addToLists(ids, [{ listId }])`
- **`ListHeader`:**
  - color, name, and "18 videos · 5 not in Watch Later"
  - a ⋯ menu (aria-label "List menu") with **Rename…** and **Delete list…**
  - a draft shows "Empty — add videos to create it on YouTube"
- **`ListModals`:**
  - `RenameListModal`
  - `DeleteListModal`: title "Delete “Podcasts”?"; body "This deletes the playlist on YouTube. Its 18 videos stay in Watch Later." plus, when `notInWatchLater > 0`, "3 of them aren't in Watch Later." and "A backup is saved first, and you can undo this in Activity."; buttons Cancel (autofocus) and "Delete list" (red)
- **Without `playlists`** (previews without lists), the section is hidden.

- [ ] **Step 1: Write the failing tests**
  - `lists made here show in the sidebar with their counts`
  - `New list makes a draft; a taken name shows the error`
  - `opening a list shows its header and videos`
  - `rename shows Renaming… until YouTube confirms`
  - `Delete asks first, says the playlist is deleted on YouTube, and Undo in Activity brings it back`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(manager): lists in the sidebar, list header, rename and delete`.

---

### Task 9: List-aware cards, rows, toolbar and reordering

**Files:** Modify `VideoCard.tsx`, `VideoRow.tsx`, `VideoGrid.tsx`, `VideoList.tsx`, `Toolbar.tsx` and `App.tsx`. Test: `tests/manager/listViews.test.tsx`.

**Interfaces:**
- **Cards and rows:**
  - `marks: string[]` (the colors of the lists a video is in, computed from `listData`, with list names in the tooltip)
  - for list rows with `wlEntryId === null`: a "Not in Watch Later" chip and **Add back** (→ `controller.addBack`)
  - pending is "Adding…" when the video is in a queued `add` on the shown playlist, and "Removing…" for a queued `remove`
- **Toolbar:** in a list view, `custom` reads "List order" and the Oldest pill is hidden.
- **Reordering:** dragging rows in a list view (List order, no filters) calls `controller.moveInList`.

- [ ] **Step 1: Write the failing tests**
  - `cards show the colors of their lists`
  - `a list video not in Watch Later shows the chip, and Add back adds it`
  - `videos being added to the open list show Adding…`
  - `the toolbar says List order in a list`
  - `dragging a row in a list reorders it on YouTube`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(manager): list marks, Add back, pending states, list reordering`.

---

### Task 10: Add to list menu, bulk bar per view, L key, drag to lists

**Files:** Create `src/manager/AddToListMenu.tsx`. Modify `BulkBar.tsx`, `App.tsx`, `useShortcuts.ts`, `VideoCard.tsx` (draggable) and `VideoGrid.tsx`. Test: `tests/manager/addToListUi.test.tsx`.

**Interfaces:**
- **`AddToListMenu`** (Mantine `Popover`, width 300) contains:
  - the heading "Add N videos to"
  - one `Checkbox` per list and draft
  - **New list…**: an inline name field that ticks a "new" target
  - in the Watch Later view, when any selected video is in it: a switch "Also remove from Watch Later" with "Frees N of your 5,000 places"
  - a confirm button: "Add to Podcasts" / "Add to 2 lists" / "Move to Podcasts" / "Move to 2 lists"
- **The bulk bar** in a list view has:
  - "N selected"
  - **Remove from list**, which asks when N > 1
  - **Remove from Watch Later N**, hidden at 0, asking when N > 1
  - Add to list ▾
  - Move to top/bottom, inside the list (`moveInList`)
  - ×
- **`L`** opens the menu for the selection.
- **Grid cards** are draggable: the payload is the selected videos (or this one) under `ROW_DRAG_TYPE`, and dropping on a sidebar list adds them.

- [ ] **Step 1: Write the failing tests**
  - `Add to list adds the selection to the ticked lists`
  - `New list in the menu creates the list with the selection`
  - `the move switch frees only what is in Watch Later`
  - `in a list view, Remove from list asks first for several and backs up the list`
  - `L opens the menu`
  - `dropping dragged cards on a sidebar list adds them`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(manager): Add to list menu, list bulk bar, L key, drag to lists`.

---

### Task 11: Triage with lists

**Files:** Modify `TriageView.tsx` and `App.tsx`. Test: `tests/manager/triageLists.test.tsx`.

**Interfaces:**
- `TriageView` gets `source`, `lists` and one `group` per session.
  - **Adding to lists:**
    - `1`–`9` add the current video to list 1–9 in sidebar order (only lists, not drafts), batched by 10 per list and sent on exit
    - a number with no list does nothing
    - `L` opens `AddToListMenu` for the current video, with no move switch
    - after an add, triage stays on the same video and shows "Added to Podcasts"
  - **Started from a list:** `D`/Backspace removes from that list (batched by 10, sent on exit, with one backup per session), and the button reads "Remove from list".
  - **Footer:** "Kept N · Removed M · Added to lists K".

- [ ] **Step 1: Write the failing tests**
  - `1 adds the current video to the first list and stays on it`
  - `a number with no list does nothing`
  - `D in a list's triage removes from the list, not from Watch Later`
  - `a session's list changes are one undo record per list and kind`
  - `L opens the add-to-list menu for the current video`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(manager): triage with lists`.

---

### Task 12: Wiring, preview, README, verify, hand over

**Files:**
- Modify `src/manager/boot.tsx` (pass `createPlaylistsApi(transport)` to the controller) and `src/dev/preview.tsx` (a `FakeYouTube` with 4 example lists, some of their videos not in Watch Later).
- Modify `src/manager/DropOverlay.tsx` ("Drop to add to Watch Later and to Podcasts" with a list open) and `README.md` (a "Your lists" section and the keys `L` and `1`–`9`).
- Test: `tests/manager/listDrop.test.tsx`

- [ ] **Step 1: Write the failing test** `with a list open the drop overlay names it`. Fail it, implement, pass. Then run `npm test`, `npm run typecheck`, `npm run build` and `npm run preview:build`.
- [ ] **Step 2: Take one preview screenshot** with a list open and the Add to list menu open over a local server in the scratchpad. Fix anything visibly broken once. Publish it as a **new** preview artifact, since the user deleted the old ones.
- [ ] **Step 3: Commit** with the message `feat: lists wired in; preview and README`.
- [ ] **Step 4: Hand over:**
  - the copy-and-reload steps
  - a checklist:
    - make a list from the Add to list menu with two throwaway videos, rename it, add more with `L` and drag, and reorder it
    - remove from it and undo; Add back
    - move a video out of Watch Later and undo
    - triage with `1` and `L`
    - delete the list and undo
    - check the list in the YouTube app on the phone, and on another computer
