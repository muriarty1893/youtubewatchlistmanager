// @vitest-environment happy-dom
// Home, the buttons under each video, and the watched archive at the bottom of the side panel.
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { renderLists } from './renderLists';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});
const sidebar = () => screen.getByRole('complementary', { name: 'Sidebar' });
const ids = (yt: FakeYouTube, id: string) => yt.list(id)!.entries().map((e) => e.videoId);

test('Home shows recent videos, lists to pin, bookmarks and opens views from them', async () => {
  const yt = new FakeYouTube(['w1', 'w2', 'w3']);
  yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
  const { c } = await renderLists(yt);
  act(() => c.setQuery({ sort: 'custom' }));
  act(() => void c.addDivider('Weekend', { before: 'w2' }));
  await act(() => c.openSource({ kind: 'home' }));
  expect(screen.getByRole('heading', { name: 'Home' })).toBeTruthy();
  const recent = screen.getByRole('region', { name: 'Recently added' });
  expect(within(recent).getAllByRole('link', { name: /^Play / })).toHaveLength(3);
  const lists = screen.getByRole('region', { name: 'Your lists' });
  fireEvent.click(within(lists).getByRole('button', { name: 'Pin Podcasts' }));
  expect(c.getState().listLayout.pinned).toEqual(['PL1']);
  expect(screen.getByRole('region', { name: 'Pinned lists' })).toBeTruthy();
  // a bookmark opens Watch Later in Custom order
  act(() => c.setQuery({ sort: 'title' }));
  fireEvent.click(within(screen.getByRole('region', { name: 'Bookmarks' })).getByRole('button', { name: /Weekend/ }));
  await act(() => c.idle());
  expect(c.getState().source).toEqual({ kind: 'wl' });
  expect(c.getState().query).toMatchObject({ sort: 'custom', desc: false });
  expect(screen.getByRole('separator', { name: 'Bookmark: Weekend' })).toBeTruthy();
});

test('each video has watched, copy link and remove buttons', async () => {
  const yt = new FakeYouTube(['w1', 'w2']);
  yt.seedList('PL1', 'Podcasts', ['w1', 'x9'], { marker: true });
  const { c } = await renderLists(yt);
  const writeText = vi.fn(async () => {});
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
  const w1 = c.getState().list!.entries.find((e) => e.videoId === 'w1')!;
  fireEvent.click(screen.getByRole('button', { name: `Copy link: ${w1.title}` }));
  await act(async () => {});
  expect(writeText).toHaveBeenCalledWith('https://www.youtube.com/watch?v=w1');
  expect(screen.getByText('Link copied')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: `Remove from Watch Later: ${w1.title}` }));
  await act(() => c.idle());
  expect(ids(yt, 'WL')).toEqual(['w2']);
  // in a list, it removes from the list
  fireEvent.click(within(sidebar()).getByRole('button', { name: /^Podcasts/ }));
  await act(() => c.idle());
  const x9 = c.visible().find((r) => r.videoId === 'x9')!;
  fireEvent.click(screen.getByRole('button', { name: `Remove from Podcasts: ${x9.title}` }));
  await act(() => c.idle());
  expect(ids(yt, 'PL1')).toEqual(['w1']);
});

test('the watched archive sits at the bottom of the side panel, apart from the lists', async () => {
  const yt = new FakeYouTube(['w1', 'w2']);
  yt.seedList('PL1', 'Podcasts', [], { marker: true });
  const { c } = await renderLists(yt);
  expect(within(sidebar()).getByText('Videos you mark watched go here')).toBeTruthy();
  const w1 = c.getState().list!.entries.find((e) => e.videoId === 'w1')!;
  fireEvent.click(screen.getByRole('button', { name: `Mark as watched: ${w1.title}` }));
  await act(() => c.idle());
  const archive = c.getState().lists.find((l) => l.title === 'Watched')!;
  expect(ids(yt, archive.id)).toEqual(['w1']);
  // shown once: at the bottom, not among My lists
  expect(within(sidebar()).getAllByRole('button', { name: /^Watched/ })).toHaveLength(1);
  fireEvent.click(within(sidebar()).getByRole('button', { name: /^Watched/ }));
  await act(() => c.idle());
  expect(c.getState().source).toEqual({ kind: 'list', id: archive.id });
});
