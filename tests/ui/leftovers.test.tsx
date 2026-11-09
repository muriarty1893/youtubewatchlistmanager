// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { memoryKV } from '../../src/store/kv';
import { WlmError } from '../../src/youtube/errors';
import { renderApp, vid, vids } from './helpers';

afterEach(cleanup);

const root = (container: HTMLElement) => container.querySelector('.wlm-app') as HTMLElement;
const checkbox = (videoId: string) => screen.getByLabelText(`Select Title ${videoId}`);
const rowMeta = (container: HTMLElement, videoId: string) =>
  container.querySelector(`.row[data-video-id="${videoId}"] .meta`) as HTMLElement;
const selected = (c: { getState: () => { selection: { ids: ReadonlySet<string> } } }) => [...c.getState().selection.ids].sort();

function gate() {
  let open!: () => void;
  const p = new Promise<void>((r) => (open = r));
  return { p, open };
}

test('clicking a row (not a link or the checkbox) selects it, and clicking again unselects it', async () => {
  const { c, container, entryOf } = await renderApp(vids(10));
  const list = container.querySelector('.list') as HTMLElement;
  fireEvent.pointerDown(rowMeta(container, vid(2)), { button: 0, buttons: 1, clientY: 2 * 72 + 10 });
  fireEvent.pointerUp(list, { button: 0, clientY: 2 * 72 + 10 });
  expect(selected(c)).toEqual([entryOf(vid(2))]);
  fireEvent.pointerDown(rowMeta(container, vid(2)), { button: 0, buttons: 1, clientY: 2 * 72 + 10 });
  fireEvent.pointerUp(list, { button: 0, clientY: 2 * 72 + 10 });
  expect(selected(c)).toEqual([]);
});

test('shift-clicking a row selects a range', async () => {
  const { c, container, entryOf } = await renderApp(vids(10));
  const list = container.querySelector('.list') as HTMLElement;
  fireEvent.click(checkbox(vid(1)));
  fireEvent.pointerDown(rowMeta(container, vid(3)), { button: 0, buttons: 1, shiftKey: true, clientY: 3 * 72 + 10 });
  fireEvent.pointerUp(list, { button: 0, shiftKey: true, clientY: 3 * 72 + 10 });
  expect(selected(c)).toEqual([1, 2, 3].map((i) => entryOf(vid(i))).sort());
});

test('dragging across rows does not also toggle the row it started on', async () => {
  const { c, container, entryOf } = await renderApp(vids(10));
  const list = container.querySelector('.list') as HTMLElement;
  fireEvent.pointerDown(rowMeta(container, vid(1)), { button: 0, buttons: 1, clientY: 72 + 10 });
  fireEvent.pointerMove(list, { buttons: 1, clientY: 3 * 72 + 10 });
  fireEvent.pointerUp(list, { button: 0, clientY: 3 * 72 + 10 });
  expect(selected(c)).toEqual([1, 2, 3].map((i) => entryOf(vid(i))).sort());
});

test('Shift+J extends from the focused row, not from an earlier click', async () => {
  const { c, container, entryOf } = await renderApp(vids(10));
  const r = root(container);
  fireEvent.click(checkbox(vid(1)));
  for (let i = 0; i < 4; i++) fireEvent.keyDown(r, { key: 'j' });
  fireEvent.keyDown(r, { key: 'J', shiftKey: true });
  expect(selected(c)).toEqual([1, 5, 6].map((i) => entryOf(vid(i))).sort());
});

test('a held D in triage removes only one video', async () => {
  const r = await renderApp(vids(20));
  fireEvent.click(screen.getByRole('button', { name: 'Triage' }));
  const view = screen.getByRole('dialog', { name: 'Triage' });
  fireEvent.keyDown(view, { key: 'd' });
  for (let i = 0; i < 5; i++) fireEvent.keyDown(view, { key: 'd', repeat: true });
  expect(screen.getByText('2 / 20')).toBeTruthy();
  await act(() => r.c.idle());
});

test('"keep" on a video already sent for removal keeps it counted as removed', async () => {
  const r = await renderApp(vids(12));
  fireEvent.click(screen.getByRole('button', { name: 'Triage' }));
  const view = screen.getByRole('dialog', { name: 'Triage' });
  for (let i = 0; i < 10; i++) fireEvent.keyDown(view, { key: 'd' }); // the 10th sends the batch
  fireEvent.keyDown(view, { key: 'ArrowLeft' });
  fireEvent.keyDown(view, { key: 'k' });
  expect(screen.getByText('Already sent — use Undo in Activity')).toBeTruthy();
  fireEvent.keyDown(view, { key: 'k' });
  fireEvent.keyDown(view, { key: 'k' });
  expect(screen.getByText('Kept 2 · Removed 10')).toBeTruthy();
  await act(() => r.c.idle());
});

test('the connection test cannot be started while a change is running', async () => {
  const g = gate();
  const { c, entryOf } = await renderApp(
    vids(5),
    { pageSize: 50 },
    (f) => ({
      loadPage: (o) => f.loadPage(o),
      addVideos: (ids) => f.addVideos(ids),
      removeEntries: async (ids) => {
        await g.p;
        return f.removeEntries(ids);
      },
    }),
    memoryKV(),
    { onRunSelfTest: () => {} },
  );
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  fireEvent.click(screen.getByRole('button', { name: /^Activity/ }));
  expect((screen.getByRole('button', { name: 'Run connection test' }) as HTMLButtonElement).disabled).toBe(true);
  g.open();
  await act(() => c.idle());
  expect((screen.getByRole('button', { name: 'Run connection test' }) as HTMLButtonElement).disabled).toBe(false);
});

test('the logged-out banner goes away once YouTube answers again', async () => {
  const loggedOut = new WlmError('NotLoggedIn', 'logged out', { status: 401 });
  const { c, entryOf } = await renderApp(vids(5), { pageSize: 50, failOn: [{ method: 'removeEntries', call: 1, error: loggedOut }] });
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  await act(() => c.idle());
  expect(screen.getByText("You're logged out of YouTube in Brave.")).toBeTruthy();
  await act(() => c.refresh());
  expect(screen.queryByText("You're logged out of YouTube in Brave.")).toBeNull();
});

test('after Esc, Shift+J starts again from the focused row', async () => {
  const { c, container, entryOf } = await renderApp(vids(10));
  const r = root(container);
  fireEvent.keyDown(r, { key: 'j' });
  fireEvent.keyDown(r, { key: 'J', shiftKey: true });
  fireEvent.keyDown(r, { key: 'J', shiftKey: true });
  fireEvent.keyDown(r, { key: 'Escape' });
  fireEvent.keyDown(r, { key: 'J', shiftKey: true });
  expect(selected(c)).toEqual([2, 3].map((i) => entryOf(vid(i))).sort());
});

test('after Clear, Shift+J starts again from the focused row', async () => {
  const { c, container, entryOf } = await renderApp(vids(10));
  const r = root(container);
  fireEvent.keyDown(r, { key: 'j' });
  fireEvent.keyDown(r, { key: 'J', shiftKey: true });
  fireEvent.keyDown(r, { key: 'J', shiftKey: true });
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  fireEvent.keyDown(r, { key: 'J', shiftKey: true });
  expect(selected(c)).toEqual([2, 3].map((i) => entryOf(vid(i))).sort());
});
