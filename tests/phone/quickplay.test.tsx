// @vitest-environment happy-dom
// Practical use: a tap on a thumbnail plays the video on the laptop at once; the rest of the row opens it.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { PhoneRoot } from '../../src/phone/App';
import type { Snapshot } from '../../src/phonelink/protocol';
import { snapshotWith, stubClient, video } from './stubClient';

afterEach(cleanup);
const RECT = { width: 800, height: 380 };
const world = (): Snapshot =>
  snapshotWith({ wl: { total: 3, entries: [video('v1', { title: 'First' }), video('v2', { title: 'Second' }), video('v3', { title: 'Third' })] } });

function setup(over: Parameters<typeof stubClient>[0] = {}) {
  const s = stubClient({ snapshot: world(), ...over });
  render(<PhoneRoot client={s.client} env="test" initialRect={RECT} />);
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
  expect(screen.queryByRole('group', { name: 'Video actions' })).toBeNull();
  expect(screen.getByText('Playing on the laptop')).toBeTruthy();
});

test("the rest of the card fills it with the video's actions", () => {
  const s = setup();
  tap(document.querySelector('[data-row="v2"] .p-row-title')!);
  expect(screen.getByRole('group', { name: 'Video actions' })).toBeTruthy();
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

test('thumbnails carry no play icon', () => {
  setup();
  expect(document.querySelector('[data-row="v1"] .p-thumb')).toBeTruthy();
  expect(document.querySelectorAll('.p-play-badge')).toHaveLength(0);
});
