# Watch Later Manager — Plan 3b-1: Playlist Connection Test Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A "Run playlist test" button the user runs once on their account. It confirms every YouTube playlist request the lists will need, using one temporary private playlist that it deletes afterwards, and produces a report to paste back.

**Architecture:**
- **Probe:** tolerant request functions over the existing `Transport`. They send each candidate request (spec §3.1) and pull out what's needed by searching the response, recording every exchange. Strict parsers come in Plan 3b-2, built from the captured responses.
- **Runner:** a step-by-step test over a `PlaylistProbe` interface, with the safety rules in one place.
- **Panel:** a panel like the Watch Later test's, opened from Activity → Connection test and run under the manager's lock.

**Tech Stack:** As before (TypeScript, Vitest, Mantine for the button; the panel is plain DOM like `src/selftest/panel.ts`).

**Spec:** `docs/superpowers/specs/2026-11-09-wlm-lists-as-playlists-design.md` §3 and §5.

## Global Constraints

- **Touches only its own playlist.** The test never edits, renames or deletes a playlist it didn't create in this run. A playlist counts as its own only if it was created by this run's `create` call, or found afterwards by listing with the exact title `WLM test — safe to delete` *and* missing from the listing taken before the first write.
- **Cleanup always runs after the first write.** If the playlist can't be confirmed deleted, the report names it: `leftoverPlaylist` gets the id and title, and the summary says "Please delete the playlist “WLM test — safe to delete” from your YouTube library."
- **Test videos:** the first three of `TEST_VIDEO_CANDIDATES` (`src/selftest/run.ts`). They're public and never touch Watch Later.
- **Pacing:** at least 1 s between writes, as in the Watch Later test.
- **Report:** downloadable as `wlm-playlisttest-YYYYMMDD-HHMMSS.json` (`{ report, raw }`). It stays on the user's computer.
- The marker text is exactly: `Made with Watch Later Manager — keep this line to keep the list in the manager.`
- Test-first. `npm test`, `npm run typecheck` and `npm run build` pass at every commit, and commands are chained with `&&`. Attribution lines go on every commit.

## Review Focus

1. **`create` applies but its response doesn't show the new id:** the runner must find the playlist by title in a fresh listing (and only if it wasn't there before), then clean it up. Test in Task 2.
2. **The user already has a playlist titled "WLM test — safe to delete"** (from an earlier interrupted run): the runner must never delete it. Test in Task 2.
3. **Both listing requests fail:** the test still runs (create and the rest), and a leftover can then only be reported, not found by title. Test in Task 2.
4. **The session is logged out:** no writes at all. Test in Task 2.
5. **A response missing an expected field** (a changed shape): that step fails with the raw response captured, and the run goes on to cleanup. Tests in Task 1 and Task 2.

---

### Task 1: Probe requests

**Files:**
- Modify: `src/youtube/transport.ts`. `Endpoint` gains `'playlist/create' | 'playlist/delete' | 'playlist/get_add_to_playlist'`.
- Create: `src/selftest/playlistProbe.ts`
- Test: `tests/selftest/playlistProbe.test.ts`

**Interfaces:**
- Produces:

```ts
export interface PlaylistSummary { id: string; title: string; privacy: string | null; containsVideo: boolean | null }
export interface PlaylistHeader { title: string | null; description: string | null; privacy: string | null; count: number | null }
export interface PlaylistProbe {
  listViaLibrary(): Promise<PlaylistSummary[]>;                 // browse FEplaylist_aggregation
  listViaSaveDialog(videoId: string): Promise<PlaylistSummary[]>; // playlist/get_add_to_playlist
  create(title: string): Promise<{ id: string | null }>;         // playlist/create, PRIVATE
  edit(playlistId: string, actions: Array<Record<string, string>>): Promise<EditOutcome>; // browse/edit_playlist
  read(playlistId: string): Promise<{ header: PlaylistHeader; entries: Entry[] }>;       // browse VL<id>, first page
  deletePlaylist(playlistId: string): Promise<{ status: string | null }>; // playlist/delete
}
export function createPlaylistProbe(t: Transport, hooks?: ApiHooks): PlaylistProbe;
export function findAll(json: unknown, match: (o: Record<string, unknown>) => boolean): Array<Record<string, unknown>>;
```
- Behavior:
  - HTTP errors map exactly as in `createWatchLaterApi`: 401/403 → NotLoggedIn, 429 → RateLimited, 400 → Rejected, otherwise RequestFailed. Reuse its `checkHttp`; move it to a shared export in `src/youtube/api.ts` if needed.
  - Listings collect every object holding a string `playlistId`, plus a title:
    - `title.simpleText`, `title.runs[0].text`, or `title.content` for view-models
    - the save dialog's `playlistAddToOptionRenderer` also gives `privacy` and `containsSelectedVideos` (`'ALL'`/`'NONE'`)
    - duplicates are dropped by id, and `WL`/`LL` are excluded
  - `create` takes the first `playlistId` found in the response, or `null`.
  - `read` uses `parseBrowsePage(json, 0)` for the entries. The header comes from a search for objects with a `title` and a `description` or `descriptionText` (`playlistHeaderRenderer` or the page-header view-model). The count comes from `parseCountText` on the header's stats text; it's null when absent.
  - `deletePlaylist` takes the response's `status` if present.
  - A missing required piece throws `formatChanged(<path>)`, so the step fails with the exchange captured: no entries array on `read`, or a response that isn't an object.

- [ ] **Step 1: Write the failing tests** (scripted `fakeTransport` with hand-made responses in the expected shapes)
  - `the save dialog listing gives ids, titles, privacy and whether the video is in each`
  - `the library listing finds playlists in renderer and view-model shapes, without WL/LL and duplicates`
  - `create returns the new id, or null when the response has none`
  - `read gives the header's title, description, privacy and count, and the entries`
  - `a 401 becomes NotLoggedIn and a 400 becomes Rejected, with the exchange reported to onFailure`
  - `a read without entries throws YouTubeFormatChanged` (Review Focus 5)
- [ ] **Step 2: Run them to watch them fail.** `npx vitest run tests/selftest/playlistProbe.test.ts`. Expected: FAIL, the module doesn't exist.
- [ ] **Step 3: Implement.** Keep every extraction tolerant, but never guess an id: an id must be a non-empty string found in the response.
- [ ] **Step 4: Run the tests to watch them pass, then run `npm test` and the typecheck.**
- [ ] **Step 5: Commit** with the message `feat(selftest): playlist probe requests`.

---

### Task 2: The playlist test runner

**Files:** Create `src/selftest/playlistTest.ts`. Test: `tests/selftest/playlistTest.test.ts`.

**Interfaces:**
- Consumes: `PlaylistProbe`, `SelfTestStep`, `TEST_VIDEO_CANDIDATES`.
- Produces:

```ts
export const TEST_PLAYLIST_TITLE = 'WLM test — safe to delete';
export const MARKER = 'Made with Watch Later Manager — keep this line to keep the list in the manager.';
export interface PlaylistTestReport {
  startedAt: string;
  session: SessionStatus | null;
  steps: SelfTestStep[];
  findings: Record<string, unknown>;   // e.g. listing: 'library' | 'saveDialog' | 'both' | 'none', duplicateAdds: boolean, moveAfter/moveBefore: boolean
  leftoverPlaylist: { id: string | null; title: string } | null;
}
export function runPlaylistTest(d: { probe: PlaylistProbe; getStatus: () => Promise<SessionStatus>; log: (line: string) => void; sleep?: (ms: number) => Promise<void>; writeDelayMs?: number }): Promise<PlaylistTestReport>;
```
- **Steps, in order** (each reports pass/fail/skip/info with a short detail):
  1. `session`: not logged in → every later step is skipped and nothing is written.
  2. `list-library` and `list-save-dialog`: both run. `findings.listing` records which worked, and the titles seen before any write are kept.
  3. `create`: a private playlist with `TEST_PLAYLIST_TITLE`. With no id in the response, list again and take a playlist with that exact title that wasn't in step 2's listing. With no listing working, the id stays unknown, cleanup can only report, and the remaining write steps are skipped.
  4. `set-description`: `ACTION_SET_PLAYLIST_DESCRIPTION` with `MARKER`.
  5. `read-back`: title, description containing the marker, privacy `PRIVATE` (report what came back) and count 0.
  6. `add-one`: video A, then read: count 1. `add-batch`: videos B and C in one request, then read: count 3. Record `addedSetVideoIds` from both responses.
  7. `move-before`: `ACTION_MOVE_VIDEO_BEFORE` C before A (`setVideoId` = C's entry, `movedSetVideoIdSuccessor` = A's entry); read: order C, A, B. `move-after`: `ACTION_MOVE_VIDEO_AFTER` C after A (`movedSetVideoIdPredecessor` = A's entry); read: A, C, B. Record which ones worked.
  8. `add-duplicate`: add A again; read. Record `findings.duplicateAdds` (true if the count went to 4), and remove the duplicate entry if one was made.
  9. `remove-one`: remove B by its entry id; read: count 2.
  10. `rename`: `ACTION_SET_PLAYLIST_NAME` to `${TEST_PLAYLIST_TITLE} (renamed)`; read: the title matches.
  11. `delete`: `playlist/delete`. Then `read` must fail (record how: error name and HTTP status), and the listing (if one worked) no longer shows it.
- **`cleanup`** runs whenever a write happened and `delete` didn't pass. It deletes the playlist by its id; with no id, it looks for this run's playlist by title as in step 3. It then confirms the playlist is gone (a read fails), otherwise it sets `leftoverPlaylist`.
- At least `writeDelayMs` (default 1000) between writes.

- [ ] **Step 1: Write the failing tests** against an in-memory `FakePlaylists implements PlaylistProbe`, with options to fail a call, to return no id from create, and to fail listings:
  - `a full run passes every step and leaves no playlist behind`
  - `not logged in → no writes and every write step skipped` (Review Focus 4)
  - `a create without an id is found by title among new playlists and cleaned up` (Review Focus 1)
  - `an older "WLM test — safe to delete" playlist is never touched` (Review Focus 2): the fake starts with one; after a full run it still exists, unchanged
  - `with both listings failing the test still runs, and a create without an id is reported as a possible leftover` (Review Focus 3)
  - `a failure mid-way still deletes the playlist` (`move-before` throws)
  - `a delete that can't be confirmed names the leftover playlist`
  - `a changed response shape fails that step and the run reaches cleanup` (Review Focus 5): `read` throws `formatChanged`
  - `duplicate adds are detected and the extra entry removed`
- [ ] **Step 2: Fail, implement, pass, then run `npm test` and the typecheck.**
- [ ] **Step 3: Commit** with the message `feat(selftest): playlist test runner with safety rules`.

---

### Task 3: Panel, Activity button, hand over

**Files:**
- Create: `src/selftest/playlistPanel.ts`, a plain-DOM panel like `src/selftest/panel.ts`. Factor the shared pieces (styles, log, download, leave-warning) into `src/selftest/panelKit.ts` only if that removes real duplication.
- Modify: `src/manager/ActivityDrawer.tsx` (a second button **Run playlist test** with its own explanation, disabled while busy like the first) and `src/manager/SelfTestModal.tsx` (it takes `kind: 'watch-later' | 'playlist'`), plus `App.tsx`.
- Test: `tests/selftest/playlistPanel.test.ts`, `tests/manager/activity.test.tsx` (new cases)

**Interfaces:**
- Produces: `mountPlaylistTestPanel(root: HTMLElement, deps: { transport: Transport; exclusive?: <T>(fn: () => Promise<T>) => Promise<T> })`. It has:
  - title "Watch Later Manager — playlist test"
  - explanation: "This test makes one temporary private playlist called “WLM test — safe to delete”, tries every change the lists will need on it, then deletes it. Nothing else is touched. Takes about a minute."
  - Run test and Download report buttons
  - a live log and a summary. The summary lists the failed step count and, with a leftover, the sentence from Global Constraints.

  The raw capture holds every exchange through `ApiHooks.onRaw`, with the first 5 failures in full.

- [ ] **Step 1: Write the failing tests**
  - `the playlist test waits for the manager's lock before it touches YouTube`, the same shape as the existing panel test
  - in `activity.test.tsx`: `the playlist test button opens its panel` and `is disabled while a change is running`
- [ ] **Step 2: Fail, implement, pass. Then run `npm test`, `npm run typecheck` and `npm run build`.**
- [ ] **Step 3: Commit** with the message `feat: playlist connection test in Activity`.
- [ ] **Step 4: Hand over.** Give the user the copy-and-reload steps (`Remove-Item` + `scp` into `wlm-new`, ↻, close the YouTube tab), then: "Activity → Connection test → Run playlist test → wait for 'Finished' → Download report → copy the file into the project folder on the laptop (the same way as the screenshot) and tell me." Wait for the report. Its findings update the spec's §3 before Plan 3b-2 is written.
