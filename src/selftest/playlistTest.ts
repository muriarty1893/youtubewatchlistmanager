// Live playlist test against the user's account (spec: lists-as-playlists §5).
//
// Safety rules:
// - Only the playlist this run created is ever changed: the id `create` returned, or else a
//   playlist found afterwards with the exact test title that was absent from the listing taken
//   before the first write. Without a working listing, nothing is looked up by title.
// - Before any write to it, the playlist is read back: it must have the test title and only the
//   first test video. Otherwise nothing is written to it, and it is never deleted.
// - Cleanup runs whenever a create may have applied and the delete step didn't pass. "Gone" needs a
//   failed read that isn't a passing condition (rate limit, logout, network, server error) and, when
//   a listing works, a listing without it. Anything not confirmed gone is named in the report.

import { WlmError, serializeError } from '../youtube/errors';
import type { SessionStatus } from '../youtube/transport';
import type { Entry } from '../youtube/types';
import type { PlaylistHeader, PlaylistProbe, PlaylistSummary } from './playlistProbe';
import { TEST_VIDEO_CANDIDATES, type SelfTestStep } from './run';

export const TEST_PLAYLIST_TITLE = 'WLM test — safe to delete';
export const MARKER = 'Made with Watch Later Manager — keep this line to keep the list in the manager.';
const RENAMED_TITLE = `${TEST_PLAYLIST_TITLE} (renamed)`;

export interface PlaylistTestReport {
  startedAt: string;
  session: SessionStatus | null;
  steps: SelfTestStep[];
  findings: Record<string, unknown>;
  /** the test playlist when it couldn't be confirmed deleted */
  leftoverPlaylist: { id: string | null; title: string } | null;
}

export interface PlaylistTestDeps {
  probe: PlaylistProbe;
  getStatus: () => Promise<SessionStatus>;
  log: (line: string) => void;
  sleep?: (ms: number) => Promise<void>;
  writeDelayMs?: number;
}

type StepResult = { status: SelfTestStep['status']; detail: string };
const WRITE_STEPS = ['create', 'verify', 'set-description', 'read-back', 'add-one', 'add-batch', 'move-before', 'move-after', 'add-duplicate', 'remove-one', 'rename', 'delete'] as const;

const describeError = (e: unknown) => {
  const s = serializeError(e);
  return `${s.name}: ${s.message}`;
};

/** An error after which the request definitely did not apply. */
const definitelyNotApplied = (e: unknown) =>
  e instanceof WlmError && (e.name === 'Rejected' || e.name === 'NotLoggedIn' || e.name === 'RateLimited');

/** YouTube's "this playlist does not exist" page (also shown for a while after a playlist is created). */
const isNotFound = (e: unknown) => e instanceof WlmError && e.details?.notFound === true;

/** YouTube shows changes after a moment: reads are retried after these pauses (about 30 s in all). */
const SETTLE_MS = [1000, 2000, 4000, 8000, 15000];
/** for things that may never happen (a duplicate YouTube may refuse): about 7 s */
const SHORT_SETTLE_MS = [1000, 2000, 4000];

/** Errors that say nothing about whether a playlist exists. */
function inconclusive(e: unknown): boolean {
  if (!(e instanceof WlmError)) return true;
  if (e.name === 'RateLimited' || e.name === 'NotLoggedIn' || e.name === 'ConnectorUnavailable') return true;
  const status = typeof e.details?.status === 'number' ? e.details.status : null;
  return e.name === 'RequestFailed' && (status === null || status === 0 || status >= 500);
}

export async function runPlaylistTest(d: PlaylistTestDeps): Promise<PlaylistTestReport> {
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const writeDelayMs = d.writeDelayMs ?? 1000;
  const p = d.probe;
  const [A, B, C, D] = TEST_VIDEO_CANDIDATES;
  const report: PlaylistTestReport = { startedAt: new Date().toISOString(), session: null, steps: [], findings: {}, leftoverPlaylist: null };

  let writes = 0;
  /** at least `writeDelayMs` between writes */
  const write = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (writes > 0) await sleep(writeDelayMs);
    writes++;
    return fn();
  };

  async function step(name: string, fn: () => Promise<StepResult>): Promise<SelfTestStep['status']> {
    const t0 = Date.now();
    let r: StepResult;
    try {
      r = await fn();
    } catch (e) {
      r = { status: 'fail', detail: describeError(e) };
    }
    report.steps.push({ name, ...r, ms: Date.now() - t0 });
    d.log(`[${r.status.toUpperCase()}] ${name}: ${r.detail}`);
    return r.status;
  }
  const skip = (names: readonly string[], why: string) => {
    for (const name of names) report.steps.push({ name, status: 'skip', detail: why, ms: 0 });
  };

  // 1. session
  const ok = await step('session', async () => {
    report.session = await d.getStatus();
    return report.session.loggedIn
      ? { status: 'pass', detail: `account #${report.session.authUser}` }
      : { status: 'fail', detail: 'Not logged in to YouTube in this tab: nothing was written.' };
  });
  if (ok !== 'pass') {
    skip(['list-library', 'list-save-dialog', ...WRITE_STEPS], 'not logged in');
    return report;
  }

  // 2. listings, before any write
  const listings: Record<'library' | 'saveDialog', PlaylistSummary[] | null> = { library: null, saveDialog: null };
  await step('list-library', async () => {
    listings.library = await p.listViaLibrary();
    return { status: 'pass', detail: `${listings.library.length} playlists` };
  });
  await step('list-save-dialog', async () => {
    listings.saveDialog = await p.listViaSaveDialog(A);
    return { status: 'pass', detail: `${listings.saveDialog.length} playlists` };
  });
  report.findings.listing =
    listings.library && listings.saveDialog ? 'both' : listings.library ? 'library' : listings.saveDialog ? 'saveDialog' : 'none';
  const before: Set<string> | null =
    listings.library || listings.saveDialog ? new Set([...(listings.library ?? []), ...(listings.saveDialog ?? [])].map((x) => x.id)) : null;
  const listNow = () => (listings.saveDialog ? p.listViaSaveDialog(A) : p.listViaLibrary());

  /** Retries `attempt` after each pause until it returns a value; the last attempt's result or error stands. */
  async function settle<T>(attempt: () => Promise<T | null>, delays: number[] = SETTLE_MS): Promise<T | null> {
    for (let i = 0; ; i++) {
      const r = await attempt();
      if (r !== null || i >= delays.length) return r;
      await sleep(delays[i]!);
    }
  }

  /** never ours: Watch Later, Liked videos, anything listed before the first write, an id that failed verification */
  const notOurs = new Set<string>(['WL', 'LL', ...(before ?? [])]);
  /** a playlist with `title` that wasn't there before the first write (only with a working listing) */
  const findNew = async (title: string, delays: number[] = SHORT_SETTLE_MS): Promise<string | null> => {
    if (before === null) return null;
    return settle(async () => {
      const fresh = (await listNow()).filter((x) => x.title === title && !notOurs.has(x.id));
      return fresh.length === 1 ? fresh[0]!.id : null;
    }, delays);
  };

  // 3. create, with the first test video, as YouTube's own "new playlist" does
  let id: string | null = null;
  let maybeCreated = false;
  /** created and named by YouTube, but never readable: deleted by its id, reported as a possible leftover */
  let unverified = false;
  let title = TEST_PLAYLIST_TITLE;
  let deleted = false;
  const created = await step('create', async () => {
    let returned: string | null = null;
    let error: unknown = null;
    try {
      returned = (await write(() => p.create(TEST_PLAYLIST_TITLE, [A]))).id;
    } catch (e) {
      error = e; // it may have applied anyway: look for it below
    }
    maybeCreated = error === null || !definitelyNotApplied(error);
    report.findings.createReturnsId = returned !== null;
    if (returned !== null && !notOurs.has(returned)) {
      id = returned;
      return { status: 'pass', detail: `created ${id}` };
    }
    const suspicious = returned !== null ? `the response named ${returned}, which isn't a new playlist; ` : '';
    id = await findNew(TEST_PLAYLIST_TITLE);
    if (id !== null) {
      maybeCreated = true;
      return { status: error ? 'fail' : 'pass', detail: `${suspicious}${error ? `${describeError(error)}; ` : ''}found by title: ${id}` };
    }
    return { status: 'fail', detail: `${suspicious}${error ? describeError(error) : 'no usable playlist id in the response, and it could not be found by title'}` };
  });

  if (id === null) {
    skip(WRITE_STEPS.slice(1), created === 'fail' ? 'the test playlist could not be identified' : 'no playlist');
    return finish();
  }
  const pid: string = id;

  let entries: Entry[] = [];
  const read = async () => {
    const r = await p.read(pid);
    entries = r.entries;
    return r;
  };
  const entryOf = (videoId: string) => entries.find((e) => e.videoId === videoId)?.entryId;
  const order = () => entries.map((e) => e.videoId).join(',');

  /** Reads until `done` holds (YouTube shows a change after a moment); returns the last header read. */
  async function readUntil(done: (h: PlaylistHeader) => boolean, delays: number[] = SETTLE_MS): Promise<PlaylistHeader> {
    let last: PlaylistHeader | null = null;
    await settle(async () => {
      last = (await read()).header;
      return done(last) ? last : null;
    }, delays);
    return last!;
  }

  // 4. verify, before any write to it: the test title and only the first test video
  const isTestPlaylist = (h: PlaylistHeader) => h.title === TEST_PLAYLIST_TITLE && (entries.length > 0 ? order() === A : h.count === 1);
  let neverReadable = false;
  const verified = await step('verify', async () => {
    let header: PlaylistHeader | null = null;
    let waits = 0;
    await settle(async () => {
      try {
        header = (await read()).header;
      } catch (e) {
        if (!isNotFound(e)) throw e;
        waits++;
        return null; // not there yet: a new playlist takes a moment
      }
      return isTestPlaylist(header) ? header : null;
    });
    if (header === null) {
      neverReadable = true;
      return { status: 'fail', detail: `YouTube kept answering "does not exist" for ${pid}: nothing will be written to it` };
    }
    const h: PlaylistHeader = header;
    report.findings.readableAfterCreate = waits === 0 ? 'at once' : `after ${waits} retries`;
    if (isTestPlaylist(h)) return { status: 'pass', detail: `it is the test playlist${waits ? ` (readable after ${waits} retries)` : ''}` };
    return { status: 'fail', detail: `not the test playlist (title "${h.title}", ${h.count} videos): nothing will be written to it` };
  });
  if (verified !== 'pass') {
    if (neverReadable) {
      // named by YouTube's own create answer and not seen before: only ever deleted, never written to
      unverified = true;
    } else {
      notOurs.add(pid);
      id = null;
    }
    skip(WRITE_STEPS.slice(2), 'the created playlist could not be verified');
    return finish();
  }

  // 5. description and read-back
  await step('set-description', async () => {
    await write(() => p.edit(pid, [{ action: 'ACTION_SET_PLAYLIST_DESCRIPTION', playlistDescription: MARKER }]));
    return { status: 'pass', detail: 'description set' };
  });
  await step('read-back', async () => {
    const header = await readUntil((h) => (h.description ?? '').includes(MARKER) && h.count === 1);
    report.findings.header = header;
    const problems = [
      header.title !== TEST_PLAYLIST_TITLE && `title "${header.title}"`,
      !(header.description ?? '').includes(MARKER) && 'marker missing from the description',
      header.count !== 1 && `count ${header.count}`,
    ].filter(Boolean);
    return problems.length === 0
      ? { status: 'pass', detail: `title, marker and count 1 read back; privacy ${header.privacy ?? 'not shown'}` }
      : { status: 'fail', detail: `${problems.join('; ')} (privacy ${header.privacy ?? 'not shown'})` };
  });

  // 6. adds: one, then two in one request
  await step('add-one', async () => {
    const out = await write(() => p.edit(pid, [{ action: 'ACTION_ADD_VIDEO', addedVideoId: B }]));
    report.findings.addReturnsEntryIds = Object.keys(out.addedSetVideoIds).length > 0;
    const header = await readUntil((h) => h.count === 2);
    return header.count === 2 ? { status: 'pass', detail: `count 2, order ${order()}` } : { status: 'fail', detail: `count ${header.count}, order ${order()}` };
  });
  await step('add-batch', async () => {
    await write(() => p.edit(pid, [{ action: 'ACTION_ADD_VIDEO', addedVideoId: C }, { action: 'ACTION_ADD_VIDEO', addedVideoId: D }]));
    const header = await readUntil((h) => h.count === 4);
    return header.count === 4 ? { status: 'pass', detail: `count 4, order ${order()}` } : { status: 'fail', detail: `count ${header.count}, order ${order()}` };
  });

  // 7. reordering
  report.findings.moveBefore = false;
  report.findings.moveAfter = false;
  await step('move-before', async () => {
    const [c, a] = [entryOf(C), entryOf(A)];
    if (!c || !a) return { status: 'skip', detail: 'test videos not visible in the playlist' };
    await write(() => p.edit(pid, [{ action: 'ACTION_MOVE_VIDEO_BEFORE', setVideoId: c, movedSetVideoIdSuccessor: a }]));
    await readUntil(() => order() === [C, A, B, D].join(','));
    report.findings.moveBefore = order() === [C, A, B, D].join(',');
    return report.findings.moveBefore ? { status: 'pass', detail: 'C moved before A' } : { status: 'fail', detail: `order ${order()}` };
  });
  await step('move-after', async () => {
    const [c, a] = [entryOf(C), entryOf(A)];
    if (!c || !a) return { status: 'skip', detail: 'test videos not visible in the playlist' };
    await write(() => p.edit(pid, [{ action: 'ACTION_MOVE_VIDEO_AFTER', setVideoId: c, movedSetVideoIdPredecessor: a }]));
    await readUntil(() => order() === [A, C, B, D].join(','));
    report.findings.moveAfter = order() === [A, C, B, D].join(',');
    return report.findings.moveAfter ? { status: 'pass', detail: 'C moved after A' } : { status: 'fail', detail: `order ${order()}` };
  });

  // 8. duplicate add (only when the playlist's videos can be seen: otherwise there's nothing to compare)
  await step('add-duplicate', async () => {
    if (!entryOf(A)) return { status: 'skip', detail: 'the playlist’s videos are not visible' };
    const known = new Set(entries.map((e) => e.entryId));
    await write(() => p.edit(pid, [{ action: 'ACTION_ADD_VIDEO', addedVideoId: A }]));
    const copies = () => entries.filter((e) => e.videoId === A && !known.has(e.entryId));
    await readUntil(() => copies().length > 0, SHORT_SETTLE_MS); // YouTube may refuse the copy: wait less
    const extra = copies();
    report.findings.duplicateAdds = extra.length > 0;
    if (extra.length === 0) return { status: 'pass', detail: 'YouTube did not add a second copy' };
    await write(() => p.edit(pid, extra.map((e) => ({ action: 'ACTION_REMOVE_VIDEO', setVideoId: e.entryId }))));
    await readUntil(() => entries.filter((e) => e.videoId === A).length === 1);
    return entries.filter((e) => e.videoId === A).length === 1
      ? { status: 'pass', detail: 'YouTube added a second copy; it was removed again' }
      : { status: 'fail', detail: `the second copy could not be removed (order ${order()})` };
  });

  // 9–10. remove one, rename
  await step('remove-one', async () => {
    const b = entryOf(B);
    if (!b) return { status: 'skip', detail: 'video B not visible in the playlist' };
    const countBefore = entries.length;
    await write(() => p.edit(pid, [{ action: 'ACTION_REMOVE_VIDEO', setVideoId: b }]));
    const header = await readUntil(() => !entryOf(B));
    return header.count === countBefore - 1 && !entryOf(B)
      ? { status: 'pass', detail: `count ${header.count}` }
      : { status: 'fail', detail: `count ${header.count}, order ${order()}` };
  });
  await step('rename', async () => {
    await write(() => p.edit(pid, [{ action: 'ACTION_SET_PLAYLIST_NAME', playlistName: RENAMED_TITLE }]));
    title = RENAMED_TITLE;
    const header = await readUntil((h) => h.title === RENAMED_TITLE);
    if (header.title !== null) title = header.title;
    return header.title === RENAMED_TITLE ? { status: 'pass', detail: 'renamed' } : { status: 'fail', detail: `title "${header.title}"` };
  });

  // 11. delete
  await step('delete', async () => {
    const out = await write(() => p.deletePlaylist(pid));
    report.findings.deleteStatus = out.status;
    const check = await confirmGone(pid);
    report.findings.readAfterDelete = check.detail;
    if (!check.gone) return { status: 'fail', detail: `not confirmed deleted: ${check.detail}` };
    deleted = true;
    return { status: 'pass', detail: `deleted; reading it now fails (${check.detail})` };
  });

  return finish();

  /** Gone only when a read says it doesn't exist (not a rate limit, logout, network or server error) and,
   *  when a listing works, the listing no longer has it. Both are retried while YouTube catches up. */
  async function confirmGone(target: string): Promise<{ gone: boolean; detail: string }> {
    let detail = 'not checked';
    const gone = await settle(async () => {
      try {
        await p.read(target);
        detail = 'still readable';
        return null;
      } catch (e) {
        detail = inconclusive(e) ? `couldn’t check: ${describeError(e)}` : describeError(e);
        if (inconclusive(e)) return null;
      }
      if (before !== null) {
        try {
          if ((await listNow()).some((x) => x.id === target)) {
            detail = 'still listed';
            return null;
          }
        } catch (e2) {
          detail = `couldn’t check the listing: ${describeError(e2)}`;
          return null;
        }
      }
      return detail;
    });
    return gone === null ? { gone: false, detail } : { gone: true, detail: gone };
  }

  async function finish(): Promise<PlaylistTestReport> {
    if (!maybeCreated || deleted) return report;
    await step('cleanup', async () => {
      if (unverified && id !== null) {
        try {
          await write(() => p.deletePlaylist(id!));
        } catch {
          // reported below either way
        }
        report.leftoverPlaylist = { id, title };
        return {
          status: 'fail',
          detail: `deleted ${id} by its id, but YouTube never showed it, so this can't be confirmed; please check your YouTube library for “${title}”`,
        };
      }
      const target = id ?? (await findNew(TEST_PLAYLIST_TITLE).catch(() => null));
      if (target === null) {
        report.leftoverPlaylist = { id: null, title };
        return { status: 'fail', detail: `could not identify the test playlist; please delete “${title}” from your YouTube library` };
      }
      try {
        await write(() => p.deletePlaylist(target));
      } catch {
        // checked below
      }
      const check = await confirmGone(target);
      if (check.gone) return { status: 'pass', detail: 'test playlist deleted' };
      report.leftoverPlaylist = { id: target, title };
      return { status: 'fail', detail: `${check.detail}; please delete “${title}” from your YouTube library` };
    });
    return report;
  }
}
