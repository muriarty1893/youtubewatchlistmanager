import { describe, expect, test } from 'vitest';
import { runSelfTest, type SelfTestReport } from '../../src/selftest/run';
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
    const { fake, report } = await run({ failOn: [{ method: 'addVideos', call: 2 }] });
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
