# Watch Later Manager — Phone Panel — Design

Date: 2026-12-11
Status: Approved in conversation, awaiting review of this document
Branch: `phone-panel` (from `master`, version 0.7.2)

## 1. Goal

Put a phone-sized Watch Later Manager on the user's desk phone (a Redmi Note 10 5G running the PhoneBox
desk panel, plugged into the laptop over USB). The desktop extension stays as it is. The phone gets its
own PhoneBox page that shows the same Watch Later and lists, and can act on them.

The user picked two jobs for the phone:

1. **Pick what to watch:** a Home view like the desktop dashboard, then browse and search.
2. **A full mini manager:** search, filters, lists, and the everyday actions (remove, add or move to a
   list, mark watched, undo), on one video or a selection.

Videos the user taps play **on the laptop**, not on the phone.

### Success criteria

- On the phone, the user can find a video in their real Watch Later (4,600+ videos) and start it on the
  laptop in a few taps.
- Remove, add or move to a list, mark watched and undo work from the phone and go through the extension's
  existing queue: the same confirmations, backups and undo as on the desktop.
- With the manager tab closed, the phone still shows the last snapshot, read-only, and Play still works.
- Scrolling the full Watch Later on the phone stays smooth.
- Every existing test passes unchanged.

## 2. Decisions (made with the user)

| Topic | Decision |
|---|---|
| Approach | **A local hub on the laptop plus a phone web app** (not PhoneBox push values, not the desktop UI reflowed). |
| Where it lives on the phone | **Its own PhoneBox page ("Watch Later")**, full screen, right after the Genel page. Nothing is added to the Genel page. |
| Tapping a video | **Plays on the laptop**, in a new Brave tab. |
| Phone scope | Home, Watch Later, Lists, search, filters, sort, a video panel, selection with bulk actions, undo toasts. |
| Left out on the phone | Drag ordering, dividers and bookmarks editing, importing lists, settings, backups, the Activity panel, triage. These stay on the desktop. |
| Manager tab closed | Read-only snapshot with a grey banner. Write buttons are disabled; commands are **not** queued for later. Play still works. |
| Visual style | The desktop's: dark, teal accent, Plus Jakarta Sans, Tabler icons. |

## 3. Facts this design relies on (checked on the real devices)

- The phone reaches laptop services over USB with `adb reverse tcp:<port> tcp:<port>`. The laptop's
  `phone-usb-hook` user service re-creates these tunnels whenever the phone is plugged in.
- A PhoneBox **Custom HTML** widget can load a page **by URL**. That page then has its own origin
  (`http://127.0.0.1:<port>`) and can call its server with plain `fetch`. Checked with the phone speaker
  widget on port 8791.
- The PhoneBox panel itself is served from `http://appassets.androidplatform.net`, which is **not** a
  secure context, so nothing inside it is either. The phone app must not need secure-context APIs
  (service workers, AudioWorklet, `crypto.subtle`, `crypto.randomUUID`, clipboard write). Command ids use
  `crypto.getRandomValues`, which works anywhere.
- The panel's main thread is busy (charts, clocks). The phone app must keep its own work light:
  virtualized lists, no heavy work per frame.
- Screen: 2400×1080 at 440 dpi, landscape, which is about **873×393 CSS px** for a full-page widget.
- The laptop's default browser is Brave (`xdg-settings get default-web-browser` → `brave-browser.desktop`).
- The extension only reaches YouTube while its **manager tab** is open in Brave, because it uses the
  page's logged-in session (`background/managerTab.ts`, `host/startHost.ts`). All of the extension's
  state lives in the controller in the app iframe (`app/controller.ts`, booted by `manager/boot.tsx`).

## 4. Architecture

```
 phone (PhoneBox page "Watch Later")            laptop
 ┌──────────────────────────────┐   USB    ┌──────────────────────────────┐
 │ phone app (React)            │◀────────▶│ hub  127.0.0.1:8792 (Node)   │
 │  GET snapshot, SSE events    │ adb      │  snapshot store (+ disk)     │
 │  POST commands, POST play    │ reverse  │  command queue, dedupe       │
 └──────────────────────────────┘          │  serves the phone app        │
                                           └──────────────▲───────────────┘
                                                          │ fetch (host permission)
                                           ┌──────────────┴───────────────┐
                                           │ extension, manager tab        │
                                           │  phone link ──▶ controller    │
                                           └──────────────────────────────┘
```

### 4.1 Hub (new, `src/hub/`)

A small Node HTTP server with no runtime dependencies. It is bundled to one file and runs as the systemd
user service `wlm-hub`. It binds to **127.0.0.1:8792 only**.

- Keeps the latest snapshot in memory and in `~/.local/share/wlm-hub/snapshot.json`, so the phone has
  something to show after a laptop restart even before the manager tab opens.
- Serves the built phone app (`dist/phone/`) at `/`.
- Queues commands from the phone, hands them to the extension, and relays results.
- Pushes changes to the phone over Server-Sent Events.
- Tracks whether the manager is **open**: the extension holds a long-poll open, and the manager counts as
  open while a poll is active or ended less than 35 s ago.

Endpoints:

| Who | Endpoint | Purpose |
|---|---|---|
| phone | `GET /` and `/assets/*` | the phone app |
| phone | `GET /api/snapshot` | the latest snapshot, gzip, with `ETag` = snapshot version |
| phone | `GET /api/events` | SSE: `snapshot` (new version number), `manager` (open/closed), `result` (command result) |
| phone | `POST /api/commands` | `{ id, kind, args }` → `202 { accepted }`, `409 { error: "manager-closed" }` for write commands while closed, `200 { duplicate }` for a repeated id |
| phone | `POST /api/play` | `{ videoId }` → opens `https://www.youtube.com/watch?v=<id>` on the laptop with `xdg-open`. Works with the manager closed. |
| extension | `PUT /api/ext/snapshot` | stores a new snapshot (it must carry `schema: 1`) |
| extension | `GET /api/ext/commands?wait=25` | long-poll: returns pending commands, or `[]` after 25 s |
| extension | `POST /api/ext/results` | `{ commandId, state: "accepted" \| "rejected", opId?, message? }` |

The hub validates the video id (`^[A-Za-z0-9_-]{11}$`) before `xdg-open`, and it passes it as an argument,
never through a shell. Unknown command kinds are rejected with `400`. No endpoint sends CORS headers: the
phone app is same-origin, and the extension uses its host permission.

### 4.2 Phone link (new, `src/phonelink/`, runs in the manager's app iframe)

Started from `bootApp` after the controller exists.

- **Snapshot:** it subscribes to the controller. When state changes, it waits 500 ms for more changes,
  then builds a snapshot (§5) and `PUT`s it. Nothing is sent if the snapshot didn't change (compare a
  version counter / shallow hash).
- **Commands:** it keeps one long-poll open. Each command is checked (§6), applied by calling the
  controller, and answered on `/api/ext/results` with the resulting operation id when there is one.
- **Dedupe:** it remembers the ids of the last 500 applied commands (in memory and
  `storage.session`), so a command that is delivered twice is applied once.
- **Hub down:** it retries quietly with backoff (2 s doubling to 60 s). Nothing changes in the desktop UI,
  and nothing is logged above `debug`.
- **Manifest:** adds `http://127.0.0.1:8792/*` to `host_permissions`. No other permission changes.

### 4.3 Phone app (new, `src/phone/`)

React 19 with Mantine 9, the same libraries and theme tokens as the desktop manager. It's built by a
separate Vite config (`vite.phone.config.ts`) into `dist/phone/`. It shares types (`app/types.ts`,
`youtube/types.ts`, `src/phonelink/protocol.ts`) and helpers (`manager/format.ts`, `lists/tree.ts`).

- It loads `/api/snapshot`, then follows `/api/events`. When a `snapshot` event names a newer version, it
  refetches.
- If the hub can't be reached, it shows a full-screen "Can't reach the laptop" state and retries every 3 s.
- Lists are virtualized with `@tanstack/react-virtual`, which is already a dependency. Thumbnails load
  lazily from YouTube's image CDN (the phone has internet).

## 5. Snapshot (schema 1)

Built from `AppState` by a pure function, `snapshotOf(state)`, which is unit-tested.

```ts
interface Snapshot {
  schema: 1;
  version: number;            // increases with every snapshot the extension sends
  extVersion: string;         // __WLM_VERSION__
  sentAt: number;
  wl: { total: number; entries: PhoneVideo[] };          // Watch Later, in YouTube's order
  lists: PhoneList[];                                      // tree order, from treeRows()
  listEntries: Record<string, PhoneVideo[]>;              // lists loaded so far (a list can hold videos no longer in Watch Later)
  home: PhoneHome;                                         // from dashboardOf(state)
  watched: string[];                                       // video ids
  notes: Record<string, { text: string; tags: string[] }>;
  pending: { opId: string; kind: OpKind; label: string; status: OpStatus; videoIds: string[] }[];
}
type PhoneVideo = Entry & { copies: number };  // whole entries, so the phone reuses applyView() from view/query.ts
interface PhoneList { id: string; name: string; count: number; depth: number; pinned: boolean }
```

- `PhoneHome` is a trimmed `Dashboard`. It holds video ids instead of whole videos, and the phone looks
  those up in `wl.entries`.
- Size: about 1.3 MB of JSON for 4,600 videos, about 250 KB gzipped. That's fine over USB, and it's only
  refetched when the version changes.
- The phone refuses a snapshot with an unknown `schema`. It shows "The laptop has a newer/older version:
  update" instead of guessing.

## 6. Commands

Each command has a client-generated `id` (a random 16-byte hex string). The phone resends the same id
after a network error.

| `kind` | `args` | Controller call |
|---|---|---|
| `remove` | `{ entryIds }` | `remove(entryIds, label)` |
| `add-to-lists` | `{ videoIds, listIds, move }` | `addToLists(videoIds, listIds.map(id => ({ listId: id })), { removeFromWatchLater: move })`. **Move is offered only in the Watch Later view**; in a list view the phone offers Add to list and Remove from this list (the desktop's `removeFromLists` takes videos out of every other list, which isn't a move). `{ error }` → `rejected` |
| `remove-from-list` | `{ listId, entryIds }` | `removeFromList(listId, entryIds)` |
| `mark-watched` | `{ videoIds, on }` | `markWatched(videoIds, on)` |
| `undo` | `{ opId? }` | `undo(opId)` |
| `open-list` | `{ listId }` | `openSource({ kind: 'list', id })`, so a list that has never been loaded gets loaded |

Before applying a command, the extension re-checks it against its current state: ids must still exist,
and lists must still exist. If a check fails, it answers `rejected` with a message, and the phone shows it.
Progress (Removing… / Adding…) reaches the phone through `snapshot.pending`, the same states the desktop
shows. **The phone never talks to YouTube.**

## 7. Phone screens

Landscape, about 873×393 CSS px. A 64 px left rail, with content to its right.

- **Rail:** Home · Watch Later · Lists, and a status dot at the bottom: green = manager open,
  amber + count = operations running, grey = manager closed.
- **Banner** (when the manager is closed): "Manager closed · view only" in grey, across the top.
- **Home:** a one-line summary (videos, total time, % full). Below it, horizontal rows: *Continue*
  (started videos), *Short* (< 10 min), *Recently added*, and one row per *pinned list*.
- **Watch Later / a list:** a search field, filter chips (Short / Long / Unwatched / Channel ▾) and a sort
  menu (YouTube order, title, channel, length, published). Below that, a virtualized list of rows: thumb,
  title, channel · published, duration, a watched tick, and a copies badge.
- **Lists:** the list tree from `treeRows()`, indented, with counts. Tapping one opens it in the list view.
- **Video panel** (tap a row): slides in from the right over about 45% of the width. It shows a large thumb,
  title, channel, duration, notes and tags, and the buttons **▶ Play on laptop** (largest), Add to list,
  Move to list (Watch Later only), Watched, Remove (from Watch Later, or from this list in a list view). "Move/Add to list" opens a list picker.
- **Selection:** a long press starts selection mode, and taps then toggle rows. A bottom bar shows
  Remove · Move to list (Watch Later) or Add to list (a list) · Watched · Cancel, with the count.
- **Toasts:** after every write: "3 videos removed · Undo". A rejected command shows a red toast with the
  extension's message.
- **States:** loading skeletons, an empty Watch Later, no search results, can't reach the laptop, wrong schema.

## 8. Deployment on this machine

- `npm run build` also builds `dist/phone/` and `dist/hub/hub.mjs` (new scripts `build:phone`, `build:hub`).
- `scripts/install-phone-panel.sh` (idempotent):
  - writes and enables `~/.config/systemd/user/wlm-hub.service`, which runs node with `dist/hub/hub.mjs`
    and `WLM_HUB_STATIC=dist/phone`;
  - adds `adb reverse tcp:8792 tcp:8792` to `~/.local/bin/phone-usb-hook`;
  - adds the PhoneBox page `wlm` ("Watch Later", 📺) right after `overview`, with one full-size Custom HTML
    widget whose URL is `http://127.0.0.1:8792/`, through PhoneBox's `GET`/`PUT /api/settings`.
- Version 0.8.0. The extension is reloaded in Brave by the user (unpacked).

## 9. Testing

Vitest, following the repo's existing fakes (`tests/helpers/*`).

- **`snapshotOf`:** built from seeded states: WL order kept, copies counted, lists in tree order, home ids
  resolve, pending ops mapped, schema/version set.
- **Phone link:** with a fake controller and a fake hub (fake fetch): it debounces snapshots; each
  command kind calls the right controller method with the right args; a repeated command id is applied
  once; failed re-checks are answered `rejected`; it backs off when the hub is down.
- **Hub** (real HTTP on an ephemeral port): it stores and persists the snapshot; ETag/304; the command
  queue and long-poll; duplicate ids; `409` while the manager is closed; play validates the id and calls
  the opener (injected, so tests don't open a browser); SSE delivers events.
- **Phone app** (happy-dom + Testing Library): search and filters narrow the list; selection mode and the
  bulk bar; a command is sent with a stable id and the undo toast appears; manager-closed disables writes;
  the unreachable and wrong-schema states.
- **Phone preview:** a dev page that runs the phone app against a seeded fake hub at the phone's size,
  like `src/dev/preview.html`.
- **On the devices:** load the extension in Brave and check the phone with `adb exec-out screencap`.
  Finally the user tries it on their real list.

## 10. Risks

- **Snapshot size and WebView memory** with 4,600 videos: kept small by trimming fields (§5) and
  virtualizing. If it's still too heavy, send the entries in pages. That's a later change, not part of
  this design.
- **The panel's busy main thread** can make scrolling less smooth than in a normal browser. Mitigation:
  virtualization, CSS-only effects, no per-frame JS.
- **PhoneBox changes** (it updates often) could change how URL widgets load. The install script checks
  the widget after installing it.

## 11. Out of scope

Triage on the phone; drag ordering; dividers and bookmarks editing; importing lists; settings, backups and
Activity on the phone; playing videos on the phone; running the manager without the Brave tab; Wi-Fi or
Tailscale access to the hub (USB only).
