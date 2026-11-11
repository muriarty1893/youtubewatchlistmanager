// @vitest-environment happy-dom
// List-aware cards, rows, toolbar and reordering (Plan 3b-2 Task 9).
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { renderLists } from './renderLists';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const sidebar = () => screen.getByRole('complementary', { name: 'Sidebar' });
const card = (container: HTMLElement, videoId: string) => container.querySelector(`[data-video-id="${videoId}"]`) as HTMLElement;
async function open(c: { idle(): Promise<void> }, name: RegExp) {
  fireEvent.click(within(sidebar()).getByRole('button', { name }));
  await act(() => c.idle());
}

test('cards show the colors of their lists', async () => {
  const yt = new FakeYouTube(['w1', 'w2']);
  yt.seedList('PL1', 'Podcasts', ['w1'], { marker: true });
  yt.seedList('PL2', 'Talks', ['w1', 'w2'], { marker: true });
  const { c, container } = await renderLists(yt);
  await open(c, /Podcasts/);
  await open(c, /Talks/);
  await open(c, /Watch Later/);
  const marks = within(card(container, 'w1')).getByLabelText('In Podcasts, Talks');
  const dots = [...marks.querySelectorAll('span')].map((s) => s.style.background);
  expect(dots).toEqual(['var(--wlm-list-0)', 'var(--wlm-list-1)']);
  expect(within(card(container, 'w2')).getByLabelText('In Talks')).toBeTruthy();
});

test('a list video not in Watch Later shows the chip, and Add back adds it', async () => {
  const yt = new FakeYouTube(['w1']);
  yt.seedList('PL1', 'Podcasts', ['w1', 'x9'], { marker: true });
  const { c, container } = await renderLists(yt);
  await open(c, /Podcasts/);
  expect(within(card(container, 'w1')).queryByText('Not in Watch Later')).toBeNull();
  const outside = card(container, 'x9');
  expect(within(outside).getByText('Not in Watch Later')).toBeTruthy();
  const spy = vi.spyOn(c, 'addBack');
  fireEvent.click(within(outside).getByRole('button', { name: 'Add back' }));
  expect(spy).toHaveBeenCalledWith(['x9']);
  await act(() => c.idle());
  expect(yt.wl.entries().map((e) => e.videoId)).toContain('x9');
  expect(within(card(container, 'x9')).queryByText('Not in Watch Later')).toBeNull();
});

test('videos being added to the open list show Adding…', async () => {
  const yt = new FakeYouTube(['w1', 'w2']);
  const list = yt.seedList('PL1', 'Podcasts', ['w1'], { marker: true });
  const { c, container } = await renderLists(yt);
  await open(c, /Podcasts/);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const add = list.addVideos.bind(list);
  list.addVideos = async (ids) => {
    await gate;
    return add(ids);
  };
  await act(async () => {
    await c.addToLists(['w2'], [{ listId: 'PL1' }]);
  });
  expect(within(card(container, 'w2')).getByText('Adding…')).toBeTruthy();
  release();
  await act(() => c.idle());
  expect(within(card(container, 'w2')).queryByText('Adding…')).toBeNull();
});

test('the toolbar says List order in a list', async () => {
  const yt = new FakeYouTube(['w1']);
  yt.seedList('PL1', 'Podcasts', ['w1', 'x9'], { marker: true });
  const { c } = await renderLists(yt);
  await open(c, /Podcasts/);
  const sort = screen.getByLabelText('Sort') as HTMLSelectElement;
  expect(sort.value).toBe('custom');
  const options = [...sort.options].map((o) => o.textContent);
  expect(options).toContain('List order');
  expect(options).not.toContain('YouTube order');
  expect(options).not.toContain('Custom order');
  expect(screen.getByText('2 videos')).toBeTruthy();
});

test('dragging a row in a list reorders it on YouTube', async () => {
  const yt = new FakeYouTube([]);
  const list = yt.seedList('PL1', 'Podcasts', ['a', 'b', 'c'], { marker: true });
  const { c, container } = await renderLists(yt);
  await open(c, /Podcasts/);
  fireEvent.click(screen.getByLabelText('List'));
  const row = (v: string) => container.querySelector(`[data-row][data-video-id="${v}"]`) as HTMLElement;
  const spy = vi.spyOn(c, 'moveInList');
  const data: Record<string, string> = {};
  const dt = {
    types: ['application/x-wlm-entry'],
    getData: (t: string) => data[t] ?? '',
    setData: (t: string, v: string) => {
      data[t] = v;
    },
    effectAllowed: 'all',
    dropEffect: 'none',
  };
  const entry = (v: string) => list.entries().find((e) => e.videoId === v)!.entryId;
  fireEvent.dragStart(row('c').querySelector('[data-handle]')!, { dataTransfer: dt });
  fireEvent.dragOver(row('a'), { dataTransfer: dt });
  fireEvent.drop(row('a'), { dataTransfer: dt });
  expect(spy).toHaveBeenCalledWith('PL1', [entry('c')], { before: entry('a') });
  await act(() => c.idle());
  expect(list.entries().map((e) => e.videoId)).toEqual(['c', 'a', 'b']);
});
