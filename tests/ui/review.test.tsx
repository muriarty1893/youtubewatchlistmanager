// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { renderApp, vid, vids } from './helpers';

afterEach(cleanup);

const root = (container: HTMLElement) => container.querySelector('.wlm-app') as HTMLElement;

async function withAddOf2() {
  const r = await renderApp(vids(5));
  act(() => {
    r.c.addFromText('https://youtu.be/AAAAAAAAAAA https://youtu.be/BBBBBBBBBBB');
  });
  await act(() => r.c.idle());
  return r;
}

test('I2: Ctrl+Z on an add of several videos asks first', async () => {
  const { c, container } = await withAddOf2();
  const spy = vi.spyOn(c, 'undo');
  fireEvent.keyDown(root(container), { key: 'z', ctrlKey: true });
  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText('Remove 2 videos from Watch Later?')).toBeTruthy();
  expect(spy).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
  expect(spy).toHaveBeenCalledWith(c.getState().history[0]!.opId);
  await act(() => c.idle());
});

test('I2: Activity Undo on an add of several videos asks first', async () => {
  const { c } = await withAddOf2();
  const spy = vi.spyOn(c, 'undo');
  fireEvent.click(screen.getByRole('button', { name: /^Activity/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(screen.getByText('Remove 2 videos from Watch Later?')).toBeTruthy();
  expect(spy).not.toHaveBeenCalled();
});

test('I3: the confirm dialog focuses Cancel, and a held Delete does not open it', async () => {
  const { c, container, entryOf } = await renderApp(vids(5));
  act(() => [1, 2].forEach((i) => c.toggle(entryOf(vid(i)))));
  fireEvent.keyDown(root(container), { key: 'Delete', repeat: true });
  expect(screen.queryByRole('dialog')).toBeNull();
  fireEvent.keyDown(root(container), { key: 'Delete' });
  const dialog = screen.getByRole('dialog');
  expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' }));
});

test('I4: thumbnails are not draggable and a cancelled pointer ends drag-select', async () => {
  const { c, container } = await renderApp(vids(20));
  expect(container.querySelector('.row img')!.getAttribute('draggable')).toBe('false');
  const spy = vi.spyOn(c, 'dragSelect');
  const list = container.querySelector('.list') as HTMLElement;
  const meta = container.querySelector('.row .meta') as HTMLElement;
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

test('M8: a list change does not scroll back to the focused row', async () => {
  const { c, container, entryOf } = await renderApp(vids(100), { pageSize: 100 });
  fireEvent.keyDown(root(container), { key: 'j' });
  const list = container.querySelector('.list') as HTMLElement;
  const scrollTo = vi.spyOn(list, 'scrollTo');
  act(() => {
    c.remove([entryOf(vid(50))]);
  });
  await act(() => c.idle());
  expect(scrollTo).not.toHaveBeenCalled();
});

test('I9: one triage session saves one backup', async () => {
  const { c } = await renderApp(vids(30));
  fireEvent.click(screen.getByRole('button', { name: 'Triage' }));
  const view = screen.getByRole('dialog', { name: 'Triage' });
  for (let i = 0; i < 20; i++) fireEvent.keyDown(view, { key: 'd' });
  await act(() => c.idle());
  expect(c.getState().backups).toHaveLength(1);
});
