import { expect, test } from 'vitest';
import { MARKER, TEST_PLAYLIST_TITLE, runPlaylistTest } from '../../src/selftest/playlistTest';
import { formatChanged } from '../../src/youtube/errors';
import type { SessionStatus } from '../../src/youtube/transport';
import { FakePlaylists, type FakePlaylistOptions } from '../helpers/fakePlaylists';

const LOGGED_IN: SessionStatus = { loggedIn: true, clientVersion: '2.x', hl: 'en', gl: 'US', authUser: '0', hasDelegatedSession: false };

async function run(o: FakePlaylistOptions = {}, setup?: (f: FakePlaylists) => void, status = LOGGED_IN) {
  const fake = new FakePlaylists(o);
  setup?.(fake);
  const report = await runPlaylistTest({ probe: fake, getStatus: async () => status, log: () => {}, sleep: async () => {} });
  const st = Object.fromEntries(report.steps.map((s) => [s.name, s.status]));
  const writes = fake.calls.filter((c) => c === 'create' || c === 'edit' || c === 'deletePlaylist').length;
  return { fake, report, st, writes };
}

const WRITE_STEPS = ['create', 'set-description', 'add-one', 'add-batch', 'move-before', 'move-after', 'add-duplicate', 'remove-one', 'rename', 'delete'];

test('a full run passes every step and leaves no playlist behind', async () => {
  const { fake, report, st } = await run({}, (f) => f.seed('PLmine', 'Music', ['abcdefghijk']));
  for (const name of ['session', 'list-library', 'list-save-dialog', 'read-back', ...WRITE_STEPS]) expect([name, st[name]]).toEqual([name, 'pass']);
  expect(st.cleanup).toBeUndefined();
  expect([...fake.playlists.keys()]).toEqual(['PLmine']);
  expect(report.leftoverPlaylist).toBeNull();
  expect(report.findings).toMatchObject({ listing: 'both', moveBefore: true, moveAfter: true, duplicateAdds: true });
});

test('the marker and privacy are checked on read-back', async () => {
  const { report } = await run();
  expect(report.steps.find((s) => s.name === 'read-back')!.detail).toContain('PRIVATE');
  expect(MARKER).toBe('Made with Watch Later Manager — keep this line to keep the list in the manager.');
});

test('not logged in → no writes and every write step skipped', async () => {
  const { st, writes } = await run({}, undefined, { ...LOGGED_IN, loggedIn: false });
  expect(st.session).toBe('fail');
  for (const name of WRITE_STEPS) expect([name, st[name]]).toEqual([name, 'skip']);
  expect(writes).toBe(0);
});

test('a create without an id is found by title among new playlists and cleaned up', async () => {
  const { fake, st, report } = await run({ createNoId: true });
  expect(st.create).toBe('pass');
  expect(report.steps.find((s) => s.name === 'create')!.detail).toMatch(/found by title/);
  expect(fake.playlists.size).toBe(0);
  expect(report.leftoverPlaylist).toBeNull();
});

test('an older "WLM test — safe to delete" playlist is never touched', async () => {
  const { fake } = await run({ createNoId: true }, (f) => f.seed('PLold', TEST_PLAYLIST_TITLE, ['abcdefghijk']));
  expect(fake.playlists.get('PLold')).toEqual({ title: TEST_PLAYLIST_TITLE, description: '', privacy: 'PRIVATE', entries: [{ entryId: 'e1', videoId: 'abcdefghijk' }] });
  expect([...fake.playlists.keys()]).toEqual(['PLold']);
});

test('with both listings failing the test still runs', async () => {
  const { st, fake } = await run({ listings: 'none' });
  expect(st['list-library']).toBe('fail');
  expect(st['list-save-dialog']).toBe('fail');
  expect(st.delete).toBe('pass');
  expect(fake.playlists.size).toBe(0);
});

test('with both listings failing, a create without an id is reported as a possible leftover', async () => {
  const { report, st, fake } = await run({ listings: 'none', createNoId: true });
  expect(st.create).toBe('fail');
  for (const name of WRITE_STEPS.slice(1)) expect([name, st[name]]).toEqual([name, 'skip']);
  expect(report.leftoverPlaylist).toEqual({ id: null, title: TEST_PLAYLIST_TITLE });
  expect(fake.playlists.size).toBe(1); // it really is still there
});

test('a failure mid-way still deletes the playlist', async () => {
  const { st, fake } = await run({ failOn: [{ method: 'edit', call: 4 }] }); // the first move
  expect(st['move-before']).toBe('fail');
  expect(st.delete).toBe('pass');
  expect(fake.playlists.size).toBe(0);
});

test('a delete that can’t be confirmed names the leftover playlist', async () => {
  const { report, st } = await run({ deleteDoesNothing: true });
  expect(st.delete).toBe('fail');
  expect(st.cleanup).toBe('fail');
  expect(report.leftoverPlaylist).toMatchObject({ title: `${TEST_PLAYLIST_TITLE} (renamed)` });
  expect(report.leftoverPlaylist!.id).toMatch(/^PLfake/);
});

test('a changed response shape fails that step and the run reaches cleanup', async () => {
  const { st, fake } = await run({ failOn: [{ method: 'read', call: 1, error: formatChanged('VLPLfake1', 'neither a playlist header nor a list') }] });
  expect(st['read-back']).toBe('fail');
  expect(st.delete).toBe('pass');
  expect(fake.playlists.size).toBe(0);
});

test('duplicate adds are detected and the extra entry removed', async () => {
  const dup = await run({ duplicates: true });
  expect(dup.report.findings.duplicateAdds).toBe(true);
  expect(dup.st['add-duplicate']).toBe('pass');
  expect(dup.st['remove-one']).toBe('pass');
  const noDup = await run({ duplicates: false });
  expect(noDup.report.findings.duplicateAdds).toBe(false);
  expect(noDup.st['add-duplicate']).toBe('pass');
});
