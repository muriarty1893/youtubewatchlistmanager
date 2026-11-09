import { expect, test } from 'vitest';
import { MARKER, TEST_PLAYLIST_TITLE, runPlaylistTest } from '../../src/selftest/playlistTest';
import { TEST_VIDEO_CANDIDATES } from '../../src/selftest/run';
import { WlmError, formatChanged } from '../../src/youtube/errors';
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

const WRITE_STEPS = ['create', 'verify', 'set-description', 'add-one', 'add-batch', 'move-before', 'move-after', 'add-duplicate', 'remove-one', 'rename', 'delete'];

test('a full run passes every step and leaves no playlist behind', async () => {
  const { fake, report, st } = await run({}, (f) => f.seed('PLmine', 'Music', ['abcdefghijk']));
  for (const name of ['session', 'list-library', 'list-save-dialog', 'read-back', ...WRITE_STEPS]) expect([name, st[name]]).toEqual([name, 'pass']);
  expect(fake.createdVideoIds).toEqual([[TEST_VIDEO_CANDIDATES[0]]]);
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
  const { st, fake } = await run({ failOn: [{ method: 'edit', call: 4 }] }); // set-description, add-one, add-batch, then the first move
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
  const { st, fake } = await run({ failOn: [{ method: 'read', call: 2, error: formatChanged('VLPLfake1', 'neither a playlist header nor a list') }] }); // verify, then read-back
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

const limited = () => new WlmError('RateLimited', 'slow down', { status: 429 });

test('an id from the create response that was already in the listing is never written to', async () => {
  const { fake, st } = await run({ createReturnsId: 'PLmine' }, (f) => f.seed('PLmine', 'Music', ['abcdefghijk']));
  expect(fake.playlists.get('PLmine')).toEqual({ title: 'Music', description: '', privacy: 'PRIVATE', entries: [{ entryId: 'e1', videoId: 'abcdefghijk' }] });
  expect(st.create).toBe('pass'); // the real test playlist was found by title instead
  expect([...fake.playlists.keys()]).toEqual(['PLmine']); // and cleaned up
});

test('an id that turns out not to be the test playlist is never written to', async () => {
  // no listing works, so the wrong id can't be ruled out up front: the verify read must catch it
  const { fake, st, report } = await run({ listings: 'none', createReturnsId: 'PLmine' }, (f) => f.seed('PLmine', 'Music', ['abcdefghijk']));
  expect(st.verify).toBe('fail');
  for (const name of WRITE_STEPS.slice(2)) expect([name, st[name]]).toEqual([name, 'skip']);
  expect(fake.playlists.get('PLmine')).toEqual({ title: 'Music', description: '', privacy: 'PRIVATE', entries: [{ entryId: 'e1', videoId: 'abcdefghijk' }] });
  expect(fake.calls.filter((c) => c === 'edit' || c === 'deletePlaylist')).toEqual([]);
  expect(report.leftoverPlaylist).toEqual({ id: null, title: TEST_PLAYLIST_TITLE });
});

test('a rate-limited read after delete is not proof it was deleted', async () => {
  // every read after the delete is rate-limited: nothing can be confirmed
  const { st, report } = await run({ failOn: Array.from({ length: 40 }, (_, i) => ({ method: 'read' as const, call: 11 + i, error: limited() })) });
  expect(st.delete).toBe('fail');
  expect(st.cleanup).toBe('fail');
  expect(report.leftoverPlaylist).not.toBeNull();
});

test('a listing that still shows the playlist after delete means it is not confirmed gone', async () => {
  const { st, report } = await run({ staleListings: true });
  expect(st.delete).toBe('fail');
  expect(report.leftoverPlaylist).not.toBeNull();
});

test('a create YouTube clearly refused leaves no leftover warning', async () => {
  const { report, st } = await run({ failOn: [{ method: 'create', call: 1, error: new WlmError('Rejected', 'bad request', { status: 400 }) }] });
  expect(st.create).toBe('fail');
  expect(report.leftoverPlaylist).toBeNull();
});

test('when the playlist’s videos can’t be seen, the duplicate check is skipped instead of guessing', async () => {
  const { st, report } = await run({ hideEntries: true });
  expect(st['add-duplicate']).toBe('skip');
  expect(report.findings.duplicateAdds).toBeUndefined();
});

test('a new playlist that takes a moment to appear is waited for', async () => {
  const { st, fake, report } = await run({ newInvisibleFor: 3 });
  for (const name of ['verify', 'read-back', ...WRITE_STEPS]) expect([name, st[name]]).toEqual([name, 'pass']);
  expect(fake.playlists.size).toBe(0);
  expect(report.leftoverPlaylist).toBeNull();
});

test('reads after a change are retried until YouTube shows it', async () => {
  const { st } = await run({ editLagReads: 2 });
  for (const name of ['read-back', 'add-one', 'add-batch', 'move-before', 'move-after', 'add-duplicate', 'remove-one', 'rename', 'delete']) {
    expect([name, st[name]]).toEqual([name, 'pass']);
  }
});

test('a deleted playlist still listed for a moment is waited for', async () => {
  const { st, report } = await run({ deletedListedFor: 2 });
  expect(st.delete).toBe('pass');
  expect(report.leftoverPlaylist).toBeNull();
});

test('a created playlist that never becomes readable is deleted by its id, and reported as a possible leftover', async () => {
  const { fake, st, report } = await run({ newInvisibleFor: 1000 });
  expect(st.verify).toBe('fail');
  expect(fake.calls.filter((c) => c === 'edit')).toEqual([]); // nothing written to it
  expect(fake.calls).toContain('deletePlaylist'); // but its own id is cleaned up
  expect(report.leftoverPlaylist).toMatchObject({ title: TEST_PLAYLIST_TITLE });
});
