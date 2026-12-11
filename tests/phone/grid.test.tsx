// @vitest-environment happy-dom
// One card in the grid: what it shows, and what a tap, a long press and a scroll do.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { VideoGrid } from '../../src/phone/VideoGrid';
import type { PhoneVideo } from '../../src/phonelink/protocol';
import { video } from './stubClient';

afterEach(cleanup);
const RECT = { width: 600, height: 380 };
const noop = () => {};
const grid = (videos: PhoneVideo[], over: Partial<Parameters<typeof VideoGrid>[0]> = {}) =>
  render(
    <VideoGrid videos={videos} watched={new Set()} pendingIds={new Set()} selection={null} canWrite playing={null} onOpen={noop} expanded={null} onAction={noop} onCloseSheet={noop} onPlay={noop} onLongPress={noop} onToggle={noop} initialRect={RECT} {...over} />,
  );

test('a video with nothing known about it still renders', () => {
  const { container } = grid([video('v0', { thumbnailUrl: null, durationSec: null, channelName: null, publishedText: null, available: false, title: '' })]);
  expect(screen.getByText('Unavailable video')).toBeTruthy();
  expect(container.querySelector('.p-thumb-empty')).toBeTruthy();
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getByText('—')).toBeTruthy();
});

test('watched tag, copies badge and pending label', () => {
  grid([video('v1', { copies: 3 })], { watched: new Set(['v1']), pendingIds: new Set(['v1']) });
  expect(screen.getByText('Watched')).toBeTruthy();
  expect(screen.getByText('×3')).toBeTruthy();
  expect(screen.getByText('Changing…')).toBeTruthy();
});

test('tap opens; a long press starts selection; moving cancels the long press', () => {
  vi.useFakeTimers();
  const onOpen = vi.fn();
  const onLongPress = vi.fn();
  grid([video('v1')], { onOpen, onLongPress });
  const card = document.querySelector('[data-row]')!;
  const at = (y: number) => ({ clientX: 10, clientY: y, pointerId: 1 });
  fireEvent.pointerDown(card, at(10));
  fireEvent.pointerUp(card, at(10));
  expect(onOpen).toHaveBeenCalledTimes(1);
  fireEvent.pointerDown(card, at(10));
  act(() => void vi.advanceTimersByTime(450));
  fireEvent.pointerUp(card, at(10));
  expect(onLongPress).toHaveBeenCalledTimes(1);
  fireEvent.pointerDown(card, at(10));
  fireEvent.pointerMove(card, at(30));
  act(() => void vi.advanceTimersByTime(450));
  fireEvent.pointerUp(card, at(30));
  expect(onLongPress).toHaveBeenCalledTimes(1);
  vi.useRealTimers();
});

test('in selection mode a tap toggles instead of opening', () => {
  const onOpen = vi.fn();
  const onToggle = vi.fn();
  grid([video('v1')], { onOpen, onToggle, selection: new Set() });
  const card = document.querySelector('[data-row]')!;
  fireEvent.pointerDown(card, { clientX: 10, clientY: 10, pointerId: 1 });
  fireEvent.pointerUp(card, { clientX: 10, clientY: 10, pointerId: 1 });
  expect(onToggle).toHaveBeenCalledTimes(1);
  expect(onOpen).not.toHaveBeenCalled();
});

test("an open card's buttons act without closing or opening it through the card", () => {
  const onOpen = vi.fn();
  const onAction = vi.fn();
  const onCloseSheet = vi.fn();
  grid([video('v1')], { expanded: 'e-v1', onOpen, onAction, onCloseSheet });
  const remove = screen.getByRole('button', { name: 'Remove' });
  fireEvent.pointerDown(remove, { clientX: 10, clientY: 10, pointerId: 1 });
  fireEvent.pointerUp(remove, { clientX: 10, clientY: 10, pointerId: 1 });
  fireEvent.click(remove);
  expect(onAction).toHaveBeenCalledWith(expect.objectContaining({ videoId: 'v1' }), { kind: 'remove' });
  expect(onOpen).not.toHaveBeenCalled();
  expect(onCloseSheet).not.toHaveBeenCalled();
});
