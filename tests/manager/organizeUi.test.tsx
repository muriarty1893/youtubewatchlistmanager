// @vitest-environment happy-dom
// Bookmark lines in the view, sublists in the sidebar, the hidden sidebar scrollbar's neighbors.
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { renderLists } from './renderLists';

afterEach(cleanup);
const sidebar = () => screen.getByRole('complementary', { name: 'Sidebar' });

test('B adds a named bookmark line above the focused video, in grid and list', async () => {
  const yt = new FakeYouTube(['w1', 'w2', 'w3']);
  const { c, container } = await renderLists(yt);
  act(() => c.setQuery({ sort: 'custom' }));
  const app = container.querySelector('[data-app]') as HTMLElement;
  fireEvent.keyDown(app, { key: 'j' });
  fireEvent.keyDown(app, { key: 'j' });
  fireEvent.keyDown(app, { key: 'b' });
  const dialog = screen.getByRole('dialog', { name: 'New bookmark line' });
  fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Weekend' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Add' }));
  const line = screen.getByRole('separator', { name: 'Bookmark: Weekend' });
  expect(line).toBeTruthy();
  expect(screen.getByRole('button', { name: 'Bookmarks 1' })).toBeTruthy();
  fireEvent.click(screen.getByLabelText('List'));
  expect(screen.getByRole('separator', { name: 'Bookmark: Weekend' })).toBeTruthy();
  // other sorts hide the lines
  act(() => c.setQuery({ sort: 'title' }));
  expect(screen.queryByRole('separator', { name: /Bookmark/ })).toBeNull();
});

test('sublists sit under their parent in the sidebar and collapse', async () => {
  const yt = new FakeYouTube(['w1']);
  yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
  yt.seedList('PL2', 'Talks', ['b'], { marker: true });
  const { c } = await renderLists(yt);
  act(() => c.nestList('PL2', 'PL1'));
  expect(within(sidebar()).getByRole('button', { name: /Talks/ })).toBeTruthy();
  fireEvent.click(within(sidebar()).getByRole('button', { name: 'Hide sublists of Podcasts' }));
  expect(within(sidebar()).queryByRole('button', { name: /Talks/ })).toBeNull();
  fireEvent.click(within(sidebar()).getByRole('button', { name: 'Show sublists of Podcasts' }));
  fireEvent.click(within(sidebar()).getByRole('button', { name: /^Podcasts/ }));
  await act(() => c.idle());
  // the parent's header links to its sublists
  expect(screen.getByText('Sublists:')).toBeTruthy();
});
