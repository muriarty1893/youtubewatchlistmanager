// @vitest-environment happy-dom
// The Watch Later page: lists on the left, a grid of video cards with quick buttons; no search or filters.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { PhoneRoot } from '../../src/phone/App';
import type { Snapshot } from '../../src/phonelink/protocol';
import { snapshotWith, stubClient, video } from './stubClient';

afterEach(cleanup);
const RECT = { width: 800, height: 380 };
const world = (over: Partial<Snapshot> = {}): Snapshot =>
  snapshotWith({
    wl: { total: 4, entries: ['v1', 'v2', 'v3', 'v4'].map((id, i) => video(id, { title: `Video ${i + 1}` })) },
    lists: [
      { id: 'PL1', title: 'Podcasts', count: 1, depth: 0, pinned: false, color: 0, archive: false },
      { id: 'PL2', title: 'Long talks', count: 0, depth: 1, pinned: false, color: 1, archive: false },
      { id: 'PL3', title: 'Not loaded', count: 7, depth: 0, pinned: false, color: 2, archive: false },
    ],
    listEntries: { PL1: [video('v9', { entryId: 'le-9', title: 'In the list' })], PL2: [] },
    ...over,
  });
function setup(over: Parameters<typeof stubClient>[0] = {}) {
  const s = stubClient({ snapshot: world(), ...over });
  render(<PhoneRoot client={s.client} env="test" initialRect={RECT} />);
  return s;
}
const column = () => within(screen.getByRole('complementary', { name: 'Lists' }));
const card = (videoId: string) => within(document.querySelector(`[data-row="${videoId}"]`) as HTMLElement);

test('no search bar and no filters', () => {
  setup();
  expect(screen.queryByRole('textbox')).toBeNull();
  for (const name of ['Short', 'Long', 'Unwatched', 'Sort']) expect(screen.queryByRole('button', { name })).toBeNull();
});

test('the left column shows Watch Later and every list with counts; a tap shows that list', () => {
  setup();
  expect(column().getByRole('button', { name: /Watch Later\s*4/ }).getAttribute('aria-pressed')).toBe('true');
  expect(column().getByRole('button', { name: /Podcasts\s*1/ })).toBeTruthy();
  expect((column().getByRole('button', { name: /Long talks/ }) as HTMLElement).style.paddingLeft).not.toBe((column().getByRole('button', { name: /Podcasts/ }) as HTMLElement).style.paddingLeft);
  fireEvent.click(column().getByRole('button', { name: /Podcasts/ }));
  expect(column().getByRole('button', { name: /Podcasts/ }).getAttribute('aria-pressed')).toBe('true');
  expect(screen.getByText('In the list')).toBeTruthy();
  expect(screen.queryByText('Video 1')).toBeNull();
});

test('an unloaded list asks the manager to load it, once', () => {
  const s = setup();
  fireEvent.click(column().getByRole('button', { name: /Not loaded/ }));
  expect(screen.getByText('Loading list…')).toBeTruthy();
  fireEvent.click(column().getByRole('button', { name: /Watch Later/ }));
  fireEvent.click(column().getByRole('button', { name: /Not loaded/ }));
  expect(s.sent.filter((c) => c.kind === 'open-list')).toHaveLength(1);
});

test('videos are cards, three to a row', () => {
  setup();
  expect(document.querySelectorAll('[data-grid-row="0"] [data-row]')).toHaveLength(3);
  expect(document.querySelectorAll('[data-grid-row="1"] [data-row]')).toHaveLength(1);
});

test('5000 videos: only the rows on screen are drawn', () => {
  const entries = Array.from({ length: 5000 }, (_, i) => video(`v${i}`));
  setup({ snapshot: world({ wl: { total: 5000, entries } }) });
  expect(document.querySelectorAll('[data-row]').length).toBeLessThan(40);
});

test("a card's quick buttons: Watched, Move to list, Remove", async () => {
  const s = setup();
  await act(async () => void fireEvent.click(card('v2').getByRole('button', { name: 'Mark watched' })));
  expect(s.sent.at(-1)).toMatchObject({ kind: 'mark-watched', args: { videoIds: ['v2'], on: true } });
  await act(async () => void fireEvent.click(card('v3').getByRole('button', { name: 'Remove' })));
  expect(s.sent.at(-1)).toMatchObject({ kind: 'remove', args: { entryIds: ['e-v3'] } });
  fireEvent.click(card('v1').getByRole('button', { name: 'Move to list' }));
  expect(screen.getByRole('dialog', { name: 'Choose a list' })).toBeTruthy();
  expect(screen.queryByRole('group', { name: 'Video actions' })).toBeNull();
});

test('a watched video offers Mark unwatched; in a list it is Add to list', async () => {
  const s = setup({ snapshot: world({ watched: ['v1'] }) });
  await act(async () => void fireEvent.click(card('v1').getByRole('button', { name: 'Mark unwatched' })));
  expect(s.sent.at(-1)).toMatchObject({ kind: 'mark-watched', args: { videoIds: ['v1'], on: false } });
  fireEvent.click(column().getByRole('button', { name: /Podcasts/ }));
  expect(card('v9').getByRole('button', { name: 'Add to list' })).toBeTruthy();
  expect(card('v9').queryByRole('button', { name: 'Move to list' })).toBeNull();
});

test('quick buttons are hidden while selecting, and disabled when the manager is closed', () => {
  setup({ managerOpen: false });
  expect((card('v1').getByRole('button', { name: 'Remove' }) as HTMLButtonElement).disabled).toBe(true);
  cleanup();
  setup();
  const c1 = document.querySelector('[data-row="v1"]')!;
  vi.useFakeTimers();
  fireEvent.pointerDown(c1, { clientX: 5, clientY: 5, pointerId: 1 });
  act(() => void vi.advanceTimersByTime(500));
  fireEvent.pointerUp(c1, { clientX: 5, clientY: 5, pointerId: 1 });
  vi.useRealTimers();
  expect(screen.getByText('1 selected')).toBeTruthy();
  expect(card('v2').queryByRole('button', { name: 'Remove' })).toBeNull();
});

test('opens straight on Watch Later: no Home page and no side rail; the status sits in the lists column', () => {
  const s = stubClient({ snapshot: world(), managerOpen: false });
  render(<PhoneRoot client={s.client} env="test" initialRect={RECT} />);
  expect(screen.queryByRole('navigation')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Home' })).toBeNull();
  expect(document.querySelectorAll('[data-row]')).toHaveLength(4);
  expect(column().getByText('View only')).toBeTruthy();
});
