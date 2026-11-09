> **Superseded (2026-11-09), not built.** The user chose lists as private YouTube playlists: see `docs/superpowers/specs/2026-11-09-wlm-lists-as-playlists-design.md` and Plans 3b-1 / 3b-2.

# Watch Later Manager — Plan 3b: Personal Lists (milestone 3) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Personal lists that live only in the extension: create and manage them in the sidebar, add videos (also by moving them out of Watch Later), view each list in its own order, triage with lists, and export/import them.

**Architecture:**
- Pure list logic lives in `src/lists/`: list operations, saved video details, and the export/import file format.
- The controller holds the lists, the saved details and the open source (Watch Later or a list), persists them, and turns list actions into history records with undo.
- Moving out of Watch Later and pasting with a list open ride on queue operations, which carry their list intent (`moveTo`, `thenAddToList`) so it survives a reload.
- The Mantine UI from Plan 3a gets the lists section, the list view, the Add to list menu and the triage keys.

**Tech Stack:** As Plan 3a: WXT 0.21, React 19.3, Mantine 9.7.4, `@tabler/icons-react` 3.49.0, TanStack Virtual, Vitest + happy-dom + Testing Library.

**Spec:** `docs/superpowers/specs/2026-11-09-wlm-redesign-design.md`. This plan covers milestone 3: §6 (all of it), §7 (the list parts) and the list parts of §5.1–5.11. Milestone 4 (polish) and the 12 deferred minors from Plan 3a's review get their own plan, Plan 3c.

## Global Constraints

- Everything in Plan 3a's Global Constraints still holds: pinned versions, tokens, no raw hex in components, accessibility, test-first, all three checks passing at every commit, and attribution lines on every commit.
- **Commit only when the typecheck passes.** Chain the commands with `&&`. (Plan 3a let one failing commit through.)
- **Storage keys:** `wlm.lists` holds `ListsState`; `wlm.videoInfo` holds `VideoInfoMap`. Add both to `KEYS` in `src/store/kv.ts`.
- **List colors** (exact, in this order): `#a78bfa #38bdf8 #f472b6 #fbbf24 #34d399 #fb923c #94a3b8 #f87171`. A new list takes the first color no list uses, or cycles through them once all are taken.
- **List names:**
  - 1–60 characters after trimming
  - unique, compared with `toLocaleLowerCase('tr')`
  - error texts: "Give the list a name." / "Keep the name under 60 characters." / "You already have a list with that name."
- **Export file:** named `wlm-lists-YYYYMMDD-HHMMSS.json` (use `stamp()` from `src/manager/download.ts`). Content exactly as spec §6.7: `{ app: 'watch-later-manager', kind: 'lists', version: 1, exportedAt, lists: [{ name, color, videos: [{ videoId, title, channelName, durationSec, publishedText, thumbnailUrl }] }] }`.
- **No YouTube writes outside the queue.** Moving and Add back use the existing confirmed queue.
- **In a list view, rows are keyed `list:<videoId>`.** The selection uses those keys. Watch Later actions map rows back to their current Watch Later `entryId` (`Row.wlEntryId`) and skip videos not in Watch Later.

## Review Focus

1. **A video in a list has no saved details** (an imported id, or details pruned): its row must still render, using the video id as title, without crashing. Test in Task 2.
2. **The open list gets deleted:** the view returns to Watch Later, and the selection and filters don't point at the deleted list. Test in Task 5.
3. **"Also remove from Watch Later" with a selection that's partly not in Watch Later:** only the videos in Watch Later are removed, and the menu's "Frees N" counts only those. Tests in Task 7 and Task 10.
4. **An import file that is broken, from another app, or another version:** a clear error, and nothing changes. Test in Task 3.
5. **Pressing 7 in triage with only 3 lists:** nothing happens, with no error and no decision. Test in Task 11.

---

## File structure

```
src/app/types.ts            + PersonalList, ListsState, VideoInfo, VideoInfoMap, ListAdd, ListChange, Row, Source;
                              HistoryRecord.kind + list kinds, HistoryRecord.lists?; Operation.moveTo?, .thenAddToList?
src/lists/lists.ts          pure list operations (create, rename, color, delete/restore, add/remove/restore, move, marks)
src/lists/videoInfo.ts      saved details: from entries, refresh, prune, rows for videos not in Watch Later
src/lists/file.ts           export JSON, parse + validate, plan and apply an import
src/history/history.ts      + put(record): insert or replace by opId (triage session records)
src/queue/queue.ts          enqueueAdd/enqueueRemove take an `extra` carried on the operation
src/store/kv.ts             + KEYS.lists, KEYS.videoInfo
src/app/controller.ts       lists state, source, rows, list actions, move flow, paste-into-list, import/export, undo kinds
src/manager/ListsSection.tsx   sidebar "My lists": items, counts, drop targets, New list, ⋯ Export/Import
src/manager/ListHeader.tsx     list view header: name, counts, ⋯ Rename / Change color / Export / Delete
src/manager/ListModals.tsx     rename, delete confirm, import confirm
src/manager/AddToListMenu.tsx  popover: lists with checkboxes, New list…, "Also remove from Watch Later"
src/manager/{App,Sidebar,Toolbar,BulkBar,VideoCard,VideoRow,VideoGrid,VideoList,TriageView,DropOverlay,useShortcuts}.tsx  list-aware
src/dev/seed.ts             + example lists for the preview
tests/lists/*.test.ts, tests/app/lists*.test.ts, tests/manager/lists*.test.tsx
```

---

### Task 1: Types and pure list operations

**Files:**
- Modify: `src/app/types.ts`, `src/store/kv.ts`
- Create: `src/lists/lists.ts`
- Test: `tests/lists/lists.test.ts`

**Interfaces:**
- Produces, in `src/app/types.ts`:

```ts
export interface PersonalList { id: string; name: string; color: string; createdAt: number; videoIds: string[] }
export interface ListsState { version: 1; lists: PersonalList[] }
export interface ListAdd { listId: string; videoIds: string[] }
export interface ListChange {
  added?: ListAdd[];                                                   // list-add, move, list-import
  removed?: { listId: string; items: Array<{ videoId: string; index: number }>; info?: VideoInfoMap }; // list-remove (+ pruned details)
  deleted?: { list: PersonalList; index: number; info: VideoInfoMap };  // list-delete
  created?: string[];                                                  // list-import: lists it created
  listId?: string;                                                     // reorder inside a list
}
// HistoryRecord.kind: 'remove' | 'add' | 'reorder' | 'list-add' | 'list-remove' | 'list-delete' | 'list-import' | 'move'
// HistoryRecord.lists?: ListChange
// Operation.moveTo?: ListAdd[]           (a removal that moves videos into lists)
// Operation.thenAddToList?: string        (an add that also puts its videos in a list)
export type Source = { kind: 'wl' } | { kind: 'list'; id: string };
export type Row = Entry & { wlEntryId?: string | null };   // in list views: entryId = `list:${videoId}`
```
  `VideoInfo` and `VideoInfoMap` are defined in Task 2, in the same file. Declare them here already so `ListChange` compiles.
- Produces, in `src/lists/lists.ts`:
  - `LIST_COLORS`, `EMPTY_LISTS`, `MAX_NAME = 60`
  - `validateName(s: ListsState, name: string, exceptId?: string): string | null`, which returns one of the three error texts, or null
  - `createList(s, { id, name, createdAt }): ListsState`, with the trimmed name and the next color
  - `renameList(s, id, name)`, `setListColor(s, id, color)`
  - `deleteList(s, id): { state; deleted: { list; index } }` and `restoreDeleted(s, deleted): ListsState`. If the name is taken by then, restore adds a suffix: " (2)", " (3)"…
  - `addToLists(s, videoIds, listIds): { state; added: ListAdd[] }`. It appends in the given order, skips videos already in a list, and `added` lists only what was newly added (empty entries dropped).
  - `removeAdded(s, added: ListAdd[]): ListsState` (undo of an add)
  - `removeFromList(s, listId, videoIds): { state; removed: { listId; items: { videoId; index }[] } }` and `restoreRemoved(s, removed): ListsState`, which uses `restoreAt` from `src/order/order.ts`
  - `moveInList(s, listId, videoIds, to)`, which uses `moveIds`
  - `inAnyList(s): Set<string>` and `listMarks(s): Map<string, string[]>` (videoId → colors in sidebar order)

- [ ] **Step 1: Write the failing tests**
  - `names are trimmed and must be 1–60 characters`: `validateName(EMPTY_LISTS, '  ')` gives "Give the list a name."; 61 characters gives "Keep the name under 60 characters."; `' Podcasts '` creates a list named `Podcasts`
  - `names are unique ignoring case, Turkish-aware`: with a list named `İzlenecek`, `validateName(s, 'izlenecek')` gives "You already have a list with that name."; `exceptId` of that list gives null
  - `new lists take the next unused color`: create 3 lists → colors `#a78bfa`, `#38bdf8`, `#f472b6`; delete the 2nd, create one more → `#38bdf8`
  - `adding skips videos already in a list and reports only new ones`: list A `[a,b]`; `addToLists(s,[b,c],[A,B])` gives A `[a,b,c]`, B `[b,c]`, and `added` equal to `[{A,[c]},{B,[b,c]}]`
  - `removeAdded undoes exactly what was added`: the result above → A `[a,b]`; B is empty but still exists
  - `removing and restoring keeps positions`: A `[a,b,c,d]`, remove `[b,d]` → `[a,c]`, items `[{b,1},{d,3}]`; restore → `[a,b,c,d]`
  - `deleting and restoring a list puts it back where it was`: lists `[A,B,C]`, delete B, then create a new list named `B` → restoring the deleted one gives `[A,"B (2)",C, new B]` with its video ids
  - `moving inside a list`: A `[a,b,c]`, `moveInList(s,A,[c],'top')` → `[c,a,b]`
  - `marks give each video's list colors in sidebar order`
- [ ] **Step 2: Run them to watch them fail.** `npx vitest run tests/lists/lists.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement the types, the `KEYS` additions and `lists.ts`.** Every operation returns new objects and never mutates its input.
- [ ] **Step 4: Run the tests to watch them pass, then run `npm test` and `npm run typecheck`.**
- [ ] **Step 5: Commit** with the message `feat(lists): types and list operations`.

---

### Task 2: Saved video details and rows for videos outside Watch Later

**Files:** Create `src/lists/videoInfo.ts`. Modify `src/app/types.ts`, which gets `VideoInfo` and `VideoInfoMap` exactly as spec §6.1. Test: `tests/lists/videoInfo.test.ts`.

**Interfaces:**
- Produces:
  - `infoFromEntry(e: Entry, now: number): VideoInfo`
  - `refreshInfo(map: VideoInfoMap, entries: Entry[], keep: Set<string>, now: number): VideoInfoMap`. It updates or adds details for the entries whose video is in `keep`, and returns the same object when nothing changed.
  - `pruneInfo(map, keep): VideoInfoMap`, which drops videos no longer in any list
  - `listRows(list: PersonalList, wlEntries: Entry[], info: VideoInfoMap): Row[]`. It follows the list's order:
    - for a video in Watch Later: `{ ...entry, entryId: 'list:'+videoId, wlEntryId: entry.entryId }`, keeping its Watch Later `position`
    - otherwise a row built from `info`: `wlEntryId: null`, `position: 1_000_000 + index` (sorts after Watch Later videos), `progressPct: null`, `isShort: durationSec !== null && durationSec <= 60`
    - with no details at all: the title is the video id, `available: true` and every other field null

- [ ] **Step 1: Write the failing tests**
  - `rows follow the list order and mark what is in Watch Later`
  - `a video with no saved details still gets a row` (Review Focus 1): `listRows({videoIds:['zzz']},[],{})[0]` matches `{ entryId: 'list:zzz', videoId: 'zzz', title: 'zzz', wlEntryId: null }`
  - `refresh updates details only for videos in lists, and returns the same map when nothing changed`
  - `prune drops details of videos in no list`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(lists): saved video details and list rows`.

---

### Task 3: Export and import file

**Files:** Create `src/lists/file.ts`. Test: `tests/lists/file.test.ts`.

**Interfaces:**
- Produces:
  - `exportLists(s: ListsState, info: VideoInfoMap, now: number, listId?: string): string`. Spec §6.7 format, pretty-printed. A video with no details exports `{ videoId, title: videoId, channelName: null, durationSec: null, publishedText: null, thumbnailUrl: null }`.
  - `parseListsFile(text: string): { ok: true; lists: ImportedList[] } | { ok: false; error: string }`, where `ImportedList = { name; color; videos: Array<{ videoId } & Partial<VideoInfo>> }`. Errors:
    - not JSON, or `app`/`kind` wrong: "This isn't a Watch Later Manager lists file."
    - another version: "This lists file is from a newer version of the manager."
    - a bad list or video shape: "This lists file is damaged: <path>"
    - video ids are checked as `^[\w-]{11}$`
  - `planImport(s, lists: ImportedList[]): ImportPlan`, where `ImportPlan = { create: ImportedList[]; append: Array<{ listId: string; name: string; videoIds: string[] }>; summary: string }`. Names match case-insensitively (tr); nothing gets deleted or reordered. Summary texts:
    - "Adds 2 new lists and 14 videos to 1 existing list."
    - "Adds 1 new list." (nothing to append)
    - "Adds 14 videos to 1 existing list." (no new lists)
    - "Nothing new to add." (empty plan)
  - `applyImport(s, info, plan, ids: { newId: () => string; now: number }): { state; info; change: ListChange }`. `change.created` holds the new list ids and `change.added` the appended videos. Details are filled in only where none exist yet. A new list whose color is unknown gets the next free color.

- [ ] **Step 1: Write the failing tests**
  - `export then parse round-trips every list and video` (two lists, one video with no details)
  - `export of one list contains only that list`
  - `files that are not lists files are refused with a clear message` (Review Focus 4): `'nope'`, `'{"app":"other"}'`, `'{"app":"watch-later-manager","kind":"lists","version":2,"lists":[]}'`, and a list with `videos:[{videoId:'bad id'}]` give the four errors above
  - `import plans new lists and appends only missing videos`: existing `Podcasts` `[a]`; the file has `podcasts` `[a,b]` and `Coding` `[c]` → `append` is `[{Podcasts,[b]}]`, `create` is `[Coding]`, and the summary is "Adds 1 new list and 1 video to 1 existing list."
  - `applying an import keeps existing details and fills missing ones`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(lists): export and import file`.

---

### Task 4: Queue and history carry list intent

**Files:** Modify `src/queue/queue.ts` and `src/history/history.ts`. Test: `tests/queue/listIntent.test.ts`, `tests/history/put.test.ts`.

**Interfaces:**
- Produces:
  - `enqueueRemove(items, label, undoOf?, extra?: { moveTo?: ListAdd[] })` and `enqueueAdd(items, label, undoOf?, extra?: { thenAddToList?: string })`. The `extra` fields are copied onto the `Operation`, so they persist and come back on `resume()`.
  - `history.put(record: HistoryRecord): Promise<void>`. It replaces the record with the same `opId` in place, or inserts it first. The 20-record limit applies. Unlike `record()`, it never merges items.

- [ ] **Step 1: Write the failing tests**
  - `a removal's moveTo and an add's thenAddToList survive a reload`: enqueue both with a gated fake, then `resume()` in a second queue over the same KV; the fields are on the resumed operations
  - `put replaces a record in place and inserts a new one first`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(queue,history): carry list intent; history.put`.

---

### Task 5: Controller: lists, sources and list rows

**Files:** Modify `src/app/controller.ts`. Test: `tests/app/lists.test.ts`.

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces, on `AppState`:
  - `source: Source`, starting at `{ kind: 'wl' }`
  - `lists: ListsState` and `videoInfo: VideoInfoMap`, both loaded in `start()`

  On `Controller`:
  - `openSource(source: Source): void`. It clears the selection. Opening a list remembers the Watch Later `sort`/`desc` and sets `sort: 'custom'`. Returning to Watch Later restores them. A list id that doesn't exist opens Watch Later.
  - `visible(): Row[]`. Watch Later as today; a list view gives `applyView(listRows(...), { ...query, oldestN: null }, list.videoIds)`, memoized on list, source, lists, info, query and order.
  - `createList(name): { id: string } | { error: string }`
  - `renameList(id, name): string | null` (an error text or null)
  - `setListColor(id, color): void`
  - `deleteList(id): void`. It records a `list-delete` history record (`lists.deleted` with the list, its index and the saved details of its videos) and prunes details. If the deleted list is open, the view goes back to Watch Later.
  - `deleteImpact(id): { total: number; lost: number }`. `lost` counts videos that are in no other list and not in Watch Later.
- Lists and details are saved through one serialized `later()` write, `setMany` of both keys, taken from the current state at write time. A failed save sets the notice "Couldn't save your lists: <message>".
- `applyList` refreshes details for videos in lists, and saves only if anything changed.
- `undo` of `list-delete` restores the list (`restoreDeleted`) and its details, then marks the record undone.

- [ ] **Step 1: Write the failing tests**
  - `lists survive a restart`: `createList` and `setListColor`, then a new controller over the same KV shows the list with its color. Details survival is tested in Task 6, which adds videos.
  - `opening a list shows its videos in list order, then Watch Later again with its sort restored`
  - `a list row for a video not in Watch Later uses its saved details`: add a video, `fake.removeElsewhere`, `refresh(true)` → the row has `wlEntryId: null` and the saved title
  - `deleting the open list goes back to Watch Later` (Review Focus 2): the source is wl, the selection is empty, and `visible()` is Watch Later
  - `deleteImpact counts videos that would be gone from the manager`
  - `undoing a delete brings the list, its order and its details back`
  - `a list name that is taken is refused`: `createList('podcasts')` after `Podcasts` gives the error text
  - `a failed lists save is reported`: a KV whose `setMany` rejects → notice "Couldn't save your lists: disk full"
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(app): lists, sources and list rows in the controller`.

---

### Task 6: Controller: adding, removing and ordering in lists, with undo

**Files:** Modify `src/app/controller.ts`. Test: `tests/app/listActions.test.ts`.

**Interfaces:**
- Produces:
  - `addToLists(videoIds: string[], listIds: string[], opts?: { removeFromWatchLater?: boolean; group?: string }): { added: number; moving: number }`. Without `removeFromWatchLater`:
    - adds to the lists
    - saves details from Watch Later entries for the videos it added
    - records a `list-add` with `lists.added`
    - with a `group`, it merges into the history record whose `opId` is `group` through `history.put`, combining `added` per list, so one triage session gives one record
    - label: "Add 3 videos to Coding" / "Add 3 videos to 2 lists"
  - `removeFromList(listId, videoIds, opts?: { group?: string })`. It records a `list-remove` (label "Remove 2 videos from Podcasts"), merged by `group` the same way.
  - **Pruning:** after any change that takes videos out of lists (remove, undo of an add, undo of an import, a finished move-undo), details of videos in no list are pruned with `pruneInfo`. A `list-remove` record keeps the pruned details in `lists.removed.info`, so its undo can restore them.
  - `moveInList(listId, videoIds, to: 'top' | 'bottom' | { before: string })`. It records a `reorder` with `lists.listId` and `orderBefore`.
  - `undo` of `list-add` → `removeAdded`; of `list-remove` → `restoreRemoved`; of a list `reorder` → that list's order back. All immediate, then marked undone. Ctrl+Z reaches them like any change of the session.

- [ ] **Step 1: Write the failing tests**
  - `adding to two lists records one undoable step`: add → both lists have the videos and the history label is "Add 2 videos to 2 lists"; `undo()` → neither has them, and the record is undone
  - `adding videos already in a list records only the new ones`
  - `lists and saved details survive a restart`: add a Watch Later video to a list, `fake.removeElsewhere` it, then a new controller over the same KV shows the row with its saved title
  - `removing from a list and undoing puts them back in place`
  - `undoing a removal brings back the details of a video that is in no other list and not in Watch Later` (the row still has its saved title)
  - `a triage session's list adds form one record`: three `addToLists([x],[A],{group:'t1'})` calls give one record with three videos
  - `reordering inside a list can be undone`
  - `Ctrl+Z undoes the latest list change`: `undo()` with no argument targets the newest session record
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(app): add to, remove from and reorder lists, with undo`.

---

### Task 7: Controller: move out of Watch Later, Add back, paste into a list, import/export

**Files:** Modify `src/app/controller.ts`. Test: `tests/app/listFlows.test.ts`.

**Interfaces:**
- Produces:
  - `addToLists(…, { removeFromWatchLater: true })`, the move:
    1. Add to the lists right away and save details. No `list-add` record.
    2. Enqueue a removal of only the videos in Watch Later, labelled "Move 3 videos to Coding" / "Move 3 videos to 2 lists". `remove(entryIds, label, opts)` takes `opts.moveTo` (what was added), which it passes to `enqueueRemove` as `extra.moveTo`. A backup comes first, as for every removal.
    3. `finishedRemove` with `op.moveTo` records kind `move` instead of `remove`. Its `items` are the confirmed removals, and its `lists.added` is `moveTo` limited to the confirmed videos.
    4. It returns `moving` = the number in Watch Later.
  - Undo of a `move`: enqueue the re-add (`undoOf` = the record). When it finishes, `finishedAdd` takes the confirmed videos out of the lists the move added them to (`removeAdded` limited to them), and marks the record undone only if every video came back.
  - `addBack(videoIds: string[]): AddResult`, shared with `addFromText` through `addVideoIds(ids, label, extra?)`. The same 5,000 check and "already there" handling apply.
  - `addFromText(text)` with a list open:
    - videos already in Watch Later are added to the list at once (a `list-add` record)
    - the rest are enqueued with `thenAddToList: listId`
    - `finishedAdd` adds every confirmed or already-there video to that list, with no extra record
  - `exportLists(listId?: string): string`, through `exportLists` from `file.ts` with `d.now()`
  - `previewImport(text: string): { ok: true; plan: ImportPlan } | { ok: false; error: string }`
  - `importLists(plan: ImportPlan): void`. It records a `list-import` (`lists.created` and `lists.added`), labelled "Import lists". Undo deletes the created lists and takes out the appended videos.

- [ ] **Step 1: Write the failing tests**
  - `moving removes from Watch Later only the videos in it, and one undo restores both` (Review Focus 3):
    - Watch Later has `v1,v2`; `v9` is in list A only; move `[v1,v2,v9]` to B
    - B has all three; the queue removed only `v1,v2`; one history record of kind `move`
    - `undo()` re-adds `v1,v2`, after which B has only `v9`
  - `a move that partly fails keeps the list adds and records only what YouTube confirmed`: `failOn` the 2nd remove batch with 60 videos
  - `Add back re-adds through the queue and refuses over 5,000`
  - `pasting with a list open adds to Watch Later and to that list`: one link already in Watch Later and one new → both end up in the list, and only the new one is added to Watch Later
  - `a paste into a list survives a reload`: tab closed mid-add (resume in a new controller); after `continueOp`, the video ends up in the list
  - `export, preview and import, and undo of the import`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(app): move to lists, add back, paste into a list, import/export`.

---

### Task 8: Sidebar lists section, opening a list, the list header

**Files:**
- Create: `src/manager/ListsSection.tsx`, `src/manager/ListHeader.tsx`, `src/manager/ListModals.tsx`
- Modify: `src/manager/Sidebar.tsx`, `src/manager/App.tsx`
- Test: `tests/manager/lists.test.tsx`

**Interfaces:**
- Produces:
  - `ListsSection(props: { controller; state; onImport: () => void })`. It renders:
    - a "My lists" heading with a ⋯ `Menu` (aria-label "Lists menu") holding "Export all lists" and "Import lists…"
    - one `NavLink` per list (component button, active when open): a color square, the name, and the count
    - **+ New list**, which shows an inline `TextInput` (aria-label "New list name"): Enter creates, Esc cancels, and the error shows under the field
    - each list item is a drop target for `ROW_DRAG_TYPE` payloads, calling `addToLists(ids, [listId])` (the drag itself comes in Task 10)
    - the Watch Later item calls `openSource({ kind: 'wl' })`
  - The sidebar hides "Only the oldest" in list views.
  - `ListHeader(props: { controller; state; list: PersonalList; onRename; onDelete })`. It shows the color, the name, and "18 videos · 5 not in Watch Later", plus a ⋯ `Menu` (aria-label "List menu") with:
    - Rename…
    - Change color, with 8 swatch items aria-labelled "Color 1"…"Color 8"
    - Export this list, through `downloadText`
    - Delete list…
  - `ListModals`:
    - `RenameListModal` (a `TextInput` "List name", Save, the error shown inline)
    - `DeleteListModal`: title "Delete “Podcasts”?"; body "Its 18 videos stay in Watch Later." and, when `lost > 0`, "3 of them aren't in Watch Later or any other list and will be gone from the manager."; then "You can undo this in Activity."; buttons Cancel (autofocus) and "Delete list" (red)
    - `ImportListsModal` (shows the plan summary; Import / Cancel; an error text instead when parsing failed)
  - Import reads the file with a hidden `<input type="file" accept="application/json,.json">`, then `previewImport` and the modal.

- [ ] **Step 1: Write the failing tests**
  - `New list creates a list, Esc cancels, a taken name shows the error`
  - `clicking a list opens it and Watch Later goes back`: the header shows the name and "2 videos · 0 not in Watch Later"
  - `Rename and Change color update the list`
  - `Delete asks first, says what will be gone, and Undo in Activity restores it`
  - `Export all lists downloads the file` (stub `URL.createObjectURL`, as in the Activity test)
  - `Import shows what will be added and applies it`: `fireEvent.change` on the hidden input with a `File`, then confirm → the lists exist
  - `a broken import file shows the error and changes nothing`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(manager): lists in the sidebar, list header, rename/color/delete, export/import`.

---

### Task 9: List-aware cards, rows and toolbar

**Files:** Modify `src/manager/VideoCard.tsx`, `VideoRow.tsx`, `VideoGrid.tsx`, `VideoList.tsx`, `Toolbar.tsx`, `App.tsx`. Test: `tests/manager/listRows.test.tsx`.

**Interfaces:**
- Produces:
  - Cards and rows take `marks: string[]` (list colors, from `listMarks`, memoized in App) and render them as 8px squares with the list names in a tooltip.
  - Cards and rows take `onAddBack: (videoId) => void`. For a row with `wlEntryId === null` they show a "Not in Watch Later" chip and an **Add back** button. Clicking it calls `controller.addBack([videoId])`; the result goes to the add-result toast like a paste.
  - `pending` uses `row.wlEntryId ?? row.entryId`.
  - In list views the toolbar labels `custom` as "List order" and hides the "Oldest" pill. Rows in a list view can be dragged to reorder under the same rule as Watch Later (List order sort, no filters), and the drop calls `controller.moveInList`.

- [ ] **Step 1: Write the failing tests**
  - `cards show the colors of their lists`
  - `a video not in Watch Later shows the chip, and Add back adds it`
  - `the toolbar says List order in a list`
  - `dragging a row in a list reorders the list, not Watch Later's custom order`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(manager): list marks, Add back, list order in the views`.

---

### Task 10: Add to list menu, bulk bar per view, L key, dragging cards onto lists

**Files:**
- Create: `src/manager/AddToListMenu.tsx`
- Modify: `src/manager/BulkBar.tsx`, `App.tsx`, `useShortcuts.ts`, `VideoCard.tsx` (draggable), `VideoGrid.tsx` (dragstart)
- Test: `tests/manager/addToList.test.tsx`

**Interfaces:**
- Produces:
  - `AddToListMenu(props: { opened; onClose; target: ReactElement; controller; state; videoIds: string[]; allowMove: boolean; onDone: (message: string) => void })`, a Mantine `Popover` (width 300). It contains:
    - a heading: "Add N videos to"
    - one `Checkbox` per list (label = name, with color and count)
    - **New list…**, an inline `TextInput` that creates the list and ticks it
    - when `allowMove` and at least one selected video is in Watch Later: a `Switch` "Also remove from Watch Later" with the helper "Frees N of your 5,000 places", where N counts only videos in Watch Later
    - a confirm button: "Add to Coding" / "Add to 2 lists" / "Move to Coding" / "Move to 2 lists", disabled with nothing ticked
  - On confirm it calls `controller.addToLists(videoIds, listIds, { removeFromWatchLater })` and `onDone` with "Added 3 videos to Coding". A move reports through the queue's notice instead.
  - `BulkBar` gets props `source: 'wl' | 'list'`, `inWatchLater: number` and `addToList: ReactElement` (the menu target). The list view shows:
    - "N selected"
    - **Remove from list**
    - **Remove from Watch Later N**, hidden at 0, and asking first when N > 1
    - Add to list ▾
    - Move to top/bottom (inside the list)
    - ×
  - `L` (`useShortcuts` arg `onAddToList`) opens the menu when the selection is non-empty.
  - Grid cards are `draggable`. `dragstart` puts the selected videos' ids (or just this video's) under `ROW_DRAG_TYPE`, and dropping on a sidebar list adds them (Task 8's drop target).

- [ ] **Step 1: Write the failing tests**
  - `Add to list adds the selection to the ticked lists`
  - `New list in the menu creates and ticks it`
  - `"Also remove from Watch Later" frees only what is in Watch Later` (Review Focus 3): select 2 Watch Later videos in list A's view, plus 1 not in Watch Later → the helper says "Frees 2 of your 5,000 places"
  - `in a list view, Remove from list is instant and Remove from Watch Later counts only those in it`
  - `L opens the menu for the selection`
  - `dropping dragged cards on a sidebar list adds them`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(manager): Add to list menu, list bulk bar, L key, drag to lists`.

---

### Task 11: Triage with lists

**Files:** Modify `src/manager/TriageView.tsx` and `App.tsx` (pass the source and lists). Test: `tests/manager/triageLists.test.tsx`.

**Interfaces:**
- Produces:
  - `TriageView` gets `source: Source` and `lists: PersonalList[]`. One `group` id per session is shared by list adds (`list-add`) and list removes (`list-remove`).
  - Started from a list, `D`/Backspace removes from **that list** right away (`removeFromList(listId,[videoId],{group})`, no batching). The button reads "Remove from list", and the tally reads "Removed from list N".
  - `L` opens `AddToListMenu` for the current video (no move switch in triage). `1`–`9` add the current video straight to list 1–9 in sidebar order and show "Added to <name>". A number with no list does nothing (Review Focus 5). After an add, triage stays on the same video, since adding to a list is not a keep/remove decision.
  - The footer tally reads "Kept N · Removed M · Added to lists K".

- [ ] **Step 1: Write the failing tests**
  - `1 adds the current video to the first list and stays on it`
  - `a number with no list does nothing` (3 lists, press `7` → no list change, counter unchanged, no message)
  - `D in a list's triage removes from the list, not from Watch Later`
  - `a triage session's list changes are one undo record each`
  - `L opens the add-to-list menu for the current video`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(manager): triage with lists`.

---

### Task 12: Drop overlay text, preview lists, README, verify, hand over

**Files:** Modify `src/manager/DropOverlay.tsx` and `App.tsx`, `src/dev/seed.ts` and `src/dev/preview.tsx` (example lists), and `README.md`. Test: `tests/manager/listDrop.test.tsx`, `tests/dev/seed.test.ts`.

**Interfaces:**
- Produces:
  - `DropOverlay({ listName?: string })` reads "Drop to add to Watch Later and to <name>" when a list is open.
  - `seedLists(videoIds: string[], seed?: number): ListsState` makes 4 example lists (Podcasts, Coding, Watch with Ayşe, Someday) with 7–40 videos each. Some of them are not in the seeded Watch Later: they get `VideoInfo` from seeded details that are left out of the fake list. The preview writes both into its `memoryKV` before `start()`.
  - README: a "Your lists" section covering what they are, adding and moving, Add back, export/import, and the keys `L` and `1`–`9`. It goes in the keyboard table and the triage line.

- [ ] **Step 1: Write the failing tests**
  - `with a list open the drop overlay names it`
  - `the seeded lists include videos outside Watch Later`
- [ ] **Step 2: Fail, implement, pass. Then run `npm test`, `npm run typecheck`, `npm run build` and `npm run preview:build`.**
- [ ] **Step 3: Take one preview screenshot** over a local server in the scratchpad, with a list open and the Add to list menu open. Fix anything visibly broken once, then republish the preview artifact (slug `296b6a72-2ef8-49cb-86fc-5159a3fe1570`).
- [ ] **Step 4: Commit** with the message `feat: lists in the preview; README for lists`.
- [ ] **Step 5: Hand over:**
  - the preview link
  - the copy-and-reload steps (`Remove-Item` + `scp` into `wlm-new` + ↻ + close the tab)
  - a checklist: create, rename, color and delete (with undo) a list; add by menu, `L`, drag and paste; move out of Watch Later and undo it; Add back; list order drag; triage `1`–`9`/`L`/`D` in a list; export, then import into a fresh list
