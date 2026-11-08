# Watch Later Manager

A Brave extension that gives you a faster, more usable interface for your **real**
YouTube Watch Later list, using the YouTube login you already have in Brave.

> **Status:** foundation + connection test. The full manager UI (bulk removal,
> filters, triage mode, drag-and-drop adding, local sorting) comes next.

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

1. Make sure you're logged in to YouTube in Brave.
2. Click the extension's toolbar icon. It opens your Watch Later page with the test
   panel on top.
3. Click **Run test** and keep the tab open until it finishes (a few minutes for a
   large list).
4. Click **Download report**.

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
- Requests to YouTube are made from inside YouTube's own page, with the same login and
  client settings YouTube's own Watch Later page uses. Nothing is copied out of Brave.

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
- Custom order exists only in the extension; YouTube's order is never changed.
- The manager needs a youtube.com tab (it opens one for you).
- Changes made elsewhere (e.g. on your phone) aren't pushed live; the manager refreshes
  on open, on focus, and on demand.

## Development

```sh
npm test          # unit tests
npm run typecheck
npm run build
```
