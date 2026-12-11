// @vitest-environment happy-dom
// Home: the summary and rows of videos to pick from (spec §7).
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { HomeScreen } from '../../src/phone/HomeScreen';
import { snapshotWith, video } from './stubClient';

afterEach(cleanup);

const s = snapshotWith({
  wl: { total: 3, entries: [video('v1', { title: 'One' }), video('v2', { title: 'Two' }), video('v3', { title: 'Three' })] },
  listEntries: { PL1: [video('v8', { title: 'Eight' })] },
  home: {
    wlCount: 4612,
    wlSeconds: 2923200,
    listCount: 1,
    watchedCount: 0,
    recent: ['v1', 'v2'],
    continueWatching: [],
    quick: ['v3', 'vGone'],
    lists: [{ id: 'PL1', title: 'Podcasts', count: 1, seconds: 60, pinned: true, color: 0, thumbs: ['v8'] }],
  },
});

const renderHome = (over: Partial<Parameters<typeof HomeScreen>[0]> = {}) => render(<HomeScreen snapshot={s} onOpenVideo={() => {}} onOpenList={() => {}} onPlay={() => {}} {...over} />);

test('the summary line', () => {
  renderHome();
  expect(screen.getByText('4,612 videos · 812 h waiting · 92% full')).toBeTruthy();
});

test('rows in order; empty rows are hidden', () => {
  const { container } = renderHome();
  const titles = [...container.querySelectorAll('.p-shelf-title')].map((e) => e.textContent);
  expect(titles).toEqual(['Short', 'Recently added', 'Podcasts']);
});

test('a card opens its video; an unknown id is skipped', () => {
  const onOpenVideo = vi.fn();
  const { container } = renderHome({ onOpenVideo });
  const shortRow = [...container.querySelectorAll('.p-shelf')].find((e) => e.querySelector('.p-shelf-title')!.textContent === 'Short')!;
  expect(shortRow.querySelectorAll('.p-card')).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Three' }));
  expect(onOpenVideo).toHaveBeenCalledWith(expect.objectContaining({ videoId: 'v3', title: 'Three' }), { kind: 'wl' });
});

test("a list row's title opens the list; its cards come from the list", () => {
  const onOpenList = vi.fn();
  renderHome({ onOpenList });
  expect(screen.getByRole('button', { name: 'Eight' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /Podcasts/ }));
  expect(onOpenList).toHaveBeenCalledWith('PL1');
});

test('a card from a list row opens with that list as its place', () => {
  const onOpenVideo = vi.fn();
  renderHome({ onOpenVideo });
  fireEvent.click(screen.getByRole('button', { name: 'Eight' }));
  expect(onOpenVideo).toHaveBeenCalledWith(expect.objectContaining({ videoId: 'v8' }), { kind: 'list', id: 'PL1' });
  fireEvent.click(screen.getByRole('button', { name: 'One' }));
  expect(onOpenVideo).toHaveBeenLastCalledWith(expect.objectContaining({ videoId: 'v1' }), { kind: 'wl' });
});
