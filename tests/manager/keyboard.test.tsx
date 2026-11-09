// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { renderManager, vid, vids } from './render';

afterEach(cleanup);

const root = (container: HTMLElement) => container.querySelector('[data-app]') as HTMLElement;
const checkbox = (videoId: string) => screen.getByLabelText(`Select Title ${videoId}`);
const selected = (c: { getState: () => { selection: { ids: ReadonlySet<string> } } }) => [...c.getState().selection.ids].sort();

test('j/k and x select the focused row', async () => {
  const { c, container, entryOf } = await renderManager(vids(10));
  const r = root(container);
  fireEvent.keyDown(r, { key: 'j' });
  fireEvent.keyDown(r, { key: 'j' });
  fireEvent.keyDown(r, { key: 'x' });
  expect([...c.getState().selection.ids]).toEqual([entryOf(vid(1))]);
});

test('keys typed in the search box do not trigger shortcuts', async () => {
  const { c, entryOf } = await renderManager(vids(10));
  act(() => c.toggle(entryOf(vid(2))));
  const search = screen.getByPlaceholderText('Search titles and channels');
  fireEvent.keyDown(search, { key: 'x' });
  fireEvent.keyDown(search, { key: 'Delete' });
  fireEvent.keyDown(search, { key: 'a', ctrlKey: true });
  expect(c.getState().selection.ids.size).toBe(1);
  expect(c.getState().pendingRemoval.size).toBe(0);
});

test('/ focuses the search box', async () => {
  const { container } = await renderManager(vids(10));
  fireEvent.keyDown(root(container), { key: '/' });
  expect(document.activeElement).toBe(screen.getByPlaceholderText('Search titles and channels'));
});

test('Shift+J extends from the focused row, not from an earlier click', async () => {
  const { c, container, entryOf } = await renderManager(vids(10));
  const r = root(container);
  fireEvent.click(checkbox(vid(1)));
  for (let i = 0; i < 4; i++) fireEvent.keyDown(r, { key: 'j' });
  fireEvent.keyDown(r, { key: 'J', shiftKey: true });
  expect(selected(c)).toEqual([1, 5, 6].map((i) => entryOf(vid(i))).sort());
});

test('after Esc, Shift+J starts again from the focused row', async () => {
  const { c, container, entryOf } = await renderManager(vids(10));
  const r = root(container);
  fireEvent.keyDown(r, { key: 'j' });
  fireEvent.keyDown(r, { key: 'J', shiftKey: true });
  fireEvent.keyDown(r, { key: 'J', shiftKey: true });
  fireEvent.keyDown(r, { key: 'Escape' });
  fireEvent.keyDown(r, { key: 'J', shiftKey: true });
  expect(selected(c)).toEqual([2, 3].map((i) => entryOf(vid(i))).sort());
});

test('Ctrl+A with a filter selects all matching, including rows not rendered', async () => {
  const { c, container } = await renderManager(vids(150), { pageSize: 100 });
  fireEvent.change(screen.getByPlaceholderText('Search titles and channels'), { target: { value: 'x00000000' } });
  expect(c.visible()).toHaveLength(100);
  expect(container.querySelectorAll('[data-video-id]').length).toBeLessThan(100);
  fireEvent.keyDown(root(container), { key: 'a', ctrlKey: true });
  expect(c.getState().selection.ids.size).toBe(100);
});

test('Delete with 3 selected asks first, then removes the 3', async () => {
  const { c, container, entryOf } = await renderManager(vids(10));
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
  const { c, container, entryOf } = await renderManager(vids(10));
  const spy = vi.spyOn(c, 'remove');
  act(() => c.toggle(entryOf(vid(2))));
  fireEvent.keyDown(root(container), { key: 'Delete' });
  expect(screen.queryByText(/from Watch Later\?/)).toBeNull();
  expect(spy).toHaveBeenCalledWith([entryOf(vid(2))]);
  await act(() => c.idle());
});

test('I3: the confirm dialog focuses Cancel, and a held Delete does not open it', async () => {
  const { c, container, entryOf } = await renderManager(vids(5));
  act(() => [1, 2].forEach((i) => c.toggle(entryOf(vid(i)))));
  fireEvent.keyDown(root(container), { key: 'Delete', repeat: true });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.keyDown(root(container), { key: 'Delete' });
  const dialog = screen.getByRole('dialog');
  await vi.waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' })));
});

test('I2: Ctrl+Z on an add of several videos asks first', async () => {
  const r = await renderManager(vids(5));
  act(() => {
    r.c.addFromText('https://youtu.be/AAAAAAAAAAA https://youtu.be/BBBBBBBBBBB');
  });
  await act(() => r.c.idle());
  const spy = vi.spyOn(r.c, 'undo');
  fireEvent.keyDown(root(r.container), { key: 'z', ctrlKey: true });
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText('Remove 2 videos from Watch Later?')).toBeTruthy();
  expect(spy).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
  expect(spy).toHaveBeenCalledWith(r.c.getState().history[0]!.opId);
  await act(() => r.c.idle());
});
