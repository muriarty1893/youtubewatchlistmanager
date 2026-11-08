// Live self-test against the user's real Watch Later (spec §7.1).
// Safety: it only ever removes entries of test videos that were NOT in Watch Later when
// the test started, and it cleans up after itself even when a step fails.

import type { WatchLaterApi } from '../youtube/api';
import { WlmError, serializeError } from '../youtube/errors';
import { loadAll } from '../youtube/loadAll';
import type { SessionStatus } from '../youtube/transport';
import type { Entry } from '../youtube/types';

export const TEST_VIDEO_CANDIDATES = [
  'jNQXAC9IVRw',
  'dQw4w9WgXcQ',
  '9bZkp7q19f0',
  'kJQP7kiw5Fk',
  'OPf0YbXqDm0',
  'RgKAFK5djSk',
] as const;

export interface SelfTestStep {
  name: string;
  status: 'pass' | 'fail' | 'skip' | 'info';
  detail: string;
  ms: number;
}

export interface SelfTestReport {
  startedAt: string;
  session: SessionStatus | null;
  steps: SelfTestStep[];
  findings: Record<string, unknown>;
  /** videoIds of test videos that could not be removed again */
  leftovers: string[];
}

export interface SelfTestDeps {
  api: WatchLaterApi;
  getStatus: () => Promise<SessionStatus>;
  log: (line: string) => void;
  sleep?: (ms: number) => Promise<void>;
  writeDelayMs?: number;
}

const WRITE_STEPS = ['add-one', 'remove-one', 'remove-again', 'add-batch', 'add-duplicate', 'remove-batch'] as const;

type StepResult = { status: SelfTestStep['status']; detail: string };

const describeError = (e: unknown) => {
  const s = serializeError(e);
  return `${s.name}: ${s.message}`;
};

export async function runSelfTest(d: SelfTestDeps): Promise<SelfTestReport> {
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const writeDelayMs = d.writeDelayMs ?? 1000;
  const report: SelfTestReport = {
    startedAt: new Date().toISOString(),
    session: null,
    steps: [],
    findings: {},
    leftovers: [],
  };
  const f = report.findings;

  // entryId → videoId for every entry we've seen; the removal guard relies on it.
  const entryVideo = new Map<string, string>();
  const remember = (entries: Entry[]) => {
    for (const e of entries) entryVideo.set(e.entryId, e.videoId);
    return entries;
  };

  let chosen: string[] = [];
  let addedAnything = false;
  let writes = 0;

  const write = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (writes > 0) await sleep(writeDelayMs);
    writes++;
    return fn();
  };

  const guardedRemove = (entryIds: string[]) => {
    for (const id of entryIds) {
      const videoId = entryVideo.get(id);
      if (videoId === undefined || !chosen.includes(videoId)) {
        throw new WlmError('Unknown', `Safety guard: refusing to remove entry ${id}, which is not a test video.`);
      }
    }
    return write(() => d.api.removeEntries(entryIds));
  };

  const fullLoad = async () => remember((await loadAll(d.api, { showUnavailable: false, sleep })).entries);

  const firstPage = async () => {
    const page = await d.api.loadPage({ continuation: null, startPosition: 0 });
    remember(page.entries);
    if (page.totalCount === null) throw new WlmError('YouTubeFormatChanged', 'First page has no count.');
    return { count: page.totalCount, entries: page.entries };
  };

  /** All entries of `videoIds`, looking at the first page first and loading everything if needed. */
  const locate = async (videoIds: string[]): Promise<Entry[]> => {
    const first = await firstPage();
    const onFirst = first.entries.filter((e) => videoIds.includes(e.videoId));
    if (videoIds.every((v) => onFirst.some((e) => e.videoId === v))) return onFirst;
    return (await fullLoad()).filter((e) => videoIds.includes(e.videoId));
  };

  const record = (name: string, r: StepResult, started: number) => {
    report.steps.push({ name, status: r.status, detail: r.detail, ms: Date.now() - started });
    d.log(`[${r.status.toUpperCase()}] ${name}: ${r.detail}`);
    return r.status;
  };

  const step = async (name: string, fn: () => Promise<StepResult>) => {
    const started = Date.now();
    d.log(`… ${name}`);
    try {
      return record(name, await fn(), started);
    } catch (e) {
      return record(name, { status: 'fail', detail: describeError(e) }, started);
    }
  };

  const skip = (name: string, detail: string) => record(name, { status: 'skip', detail }, Date.now());

  try {
    // 1. session
    const sessionStatus = await step('session', async () => {
      const s = await d.getStatus();
      report.session = s;
      if (!s.loggedIn) return { status: 'fail', detail: 'Not logged in to YouTube in this tab.' };
      return { status: 'pass', detail: `logged in (account #${s.authUser}, client ${s.clientVersion}, hl=${s.hl})` };
    });
    if (sessionStatus !== 'pass') return report;

    // 2. load-all
    const initialVideoIds = new Set<string>();
    let before = 0;
    let showUnavailableParams: string | null = null;
    const loadStatus = await step('load-all', async () => {
      const t0 = Date.now();
      let lastLogged = 0;
      const r = await loadAll(d.api, {
        showUnavailable: false,
        sleep,
        onProgress: (loaded, total) => {
          if (loaded - lastLogged >= 500 || loaded >= total) {
            lastLogged = loaded;
            d.log(`  loaded ${loaded} / ${total}`);
          }
        },
      });
      remember(r.entries);
      for (const e of r.entries) initialVideoIds.add(e.videoId);
      before = r.totalCount;
      showUnavailableParams = r.showUnavailableParams;
      Object.assign(f, {
        total: r.totalCount,
        parsed: r.entries.length,
        pages: r.pages,
        loadMs: Date.now() - t0,
        hiddenUnavailableNotice: r.hiddenUnavailableNotice,
        showUnavailableParams: r.showUnavailableParams,
      });
      const detail = `parsed ${r.entries.length} of ${r.totalCount} in ${r.pages} pages`;
      // A mismatch is expected when YouTube hides unavailable videos but still counts them;
      // later steps only compare counts relative to this baseline, so it doesn't block them.
      return r.countMatches ? { status: 'pass', detail } : { status: 'info', detail: `${detail} (count mismatch)` };
    });
    if (loadStatus === 'fail') return report;

    // 3. load-unavailable (read-only; failure doesn't block the write steps)
    if (showUnavailableParams === null) {
      skip('load-unavailable', 'YouTube offered no "show unavailable videos" option');
    } else {
      await step('load-unavailable', async () => {
        const r = await loadAll(d.api, { showUnavailable: true, sleep });
        remember(r.entries);
        for (const e of r.entries) initialVideoIds.add(e.videoId);
        const unavailable = r.entries.filter((e) => !e.available).length;
        Object.assign(f, { unavailableParsed: r.entries.length, unavailableCount: unavailable, unavailableTotal: r.totalCount });
        return { status: 'pass', detail: `parsed ${r.entries.length} of ${r.totalCount}, ${unavailable} unavailable` };
      });
    }

    // 4. pick-test-videos
    chosen = TEST_VIDEO_CANDIDATES.filter((v) => !initialVideoIds.has(v)).slice(0, 3);
    f.chosen = chosen;
    if (chosen.length < 3) {
      chosen = [];
      skip('pick-test-videos', 'fewer than 3 test videos are absent from your Watch Later; nothing was changed');
      for (const s of WRITE_STEPS) skip(s, 'no test videos available');
      return report;
    }
    record('pick-test-videos', { status: 'pass', detail: chosen.join(', ') }, Date.now());
    // A is used alone first; the batch reuses A (already removed by then) plus B and C.
    const [A, B] = [chosen[0]!, chosen[1]!];
    const batch = [...chosen];

    let aEntryId = '';
    const writeSteps: Array<[(typeof WRITE_STEPS)[number], () => Promise<StepResult>]> = [
      [
        'add-one',
        async () => {
          addedAnything = true; // set before the call: a timed-out add may still have applied
          const out = await write(() => d.api.addVideos([A]));
          f.addReturnsSetVideoId = A in out.addedSetVideoIds;
          const { count } = await firstPage();
          f.countImmediate = count === before + 1;
          const found = await locate([A]);
          if (found.length === 0) return { status: 'fail', detail: 'YouTube said OK but the video is not in the list' };
          aEntryId = found[0]!.entryId;
          f.addedAt = found[0]!.position === 0 ? 'top' : `position:${found[0]!.position}`;
          return { status: 'pass', detail: `added at ${String(f.addedAt)}, count ${count} (expected ${before + 1})` };
        },
      ],
      [
        'remove-one',
        async () => {
          await guardedRemove([aEntryId]);
          const { count } = await firstPage();
          return count === before
            ? { status: 'pass', detail: `count back to ${count}` }
            : { status: 'fail', detail: `count is ${count}, expected ${before}` };
        },
      ],
      [
        'remove-again',
        async () => {
          try {
            await guardedRemove([aEntryId]);
            f.removeAgain = 'ok';
          } catch (e) {
            const s = serializeError(e);
            f.removeAgain = s.name === 'Rejected' ? `rejected:${String(s.details?.status)}` : `error:${s.name}`;
          }
          return { status: 'info', detail: `removing an already-removed entry → ${String(f.removeAgain)}` };
        },
      ],
      [
        'add-batch',
        async () => {
          await write(() => d.api.addVideos(batch));
          f.batchAddOk = true;
          const found = await locate(batch);
          const missing = batch.filter((v) => !found.some((e) => e.videoId === v));
          if (missing.length > 0) return { status: 'fail', detail: `not in list after adding: ${missing.join(', ')}` };
          const { count } = await firstPage();
          return count === before + 3
            ? { status: 'pass', detail: `3 videos added in one request, count ${count}` }
            : { status: 'fail', detail: `count is ${count}, expected ${before + 3}` };
        },
      ],
      [
        'add-duplicate',
        async () => {
          try {
            await write(() => d.api.addVideos([B]));
            const entriesOfB = (await locate([B])).filter((e) => e.videoId === B);
            f.addDuplicate = entriesOfB.length > 1 ? 'creates-duplicate' : 'no-op';
          } catch (e) {
            const s = serializeError(e);
            f.addDuplicate = s.name === 'Rejected' ? 'rejected' : `error:${s.name}`;
          }
          return { status: 'info', detail: `adding a video that's already there → ${String(f.addDuplicate)}` };
        },
      ],
      [
        'remove-batch',
        async () => {
          const targets = (await locate(batch)).map((e) => e.entryId);
          await guardedRemove(targets);
          f.batchRemoveOk = true;
          const { count } = await firstPage();
          return count === before
            ? { status: 'pass', detail: `${targets.length} entries removed in one request, count back to ${count}` }
            : { status: 'fail', detail: `count is ${count}, expected ${before}` };
        },
      ],
    ];

    let failed = false;
    for (const [name, fn] of writeSteps) {
      if (failed) {
        skip(name, 'skipped after an earlier failure');
        continue;
      }
      if ((await step(name, fn)) === 'fail') failed = true;
    }
    return report;
  } finally {
    if (addedAnything) await cleanup();
  }

  async function cleanup(): Promise<void> {
    await step('cleanup', async () => {
      let present: Entry[];
      try {
        present = (await fullLoad()).filter((e) => chosen.includes(e.videoId));
      } catch (e) {
        report.leftovers = [...chosen];
        return { status: 'fail', detail: `couldn't check for leftover test videos: ${describeError(e)}` };
      }
      if (present.length > 0) {
        try {
          await guardedRemove(present.map((e) => e.entryId));
        } catch {
          for (const e of present) {
            try {
              await guardedRemove([e.entryId]);
            } catch {
              // reported below via the re-check
            }
          }
        }
        try {
          present = (await fullLoad()).filter((e) => chosen.includes(e.videoId));
        } catch (e) {
          report.leftovers = [...new Set(present.map((x) => x.videoId))];
          return { status: 'fail', detail: `couldn't re-check after cleanup: ${describeError(e)}` };
        }
      }
      report.leftovers = [...new Set(present.map((e) => e.videoId))];
      return report.leftovers.length === 0
        ? { status: 'pass', detail: 'no test videos left in Watch Later' }
        : { status: 'fail', detail: `still in Watch Later, please remove by hand: ${report.leftovers.join(', ')}` };
    });
  }
}
