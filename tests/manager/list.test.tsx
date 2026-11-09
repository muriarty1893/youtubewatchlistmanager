// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ROW_HEIGHT } from '../../src/manager/VideoList';
import { renderManager, vid, vids } from './render';

afterEach(cleanup);

const row = (container: HTMLElement, videoId: string) => container.querySelector(`[data-row][data-video-id="${videoId}"]`) as HTMLElement;
const scroller = (container: HTMLElement) => container.querySelector('[data-scroller]') as HTMLElement;
const selected = (c: { getState: () => { selection: { ids: ReadonlySet<string> } } }) => [...c.getState().selection.ids].sort();

async function listOf(n: number) {
  const r = await renderManager(vids(n));
  fireEvent.click(screen.getByLabelText('List'));
  return r;
}

test('drag handles only in unfiltered custom order', async () => {
  const { c, container } = await listOf(5);
  expect(container.querySelectorAll('[data-handle]')).toHaveLength(0);
  act(() => c.setQuery({ sort: 'custom' }));
  expect(container.querySelectorAll('[data-handle]')).toHaveLength(5);
  act(() => c.setQuery({ search: vid(1) }));
  expect(container.querySelectorAll('[data-handle]')).toHaveLength(0);
});

test('dropping a row onto another moves it before', async () => {
  const { c, container } = await listOf(5);
  act(() => c.setQuery({ sort: 'custom' }));
  const spy = vi.spyOn(c, 'move');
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
  fireEvent.dragStart(row(container, vid(3)).querySelector('[data-handle]')!, { dataTransfer: dt });
  fireEvent.dragOver(row(container, vid(1)), { dataTransfer: dt });
  fireEvent.drop(row(container, vid(1)), { dataTransfer: dt });
  expect(spy).toHaveBeenCalledWith([vid(3)], { before: vid(1) });
  await act(() => c.idle());
});

test('I4: thumbnails are not draggable and a cancelled pointer ends drag-select', async () => {
  const { c, container } = await listOf(20);
  expect(row(container, vid(0)).querySelector('img')!.getAttribute('draggable')).toBe('false');
  const spy = vi.spyOn(c, 'dragSelect');
  const list = scroller(container);
  const meta = row(container, vid(0)).querySelector('[data-meta]') as HTMLElement;
  fireEvent.pointerDown(meta, { button: 0, buttons: 1, clientY: 10 });
  fireEvent.pointerCancel(list);
  fireEvent.pointerMove(list, { buttons: 1, clientY: 500 });
  expect(spy).not.toHaveBeenCalled();
  fireEvent.pointerDown(meta, { button: 0, buttons: 1, clientY: 10 });
  fireEvent.pointerMove(list, { buttons: 0, clientY: 500 });
  expect(spy).not.toHaveBeenCalled();
  fireEvent.pointerDown(meta, { button: 0, buttons: 1, clientY: 10 });
  fireEvent.pointerMove(list, { buttons: 1, clientY: 500 });
  expect(spy).toHaveBeenCalled();
});

test('dragging across rows does not also toggle the row it started on', async () => {
  const { c, container, entryOf } = await listOf(10);
  const list = scroller(container);
  fireEvent.pointerDown(row(container, vid(1)).querySelector('[data-meta]')!, { button: 0, buttons: 1, clientY: ROW_HEIGHT + 10 });
  fireEvent.pointerMove(list, { buttons: 1, clientY: 3 * ROW_HEIGHT + 10 });
  fireEvent.pointerUp(list, { button: 0, clientY: 3 * ROW_HEIGHT + 10 });
  expect(selected(c)).toEqual([1, 2, 3].map((i) => entryOf(vid(i))).sort());
});

test('clicking a row toggles it', async () => {
  const { c, container, entryOf } = await listOf(10);
  fireEvent.pointerDown(row(container, vid(2)).querySelector('[data-meta]')!, { button: 0, buttons: 1, clientY: 2 * ROW_HEIGHT + 10 });
  fireEvent.pointerUp(scroller(container), { button: 0, clientY: 2 * ROW_HEIGHT + 10 });
  expect(selected(c)).toEqual([entryOf(vid(2))]);
});

test('M8: a list change does not scroll back to the focused row', async () => {
  const { c, container, entryOf } = await listOf(100);
  fireEvent.pointerDown(row(container, vid(0)).querySelector('[data-meta]')!, { button: 0, buttons: 1, clientY: 10 });
  fireEvent.pointerUp(scroller(container), { button: 0, clientY: 10 });
  const scrollTo = vi.spyOn(scroller(container), 'scrollTo');
  act(() => {
    c.remove([entryOf(vid(50))]);
  });
  await act(() => c.idle());
  expect(scrollTo).not.toHaveBeenCalled();
});
