import { describe, expect, test } from 'vitest';
import { runSelfTest, type SelfTestReport } from '../../src/selftest/run';
import { WlmError } from '../../src/youtube/errors';
import type { SessionStatus } from '../../src/youtube/transport';
import { FakeWatchLater, type FakeOptions } from '../helpers/fakeWatchLater';

const LOGGED_IN: SessionStatus = {
  loggedIn: true,
  clientVersion: '2.x',
  hl: 'en',
  gl: 'US',
  authUser: '0',
  hasDelegatedSession: false,
};
const INITIAL = ['v0', 'v1', 'v2', 'dQw4w9WgXcQ', 'v4', 'v5', 'v6', 'v7', 'v8', 'v9'];
const CHOSEN = ['jNQXAC9IVRw', '9bZkp7q19f0', 'kJQP7kiw5Fk'];

async function run(opts: FakeOptions = {}, initial = INITIAL, status = LOGGED_IN) {
  const fake = new FakeWatchLater(initial, opts);
  const report = await runSelfTest({
    api: fake,
    getStatus: async () => status,
    log: () => {},
    sleep: async () => {},
  });
  return { fake, report };
}

const statuses = (r: SelfTestReport) => Object.fromEntries(r.steps.map((s) => [s.name, s.status]));
const videoOrder = (fake: FakeWatchLater) => fake.entries().map((e) => e.videoId);

/** Every entry removed must belong to a chosen test video. Original entries are `orig-*`. */
function removedOnlyTestEntries(fake: FakeWatchLater): boolean {
  return fake.removeCalls.flat().every((id) => !id.startsWith('orig-'));
}

describe('runSelfTest', () => {
  test('happy path leaves the list exactly as it was', async () => {
    const { fake, report } = await run();
    expect(statuses(report)).toEqual({
      session: 'pass',
      'load-all': 'pass',
      'load-unavailable': 'skip',
      'pick-test-videos': 'pass',
      'add-one': 'pass',
      'remove-one': 'pass',
      'remove-again': 'info',
      'add-batch': 'pass',
      'add-duplicate': 'info',
      'remove-batch': 'pass',
      cleanup: 'pass',
    });
    expect(report.findings.chosen).toEqual(CHOSEN);
    expect(report.findings).toMatchObject({
      total: 10,
      parsed: 10,
      addedAt: 'top',
      addReturnsSetVideoId: true,
      countImmediate: true,
      removeAgain: 'ok',
      batchAddOk: true,
      addDuplicate: 'no-op',
      batchRemoveOk: true,
    });
    expect(videoOrder(fake)).toEqual(INITIAL);
    expect(report.leftovers).toEqual([]);
    expect(removedOnlyTestEntries(fake)).toBe(true);
  });

  test('never removes a non-test entry', async () => {
    const scenarios: FakeOptions[] = [
      {},
      { addLandsAt: 'bottom', pageSize: 3 },
      { duplicates: true },
      { failOn: [{ method: 'addVideos', call: 2 }] },
      { failOn: [{ method: 'removeEntries', call: 1 }] },
      { failOn: [{ method: 'loadPage', call: 4 }] },
      { alwaysFail: ['removeEntries'] },
      { hidden: ['v9'], hiddenNotice: true },
      { lagReads: 2 },
      { lagReads: Infinity },
      { lagReads: Infinity, addReturnsSetVideoId: false },
      { bogusAddResult: 'orig-0' },
      { frozenCount: 10 },
      { duplicates: true, duplicateLandsAt: 'bottom', pageSize: 3 },
    ];
    for (const s of scenarios) {
      const { fake } = await run(s);
      expect(removedOnlyTestEntries(fake), JSON.stringify(s)).toBe(true);
      expect(videoOrder(fake).filter((v) => !CHOSEN.includes(v)), JSON.stringify(s)).toEqual(INITIAL);
    }
  });

  test('not enough free candidates → write steps skipped, no edits', async () => {
    const crowded = [...INITIAL, 'jNQXAC9IVRw', '9bZkp7q19f0', 'kJQP7kiw5Fk', 'OPf0YbXqDm0'];
    const { fake, report } = await run({}, crowded);
    expect(statuses(report)['pick-test-videos']).toBe('skip');
    expect(statuses(report)['add-one']).toBe('skip');
    expect(statuses(report).cleanup).toBeUndefined();
    expect(fake.addCalls).toEqual([]);
    expect(fake.removeCalls).toEqual([]);
  });

  test('failure mid-way still cleans up', async () => {
    const rejected = new WlmError('Rejected', 'no', { status: 400 });
    const { fake, report } = await run({ failOn: [{ method: 'addVideos', call: 2, error: rejected }] });
    expect(statuses(report)).toMatchObject({
      'add-one': 'pass',
      'remove-one': 'pass',
      'add-batch': 'fail',
      'add-duplicate': 'skip',
      'remove-batch': 'skip',
      cleanup: 'pass',
    });
    expect(videoOrder(fake)).toEqual(INITIAL);
    expect(report.leftovers).toEqual([]);
  });

  test('server error on add → those videos are reported as unconfirmed', async () => {
    const { fake, report } = await run({ failOn: [{ method: 'addVideos', call: 2 }] }); // RequestFailed 500
    expect(statuses(report)['add-batch']).toBe('fail');
    expect(statuses(report).cleanup).toBe('fail');
    expect(report.unconfirmed).toEqual(['9bZkp7q19f0', 'kJQP7kiw5Fk']);
    expect(report.leftovers).toEqual([]);
    expect(videoOrder(fake)).toEqual(INITIAL);
  });

  test('cleanup failure reports leftovers', async () => {
    const { fake, report } = await run({ alwaysFail: ['removeEntries'] });
    expect(statuses(report)).toMatchObject({ 'add-one': 'pass', 'remove-one': 'fail', cleanup: 'fail' });
    expect(report.leftovers).toEqual(['jNQXAC9IVRw']);
    expect(fake.addCalls).toEqual([['jNQXAC9IVRw']]);
  });

  test('logged out → only session step, no API calls', async () => {
    const { fake, report } = await run({}, INITIAL, { ...LOGGED_IN, loggedIn: false });
    expect(statuses(report)).toEqual({ session: 'fail' });
    expect(fake.totalCalls).toBe(0);
  });

  test('records addedAt for bottom insertion', async () => {
    const { fake, report } = await run({ addLandsAt: 'bottom', pageSize: 3 });
    expect(report.findings.addedAt).toBe('position:10');
    expect(statuses(report)['remove-batch']).toBe('pass');
    expect(videoOrder(fake)).toEqual(INITIAL);
  });

  test('duplicates are detected and removed', async () => {
    const { fake, report } = await run({ duplicates: true });
    expect(report.findings.addDuplicate).toBe('creates-duplicate');
    expect(statuses(report)['remove-batch']).toBe('pass');
    expect(fake.removeCalls.at(-1)).toHaveLength(4);
    expect(videoOrder(fake)).toEqual(INITIAL);
  });

  test('read failure before any write stops without edits', async () => {
    const { fake, report } = await run({ failOn: [{ method: 'loadPage', call: 1 }] });
    expect(statuses(report)['load-all']).toBe('fail');
    expect(fake.addCalls).toEqual([]);
  });
});

describe('review findings', () => {
  // C1: a user's own copy of a test video that the load missed must never be touched.
  test('list that did not fully load → no writes at all', async () => {
    const withMissedTestVideo = [...INITIAL, 'jNQXAC9IVRw'];
    const { fake, report } = await run({ hidden: ['jNQXAC9IVRw'] }, withMissedTestVideo);
    expect(statuses(report)).toMatchObject({
      'load-all': 'info',
      'pick-test-videos': 'skip',
      'add-one': 'skip',
      'remove-batch': 'skip',
    });
    expect(report.findings.listFullyLoaded).toBe(false);
    expect(fake.addCalls).toEqual([]);
    expect(fake.removeCalls).toEqual([]);
  });

  test('gap explained by the hidden-unavailable notice → writes allowed, nothing of yours removed', async () => {
    const { fake, report } = await run({ hidden: ['v9'], hiddenNotice: true });
    expect(report.findings.listFullyLoaded).toBe(true);
    expect(statuses(report)['remove-batch']).toBe('pass');
    expect(removedOnlyTestEntries(fake)).toBe(true);
    expect(videoOrder(fake)).toEqual(INITIAL);
  });

  test('add response naming an existing entry is never used for removal', async () => {
    const { fake, report } = await run({ bogusAddResult: 'orig-0' });
    expect(fake.removeCalls.flat()).not.toContain('orig-0');
    expect(report.findings.addReturnedExistingEntry).toBe(true);
    expect(videoOrder(fake)).toEqual(INITIAL);
  });

  // C2: reads never show our adds. Cleanup must remove by the ids YouTube returned and
  // must not claim success for anything it can't confirm.
  test('reads that never catch up: cleanup removes by returned id', async () => {
    const { fake, report } = await run({ lagReads: Infinity });
    expect(statuses(report)['add-one']).toBe('fail');
    expect(videoOrder(fake)).toEqual(INITIAL);
    expect(report.leftovers).toEqual([]);
    expect(report.unconfirmed).toEqual([]);
    expect(statuses(report).cleanup).toBe('pass');
  });

  test('reads never catch up and no id returned → reported as unconfirmed, not pass', async () => {
    const { fake, report } = await run({ lagReads: Infinity, addReturnsSetVideoId: false });
    expect(statuses(report).cleanup).toBe('fail');
    expect(report.unconfirmed).toEqual(['jNQXAC9IVRw']);
    expect(videoOrder(fake)).toContain('jNQXAC9IVRw'); // the truth: it is still there
  });

  // I1: short read lag must not cut the run short.
  test('reads lagging two reads behind: every step still passes', async () => {
    const { fake, report } = await run({ lagReads: 2 });
    expect(statuses(report)).toMatchObject({
      'add-one': 'pass',
      'remove-one': 'pass',
      'add-batch': 'pass',
      'remove-batch': 'pass',
      cleanup: 'pass',
    });
    expect(report.findings.countImmediate).toBe(false);
    expect(videoOrder(fake)).toEqual(INITIAL);
  });

  test('frozen count never produces a pass', async () => {
    const { fake, report } = await run({ frozenCount: 10 });
    expect(statuses(report)['add-one']).toBe('fail');
    expect(report.steps.filter((s) => WRITE_STEP_NAMES.includes(s.name) && s.status === 'pass')).toEqual([]);
    expect(videoOrder(fake)).toEqual(INITIAL);
  });

  // M3 (re-graded): a duplicate landing off the first page must still be seen.
  test('duplicate landing far from the original is detected', async () => {
    const { fake, report } = await run({ duplicates: true, duplicateLandsAt: 'bottom', pageSize: 3 });
    expect(report.findings.addDuplicate).toBe('creates-duplicate');
    expect(statuses(report)['remove-batch']).toBe('pass');
    expect(fake.removeCalls.at(-1)).toHaveLength(4);
    expect(videoOrder(fake)).toEqual(INITIAL);
  });
});

const WRITE_STEP_NAMES = ['add-one', 'remove-one', 'add-batch', 'remove-batch'];
