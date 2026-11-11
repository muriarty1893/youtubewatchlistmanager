// @vitest-environment happy-dom
// Triage with lists (Plan 3b-2 Task 11).
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { renderLists } from './renderLists';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const order = (yt: FakeYouTube, id: string) => (id === 'WL' ? yt.wl : yt.list(id)!).entries().map((e) => e.videoId);
function setup(wl = ['w1', 'w2', 'w3']) {
  const yt = new FakeYouTube(wl);
  yt.seedList('PL1', 'Podcasts', [], { marker: true });
  yt.seedList('PL2', 'Talks', [], { marker: true });
  return yt;
}
async function startTriage(r: Awaited<ReturnType<typeof renderLists>>) {
  fireEvent.click(screen.getByRole('button', { name: /^Triage/ }));
  const view = screen.getByRole('dialog', { name: 'Triage' });
  const press = (key: string) => fireEvent.keyDown(view, { key });
  return { view, press };
}

test('1 adds the current video to the first list and stays on it', async () => {
  const yt = setup();
  const r = await renderLists(yt);
  const { press } = await startTriage(r);
  press('1');
  expect(screen.getByText('Added to Podcasts')).toBeTruthy();
  expect(screen.getByText('1 of 3')).toBeTruthy();
  expect(screen.getByText('Kept 0 · Removed 0 · Added to lists 1')).toBeTruthy();
  press('Escape');
  await act(() => r.c.idle());
  expect(order(yt, 'PL1')).toEqual(['w1']);
  expect(order(yt, 'WL')).toEqual(['w1', 'w2', 'w3']);
});

test('a number with no list does nothing', async () => {
  const r = await renderLists(setup());
  const spy = vi.spyOn(r.c, 'addToLists');
  const { press } = await startTriage(r);
  press('5');
  expect(screen.getByText('1 of 3')).toBeTruthy();
  expect(screen.getByText('Kept 0 · Removed 0 · Added to lists 0')).toBeTruthy();
  press('Escape');
  expect(spy).not.toHaveBeenCalled();
});

test("D in a list's triage removes from the list, not from Watch Later", async () => {
  const yt = new FakeYouTube(['w1']);
  yt.seedList('PL1', 'Podcasts', ['w1', 'x9'], { marker: true });
  const r = await renderLists(yt);
  fireEvent.click(within(screen.getByRole('complementary', { name: 'Sidebar' })).getByRole('button', { name: /Podcasts/ }));
  await act(() => r.c.idle());
  const removeWl = vi.spyOn(r.c, 'remove');
  const { view, press } = await startTriage(r);
  expect(within(view).getByRole('button', { name: /Remove from list/ })).toBeTruthy();
  press('d');
  expect(screen.getByText('2 of 2')).toBeTruthy();
  press('Escape');
  await act(() => r.c.idle());
  // the list opens newest first: x9 is the first card
  expect(order(yt, 'PL1')).toEqual(['w1']);
  expect(order(yt, 'WL')).toEqual(['w1']);
  expect(removeWl).not.toHaveBeenCalled();
  expect(r.c.getState().backups).toHaveLength(1);
});

test("a session's list changes are one undo record per list and kind", async () => {
  const wl = Array.from({ length: 12 }, (_, i) => `w${i}`);
  const yt = setup(wl);
  const r = await renderLists(yt);
  const { press } = await startTriage(r);
  press('2');
  for (let i = 0; i < 11; i++) {
    press('1');
    press('k');
  }
  press('Escape');
  await act(() => r.c.idle());
  expect(order(yt, 'PL1')).toEqual(wl.slice(0, 11));
  // two batches went to Podcasts (10, then 1 on exit)
  expect(yt.list('PL1')!.addCalls.map((c) => c.length)).toEqual([10, 1]);
  const recs = r.c.getState().history.filter((h) => h.kind === 'list-add');
  expect(recs.map((h) => [h.list?.title, h.items.length]).sort()).toEqual([
    ['Podcasts', 11],
    ['Talks', 1],
  ]);
  const podcasts = recs.find((h) => h.list?.title === 'Podcasts')!;
  expect(podcasts.label).toBe('Add 11 videos to Podcasts');
  act(() => r.c.undo(podcasts.opId));
  await act(() => r.c.idle());
  expect(order(yt, 'PL1')).toEqual([]);
  expect(order(yt, 'PL2')).toEqual(['w0']);
});

test('L opens the add-to-list menu for the current video', async () => {
  const yt = setup();
  const r = await renderLists(yt);
  const { press } = await startTriage(r);
  press('l');
  const menu = screen.getByRole('dialog', { name: 'Add 1 video to' });
  expect(within(menu).queryByRole('switch')).toBeNull();
  fireEvent.click(within(menu).getByRole('checkbox', { name: /Talks/ }));
  fireEvent.click(within(menu).getByRole('button', { name: 'Add to Talks' }));
  await act(() => r.c.idle());
  expect(screen.getByText('Added to Talks')).toBeTruthy();
  expect(screen.getByText('1 of 3')).toBeTruthy();
  expect(order(yt, 'PL2')).toEqual(['w1']);
});
