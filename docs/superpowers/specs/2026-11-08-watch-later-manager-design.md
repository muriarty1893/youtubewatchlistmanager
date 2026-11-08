# Watch Later Manager — Design

Date: 2026-11-08
Status: Draft, awaiting review

## 1. Goal

A Brave extension that gives a fast, usable interface over the user's **real** YouTube
Watch Later (WL) playlist, using the existing logged-in Brave session.

The user has ~4,500 videos in WL (cap is 5,000). The main jobs, in priority order:

1. **Bulk removal** — easily choose many videos and remove them from the real WL.
2. **See everything** — browse all ~4,500 entries at once, including old ones that
   YouTube's own page buries behind infinite scroll.
3. **Add** videos by dragging or pasting YouTube links into the manager.
4. **Sort and reorder inside the extension only.** YouTube's order is never changed.

Normal YouTube use is unaffected. Single user, single machine (Linux), Brave only.
No server, no hosting.

### Out of scope (for now)

- Writing order changes back to YouTube.
- Selecting by watch status as a bulk-selection method (watch progress is still
  *displayed*).
- Managing playlists other than WL.
- Other browsers, sync across devices.

## 2. Architecture

Manifest V3 extension built with **WXT** (TypeScript, Vite-based). UI in **React**,
long list via **TanStack Virtual**, drag-and-drop via **dnd-kit**, tests via **Vitest**.

The manager runs *inside a youtube.com tab* so that every request to YouTube is made
from YouTube's own page context — same cookies, same headers, same client config as
YouTube's own Watch Later page. Nothing about authentication is reimplemented outside
that context.

```
 toolbar click
      │
      ▼
┌──────────────┐  opens / focuses   ┌───────────────────────────────────────────┐
│  Background  │ ─────────────────► │ youtube.com/playlist?list=WL  (one tab)   │
│  (launcher)  │  injects scripts   │                                           │
└──────────────┘  into that tab     │  ┌─────────────────┐   messages   ┌──────┐ │
                                    │  │ Manager UI      │ ◄──────────► │ YT   │ │
                                    │  │ (isolated world,│              │ conn-│ │
                                    │  │  shadow root)   │              │ ector│ │
                                    │  └───────┬─────────┘              │(MAIN │ │
                                    │          │                        │world)│ │
                                    │          ▼                        └──┬───┘ │
                                    │  chrome.storage.local                │     │
                                    └──────────────────────────────────────┼─────┘
                                                                           ▼
                                                              YouTube internal API
                                                              (youtubei/v1/...)
```

### 2.1 Components

**Background / launcher** (`entrypoints/background.ts`)
- Toolbar click → focus the existing manager tab, or open
  `https://www.youtube.com/playlist?list=WL` in a new tab.
- Injects the connector and the UI into **that tab only** (runtime injection via
  `chrome.scripting`). Other YouTube tabs never receive any extension code.
- Tracks the manager tab id; re-injects if that tab reloads.

**YouTube connector** (MAIN-world script; `src/youtube/`)
- The only module that knows YouTube internals. Reads client config from the page
  (`ytcfg`), builds requests the same way YouTube's page does.
- Interface:
  - `loadPage(continuation?) → { entries, totalCount, continuation }`
  - `addVideos(videoIds) → result`
  - `removeEntries(entryIds) → result`
- Endpoints: `youtubei/v1/browse` (browseId `VLWL`) for reading;
  `youtubei/v1/browse/edit_playlist` (playlistId `WL`) for add/remove.
- **Strict parser:** responses are validated against expected shapes. Anything
  unexpected → typed error `YouTubeFormatChanged` with the offending path. It never
  guesses or silently drops entries.
- Typed errors: `NotLoggedIn`, `RateLimited`, `YouTubeFormatChanged`,
  `RequestFailed(status)`, `Rejected(reason)`, `Unknown`.

**Manager UI** (isolated-world content script; `src/ui/`)
- React app mounted in a shadow root covering the page, so YouTube's CSS and the
  manager's CSS cannot affect each other.
- Talks to the connector through a small request/response message channel over
  `window.postMessage`, with a per-session random channel id.

**Store** (`src/store/`)
- `chrome.storage.local` with `unlimitedStorage` — extension-owned, so clearing
  YouTube's site data does not wipe it.
- Holds: cached list + last-synced time, custom order, operation queue (for resume),
  undo history (last 20 operations), backups (last 10).

**Operation queue** (`src/queue/`)
- The single path for every write to YouTube. Strictly sequential.

### 2.2 Data model

```ts
interface Entry {
  entryId: string;          // YouTube's per-entry id (setVideoId); used for removal
  videoId: string;
  position: number;         // index in YouTube's WL order (0 = first)
  title: string;
  channelName: string | null;
  channelId: string | null;
  durationSec: number | null;   // null for live / unavailable
  publishedText: string | null; // relative only, e.g. "3 years ago"
  progressPct: number | null;   // watch progress, if YouTube reports it
  thumbnailUrl: string | null;
  isShort: boolean;
  available: boolean;           // false for deleted / private videos
}
```

## 3. Loading and staying current

- **First open:** load all pages (100 entries per request, ~45 requests for 4,500),
  sequentially, with a progress bar (`1,200 / 4,512`). Every page passes the strict
  parser.
- **After that:** render instantly from the cache with "synced N min ago", then
  refresh in the background. Refresh also when the tab regains focus (if the cache is
  older than 5 minutes) and on a manual Refresh button.
- **Diff on refresh:** entries added or removed elsewhere (e.g. from a phone) are
  highlighted as "new" / "removed elsewhere".
- **Integrity check:** after a full load, the number of parsed entries must equal
  YouTube's reported total. A mismatch is shown as a warning, never hidden.
- **Unavailable (deleted/private) videos** are included if YouTube exposes them to us
  (verified in the first real test, §7.1). If they can't be reached, that is stated in
  the UI and the docs.
- Refresh never runs while writes are in flight; it waits for the queue to drain.

## 4. Changes to YouTube

All writes go through the operation queue. Nothing is reported as done until it is
confirmed.

### 4.1 Lifecycle of an operation

`queued → sending → confirmed | failed | uncertain`

- **confirmed:** YouTube's response explicitly reports success **and** a post-write
  check of the total count (one cheap first-page request) matches the expected value.
- **failed:** YouTube rejected it, or the request errored before reaching YouTube. The
  queue **stops**. The UI shows exactly which items succeeded and which did not, with
  Retry and Discard.
- **uncertain:** timeout / network drop / count mismatch — we don't know if it
  applied. The app does a full reload, reconciles what actually happened per item, and
  reports it. Writes are **never blindly retried**; a retry only happens after
  reconciliation shows the item still needs it.

### 4.2 Remove

1. Save a backup of the full list (before the first batch of the operation).
2. Mark rows as "removing…" (greyed). They leave the list only when confirmed.
3. Send removals in batches (target 50 per request, if YouTube accepts multiple
   actions per request — verified in §7.1; otherwise one per request).
4. Removal is by `entryId`, so a stale view can never remove the wrong video. An entry
   that is already gone counts as "already removed" and is reported as such.

### 4.3 Add

1. Extract video ids from dropped or pasted text: `youtube.com/watch?v=`,
   `youtu.be/`, `youtube.com/shorts/`, `m.youtube.com`, `music.youtube.com`,
   `youtube.com/embed/`. Non-YouTube links are ignored and listed.
2. Skip ids already in WL ("already in Watch Later") — reported, not silently dropped.
3. Refuse if the result would exceed 5,000, with a clear message.
4. Send through the queue; same confirm/fail rules.

### 4.4 Pacing and failure handling

- At most ~1 write request per second; exponential backoff on 429/5xx.
- `NotLoggedIn` → stop everything, show "You're logged out of YouTube in Brave".
- `YouTubeFormatChanged` → stop everything, show the error and which response failed.
- Tab closed mid-operation: the queue is persisted. On next open, the app reloads,
  reconciles, and asks whether to continue the remaining items.
- Removing 1,000 videos ≈ 20 requests + 20 count checks ≈ about a minute.

### 4.5 Undo and backups

- **Undo history:** last 20 operations, persisted across sessions.
  - Undo a removal → re-add those videos. On YouTube they return as new entries (new
    "date added", position chosen by YouTube). In the custom order they go back to
    their old slots.
  - Undo an add → remove those entries.
  - Undo a reorder → local, instant.
- Undo uses the same queue and the same confirm/fail rules.
- **Backups:** a full snapshot is saved before every removal operation; last 10 kept.
  Any backup can be exported as JSON.

## 5. Interface

### 5.1 Layout

- **Top bar:** search (title + channel), filters, sort, count
  ("4,512 videos · 488 free"), sync status + Refresh, Triage button, Activity button.
- **List:** virtualized; compact rows with checkbox, position, thumbnail (lazy-loaded),
  title, channel, duration, published, watch-progress bar. Unavailable videos are
  shown with a marker. Clicking a title opens the video in a new tab.
- **Selection bar** (appears when anything is selected): "312 selected · Remove ·
  Move to top · Move to bottom · Clear".
- **Activity panel:** queue progress, errors with Retry/Discard, undo history,
  backups with Export.

### 5.2 Filters, search, sort

- Filters: channel (multi-select with counts), duration (Shorts, <20 min, 20–60 min,
  >1 h, >2 h, custom range), "oldest N in YouTube order", unavailable only.
- Search: substring on title and channel, case/diacritic-insensitive.
- Sort (view only, never written to YouTube): YouTube order (default), custom order,
  title, channel, duration, published (approximate, from relative text).
- **"Select all N matching"** selects every entry matching the current
  search + filters, not just the visible rows.

### 5.3 Manual selection

- Click checkbox; click row toggles.
- Shift-click selects a range.
- Drag a selection box across rows (starting from empty row space, not the drag
  handle).
- Keyboard: `j`/`k` move, `x` toggle, `Shift+j`/`Shift+k` extend, `Ctrl+A` select all
  matching, `Esc` clear, `/` focus search, `Delete` remove selected, `Ctrl+Z` undo.

### 5.4 Removal confirmation

- Removing more than one video shows a confirm dialog with the count and a note that
  a backup will be saved. Removing a single video doesn't ask (undo covers it).

### 5.5 Triage mode

- Walks through the **current filtered + sorted list**, one video at a time:
  large thumbnail, title, channel, duration, published, progress.
- Keys: `Backspace`/`d` remove, `Space`/`k` keep, `←` back, `o` open in new tab,
  `Esc` exit. Progress shown as "37 / 312".
- Removal decisions are collected and sent in batches of 10 (and on exit). Going back
  to a decision that hasn't been sent yet simply changes it; one that's already sent is
  undone via the normal undo path.

### 5.6 Adding by drag-and-drop or paste

- Dropping links anywhere on the manager shows a "Drop to add to Watch Later" overlay.
- `Ctrl+V` with links in the clipboard does the same.
- Result summary: added / already present / not a YouTube link / failed.

### 5.7 Custom order

- Stored locally as an ordered list of video ids.
- Drag handles are active only in **Custom order** sort with no search or filters
  (reordering a filtered view is ambiguous).
- "Move to top / bottom" works on any selection, in any view, for long-distance moves.
- Videos new to the list go to the top of the custom order, marked "new".

## 6. Error presentation

- Every failure is visible in the Activity panel and, while active, as a banner.
- The success message for an operation states what was confirmed, e.g.
  "Removed 312 of 312 — confirmed by YouTube". Partial outcomes say so:
  "Removed 250 of 312 — 62 failed (Retry)".
- No toast ever says "done" for unconfirmed work.

## 7. Testing

### 7.1 First real test (before building the UI)

A minimal version of the extension (launcher + connector + a plain self-test page)
run by the user on their real WL. It produces a text report to paste back. It checks:

1. Full load works; parsed count equals YouTube's reported total.
2. Whether unavailable (deleted/private) videos are reachable, and how.
3. Add one test video → confirmed; remove it → confirmed. Where an added video
   lands in WL order.
4. Batch removal: add 3 test videos, remove all 3 in a single request.
5. The count check reflects changes immediately (no lag).
6. Behaviour of removing an already-removed entry and adding an already-present video.

Safety for the self-test: test videos are chosen from a fixed list of public videos
and **only used if they are not already in WL**; the self-test only ever removes
entries it added itself during that run.

The design is adjusted based on the results (e.g. batch size, unavailable videos).

### 7.2 Automated tests (Vitest)

- **Parser:** against real responses captured during §7.1 (trimmed; stored in
  `tests/fixtures/`, git-ignored because they contain the user's list), plus
  hand-made malformed variants that must raise `YouTubeFormatChanged`.
- **Queue:** with a fake connector — success, rejection mid-batch, timeout
  (uncertain → reconcile), count mismatch, logout, resume after tab close,
  already-removed entries.
- **Link parsing:** all supported URL shapes, junk input, duplicates.
- **Filters / search / sort / select-all-matching** logic.
- **Undo:** removal undo restores custom-order slots; add undo removes.

### 7.3 Manual checks in Brave

Short checklist run after each milestone: load, filter + select-all + remove,
triage pass, drag-add, undo, tab-close mid-removal, logged-out behaviour.

## 8. Known limitations (to be documented in README)

- Uses YouTube's **unofficial internal API**. It can change without notice; the
  extension stops with a clear error rather than guessing when it does.
- Automating actions on your own account is technically against YouTube's Terms of
  Service. Risk is low at human-like request rates, but not zero.
- YouTube doesn't expose per-entry "date added" here; "oldest" means oldest in
  YouTube's WL order.
- Published dates are relative ("3 years ago"), so sorting by them is approximate.
- Undoing a removal re-adds videos as **new** entries on YouTube.
- WL is capped at 5,000 videos by YouTube.
- Custom order exists only in the extension; YouTube's order is untouched.
- The manager needs a youtube.com tab (it opens one for you).
- No live push of changes made elsewhere; the app refreshes on open, on focus, and
  on demand.
