// Live self-test against the user's real Watch Later (spec §7.1).
//
// Safety rules:
// - Writes only happen when every entry YouTube counts was actually loaded, so the set of
//   pre-existing entries is complete.
// - Removal is only ever allowed for entries the test added: never an entry seen before the
//   first write, and only entries of the chosen test videos or ids YouTube returned for our adds.
// - Cleanup always runs after any write, removes by returned ids as well as by what reads show,
//   and reports anything it can't confirm as "might still be there" instead of passing.

import type { WatchLaterApi } from '../youtube/api';
import { WlmError, formatChanged, serializeError } from '../youtube/errors';
import { loadAll } from '../youtube/loadAll';
import { parseCountText } from '../youtube/parse';
import type { SessionStatus } from '../youtube/transport';
import type { EditOutcome, Entry } from '../youtube/types';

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
  /** test videos confirmed still in Watch Later after cleanup */
  leftovers: string[];
  /** test videos that might still be in Watch Later: cleanup couldn't confirm either way */
  unconfirmed: string[];
}

export interface SelfTestDeps {
  api: WatchLaterApi;
  getStatus: () => Promise<SessionStatus>;
  log: (line: string) => void;
  sleep?: (ms: number) => Promise<void>;
  writeDelayMs?: number;
  pollIntervalMs?: number;
  cleanupWaitMs?: number;
}

const WRITE_STEPS = ['add-one', 'remove-one', 'remove-again', 'add-batch', 'add-duplicate', 'remove-batch'] as const;
const POLL_ATTEMPTS = 5;
const CLEANUP_ROUNDS = 4;

type StepResult = { status: SelfTestStep['status']; detail: string };

const describeError = (e: unknown) => {
  const s = serializeError(e);
  return `${s.name}: ${s.message}`;
};

/** An error after which the write definitely did not happen. Anything else might have applied. */
const definitelyNotApplied = (e: unknown) =>
  e instanceof WlmError && (e.name === 'Rejected' || e.name === 'NotLoggedIn' || e.name === 'RateLimited');

const noticeCount = (notice: string | null): number => {
  if (notice === null) return 0;
  try {
    return parseCountText(notice);
  } catch {
    return 0;
  }
};

export async function runSelfTest(d: SelfTestDeps): Promise<SelfTestReport> {
  const sleep = d.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const writeDelayMs = d.writeDelayMs ?? 1000;
  const pollIntervalMs = d.pollIntervalMs ?? 2000;
  const cleanupWaitMs = d.cleanupWaitMs ?? 5000;
  const report: SelfTestReport = {
    startedAt: new Date().toISOString(),
    session: null,
    steps: [],
    findings: {},
    leftovers: [],
    unconfirmed: [],
  };
  const f = report.findings;
  const lagMs: Record<string, number> = {};

  let chosen: string[] = [];
  let writesStarted = false;
  let writes = 0;
  /** entryIds seen before the first write: never removable */
  const preexisting = new Set<string>();
  const entryVideo = new Map<string, string>();
  /** setVideoId → videoId, as returned by YouTube for our adds (never a pre-existing id) */
  const returnedIds = new Map<string, string>();
  const confirmedRemoved = new Set<string>();
  /** videos with an add that might have applied */
  const attempted = new Set<string>();
  /** videos whose added entry showed up in a read */
  const seenAdded = new Set<string>();

  const isOurs = (e: Entry) => chosen.includes(e.videoId) && !preexisting.has(e.entryId);

  const remember = (entries: Entry[]) => {
    for (const e of entries) {
      entryVideo.set(e.entryId, e.videoId);
      if (!writesStarted) preexisting.add(e.entryId);
      else if (isOurs(e)) seenAdded.add(e.videoId);
    }
    return entries;
  };

  const write = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (writes > 0) await sleep(writeDelayMs);
    writes++;
    writesStarted = true;
    return fn();
  };

  const addVideos = async (videoIds: string[]): Promise<EditOutcome> => {
    const newlyAttempted = videoIds.filter((v) => !attempted.has(v));
    for (const v of videoIds) attempted.add(v);
    try {
      const out = await write(() => d.api.addVideos(videoIds));
      for (const [videoId, setVideoId] of Object.entries(out.addedSetVideoIds)) {
        if (preexisting.has(setVideoId)) {
          f.addReturnedExistingEntry = true; // never trust it for removal
          continue;
        }
        returnedIds.set(setVideoId, videoId);
        entryVideo.set(setVideoId, videoId);
      }
      return out;
    } catch (e) {
      if (definitelyNotApplied(e)) for (const v of newlyAttempted) attempted.delete(v);
      throw e;
    }
  };

  const guardedRemove = async (entryIds: string[]): Promise<EditOutcome> => {
    for (const id of entryIds) {
      const allowed = !preexisting.has(id) && (returnedIds.has(id) || chosen.includes(entryVideo.get(id) ?? ''));
      if (!allowed) {
        throw new WlmError('Unknown', `Safety guard: refusing to remove entry ${id}, which the test did not add.`);
      }
    }
    const out = await write(() => d.api.removeEntries(entryIds));
    for (const id of entryIds) confirmedRemoved.add(id);
    return out;
  };

  const fullLoad = async () => remember((await loadAll(d.api, { showUnavailable: false, sleep })).entries);

  const firstPage = async () => {
    const page = await d.api.loadPage({ continuation: null, startPosition: 0 });
    remember(page.entries);
    if (page.totalCount === null) throw formatChanged('totalCount', 'first page has no count');
    return { count: page.totalCount, entries: page.entries };
  };

  const poll = async (check: () => Promise<boolean>, attempts = POLL_ATTEMPTS) => {
    for (let i = 0; i < attempts; i++) {
      if (i > 0) await sleep(pollIntervalMs);
      if (await check()) return { ok: true, waitedMs: i * pollIntervalMs };
    }
    return { ok: false, waitedMs: (attempts - 1) * pollIntervalMs };
  };

  /** Re-reads the first page until the count (and optional entry check) match. */
  const waitForCount = async (expected: number, extra?: (entries: Entry[]) => boolean) => {
    let first: number | null = null;
    let last = -1;
    const r = await poll(async () => {
      const p = await firstPage();
      first ??= p.count;
      last = p.count;
      return p.count === expected && (extra === undefined || extra(p.entries));
    });
    return { ...r, first, last };
  };

  /** Our entries of `videoIds`: first page if all are there, otherwise a full load. */
  const findOurs = async (videoIds: string[]) => {
    const p = await firstPage();
    const onFirst = p.entries.filter((e) => isOurs(e) && videoIds.includes(e.videoId));
    if (videoIds.every((v) => onFirst.some((e) => e.videoId === v))) return { entries: onFirst, viaFullLoad: false };
    return { entries: (await fullLoad()).filter((e) => isOurs(e) && videoIds.includes(e.videoId)), viaFullLoad: true };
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
    let parsed = 0;
    let loadMatches = false;
    let unavailableMatches = false;
    let showUnavailableParams: string | null = null;
    let hiddenNotice: string | null = null;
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
      parsed = r.entries.length;
      loadMatches = r.countMatches;
      showUnavailableParams = r.showUnavailableParams;
      hiddenNotice = r.hiddenUnavailableNotice;
      Object.assign(f, {
        total: r.totalCount,
        parsed: r.entries.length,
        pages: r.pages,
        loadMs: Date.now() - t0,
        hiddenUnavailableNotice: r.hiddenUnavailableNotice,
        showUnavailableParams: r.showUnavailableParams,
        entriesWithoutBylineOrLength: r.entries.filter((e) => e.channelName === null && e.durationSec === null).length,
      });
      const detail = `parsed ${r.entries.length} of ${r.totalCount} in ${r.pages} pages`;
      return r.countMatches ? { status: 'pass', detail } : { status: 'info', detail: `${detail} (count mismatch)` };
    });
    if (loadStatus === 'fail') return report;

    // 3. load-unavailable (read-only; failure doesn't block anything by itself)
    if (showUnavailableParams === null) {
      skip('load-unavailable', 'YouTube offered no "show unavailable videos" option');
    } else {
      await step('load-unavailable', async () => {
        const r = await loadAll(d.api, { showUnavailable: true, sleep });
        remember(r.entries);
        for (const e of r.entries) initialVideoIds.add(e.videoId);
        unavailableMatches = r.countMatches;
        const unavailable = r.entries.filter((e) => !e.available).length;
        Object.assign(f, {
          unavailableParsed: r.entries.length,
          unavailableCount: unavailable,
          unavailableTotal: r.totalCount,
        });
        return { status: 'pass', detail: `parsed ${r.entries.length} of ${r.totalCount}, ${unavailable} unavailable` };
      });
    }

    // Writes are only safe if every counted entry is known to us.
    const hidden = noticeCount(hiddenNotice);
    const fullyLoaded = loadMatches || unavailableMatches || (hidden > 0 && parsed + hidden === before);
    f.listFullyLoaded = fullyLoaded;
    if (!fullyLoaded) {
      skip(
        'pick-test-videos',
        `your list didn't fully load (parsed ${parsed} of ${before}), so the add/remove checks were skipped. Nothing was changed.`,
      );
      for (const s of WRITE_STEPS) skip(s, 'list did not fully load');
      return report;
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
    let aOnFirstPage = false;
    const writeSteps: Array<[(typeof WRITE_STEPS)[number], () => Promise<StepResult>]> = [
      [
        'add-one',
        async () => {
          const out = await addVideos([A]);
          f.addReturnsSetVideoId = A in out.addedSetVideoIds;
          const c = await waitForCount(before + 1);
          f.countImmediate = c.first === before + 1;
          lagMs.addOne = c.waitedMs;
          const found = await findOurs([A]);
          const entry = found.entries[0];
          if (entry !== undefined) {
            aEntryId = entry.entryId;
            aOnFirstPage = !found.viaFullLoad;
            f.addedAt = entry.position === 0 ? 'top' : `position:${entry.position}`;
          }
          if (!c.ok) return { status: 'fail', detail: `count stayed at ${c.last}, expected ${before + 1}` };
          if (entry === undefined) return { status: 'fail', detail: 'YouTube said OK but the video never showed up' };
          return { status: 'pass', detail: `added at ${String(f.addedAt)}, count ${c.last}` };
        },
      ],
      [
        'remove-one',
        async () => {
          await guardedRemove([aEntryId]);
          const c = await waitForCount(before, (entries) => !entries.some((e) => e.entryId === aEntryId));
          lagMs.removeOne = c.waitedMs;
          if (!c.ok) {
            return { status: 'fail', detail: `count is ${c.last} (expected ${before}) or the entry is still listed` };
          }
          if (!aOnFirstPage && (await fullLoad()).some((e) => e.entryId === aEntryId)) {
            return { status: 'fail', detail: 'YouTube said OK but the entry is still in the list' };
          }
          return { status: 'pass', detail: `entry gone, count back to ${c.last}` };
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
          await addVideos(batch);
          f.batchAddOk = true;
          const c = await waitForCount(before + 3);
          lagMs.addBatch = c.waitedMs;
          const found = await findOurs(batch);
          const missing = batch.filter((v) => !found.entries.some((e) => e.videoId === v));
          if (!c.ok) return { status: 'fail', detail: `count is ${c.last}, expected ${before + 3}` };
          if (missing.length > 0) return { status: 'fail', detail: `not in the list after adding: ${missing.join(', ')}` };
          return { status: 'pass', detail: `3 videos added in one request, count ${c.last}` };
        },
      ],
      [
        'add-duplicate',
        async () => {
          try {
            await addVideos([B]);
            let changed = false;
            await poll(async () => {
              changed = (await firstPage()).count !== before + 3;
              return changed;
            }, 3);
            const entriesOfB = (await fullLoad()).filter((e) => isOurs(e) && e.videoId === B).length;
            f.addDuplicateEntries = entriesOfB;
            f.addDuplicate = entriesOfB > 1 ? 'creates-duplicate' : changed ? 'count-changed-but-not-seen' : 'no-op';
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
          const targets = (await fullLoad()).filter(isOurs).map((e) => e.entryId);
          if (targets.length < 3) {
            return { status: 'fail', detail: `found only ${targets.length} of the test entries to remove` };
          }
          await guardedRemove(targets);
          f.batchRemoveOk = true;
          const c = await waitForCount(before);
          lagMs.removeBatch = c.waitedMs;
          if (!c.ok) return { status: 'fail', detail: `count is ${c.last}, expected ${before}` };
          const left = (await fullLoad()).filter((e) => targets.includes(e.entryId));
          if (left.length > 0) return { status: 'fail', detail: `${left.length} removed entries are still listed` };
          return { status: 'pass', detail: `${targets.length} entries removed in one request, count back to ${c.last}` };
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
    f.lagMs = lagMs;
    if (writesStarted) await cleanup();
  }

  async function cleanup(): Promise<void> {
    await step('cleanup', async () => {
      let present: Entry[] | null = null;
      let settled = false;
      for (let round = 0; round < CLEANUP_ROUNDS && !settled; round++) {
        if (round > 0) await sleep(cleanupWaitMs);
        try {
          present = (await fullLoad()).filter(isOurs);
        } catch {
          present = null;
          continue;
        }
        const unremovedReturned = [...returnedIds.keys()].filter((id) => !confirmedRemoved.has(id));
        const targets = [...new Set([...present.map((e) => e.entryId), ...unremovedReturned])];
        if (targets.length === 0) {
          settled = true;
          break;
        }
        try {
          await guardedRemove(targets);
        } catch {
          for (const id of targets) {
            try {
              await guardedRemove([id]);
            } catch {
              // judged by the next read
            }
          }
        }
      }
      if (!settled) {
        await sleep(cleanupWaitMs);
        try {
          present = (await fullLoad()).filter(isOurs);
        } catch {
          present = null;
        }
      }

      const presentVideos = present === null ? null : new Set(present.map((e) => e.videoId));
      for (const v of chosen) {
        if (!attempted.has(v) && !seenAdded.has(v)) continue; // never possibly added
        if (presentVideos?.has(v)) {
          report.leftovers.push(v);
          continue;
        }
        const ids = [...returnedIds].filter(([, vid]) => vid === v).map(([id]) => id);
        const returnedAllRemoved = ids.length > 0 && ids.every((id) => confirmedRemoved.has(id));
        const seenThenGone = presentVideos !== null && seenAdded.has(v);
        if (!seenThenGone && !returnedAllRemoved) report.unconfirmed.push(v);
      }

      if (report.leftovers.length > 0) {
        return {
          status: 'fail',
          detail: `still in Watch Later, please remove by hand: ${report.leftovers.join(', ')}`,
        };
      }
      if (report.unconfirmed.length > 0) {
        return {
          status: 'fail',
          detail: `couldn't confirm these are gone; please check your Watch Later for: ${report.unconfirmed.join(', ')}`,
        };
      }
      return { status: 'pass', detail: 'no test videos left in Watch Later' };
    });
  }
}
