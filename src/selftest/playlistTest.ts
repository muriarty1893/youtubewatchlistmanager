// Live playlist test against the user's account (spec: lists-as-playlists §5).
//
// Safety rules:
// - Only the playlist this run created is ever changed: the id `create` returned, or else a
//   playlist found afterwards with the exact test title that was absent from the listing taken
//   before the first write. Without a working listing, nothing is looked up by title.
// - Cleanup runs whenever a write happened and the delete step didn't pass, and anything it can't
//   confirm gone is named in the report instead of passing.

import { serializeError } from '../youtube/errors';
import type { SessionStatus } from '../youtube/transport';
import type { Entry } from '../youtube/types';
import type { PlaylistProbe, PlaylistSummary } from './playlistProbe';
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
const WRITE_STEPS = ['create', 'set-description', 'read-back', 'add-one', 'add-batch', 'move-before', 'move-after', 'add-duplicate', 'remove-one', 'rename', 'delete'] as const;

const describeError = (e: unknown) => {
  const s = serializeError(e);
  return `${s.name}: ${s.message}`;
};

export async function runPlaylistTest(d: PlaylistTestDeps): Promise<PlaylistTestReport> {
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const writeDelayMs = d.writeDelayMs ?? 1000;
  const p = d.probe;
  const [A, B, C] = TEST_VIDEO_CANDIDATES;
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

  /** a playlist with `title` that wasn't there before the first write (only with a working listing) */
  const findNew = async (title: string): Promise<string | null> => {
    if (before === null) return null;
    const now = listings.saveDialog ? await p.listViaSaveDialog(A) : await p.listViaLibrary();
    const fresh = now.filter((x) => x.title === title && !before.has(x.id));
    return fresh.length === 1 ? fresh[0]!.id : null;
  };

  // 3. create
  let id: string | null = null;
  let title = TEST_PLAYLIST_TITLE;
  let deleted = false;
  const created = await step('create', async () => {
    let returned: string | null = null;
    let error: unknown = null;
    try {
      returned = (await write(() => p.create(TEST_PLAYLIST_TITLE))).id;
    } catch (e) {
      error = e; // it may have applied anyway: look for it below
    }
    report.findings.createReturnsId = returned !== null;
    if (returned !== null) {
      id = returned;
      return { status: 'pass', detail: `created ${id}` };
    }
    id = await findNew(TEST_PLAYLIST_TITLE);
    if (id !== null) return { status: error ? 'fail' : 'pass', detail: `${error ? `${describeError(error)}; ` : ''}found by title: ${id}` };
    return { status: 'fail', detail: error ? describeError(error) : 'no playlist id in the response, and it could not be found by title' };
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

  // 4–5. description and read-back
  await step('set-description', async () => {
    await write(() => p.edit(pid, [{ action: 'ACTION_SET_PLAYLIST_DESCRIPTION', playlistDescription: MARKER }]));
    return { status: 'pass', detail: 'description set' };
  });
  await step('read-back', async () => {
    const { header } = await read();
    report.findings.header = header;
    const problems = [
      header.title !== TEST_PLAYLIST_TITLE && `title "${header.title}"`,
      !(header.description ?? '').includes(MARKER) && 'marker missing from the description',
      header.count !== 0 && `count ${header.count}`,
    ].filter(Boolean);
    return problems.length === 0
      ? { status: 'pass', detail: `title, marker and count 0 read back; privacy ${header.privacy ?? 'not shown'}` }
      : { status: 'fail', detail: `${problems.join('; ')} (privacy ${header.privacy ?? 'not shown'})` };
  });

  // 6. adds
  await step('add-one', async () => {
    const out = await write(() => p.edit(pid, [{ action: 'ACTION_ADD_VIDEO', addedVideoId: A }]));
    report.findings.addReturnsEntryIds = Object.keys(out.addedSetVideoIds).length > 0;
    const { header } = await read();
    return header.count === 1 && entryOf(A) ? { status: 'pass', detail: 'count 1' } : { status: 'fail', detail: `count ${header.count}, order ${order()}` };
  });
  await step('add-batch', async () => {
    await write(() => p.edit(pid, [{ action: 'ACTION_ADD_VIDEO', addedVideoId: B }, { action: 'ACTION_ADD_VIDEO', addedVideoId: C }]));
    const { header } = await read();
    return header.count === 3 ? { status: 'pass', detail: `count 3, order ${order()}` } : { status: 'fail', detail: `count ${header.count}, order ${order()}` };
  });

  // 7. reordering
  report.findings.moveBefore = false;
  report.findings.moveAfter = false;
  await step('move-before', async () => {
    const [c, a] = [entryOf(C), entryOf(A)];
    if (!c || !a) return { status: 'skip', detail: 'test videos not in the playlist' };
    await write(() => p.edit(pid, [{ action: 'ACTION_MOVE_VIDEO_BEFORE', setVideoId: c, movedSetVideoIdSuccessor: a }]));
    await read();
    report.findings.moveBefore = order() === [C, A, B].join(',');
    return report.findings.moveBefore ? { status: 'pass', detail: 'C moved before A' } : { status: 'fail', detail: `order ${order()}` };
  });
  await step('move-after', async () => {
    const [c, a] = [entryOf(C), entryOf(A)];
    if (!c || !a) return { status: 'skip', detail: 'test videos not in the playlist' };
    await write(() => p.edit(pid, [{ action: 'ACTION_MOVE_VIDEO_AFTER', setVideoId: c, movedSetVideoIdPredecessor: a }]));
    await read();
    report.findings.moveAfter = order() === [A, C, B].join(',');
    return report.findings.moveAfter ? { status: 'pass', detail: 'C moved after A' } : { status: 'fail', detail: `order ${order()}` };
  });

  // 8. duplicate add
  await step('add-duplicate', async () => {
    const known = new Set(entries.map((e) => e.entryId));
    await write(() => p.edit(pid, [{ action: 'ACTION_ADD_VIDEO', addedVideoId: A }]));
    await read();
    const extra = entries.filter((e) => e.videoId === A && !known.has(e.entryId));
    report.findings.duplicateAdds = extra.length > 0;
    if (extra.length === 0) return { status: 'pass', detail: 'YouTube did not add a second copy' };
    await write(() => p.edit(pid, extra.map((e) => ({ action: 'ACTION_REMOVE_VIDEO', setVideoId: e.entryId }))));
    await read();
    return entries.filter((e) => e.videoId === A).length === 1
      ? { status: 'pass', detail: 'YouTube added a second copy; it was removed again' }
      : { status: 'fail', detail: `the second copy could not be removed (order ${order()})` };
  });

  // 9–10. remove one, rename
  await step('remove-one', async () => {
    const b = entryOf(B);
    if (!b) return { status: 'skip', detail: 'video B not in the playlist' };
    const countBefore = entries.length;
    await write(() => p.edit(pid, [{ action: 'ACTION_REMOVE_VIDEO', setVideoId: b }]));
    const { header } = await read();
    return header.count === countBefore - 1 && !entryOf(B)
      ? { status: 'pass', detail: `count ${header.count}` }
      : { status: 'fail', detail: `count ${header.count}, order ${order()}` };
  });
  await step('rename', async () => {
    await write(() => p.edit(pid, [{ action: 'ACTION_SET_PLAYLIST_NAME', playlistName: RENAMED_TITLE }]));
    title = RENAMED_TITLE;
    const { header } = await read();
    if (header.title !== null) title = header.title;
    return header.title === RENAMED_TITLE ? { status: 'pass', detail: 'renamed' } : { status: 'fail', detail: `title "${header.title}"` };
  });

  // 11. delete
  const confirmGone = async (): Promise<string | null> => {
    try {
      await p.read(pid);
      return null;
    } catch (e) {
      return describeError(e);
    }
  };
  await step('delete', async () => {
    const out = await write(() => p.deletePlaylist(pid));
    const gone = await confirmGone();
    report.findings.deleteStatus = out.status;
    report.findings.readAfterDelete = gone;
    if (gone === null) return { status: 'fail', detail: 'still readable after delete' };
    deleted = true;
    return { status: 'pass', detail: `deleted; reading it now fails (${gone})` };
  });

  return finish();

  async function finish(): Promise<PlaylistTestReport> {
    if (writes > 0 && !deleted) {
      await step('cleanup', async () => {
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
        try {
          await p.read(target);
        } catch {
          return { status: 'pass', detail: 'test playlist deleted' };
        }
        report.leftoverPlaylist = { id: target, title };
        return { status: 'fail', detail: `please delete “${title}” from your YouTube library` };
      });
    }
    return report;
  }
}
