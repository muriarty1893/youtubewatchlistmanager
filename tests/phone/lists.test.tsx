// @vitest-environment happy-dom
// The phone's video list and lists tree.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { PhoneRoot } from '../../src/phone/App';
import { ListsScreen } from '../../src/phone/ListsScreen';
import { VideoList } from '../../src/phone/VideoList';
import type { PhoneVideo } from '../../src/phonelink/protocol';
import { snapshotWith, stubClient, video } from './stubClient';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const RECT = { width: 800, height: 380 };
const noop = () => {};
const list = (videos: PhoneVideo[], over: Partial<Parameters<typeof VideoList>[0]> = {}) =>
  render(<VideoList videos={videos} watched={new Set()} pendingIds={new Set()} selection={null} onOpen={noop} onPlay={noop} onLongPress={noop} onToggle={noop} initialRect={RECT} {...over} />);

test('only the visible rows are drawn, even for 5000 videos', () => {
  const { container } = list(Array.from({ length: 5000 }, (_, i) => video(`v${i}`)));
  const rows = container.querySelectorAll('[data-row]').length;
  expect(rows).toBeGreaterThan(0);
  expect(rows).toBeLessThan(30);
});

test('a video with nothing known about it still renders', () => {
  const v = video('v0', { thumbnailUrl: null, durationSec: null, channelName: null, publishedText: null, available: false, title: '' });
  const { container } = list([v]);
  expect(screen.getByText('Unavailable video')).toBeTruthy();
  expect(container.querySelector('.p-thumb-empty')).toBeTruthy();
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getByText('—')).toBeTruthy();
});

test('watched tick, copies badge and pending label', () => {
  list([video('v1', { copies: 3 })], { watched: new Set(['v1']), pendingIds: new Set(['v1']) });
  expect(screen.getByLabelText('Watched')).toBeTruthy();
  expect(screen.getByText('×3')).toBeTruthy();
  expect(screen.getByText('Changing…')).toBeTruthy();
});

test('tap opens; a long press starts selection; moving cancels the long press', () => {
  vi.useFakeTimers();
  const onOpen = vi.fn();
  const onLongPress = vi.fn();
  list([video('v1')], { onOpen, onLongPress });
  const row = document.querySelector('[data-row]')!;
  fireEvent.pointerDown(row, { clientX: 10, clientY: 10, pointerId: 1 });
  fireEvent.pointerUp(row, { clientX: 10, clientY: 10, pointerId: 1 });
  expect(onOpen).toHaveBeenCalledTimes(1);
  fireEvent.pointerDown(row, { clientX: 10, clientY: 10, pointerId: 1 });
  act(() => void vi.advanceTimersByTime(450));
  fireEvent.pointerUp(row, { clientX: 10, clientY: 10, pointerId: 1 });
  expect(onLongPress).toHaveBeenCalledTimes(1);
  expect(onOpen).toHaveBeenCalledTimes(1);
  fireEvent.pointerDown(row, { clientX: 10, clientY: 10, pointerId: 1 });
  fireEvent.pointerMove(row, { clientX: 10, clientY: 30, pointerId: 1 });
  act(() => void vi.advanceTimersByTime(450));
  fireEvent.pointerUp(row, { clientX: 10, clientY: 30, pointerId: 1 });
  expect(onLongPress).toHaveBeenCalledTimes(1);
  expect(onOpen).toHaveBeenCalledTimes(1);
});

test('in selection mode a tap toggles instead of opening', () => {
  const onOpen = vi.fn();
  const onToggle = vi.fn();
  list([video('v1')], { onOpen, onToggle, selection: new Set() });
  const row = document.querySelector('[data-row]')!;
  fireEvent.pointerDown(row, { clientX: 10, clientY: 10, pointerId: 1 });
  fireEvent.pointerUp(row, { clientX: 10, clientY: 10, pointerId: 1 });
  expect(onToggle).toHaveBeenCalledTimes(1);
  expect(onOpen).not.toHaveBeenCalled();
});

test('the lists tree indents by depth and shows counts', () => {
  const onOpen = vi.fn();
  render(
    <ListsScreen
      lists={[
        { id: 'PL1', title: 'Podcasts', count: 12, depth: 0, pinned: false, color: 0, archive: false },
        { id: 'PL2', title: 'Tech talks', count: null, depth: 1, pinned: false, color: 1, archive: false },
      ]}
      onOpen={onOpen}
    />,
  );
  const sub = screen.getByRole('button', { name: /Tech talks/ });
  expect(sub.style.paddingLeft).toBe('34px');
  expect(screen.getByRole('button', { name: /Podcasts/ }).style.paddingLeft).toBe('16px');
  expect(screen.getByText('12')).toBeTruthy();
  fireEvent.click(sub);
  expect(onOpen).toHaveBeenCalledWith('PL2');
});

test('the Watch Later screen filters by search', async () => {
  const s = stubClient({ snapshot: snapshotWith({ wl: { total: 2, entries: [video('v1', { title: 'Çay demlemek' }), video('v2', { title: 'Bread' })] } }) });
  render(<PhoneRoot client={s.client} env="test" initialRect={RECT} />);
  fireEvent.click(screen.getByRole('button', { name: 'Watch Later' }));
  expect(screen.getByText('Bread')).toBeTruthy();
  fireEvent.change(screen.getByRole('textbox', { name: 'Search' }), { target: { value: 'cay' } });
  await act(() => new Promise((r) => setTimeout(r, 200)));
  expect(screen.queryByText('Bread')).toBeNull();
  expect(screen.getByText('Çay demlemek')).toBeTruthy();
});

test('an unloaded list asks the manager to load it once', () => {
  const s = stubClient({ snapshot: snapshotWith({ lists: [{ id: 'PL1', title: 'Podcasts', count: 3, depth: 0, pinned: false, color: 0, archive: false }] }) });
  render(<PhoneRoot client={s.client} env="test" initialRect={RECT} />);
  fireEvent.click(screen.getByRole('button', { name: 'Lists' }));
  fireEvent.click(screen.getByRole('button', { name: /Podcasts/ }));
  expect(screen.getByText('Loading list…')).toBeTruthy();
  expect(s.sent.map((c) => [c.kind, c.args])).toEqual([['open-list', { listId: 'PL1' }]]);
});
