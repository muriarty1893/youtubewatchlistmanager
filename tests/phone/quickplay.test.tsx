// @vitest-environment happy-dom
// Practical use: a tap on a thumbnail plays the video on the laptop at once; the rest of the row opens it.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { PhoneRoot } from '../../src/phone/App';
import { HomeScreen } from '../../src/phone/HomeScreen';
import type { Snapshot } from '../../src/phonelink/protocol';
import { snapshotWith, stubClient, video } from './stubClient';

afterEach(cleanup);
const RECT = { width: 800, height: 380 };
const world = (): Snapshot =>
  snapshotWith({ wl: { total: 3, entries: [video('v1', { title: 'First' }), video('v2', { title: 'Second' }), video('v3', { title: 'Third' })] } });

function setup(over: Parameters<typeof stubClient>[0] = {}) {
  const s = stubClient({ snapshot: world(), ...over });
  render(<PhoneRoot client={s.client} env="test" initialRect={RECT} />);
  fireEvent.click(screen.getByRole('button', { name: 'Watch Later' }));
  return s;
}
const tap = (el: Element) => {
  fireEvent.pointerDown(el, { clientX: 5, clientY: 5, pointerId: 1 });
  fireEvent.pointerUp(el, { clientX: 5, clientY: 5, pointerId: 1 });
};
const thumbOf = (videoId: string) => document.querySelector(`[data-row="${videoId}"] .p-thumb`)!;

test("tapping a row's thumbnail plays it on the laptop, without opening the panel", async () => {
  const s = setup();
  await act(async () => tap(thumbOf('v2')));
  expect(s.played).toEqual(['v2']);
  expect(screen.queryByRole('dialog', { name: 'Video' })).toBeNull();
  expect(screen.getByText('Playing on the laptop')).toBeTruthy();
});

test('the rest of the row still opens the video panel', () => {
  const s = setup();
  tap(document.querySelector('[data-row="v2"] .p-row-title')!);
  expect(screen.getByRole('dialog', { name: 'Video' })).toBeTruthy();
  expect(s.played).toEqual([]);
});

test('in selection mode a thumbnail tap selects instead of playing', async () => {
  const s = setup();
  const r1 = document.querySelector('[data-row="v1"]')!;
  vi.useFakeTimers();
  fireEvent.pointerDown(r1, { clientX: 5, clientY: 5, pointerId: 1 });
  act(() => void vi.advanceTimersByTime(500));
  fireEvent.pointerUp(r1, { clientX: 5, clientY: 5, pointerId: 1 });
  vi.useRealTimers();
  await act(async () => tap(thumbOf('v3')));
  expect(s.played).toEqual([]);
  expect(screen.getByText('2 selected')).toBeTruthy();
});

test('the rail names its places, and says when the laptop is view only', () => {
  setup({ managerOpen: false });
  const nav = within(screen.getByRole('navigation'));
  for (const label of ['Home', 'Watch Later']) expect(nav.getByText(label)).toBeTruthy();
  expect(nav.getByText('View only')).toBeTruthy();
});

const home = (over: Partial<Snapshot['home']> = {}) =>
  snapshotWith({
    wl: { total: 3, entries: [video('v1', { title: 'One' }), video('v2', { title: 'Two' }), video('v3', { title: 'Three' })] },
    home: { wlCount: 3, wlSeconds: 600, listCount: 0, watchedCount: 0, recent: ['v1', 'v2', 'v3'], continueWatching: [], quick: ['v3'], lists: [], ...over },
  });

test("a Home card's thumbnail plays; its title opens the panel", () => {
  const onPlay = vi.fn();
  const onOpenVideo = vi.fn();
  render(<HomeScreen snapshot={home()} onOpenVideo={onOpenVideo} onOpenList={() => {}} onPlay={onPlay} />);
  fireEvent.click(screen.getAllByRole('button', { name: 'Play Three' })[0]!);
  expect(onPlay).toHaveBeenCalledWith(expect.objectContaining({ videoId: 'v3' }));
  expect(onOpenVideo).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Three' }));
  expect(onOpenVideo).toHaveBeenCalledWith(expect.objectContaining({ videoId: 'v3' }), { kind: 'wl' });
});

test('Home shows each Watch Later video once, in the first row it fits', () => {
  const { container } = render(<HomeScreen snapshot={home()} onOpenVideo={() => {}} onOpenList={() => {}} onPlay={() => {}} />);
  const rows = [...container.querySelectorAll('.p-shelf')].map((sh) => ({
    title: sh.querySelector('.p-shelf-title')!.textContent,
    cards: [...sh.querySelectorAll('.p-card-title')].map((c) => c.textContent),
  }));
  expect(rows).toEqual([
    { title: 'Short', cards: ['Three'] },
    { title: 'Recently added', cards: ['One', 'Two'] },
  ]);
});

test('thumbnails carry no play icon, on the Watch Later page or on Home', () => {
  setup();
  expect(document.querySelector('[data-row="v1"] .p-thumb')).toBeTruthy();
  expect(document.querySelectorAll('.p-play-badge')).toHaveLength(0);
  cleanup();
  render(<HomeScreen snapshot={home()} onOpenVideo={() => {}} onOpenList={() => {}} onPlay={() => {}} />);
  expect(document.querySelector('.p-card-thumb')).toBeTruthy();
  expect(document.querySelectorAll('.p-play-badge')).toHaveLength(0);
});
