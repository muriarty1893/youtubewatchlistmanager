// Tests against real responses captured by the self-test (tests/fixtures/, git-ignored
// because they contain the user's list). Skipped when the fixtures aren't present.
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import { parseBrowsePage } from '../../src/youtube/parse';

const dir = new URL('../fixtures/', import.meta.url);
const load = (name: string): unknown => JSON.parse(readFileSync(new URL(name, dir), 'utf8'));
const present = existsSync(new URL('wl-first-page.json', dir)) && existsSync(new URL('wl-continuation.json', dir));

describe.skipIf(!present)('real YouTube responses (tr locale, 2026-11-08)', () => {
  test('first page', () => {
    const p = parseBrowsePage(load('wl-first-page.json'), 0);
    expect(p.entries).toHaveLength(100);
    expect(p.totalCount).toBe(4623);
    expect(p.continuation).toEqual(expect.any(String));
    expect(p.showUnavailableParams).toBe('wgYCCAA%3D');
    expect(p.hiddenUnavailableNotice).toBe('Kullanılamayan videolar gizlendi');
    expect(p.entries.map((e) => e.position)).toEqual([...Array(100).keys()]);
    expect(p.entries.every((e) => e.entryId !== '' && e.videoId.length === 11)).toBe(true);
    expect(p.entries.filter((e) => e.durationSec !== null).length).toBe(100);
    expect(p.entries.filter((e) => e.progressPct !== null).length).toBe(4);
  });

  test('"show unavailable" view marks private videos unavailable', () => {
    const p = parseBrowsePage(load('wl-first-page-unavailable.json'), 0);
    expect(p.entries).toHaveLength(101);
    const unavailable = p.entries.filter((e) => !e.available);
    expect(unavailable).toHaveLength(1);
    expect(unavailable[0]).toMatchObject({ title: '[Gizli video]', channelName: null, durationSec: null });
  });

  test('continuation page', () => {
    const p = parseBrowsePage(load('wl-continuation.json'), 100);
    expect(p.entries).toHaveLength(100);
    expect(p.entries[0]?.position).toBe(100);
    expect(p.totalCount).toBeNull();
    expect(p.continuation).toEqual(expect.any(String));
  });
});
