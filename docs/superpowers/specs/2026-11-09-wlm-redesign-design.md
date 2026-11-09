# Watch Later Manager — Redesign and Personal Lists (Plan 3) — Design

Date: 2026-11-09
Status: Approved in conversation, awaiting review of this document
Branch: `plan-3-redesign` (from `master`, which holds the working Plan 2 version)
Mockups: https://claude.ai/artifact/W72EKLpEYE4LX7hXNsdCq4 (round 2: main screen, a list, triage, Activity)

## 1. Goal

Rebuild the manager's UI from scratch, and add personal lists that live only in the extension.

The user tested Plan 2 on their real list: it works, but they don't like the UI at all. They found it
bland and dated (a dark YouTube clone), cluttered and hard to scan, awkward to use, and the wrong shape
(a plain list). The user picked all four jobs as reasons to open the manager, so the new UI must serve
each of them well:

1. **Clean out lots at once:** filter, select many, remove.
2. **Decide one by one:** triage.
3. **Pick what to watch:** browse and search.
4. **Organize:** your own order, adding by paste or drag, and now **personal lists**.

Everything the manager does today stays, with the same safety rules. Every write to YouTube goes
through the confirmed queue, with backups, undo and resume.

### Success criteria

- The user prefers the new UI to the old one on their real list (4,600+ videos).
- Every Plan 2 feature works in the new UI. The core tests (queue, sync, undo, backups, parsing) pass unchanged.
- Personal lists work as in §6, and survive a reinstall through Export/Import.
- Scrolling 4,600 videos in Grid or List stays smooth: virtualized rendering, lazy thumbnails.

## 2. Decisions (made with the user)

| Topic | Decision |
|---|---|
| Layout | **A, "Library with a filter sidebar".** Sidebar on the left, Grid or List on the right, floating bulk bar at the bottom. |
| Component library | **Mantine 9.** Pin the newest 9.x release that's at least two weeks old at install time. 9.7.5 is current; its peer dependency is React ^19.2, and we're on 19.3. |
| Where the UI runs | **An extension page in a full-tab iframe over the YouTube tab** (§3). Not the shadow root used today. |
| Lists vs Watch Later | **Both:** a list groups videos, and a video can stay in a list after it leaves Watch Later. |
| Videos in several lists | **Yes**, like tags. |
| Order | **Each list has its own drag order.** Watch Later keeps today's custom order. |
| Theme | Dark only (light theme later, out of scope). Teal accent, Plus Jakarta Sans, Tabler icons. |
| Pasting or dropping links while a list is open | Adds them to Watch Later **and** to that list. |
| Undo of a move ("Also remove from Watch Later") | One step: re-adds to Watch Later and takes the videos back out of the lists the move added them to. |
| Triage started from a list | `D` removes from **the list**, not from Watch Later. |
| Deleting a list | Asks first, says how many videos will be gone from the manager, and can be undone. |

## 3. Architecture

### 3.1 Hosting: extension page over the YouTube tab

Today the content script (isolated world) mounts the React UI in a shadow root inside YouTube's page.
Component libraries don't work cleanly there:

- portals land outside the shadow root
- YouTube's `html { font-size: 10px }` shrinks every rem-based size
- outside-click detection breaks on events retargeted across the shadow boundary
- YouTube enforces Trusted Types

New arrangement:

```
YouTube tab (www.youtube.com/playlist?list=WL)
├── MAIN world: connector.js (unchanged): signs and sends youtubei requests
├── isolated world: manager content script (now a thin host + relay)
│     ├── locks page scroll, adds a full-viewport <iframe src="chrome-extension://…/manager.html">
│     ├── connectBridge(windowPort(window))           → Transport to the connector (unchanged code)
│     └── startBridgeServer(messagePort(port1), that Transport)   → serves it to the iframe
└── iframe: manager.html (extension origin, full extension APIs, no YouTube CSS or CSP)
      ├── connectBridge(messagePort(port2)) → Transport → createWatchLaterApi → createController
      └── React 19 + Mantine UI
```

- **The relay reuses the existing bridge.** The content script is a bridge client toward the
  connector and a bridge server toward the iframe. The only new code is a `MessagePortLike` adapter
  over a real `MessagePort` (`src/bridge/protocol.ts`).
- **Handshake:**
  - The content script creates a `MessageChannel`. When the iframe's `load` event fires, it posts
    `{ ns: 'wlm', kind: 'port' }` with `port2` to `iframe.contentWindow`, using the extension origin
    as the target.
  - The iframe accepts the first such message whose `event.source === window.parent` and whose
    `event.origin === 'https://www.youtube.com'`, then starts the app.
  - No port within 5 s: the iframe shows "Couldn't connect to YouTube's page. Reload this tab."
- **The manifest** lists `manager.html` (and its assets) as `web_accessible_resources`, for
  `https://www.youtube.com/*` only.
- **Leaving the page while changes run:** the iframe sends `{ kind: 'busy', value }` over the port
  whenever the queue's busy state changes. The content script owns `beforeunload` on the top
  window, the same way it does today.
- **Focus, keys, scrolling:**
  - The content script focuses the iframe after load.
  - Keys typed in the iframe never reach YouTube, so today's `stopPropagation` hack goes away.
  - The page scroll lock (`overflow: hidden` on YouTube's `html` and `body`) stays.
- **Inside the iframe:**
  - `chromeKV` works unchanged.
  - Backup and list export use a normal download.
  - `visibilitychange` fires in the iframe, so `refreshIfStale` moves there.
- **Connection test:** the Plan 1 self-test moves into the iframe as a Mantine modal. It still runs
  under `controller.runExclusive`.
- **Spike first (milestone 1):** confirm on the real page that:
  - YouTube's CSP lets the iframe load
  - the `MessagePort` transfer works
  - links dragged from other tabs can be dropped on the iframe
  - `beforeunload` still warns

  **Fallback** if the iframe is blocked: keep the shadow root and configure Mantine for it
  (`cssVariablesSelector: ':host'`, a portal target inside the shadow root, `scale` set for the
  10px root font size, and a click-outside fix). That's more work, but the same screens.

### 3.2 Code layout

- `src/youtube/`, `src/bridge/`, `src/queue/`, `src/sync/`, `src/history/`, `src/store/`, `src/links/`,
  `src/order/`, `src/view/`: kept. Changes are listed where they apply (§6, §7).
- `src/lists/`: new. Pure list functions plus storage (§6).
- `src/app/controller.ts`: extended for sources and lists (§7).
- `src/manager/`: new Mantine UI. One component per file, each with a clear prop interface.
- `src/ui/`: today's UI. Deleted at the end of milestone 2, together with its CSS-in-string styles.
- `entrypoints/manager.html` + `entrypoints/manager/main.tsx`: the iframe page (WXT unlisted page).
- `entrypoints/manager.content.ts`: shrinks to host + relay (no React).
- `src/dev/`: preview harness (§3.3).

### 3.3 Preview harness

- A `preview.html` build runs the same `App` with a fake `WatchLaterApi` and an in-memory KV,
  seeded with about 4,600 generated example videos and a few lists. The fake is the test
  `FakeWatchLater`, moved to `src/dev/fakeWatchLater.ts` so tests and the preview share it.
- `npm run preview:build` writes a static bundle to `.output/preview/`, published as an artifact link
  at each milestone so the user can click through before installing.
- The preview is not part of the extension build.

## 4. Visual system

Built as a Mantine theme (`src/manager/theme.ts`). No raw hex values in components; everything
comes from theme tokens or CSS variables.

- **Colors.** One custom 10-shade `dark` scale, slightly cool:
  - app background `#0c0f14`, rail `#11151b`, card `#161b23`, raised `#1c222c`, borders `#262e3a`
  - text `#e8ecf2` / `#a3adbd` / `#7d8899`
  - primary: a custom `teal` scale centered on `#2cc5b4`
  - semantic colors, kept apart from the accent: remove/danger `#f2545b`, warning and unavailable
    `#f2b54a`, done `#7ddc9a`
  - list colors: a fixed palette of 8 (`#a78bfa #38bdf8 #f472b6 #fbbf24 #34d399 #fb923c #94a3b8 #f87171`)
- **Type:** Plus Jakarta Sans 400/500/600/700, bundled with `@fontsource/plus-jakarta-sans`.
  Tabular numbers everywhere digits line up. Base size 14px for dense UI, 13px for secondary text,
  nothing below 11px.
- **Shape:** radius 8px for controls and 12px for cards and panels. Cards use borders, not
  shadows. Shadows only on floating layers: bulk bar, menus, notifications, drawer.
- **Icons:** `@tabler/icons-react`. Every icon-only button has an `aria-label` and a tooltip.
- **Motion:** 150–200 ms ease for hover, selection and drawers. Nothing moves under
  `prefers-reduced-motion`.
- **Accessibility:**
  - text contrast at least 4.5:1, and at least 3:1 for focus and selection indicators
  - visible focus ring on everything focusable
  - everything reachable by keyboard
  - selection never shown by color alone: checkbox plus outline
- **Density:** grid cards about 240 px wide (4 columns at 1280 px), list rows 64 px.

## 5. Screens

Matches the round-2 mockups.

### 5.1 Shell

- **Header:**
  - logo and name
  - search box (title and channel, Turkish-aware as today; `/` focuses it)
  - capacity meter "4,612 of 5,000 · 388 free", with a bar that turns amber above 90%
  - sync status: "Synced 2 min ago" and a refresh button; while loading, "Loading 1,200 of 4,612"
    with a bar
  - Activity button, with a badge counting changes that need attention
- **Sidebar (252 px):**
  - **Watch Later** with its count
  - **My lists:** color, name and count for each list, a ⋯ menu (Export lists, Import lists), and
    **+ New list**
  - a divider
  - **Filters** for whatever is open:
    - Channels, with counts, a search field and "Show all N channels"
    - Length chips: Shorts, Under 20 min, 20–60 min, Over 1 h, Over 2 h, plus a custom range
      inside a popover
    - "Only the oldest N in YouTube order", Watch Later only
    - an "Only unavailable videos" switch
    - Clear
- **Main area:**
  - toolbar: "318 of 4,612 match", one removable pill per active filter, a Sort select
    (YouTube order or List order, Custom order, Title, Channel, Length, Published), Grid/List, and
    "Triage N"
  - the videos
  - the floating bulk bar
- **Banners** at the top of the main area for logged out, YouTube format changed, an unfinished
  change found (Continue/Discard), and a count mismatch.
- **Notifications** bottom right, using `@mantine/notifications`. Results of changes, with Undo
  where possible. They close after 6 s, and stay while hovered. Anything that needs action also
  stays in Activity.

### 5.2 Grid and List

- **Both are virtualized** (`@tanstack/react-virtual`, already a dependency). Grid virtualizes rows
  of cards, with the column count from the container width.
- **Card:**
  - 16:9 thumbnail, loaded lazily
  - duration badge and watch-progress bar
  - checkbox, shown on hover, focus or when selected
  - title, up to 2 lines
  - channel · published
  - marks in each of its lists' colors, with the list names in a tooltip
  - "Unavailable" chip and position for private or deleted videos
- **List row:** drag handle (only when reordering is possible), checkbox, thumbnail 120 px, title
  and channel, length, published, watched %. In a list view, also the In / Not in Watch Later
  status with **Add back**.
- **Selection** (same model as Plan 2):
  - click a card or row to toggle it; Shift-click selects a range
  - drag-select across rows in List view
  - Ctrl+A selects all matching; Esc clears
  - keyboard: `j`/`k` focus, `x` toggle, `Shift+j`/`Shift+k` extend from the focused row
  - the title links to YouTube in a new tab
- **Reordering:** drag handles show only in Custom order (Watch Later) or List order (a list), with
  no search or filters, as today. Move to top and bottom work in any view.

### 5.3 Bulk bar

- **Watch Later:**
  - "N selected" and "Select all M matching"
  - Add to list ▾
  - Move to top, Move to bottom
  - **Remove N**, which asks first when N > 1
  - ×
- **A list:**
  - "N selected"
  - Remove from list (instant)
  - **Remove from Watch Later** (queue, asks when N > 1, only counts the ones in Watch Later)
  - Add to list ▾
  - Top, Bottom
  - ×

### 5.4 Add to list menu

- A popover: "Add N videos to", then every list with a checkbox, its color and count. More than
  one list can be ticked.
- **New list…** adds an inline name field, and the new list is ticked.
- A switch, **Also remove from Watch Later**, with the helper "Frees N of your 5,000 places".
  It's hidden in list views and when none of the selection is in Watch Later.
- The confirm button names what happens, for example "Add to Coding" or "Move to 2 lists".
- The `L` key opens it for the selection, or in triage for the current video.

### 5.5 A list's view

- **Header:** color, name, "18 videos · 5 not in Watch Later", Sort (default List order),
  Grid/List, Triage N, and a ⋯ menu (Rename, Change color, Export this list, Delete list).
- Rows and cards for videos no longer in Watch Later use their saved details, with a "Not in
  Watch Later" chip and an Add back button.

### 5.6 Triage

- Full screen over the app. It walks a fixed snapshot of the view it was started from, as today.
- **Top bar:** "Triage", where it was started from and its filters, a progress bar
  "37 of 318 · 281 left", and Exit (Esc).
- **Body:**
  - left: a large thumbnail
  - right: title, channel, then length, published, watched and position
  - the lists the video is in
  - big buttons with their keys: **Keep** `K`/Space, **Remove from Watch Later** `D`/Backspace
    (from a list: **Remove from list**), **Add to a list…** `L`, **Back** `←`, **Open** `O`
  - `1`–`9` adds straight to lists 1–9 in sidebar order
- **Footer:** the tally "Kept 30 · Removed 6 · Added to lists 1", and "Removals are sent 10 at a
  time, and when you exit."
- Plan 2 rules kept:
  - removals are batched by 10, with one backup per triage session
  - a held `D` doesn't repeat
  - "keep" on a removal that was already sent says so and still counts it as removed
- List adds and removes from triage are immediate. Each triage session keeps them in one undo
  record per kind (§6.3), and they can be undone from Activity.

### 5.7 Activity drawer

- A right drawer (460 px) with tabs:
  - **Changes:** each operation's label, a status chip (In progress / Waiting / Stopped / Done /
    Partly done), a progress bar, the outcome message, and the error with Retry/Discard or
    Continue/Discard. "Waiting" says what it waits for.
  - **Undo history:** the last 20, with Undo. List actions show up here too.
  - **Backups:** each backup's date, video count and reason, with Export.
  - **Connection test:** a short explanation, then Run. Disabled while changes run, as today.

### 5.8 Dialogs

All are Mantine modals with Cancel focused by default:

- remove N videos (N > 1)
- undo of an add of several videos (removes them again)
- delete list
- import lists (shows what will be added before doing it)
- the connection-test modal

### 5.9 Adding by paste or drop

- Dropping links anywhere on the app shows the "Drop to add to Watch Later" overlay. With a list
  open it says "Drop to add to Watch Later and to Podcasts".
- Ctrl+V does the same.
- The result is a notification: "Added to queue: 2 · Already in Watch Later: 1 · Not YouTube
  links: 0".

### 5.10 States

- **First load:** skeleton cards and the loading bar in the header.
- **Empty:**
  - Watch Later empty: "Your Watch Later is empty"
  - no matches: "No videos match these filters", with Clear filters
  - empty list: "Add videos with L, or drag them here"

### 5.11 Keyboard

| Key | Main screen | Triage |
|---|---|---|
| `/` | focus search | — |
| `j` / `k` | move focus | — |
| `x` | toggle focused | — |
| `Shift+j/k` | extend selection | — |
| `Ctrl+A` | select all matching | — |
| `Esc` | clear selection / close menu | exit |
| `Delete` | remove selected (asks when > 1) | — |
| `L` | add selected to list | add current to list |
| `1`–`9` | — | add current to list 1–9 |
| `K` / Space | — | keep |
| `D` / Backspace | — | remove (from Watch Later, or from the list) |
| `←` | — | back |
| `O` | — | open on YouTube |
| `Ctrl+Z` | undo last change of this session | — |

## 6. Personal lists

> **Replaced (2026-11-09):** lists are private YouTube playlists — see `2026-11-09-wlm-lists-as-playlists-design.md`. This section is kept for the record.

### 6.1 Storage

Two new keys in `chrome.storage.local` (the `unlimitedStorage` permission is already there):

```ts
// wlm.lists
interface ListsState {
  version: 1;
  lists: Array<{
    id: string;           // uuid
    name: string;         // 1–60 chars after trimming; unique, case-insensitive (tr)
    color: string;        // one of the 8 list colors
    createdAt: number;
    videoIds: string[];   // the list's own order; no duplicates
  }>;                     // sidebar order = array order (creation order)
}

// wlm.videoInfo: saved details for every video that is in at least one list
type VideoInfo = Record<string, {
  title: string;
  channelName: string | null;
  channelId: string | null;
  durationSec: number | null;
  publishedText: string | null;
  thumbnailUrl: string | null;
  available: boolean;
  seenAt: number;         // last time it was seen in Watch Later
}>;
```

- **Membership is by `videoId`**, not by Watch Later entry. A video re-added to Watch Later is the
  same video in your lists.
- **`videoInfo` is refreshed** whenever a Watch Later load sees the video, and written when a video
  is added to a list. It's pruned when a video is in no list.

### 6.2 Operations

All of these live in `src/lists/lists.ts` as pure functions over `ListsState`, persisted by the
controller.

- **createList(name):**
  - takes the next unused color, or cycles through them
  - names are trimmed; empty or duplicate names are refused with a message under the field
- **renameList, setListColor.**
- **deleteList(id).**
- **addToLists(videoIds, listIds):**
  - appends to each list in the given order
  - skips videos already in a list, so their position stays
- **removeFromList(listId, videoIds).**
- **moveInList(listId, videoIds, to: 'top' | 'bottom' | { before })**: reuses `moveIds` from
  `src/order/order.ts`.

### 6.3 Undo

New `HistoryRecord` kinds:

- `list-add`: which videos were *newly* added to which lists. Undo takes out only those.
- `list-remove`: the list, the videos and their old positions. Undo puts them back at the same
  positions.
- `list-delete`: the whole list (name, color, order) and its saved video details. Undo recreates
  it, with a suffix if the name is taken by then.
- `move`: a confirmed Watch Later removal plus the list adds it came with. Undo is one step:
  re-add to Watch Later through the queue and, once confirmed, take the videos out of the lists
  the move added them to.
- `list-import`: the lists an import created and the videos it appended to existing lists. Undo
  deletes those lists and takes out those videos.

In one triage session, all list adds form one `list-add` record, and all removals from the list
form one `list-remove` record. Both are updated as the session goes, so triage can't push older
records out of the last 20.

List actions don't wait on YouTube, so undoing them is immediate. Ctrl+Z covers them like any
other change of the current session.

### 6.4 Moving out of Watch Later

"Add to list" with "Also remove from Watch Later" turned on:

1. Add to the lists immediately, and save each video's details in `videoInfo`.
2. Enqueue the Watch Later removal for the ones in Watch Later, labelled "Move N videos to
   Podcasts". It gets a backup first, as every removal does.
3. When the queue finishes, write one `move` record covering only what YouTube confirmed.
   - If the removal partly fails, the list adds stay. Videos in the lists are harmless.
   - The failed part shows in Activity with Retry, as any removal does.

### 6.5 Pasting or dropping links with a list open

- The queued add carries `thenAddToList: listId`. When it finishes, every video YouTube confirmed
  (or that was already there) is added to that list.
- If the add fails, nothing is added to the list. Activity shows the failure, as today.
- The 5,000 check applies as today.

### 6.6 Viewing a list

- **The source** is part of the app state: `{ kind: 'wl' }` or `{ kind: 'list', id }`.
- **Building a list's rows:** for each `videoId` in the list's order, use the Watch Later entry if
  the video is in Watch Later. Otherwise build a row from `videoInfo`, marked `inWatchLater: false`.
- **Search, filters and sort** apply unchanged, since they work on `Entry`-shaped rows.
  - "Oldest N" only makes sense in Watch Later, so it's hidden in lists.
  - "Only unavailable" uses each row's last known availability.
- **Selection** is keyed by `videoId` in list views, and by `entryId` in Watch Later, as today.
  Watch Later actions from a list view map `videoId` to the current `entryId`, and skip videos not
  in Watch Later.
- **Add back** enqueues a normal add. It goes through the 5,000 check and is undoable like any add.

### 6.7 Export and import

- **Export** writes `wlm-lists-YYYYMMDD-HHMMSS.json`:

  ```json
  { "app": "watch-later-manager", "kind": "lists", "version": 1, "exportedAt": "…",
    "lists": [ { "name": "…", "color": "…", "videos": [ { "videoId": "…", "title": "…", "channelName": "…",
      "durationSec": 0, "publishedText": "…", "thumbnailUrl": "…" } ] } ] }
  ```

  "Export this list" writes the same format with a single list.
- **Import** validates the shape first, and refuses anything else with a clear message. It then
  shows a summary dialog: "Adds 2 new lists and 14 videos to 1 existing list". On confirm:
  - lists whose name matches (case-insensitive) get the missing videos appended
  - other lists are created
  - nothing is ever deleted or reordered
  - saved details are filled in only where none exist yet
  - the whole import can be undone in one step

## 7. Controller changes

- **`AppState` gains:**
  - `source`
  - `lists: ListsState`
  - `videoInfo`
  - `listCounts`, derived
  - `busy: boolean`, sent to the content script for `beforeunload`
- **New actions:**
  - `openSource(source)`
  - `createList`, `renameList`, `setListColor`, `deleteList`
  - `addToLists(videoIds, listIds, { removeFromWatchLater })`
  - `removeFromList`, `moveInList`
  - `addBack(videoIds)`
  - `exportLists(listId?)`
  - `previewImport(json)`, `importLists(json)`
- **Changes to existing pieces:**
  - `visible()` builds rows from the current source (§6.6)
  - `addFromText` takes the open list into account (§6.5)
  - `undo` handles the new kinds (§6.3)
- **List writes go through one persisted store**, `src/lists/store.ts`. Writes are serialized; a
  failed save shows a notice, like the custom order today.
- **`applyList`** (after every Watch Later load) also refreshes `videoInfo` for videos that are in
  lists.

## 8. Testing

- **Kept as-is:** the core suites (queue, sync, controller, history, parsing, links, order, view,
  bridge, self-test).
- **New unit tests, test-first:**
  - `src/lists/` (create, rename, unique names, add without duplicates, remove, move, delete,
    import merge, export shape, import validation)
  - controller list actions and their undo (`list-add`, `list-remove`, `list-delete`, `move`,
    `list-import`), including one record per triage session
  - the move flow against `FakeWatchLater`, including a partial failure
  - paste with a list open
  - list rows for videos not in Watch Later
  - `videoInfo` refresh and pruning
- **Relay:** the `MessagePort` adapter and the end-to-end relay (client ↔ content-script relay ↔
  server) over Node's `MessageChannel`.
- **UI** (Testing Library + happy-dom, with a Mantine test wrapper and `matchMedia`/`ResizeObserver`
  stubs): the old `tests/ui/` suite is rewritten for the new components, keeping every behavior it
  covers today, plus the new screens.
- **Every milestone** passes `npm test`, `npm run typecheck` and `npm run build`.
- **Manual checks** in the browser on the user's real list, at each milestone:
  - iframe load and focus
  - keys never reaching YouTube
  - dropping links from another tab
  - paste
  - downloads
  - the `beforeunload` warning
  - scrolling 4,600 videos in Grid
  - the first real 50-per-request removal

## 9. Milestones

Each ends with a preview link (fake data), then a build the user tries on their real list.

1. **Host + shell:**
   - iframe page, relay, and the spike checks from §3.1
   - Mantine theme
   - header and empty sidebar, connected to the real controller (count, sync status)
2. **Feature parity:**
   - Grid and List, filters, selection, bulk bar, triage, Activity drawer, dialogs, notifications
   - paste and drop to add, custom order, banners, connection test
   - delete `src/ui/`
3. **Personal lists:** everything in §6, plus the list UI from §5.3–5.6.
4. **Polish:**
   - keyboard map complete, empty, loading and error states
   - accessibility pass (contrast, focus, labels, reduced motion)
   - README update

## 10. Out of scope

- A light theme.
- Syncing lists between devices or browsers.
- Turning lists into real YouTube playlists, or importing YouTube playlists.
- Smart lists (saved filters).
- Changing YouTube's own Watch Later order.

## 11. Risks

- **YouTube's CSP blocks the iframe:** checked first in milestone 1. The fallback is in §3.1.
- **Drag and drop from other tabs into the iframe:** expected to work, since drops target the
  frame's document. Checked in milestone 1.
- **Mantine in happy-dom tests:** needs the standard stubs. If a component can't be tested there,
  its logic moves into a hook that can be tested on its own.
- **Grid performance with 4,600 cards:** row virtualization, lazy thumbnails, memoized cards, and
  stable callbacks (a lesson from Plan 2).
- **Storage size:** lists and `videoInfo` for a few thousand videos come to a few MB, well within
  `unlimitedStorage`.
