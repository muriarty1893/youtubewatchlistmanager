// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { renderManager, vid, vids } from './render';

afterEach(cleanup);

const root = (container: HTMLElement) => container.querySelector('[data-app]') as HTMLElement;
const selected = (c: { getState: () => { selection: { ids: ReadonlySet<string> } } }) => [...c.getState().selection.ids].sort();

test('selection bar removes and moves', async () => {
  const { c, entryOf } = await renderManager(vids(10));
  expect(screen.queryByText(/selected$/)).toBeNull();
  act(() => c.toggle(entryOf(vid(4))));
  expect(screen.getByText('1 selected')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Move to top' }));
  expect(c.getState().customOrder[0]).toBe(vid(4));
  fireEvent.click(screen.getByRole('button', { name: 'Move to bottom' }));
  expect(c.getState().customOrder.at(-1)).toBe(vid(4));
  const spy = vi.spyOn(c, 'remove');
  fireEvent.click(screen.getByRole('button', { name: 'Remove 1' }));
  expect(spy).toHaveBeenCalledWith([entryOf(vid(4))]);
  await act(() => c.idle());
});

test('after Clear, Shift+J starts again from the focused row', async () => {
  const { c, container, entryOf } = await renderManager(vids(10));
  const r = root(container);
  fireEvent.keyDown(r, { key: 'j' });
  fireEvent.keyDown(r, { key: 'J', shiftKey: true });
  fireEvent.keyDown(r, { key: 'J', shiftKey: true });
  fireEvent.click(screen.getByRole('button', { name: 'Clear selection' }));
  fireEvent.keyDown(r, { key: 'J', shiftKey: true });
  expect(selected(c)).toEqual([2, 3].map((i) => entryOf(vid(i))).sort());
});

test('Select all M matching selects every match and then hides', async () => {
  const { c, entryOf } = await renderManager(vids(150), { pageSize: 100 });
  fireEvent.change(screen.getByPlaceholderText('Search titles and channels'), { target: { value: 'x00000000' } });
  act(() => c.toggle(entryOf(vid(3))));
  fireEvent.click(screen.getByRole('button', { name: 'Select all 100 matching' }));
  expect(c.getState().selection.ids.size).toBe(100);
  expect(screen.getByText('100 selected')).toBeTruthy();
  expect(screen.queryByRole('button', { name: /Select all/ })).toBeNull();
});
