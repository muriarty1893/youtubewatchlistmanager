# Watch Later Manager

A Brave extension that gives you a faster, more usable interface for your **real**
YouTube Watch Later list, using the YouTube login you already have in Brave.

Click the toolbar icon: your Watch Later opens with the manager on top.

## The screen

- **Header:** search, how full Watch Later is ("4,612 of 5,000 · 388 free"), sync status with
  Refresh, and **Activity**.
- **Sidebar:** Watch Later with its count, **My lists**, then the filters: channels (with counts and
  a search), length, "only the oldest N" (Watch Later only), and "only unavailable videos".
- **Main area:** the count and the active filters (click × on one to drop it), sort, **Grid** or
  **List**, and **Triage**. Below it, your videos as cards or rows.
- **Selection bar:** appears at the bottom when anything is selected: select all matching,
  **Add to list**, move to top or bottom, remove. In a list: remove from the list, remove from
  Watch Later, add to another list, move to top or bottom.
- **Messages** appear bottom right, with **Undo** when they report a change.
- **Empty and loading states:** placeholders while Watch Later or a list loads the first time; an
  empty Watch Later or list says how to add videos, and "No videos match these filters" offers
  **Clear filters**.

## What it does

- **See everything.** All of your Watch Later (up to 5,000), including private and deleted
  videos YouTube normally hides. The first load takes about a minute for ~4,600 videos;
  after that it opens instantly from a local copy and checks for changes in the background.
- **Find videos.** Search titles and channels (Turkish-aware), filter by channel, length,
  "oldest N", or "unavailable only", and sort by YouTube order, your own order, title,
  channel, duration or published date. Sorting never changes YouTube.
- **Remove in bulk.** Select by clicking cards or rows or their checkboxes, Shift-click ranges,
  drag across rows (List view), or **Select all N matching**. Removing more than one video asks first, and a backup of your
  whole list is saved before every removal. Videos stay greyed out ("Removing…") until
  YouTube has confirmed each one.
- **Triage.** Go through the current filtered list one video at a time and decide.
- **Add.** Drag YouTube links from another tab onto the manager, or paste them (Ctrl+V).
- **Your own order.** Pick "Custom order", switch to List, and drag rows by their handle, or use
  **Move to top / bottom**. Stored only in the extension.
- **Undo.** The last 20 changes can be undone from the Activity panel (Ctrl+Z undoes the latest,
  and the message after a change has an Undo button).
- **Activity panel.** Progress of every change, errors with Retry/Discard, undo history,
  backups (export as JSON), and the connection test.

## Your lists

Your own lists, like "Podcasts" or "Watch tonight", kept as **private YouTube playlists** in your
account. So they're on every computer with the manager, and in the YouTube app on your phone
(under your playlists, visible only to you).

- **Only playlists made here are lists.** The manager marks each one with a note in its
  description: "Made with Watch Later Manager — keep this line to keep the list in the manager."
  Your other playlists never show up and are never touched. If you delete that line on YouTube,
  the playlist leaves the manager (the playlist itself stays).
- **Make a list:** select videos, then **Add to list ▾ → New list…**. YouTube creates playlists
  together with their first videos, so **+ New list** in the sidebar keeps the name here
  ("Empty") until you add videos to it. A new list shows "Creating…" until YouTube confirms it.
- **Add videos:** **Add to list ▾** (or `L`) for the selection, tick one or more lists. A video
  already in a list is never added twice.
- **Drag to a list:** dragging cards from Watch Later onto a list in the sidebar **moves** them: they
  leave Watch Later once YouTube has confirmed they're in the list. Dragging from a list onto
  another list only adds them.
- **Move out of Watch Later:** turn on **Also remove from Watch Later** in the menu. The videos
  are added to the lists first; they're removed from Watch Later only once YouTube has confirmed
  the adds. If an add fails, nothing is removed. One Undo reverses the whole move.
- **Open a list** from the sidebar: its videos in the playlist's order ("List order"), with a
  "Not in Watch Later" chip and **Add back** for the ones that left Watch Later. Drag rows by
  their handle (List view) or use **Move to top / bottom** to reorder the playlist on YouTube.
  Pasting or dropping links with a list open adds them to Watch Later and to that list.
- **Rename or delete** from the ⋯ menu next to the list's name. Deleting deletes the playlist on
  YouTube; it asks first and saves a backup, and Undo in Activity creates it again (as a new
  playlist with the same name and videos).
- Every list change goes through the same confirmed queue as Watch Later, shows "Adding…",
  "Removing…", "Renaming…" or "Deleting…" until YouTube confirms it, and can be undone from
  Activity. Lists hold up to 5,000 videos, like Watch Later.
- Lists made on another computer appear on the next refresh. **Refresh lists** in the ⋯ menu
  next to "My lists" looks through all your playlists again.
- **Syncing:** Refresh (and coming back to the tab) checks Watch Later **and every list** for
  changes made elsewhere; the header says "Checking lists 2 of 5" meanwhile. Turn it off in
  Settings to check only the open list.

### Settings

The gear in the header: sync my lists with Watch Later (on), dragging from Watch Later onto a
list moves the videos (on), Add to list starts as a move (off), and Grid or List (also remembered
when you switch in the toolbar).

### Keyboard

Press `?` (or the keyboard button in the header) to see every shortcut.

| Key | Action |
|---|---|
| `j` / `k` | move down / up |
| `x` | select / unselect the focused row |
| `Shift+j` / `Shift+k` | extend the selection from the focused row |
| `Ctrl+A` | select all matching |
| `Delete` | remove selected (from the open list, in a list) |
| `L` | add selected to a list |
| `Esc` | clear selection |
| `/` | search |
| `Ctrl+Z` | undo |

Triage: `D` / `Backspace` remove (from the list, when started from a list) · `K` / `Space` keep ·
`1`–`9` add to your lists 1–9 (sidebar order) · `L` add to a list… · `←` back · `O` open · `Esc` exit.

### How changes are confirmed

Every change goes through one queue, one request at a time, in groups of up to 50. A group
counts as done only when YouTube says OK **and** your list's video count moved by exactly the
expected amount. If anything is off (a timeout, a mismatch, a server error), the manager
reloads your list and checks each video; a video whose result couldn't be checked is checked
again before anything is re-sent. If you're logged out or YouTube changes its format,
everything stops and the Activity panel says why; once you're logged in again, Retry picks up
where it stopped. If you close the tab mid-removal, it offers to continue next time.

Messages say what YouTube confirmed and, separately, what needed nothing: "Removed 2 of 3 —
confirmed by YouTube · 1 already gone". Undo only reverses what the change itself did.

## Build

```sh
npm install
npx wxt prepare   # only needed if npm didn't run the postinstall script
npm run build
```

The built extension is in `.output/chrome-mv3/`.

## Load it in Brave

1. Open `brave://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and pick the `.output/chrome-mv3` folder.
4. Optional: pin the extension to the toolbar.

After rebuilding, click the reload icon on the extension's card.

## Run the connection test

If something stops working after a YouTube update, open **Activity → Connection test → Run
connection test**:

1. Make sure you're logged in to YouTube in Brave.
2. Click **Run test** and keep the tab open until it finishes (a few minutes for a
   large list).
3. Click **Download report**.

The button is disabled while changes are running. While the test runs, your changes wait
for it to finish.

What the test does:

- loads your whole Watch Later list (read-only)
- checks whether deleted/private videos can be loaded
- adds and removes up to 3 public test videos that were **not** already in your list,
  one at a time and in a batch
- removes any test video it added, even if a step fails

It only ever removes entries it added during the run: anything that was in your list
before the first change is off-limits to it. If your list doesn't fully load, it skips
the add/remove part entirely and changes nothing. If it can't confirm a test video is
gone at the end, it tells you which one to check instead of reporting success.

The report contains part of your list and stays on your computer.

## How it works

- The extension only runs in the one tab it opens. Your other YouTube tabs never get
  any extension code.
- The manager itself is an extension page shown over that YouTube tab. It reaches YouTube
  through the tab: requests are made from inside YouTube's own page, with the same login and
  client settings YouTube's own Watch Later page uses. Nothing is copied out of Brave.
- Your keys, scrolling and drops stay inside the manager; YouTube's page underneath never sees them.

## Known limitations

- It uses YouTube's **unofficial internal API**, which can change without notice. When
  a response doesn't look exactly as expected, the extension stops with a clear error
  instead of guessing.
- Automating actions on your own account is technically against YouTube's Terms of
  Service. The risk is low at human-like request rates, but not zero.
- YouTube doesn't expose a per-video "date added" here; "oldest" means oldest in
  YouTube's Watch Later order.
- Published dates are relative ("3 years ago"), so sorting by them is approximate.
- Undoing a removal re-adds videos as **new** entries on YouTube.
- Watch Later is capped at 5,000 videos by YouTube.
- Custom order exists only in the extension; Watch Later's order on YouTube is never changed.
  (A list's order is the playlist's order, and reordering a list changes it on YouTube.)
- A list shows marks on cards and in triage only after it has been opened once on this computer.
- The manager needs a youtube.com tab (it opens one for you).
- Changes made elsewhere (e.g. on your phone) aren't pushed live; the manager refreshes
  on open, on focus, and on demand.

## Development

```sh
npm test          # unit tests
npm run typecheck
npm run build
npm run preview:build   # the manager over a fake YouTube with example videos, in .output/preview
```

The preview needs no extension: serve `.output/preview` with any static server and open
`preview.html`.
