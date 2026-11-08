// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { renderApp, vid, vids } from './helpers';

afterEach(cleanup);

const root = (container: HTMLElement) => container.querySelector('.wlm-app') as HTMLElement;
const checkbox = (videoId: string) => screen.getByLabelText(`Select Title ${videoId}`);

test('shift-click selects a range', async () => {
  const { c, entryOf } = await renderApp(vids(10));
  fireEvent.click(checkbox(vid(1)));
  fireEvent.click(checkbox(vid(4)), { shiftKey: true });
  expect([...c.getState().selection.ids].sort()).toEqual([1, 2, 3, 4].map((i) => entryOf(vid(i))).sort());
});

test('Ctrl+A with a filter selects all matching, including rows not rendered', async () => {
  const { c, container } = await renderApp(vids(150), { pageSize: 100 });
  fireEvent.change(screen.getByPlaceholderText('Search titles and channels'), { target: { value: 'x00000000' } });
  expect(c.visible()).toHaveLength(100);
  expect(container.querySelectorAll('.row').length).toBeLessThan(100);
  fireEvent.keyDown(root(container), { key: 'a', ctrlKey: true });
  expect(c.getState().selection.ids.size).toBe(100);
  expect(screen.getByText('100 matching')).toBeTruthy();
});

test('Delete with 3 selected asks first, then removes the 3', async () => {
  const { c, container, entryOf } = await renderApp(vids(10));
  const spy = vi.spyOn(c, 'remove');
  const ids = [1, 2, 3].map((i) => entryOf(vid(i)));
  act(() => ids.forEach((id) => c.toggle(id)));
  fireEvent.keyDown(root(container), { key: 'Delete' });
  expect(screen.getByText('Remove 3 videos from Watch Later?')).toBeTruthy();
  expect(screen.getByText('A backup of your list is saved first.')).toBeTruthy();
  expect(spy).not.toHaveBeenCalled();
  fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Remove' }));
  expect(spy).toHaveBeenCalledTimes(1);
  expect([...spy.mock.calls[0]![0]].sort()).toEqual([...ids].sort());
  await act(() => c.idle());
});

test('Delete with 1 selected removes without asking', async () => {
  const { c, container, entryOf } = await renderApp(vids(10));
  const spy = vi.spyOn(c, 'remove');
  act(() => c.toggle(entryOf(vid(2))));
  fireEvent.keyDown(root(container), { key: 'Delete' });
  expect(screen.queryByText(/from Watch Later\?/)).toBeNull();
  expect(spy).toHaveBeenCalledWith([entryOf(vid(2))]);
  await act(() => c.idle());
});

test('typing in search filters the rows', async () => {
  const { container } = await renderApp(vids(10));
  fireEvent.change(screen.getByPlaceholderText('Search titles and channels'), { target: { value: vid(7) } });
  expect(container.querySelectorAll('.row')).toHaveLength(1);
  expect(screen.getByText(`Title ${vid(7)}`)).toBeTruthy();
});

test('keys typed in the search box do not trigger shortcuts', async () => {
  const { c, entryOf } = await renderApp(vids(10));
  act(() => c.toggle(entryOf(vid(2))));
  const search = screen.getByPlaceholderText('Search titles and channels');
  fireEvent.keyDown(search, { key: 'x' });
  fireEvent.keyDown(search, { key: 'Delete' });
  fireEvent.keyDown(search, { key: 'a', ctrlKey: true });
  expect(c.getState().selection.ids.size).toBe(1);
  expect(c.getState().pendingRemoval.size).toBe(0);
});

test('j/k and x select the focused row', async () => {
  const { c, container, entryOf } = await renderApp(vids(10));
  const r = root(container);
  fireEvent.keyDown(r, { key: 'j' });
  fireEvent.keyDown(r, { key: 'j' });
  fireEvent.keyDown(r, { key: 'x' });
  expect([...c.getState().selection.ids]).toEqual([entryOf(vid(1))]);
});

test('selection bar removes and moves', async () => {
  const { c, entryOf } = await renderApp(vids(10));
  act(() => c.toggle(entryOf(vid(4))));
  expect(screen.getByText('1 selected')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Move to top' }));
  expect(c.getState().customOrder[0]).toBe(vid(4));
  await act(() => c.idle());
});
