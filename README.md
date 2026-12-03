# Watch Later Manager

[![CI](https://github.com/muriarty1893/youtubewatchlistmanager/actions/workflows/ci.yml/badge.svg)](https://github.com/muriarty1893/youtubewatchlistmanager/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-2e7d4f.svg)](LICENSE)
![Chrome extension (MV3)](https://img.shields.io/badge/Chrome-MV3-4285f4?logo=googlechrome&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?logo=typescript&logoColor=white)

A browser extension that gives your YouTube **Watch Later** a real manager: see all of it at once,
find things, clean it up in bulk and sort videos into your own lists. It works on your actual
Watch Later through the YouTube login you already have, and every change it makes is confirmed
by YouTube and can be undone.

> In the screenshots, video titles and channel names are blurred, and the videos are example
> data.

![Home](docs/screenshots/home.png)

## Why

YouTube's own Watch Later page shows a long scroll, loads slowly and can only remove one video at
a time. After a few thousand saved videos it stops being useful. This extension turns it into
something you can search, filter, sort and clean up in bulk.

## What it does

**See everything.** All of Watch Later, up to YouTube's limit of 5,000, including the private and
deleted videos YouTube usually hides. After the first load it opens instantly from a local copy and
checks for changes in the background.

**Home.** A dashboard that shows how full Watch Later is, how much watching time is waiting,
what you added recently, videos you've started, short videos for when you only have a few
minutes, your pinned lists and your bookmarks.

![Watch Later in grid view](docs/screenshots/watch-later.png)

**Find videos.** Search titles and channels, filter by channel, length, "only the oldest N",
watched or unwatched, or only unavailable videos. Sort by YouTube's order, your own order, title,
channel, length or publish date. Switch between a grid and a compact list.

![Filtering by channel](docs/screenshots/filters.png)

**Clean up in bulk.** Select with clicks, Shift-click ranges, drag across rows, or select
everything that matches the current filters, then remove, move or add it to a list in one go.
A backup of the whole list is saved before every removal.

**Your own lists.** Make lists like "Podcasts" or "Watch tonight". They are kept as private
YouTube playlists, so they also show up in the YouTube app on your phone. You can add videos
to them, move videos out of Watch Later into them, nest lists inside other lists, pin lists to
Home, and import playlists you already have.

![A list with a selection](docs/screenshots/list.png)

**Triage.** Go through Watch Later, or any filtered part of it, one video at a time. Keep it,
remove it, or send it to a list with a single key.

![Triage](docs/screenshots/triage.png)

**Everything on hand.** Right-click a video, or the whole selection, for all its actions. Most
actions also have a keyboard shortcut.

![Right-click menu](docs/screenshots/menu.png)

**Notes, tags and bookmarks.** Add a note or tags to any video and filter by tag. Put named
bookmark lines into your own order ("Weekend", "Start here") and jump to them from Home.

**Watched.** Mark videos as watched. If you want, they are archived into a "Watched" list
and leave Watch Later and your other lists.

**Duplicates.** A video saved in more than one place (Watch Later and your lists) is marked with
how many copies there are, so you can spot them.

**Your other computers.** Settings, sort choices, the layout of your lists, custom orders,
bookmarks, notes, tags and watched marks follow you to every computer where you're signed in
to the same browser profile with sync on.

**Safe changes.** Every change goes through one queue and only counts as done once YouTube has
confirmed it. Videos show "Removing…" or "Adding…" until then. Nothing is retried blindly: if a
result is unclear, the extension checks your list before it sends anything again. The Activity
panel shows each change's progress, any errors with Retry, the undo history and the backups.

## Notes

- It uses YouTube's internal web API, the same one youtube.com uses. That API isn't public and
  can change. When an answer doesn't look as expected, the extension stops and says so instead
  of guessing.
- It only runs in the one tab it opens. Your other YouTube tabs never get any of its code.
- Your own order and bookmarks live in the extension. Watch Later's order on YouTube is never
  changed.

## Install

The extension isn't in the Chrome Web Store yet, so you build it and load it yourself:

```bash
git clone https://github.com/muriarty1893/youtubewatchlistmanager.git
cd youtubewatchlistmanager
npm ci
npm run build
```

Then open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and pick the
`.output/chrome-mv3` folder. Click the extension's toolbar button to open the manager. The manifest has a
fixed key, so the extension gets the same ID on every computer and Chrome sync can share its data.

## Development

```bash
npm run dev            # starts WXT and opens a browser with the extension loaded
npm test               # Vitest
npm run typecheck      # tsc --noEmit
npm run preview:build  # the manager UI against fake data (src/dev/), no YouTube account needed
```

| Folder | What's in it |
|---|---|
| `entrypoints/` | the extension's entry points: background worker, content scripts, the manager app page |
| `src/bridge/`, `src/host/` | messaging between the manager page and the YouTube tab it runs over |
| `src/manager/` | the React UI (Mantine) |
| `src/lists/`, `src/history/`, `src/links/` | list discovery, undo history, link parsing |
| `src/dev/` | fake Watch Later and YouTube data for tests and previews |
| `docs/` | design specs, implementation plans and screenshots |

## Privacy

There is no server. The extension talks only to youtube.com, with the session you're already signed in
with. Settings, notes, tags and backups stay in the browser's extension storage (synced through your
browser profile if you have sync on).

## Contributing

Bug reports and pull requests are welcome. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first.

## License

[MIT](LICENSE). Not affiliated with YouTube or Google.

