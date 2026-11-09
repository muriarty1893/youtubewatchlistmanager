# Watch Later Manager — Personal Lists as Private YouTube Playlists — Design

Date: 2026-11-09
Status: Approved; §3.1a confirmed on the user's account (2026-11-09)
Replaces:
- `2026-11-09-wlm-redesign-design.md` §6 (local lists)
- the list parts of that doc's §7
- that doc's out-of-scope bullet "Turning lists into real YouTube playlists"
- Plan 3b (`plans/2026-11-09-wlm-plan-3b-personal-lists.md`, local lists), which is not built

Everything else in the redesign doc stands, including the screens in §5 with the changes listed in §6 below.

## 1. Goal and decisions

The user wants their personal lists on every computer, and if possible on their phone. They chose
to keep lists as **private YouTube playlists**, so the lists live in their own YouTube account.

| Topic | Decision |
|---|---|
| Where lists live | Private YouTube playlists in the user's account |
| Which playlists are lists | **Only playlists made in the manager**, recognized by a note in the playlist's description. The user's other playlists never appear and are never touched. |
| A video in several lists | Yes |
| Order | Each list's order is the playlist's order on YouTube. Reordering writes it to YouTube. |
| After a video leaves Watch Later | It stays in its lists (it's in the playlists); details come from YouTube |
| Moving out of Watch Later | Add to the lists, then remove from Watch Later: two confirmed changes, one undo step |
| Deleting a list | Deletes the playlist on YouTube, after asking and after a backup. Undo recreates it (a new playlist, same name and videos). |
| Export/Import | Dropped: the lists already live in the user's account |
| Build order | First a playlist connection test the user runs on their account (Plan 3b-1), then the lists (Plan 3b-2) |

## 2. How lists behave

- **Creating a list** creates a private playlist named as the user typed. Its description is set to
  the marker (§3.2). The list appears in the sidebar right away as "Creating…" until YouTube confirms it.
- **Every list change is a YouTube write through the single confirmed queue**: create, rename, add,
  remove, reorder and delete.
  - Videos being added or removed show "Adding…" / "Removing…" until confirmed, as removals do today.
  - Undo is the opposite change, through the queue.
- **Adding** skips videos already in the list. YouTube playlists can hold a video twice, but the
  manager never adds a duplicate.
- **Moving out of Watch Later:** add to the chosen lists first. Once those adds are confirmed, the
  removal from Watch Later runs. If an add fails, nothing is removed from Watch Later. One history
  record covers the whole move, and its undo re-adds to Watch Later and removes from the lists.
- **Backups:** before videos are removed from a list, and before a list is deleted, the whole list is
  saved as a backup (the existing Backups, labelled with the list's name).
- **Other computers and the phone:**
  - On another computer, the manager finds the lists by the marker.
  - Changes made elsewhere show up on the next refresh: on open, on returning to the tab, or with Refresh.
  - On the phone, the lists appear in the YouTube app under the user's playlists, visible only to them.
  - Removing the marker from a playlist's description on YouTube takes it out of the manager. The
    playlist itself stays.
- **Triage:**
  - `1`–`9` and `L` add to lists; adds are sent in batches of 10, as triage removals are.
  - Started from a list, `D` removes from that playlist, also batched.
  - One undo record per kind per session.
- **Limits:** up to 5,000 videos per list (YouTube's limit). The 5,000 check applies to each list as it
  does to Watch Later.

## 3. YouTube requests

All requests are made the way YouTube's own web client makes them, through the existing connector.
The connection test (§5) confirms each one on the user's account before Plan 3b-2 builds on it. Where
two shapes are possible, the test tries both and the report says which works.

### 3.1 Requests

| Need | Request (to confirm) |
|---|---|
| Read a playlist | `browse` `{ browseId: 'VL' + playlistId }` plus continuations, the same as Watch Later's `VLWL` and the same parser. The first page's header gives the title, description, privacy and video count. |
| List the user's playlists | A: `browse` `{ browseId: 'FEplaylist_aggregation' }` (the library's Playlists page). B: `playlist/get_add_to_playlist` `{ videoIds: [any] }` (the "Save to…" dialog). |
| Create | `playlist/create` `{ title, privacyStatus: 'PRIVATE' }` → playlistId, then the description (below) |
| Set description / rename | `browse/edit_playlist` `{ playlistId, actions: [{ action: 'ACTION_SET_PLAYLIST_DESCRIPTION', playlistDescription }] }` / `ACTION_SET_PLAYLIST_NAME` + `playlistName` |
| Add / remove | `browse/edit_playlist` `{ playlistId, actions: [ACTION_ADD_VIDEO addedVideoId…] }` / `[ACTION_REMOVE_VIDEO setVideoId…]`, as for Watch Later |
| Reorder | `browse/edit_playlist` `{ playlistId, actions: [{ action: 'ACTION_MOVE_VIDEO_AFTER', setVideoId, movedSetVideoIdPredecessor }] }` (moving to the top: `ACTION_MOVE_VIDEO_BEFORE` with `movedSetVideoIdSuccessor`) |
| Delete | `playlist/delete` `{ playlistId }` |

### 3.1a Confirmed on the user's account (2026-11-09, playlist test: 15/15 passed)

Real responses are kept as git-ignored test samples in `tests/fixtures/pl-*.json`.

| Need | Confirmed request and answer |
|---|---|
| List playlists | Both work. **Save dialog** (`playlist/get_add_to_playlist`): `playlistAddToOptionRenderer { playlistId, title, privacy: 'PRIVATE'/'PUBLIC'/'UNLISTED', containsSelectedVideos: 'ALL'/'NONE' }`; it lists WL too. **Library** (`FEplaylist_aggregation`): `lockupViewModel { contentId, contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST', metadata.lockupMetadataViewModel.title.content }`. Discovery uses the save dialog (it has privacy). |
| Create | `playlist/create { title, privacyStatus: 'PRIVATE', videoIds: [first videos] }` → `playlistId` at the top of the response. Creating without videos was not tried. |
| A new playlist | For about a second it reads as an ERROR alert ("Oynatma listesi mevcut değil" — does not exist) and is missing from listings. Reads must be retried. |
| Read | `browse VL<id>`: the existing Watch Later page parser reads the entries and the count (sidebar stats). Title and description are at `metadata.playlistMetadataRenderer.{title, description}`, also in the page-header view-model. Privacy is in the sidebar's privacy dropdown (labels are localized), so the save dialog is the place to read it. |
| Edit | `browse/edit_playlist { playlistId, actions }` → `status: 'STATUS_SUCCEEDED'`. Adds return `playlistEditResults[].playlistEditVideoAddedResultData { videoId, setVideoId }`. `ACTION_SET_PLAYLIST_DESCRIPTION`, `ACTION_SET_PLAYLIST_NAME`, `ACTION_MOVE_VIDEO_BEFORE` (`movedSetVideoIdSuccessor`) and `ACTION_MOVE_VIDEO_AFTER` (`movedSetVideoIdPredecessor`) all work. |
| Duplicates | **YouTube adds a second copy** of a video already in the playlist, so the manager must check first. |
| Delete | `playlist/delete { playlistId }` → `{ command: { commandExecutorCommand } }`, with no status. A read afterwards gets **HTTP 404** `{ error: { status: 'NOT_FOUND' } }`. |

**Decision forced by the test:** a list is created on YouTube together with its first videos, as YouTube's own "new playlist" does.
- "New list…" in the Add to list menu creates it with the chosen videos.
- "+ New list" in the sidebar keeps the name in the manager ("Empty — add videos to create it") until the first videos are added, so an empty list exists only on this computer.

### 3.2 The marker

- **The text:** the playlist description is set to
  `Made with Watch Later Manager — keep this line to keep the list in the manager.`
- **Recognizing a list:** a playlist is a list if its description contains `Made with Watch Later Manager`.
- **Discovery** (on start and on each refresh):
  1. List the user's playlists.
  2. Read the header of each one not yet known. Known non-lists are cached locally, so each one is
     read once.
  3. Keep the ones with the marker.

## 4. Architecture changes

- **The API becomes playlist-aware.** `WatchLaterApi` → `PlaylistApi`:
  - `loadPage(playlistId, …)`, `addVideos(playlistId, ids)`, `removeEntries(playlistId, entryIds)`,
    `moveEntry(playlistId, entryId, { after } | { before })`
  - `createPlaylist(title, description)`, `renamePlaylist`, `deletePlaylist`, `listMyPlaylists()`,
    and `readHeader(playlistId)` (title, description, privacy, count)
  - Watch Later is `playlistId: 'WL'`.
  - The `Endpoint` type gains `playlist/create`, `playlist/delete` and `playlist/get_add_to_playlist`.
- **The queue: every operation names its playlist.** `Operation.playlistId`, where stored operations
  without one mean `'WL'`, so saved data from earlier versions still works.
  - The count check and the reload-and-verify run against that playlist.
  - New single-step kinds: `create-list`, `rename-list`, `delete-list` and `reorder-list`. Each is
    confirmed by YouTube's OK plus a read-back:
    - the header shows the new title or the playlist exists
    - a deleted playlist's browse fails as not found
    - the moved entry is in its new place
  - The same pacing (1 write per second) and the same failure rules as Watch Later.
- **Sync per list.**
  - Each list is cached under `wlm.list.<playlistId>` (entries, count, synced time). Lists the manager
    knows are cached under `wlm.lists` (id, title, count).
  - A list's videos load when it's first opened, then come from the cache, with a quick check on
    open, focus and Refresh. A full reload happens only when the count changed.
- **Controller:**
  - `source` (Watch Later or a list), as before.
  - The list actions from the redesign doc §7 now enqueue operations instead of changing local state.
  - Rows in a list view are that playlist's entries, so "Not in Watch Later" is computed by looking
    each video up in the Watch Later list.
  - History kinds:
    - `list-add`: undo removes those entries
    - `list-remove`: undo re-adds, then moves them back to their places if reorder is confirmed by
      the test; otherwise they go at the end
    - `move`: undo re-adds to Watch Later and removes from the lists
    - `list-create`: undo deletes the list, after asking
    - `list-delete`: undo recreates the list from the backup
- **What goes away from the local-lists design:** `wlm.videoInfo`, export/import, and `src/lists/file.ts`.

## 5. The playlist connection test (Plan 3b-1)

It lives in Activity → Connection test, as a second button: **Run playlist test**. It runs under the
manager's lock, like the Watch Later test.

1. List the user's playlists both ways (§3.1 A and B), and report which works and how many playlists each found.
2. Create a private playlist "WLM test — safe to delete" and set its description to the marker.
3. Read it back: title, description, privacy and count.
4. Add 1 test video, then 2 in one request; check the count after each.
5. Move the last video to the top, and the first after the second. Read the order back.
6. Try adding a video that's already in it, and report whether YouTube duplicates it.
7. Remove one; rename the playlist; read it back.
8. Delete the playlist, and check that reading it now fails.

Safety and reporting:
- It only ever changes the playlist it created.
- If any step fails, it still deletes that playlist at the end, and says which playlist to delete
  by hand if that fails too.
- The report is downloadable like the first test's: steps, pass/fail, and trimmed raw responses.
- It is pasted back to adjust §3 and the parsers before Plan 3b-2.

## 6. Screens: changes from the redesign doc §5

- No Export/Import in the "My lists" ⋯ menu (just "Refresh lists"), and no "Export this list".
- List rows and cards show "Adding…" / "Removing…" while their changes are in the queue.
- A new list shows "Creating…" in the sidebar until confirmed. A list being deleted shows "Deleting…".
- The Add to list menu's confirm reads the same. A move's message comes when YouTube has confirmed
  both steps.
- Activity → Changes lists list operations with the list's name, for example "Add 3 videos to Podcasts".

## 7. Testing

- **Unit tests:**
  - parsers for the playlist header, both playlist listings, and the create/delete responses, all
    against the captured responses from the test report (trimmed and kept out of git like today's
    fixtures), plus malformed variants that must raise `YouTubeFormatChanged`
  - the queue per playlist, with a fake YouTube that has several playlists: count checks, reconcile,
    the new single-step kinds, and old operations without a `playlistId`
  - discovery by marker, and caching of known non-lists
  - the controller's list actions and every undo kind
- **UI tests** as the redesign doc §8, plus the pending states.
- **Manual checks on the real account:**
  - create, rename, add, reorder, remove, move out of Watch Later, delete, and undo of each
  - the lists showing up on another computer and in the YouTube app

## 8. Risks

- **More unofficial API.** Each request is checked strictly; a changed shape stops the queue with
  "YouTube changed its format", as today.
- **The marker removed or edited on YouTube:** the list leaves the manager, but the playlist stays.
  This is shown in the README.
- **Many playlists in the account:** discovery reads each unknown playlist's header once, then
  caches the answer.
- **Large lists:** a 5,000-video list loads like Watch Later (about a minute), only when first opened,
  then from the cache.

## 9. Out of scope

- Playlists not made in the manager.
- Public or unlisted lists: lists are private.
- Collaborative playlists.
- Export/import of lists.
