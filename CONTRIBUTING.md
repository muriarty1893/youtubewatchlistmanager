# Contributing to Watch Later Manager

Thanks for your interest! The extension works on people's real Watch Later lists, so the bar for changes is simple: **nothing may be lost, and every change must be confirmed by YouTube and undoable.**

## Ground rules

- **Safe changes first.** Every write goes through the single change queue and counts as done only after YouTube confirms it. Never retry a write blindly.
- **Stop instead of guessing.** YouTube's internal API isn't public. When a response doesn't look as expected, show an error rather than carry on.
- **Stay in one tab.** Code runs only in the tab the extension opens; never inject into other YouTube tabs.
- **Tests for logic.** Pure logic lives in `src/` with Vitest tests next to it. Use the fakes in `src/dev/` instead of a real account.
- **No personal data in the repo.** Test reports and screenshots of real lists are git-ignored; blur titles in screenshots you attach.

## Development

```bash
npm ci
npm run dev          # opens a browser with the extension loaded (WXT)
npm test             # Vitest
npm run typecheck    # tsc --noEmit
npm run build        # production build in .output/
```

## Pull requests

1. Open an issue first for anything bigger than a small fix, so we can agree on the approach.
2. Keep the pull request focused on one change.
3. Make sure `npm test` and `npm run typecheck` pass; CI runs them too.
4. For visible changes, include a screenshot.

## Reporting bugs

Use the bug report template, with the steps to reproduce and what you expected instead. For security problems, see [SECURITY.md](SECURITY.md).
