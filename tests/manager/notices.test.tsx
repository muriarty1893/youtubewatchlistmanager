// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Operation } from '../../src/app/types';
import { KEYS, memoryKV } from '../../src/store/kv';
import { WlmError } from '../../src/youtube/errors';
import { renderManager, vid, vids } from './render';

afterEach(cleanup);

const loggedOut = () => new WlmError('NotLoggedIn', 'logged out', { status: 401 });

test('notice renders and dismisses', async () => {
  const { c, entryOf } = await renderManager(vids(5));
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  await act(() => c.idle());
  expect(screen.getByText('Removed 1 of 1 — confirmed by YouTube')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByText('Removed 1 of 1 — confirmed by YouTube')).toBeNull();
});

test('the result notification offers Undo for that change', async () => {
  const { c, entryOf } = await renderManager(vids(5));
  let op!: Operation;
  act(() => {
    op = c.remove([entryOf(vid(1))])!;
  });
  await act(() => c.idle());
  const spy = vi.spyOn(c, 'undo');
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(spy).toHaveBeenCalledWith(op.id);
  await act(() => c.idle());
});

test('two changes finishing in a row update one notification', async () => {
  const { c, container, entryOf } = await renderManager(vids(5));
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  await act(() => c.idle());
  act(() => {
    c.remove([entryOf(vid(2))]);
  });
  await act(() => c.idle());
  const shown = container.querySelectorAll('[data-notice]');
  expect(shown).toHaveLength(1);
  expect(shown[0]!.textContent).toContain('Removed 1 of 1 — confirmed by YouTube');
});

test('a failed change shows the logged-out banner', async () => {
  const { c, entryOf } = await renderManager(vids(5), { pageSize: 50, failOn: [{ method: 'removeEntries', call: 1, error: loggedOut() }] });
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  await act(() => c.idle());
  expect(screen.getByText("You're logged out of YouTube in Brave.")).toBeTruthy();
});

test('the logged-out banner goes away once YouTube answers again', async () => {
  const { c, entryOf } = await renderManager(vids(5), { pageSize: 50, failOn: [{ method: 'removeEntries', call: 1, error: loggedOut() }] });
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  await act(() => c.idle());
  expect(screen.getByText("You're logged out of YouTube in Brave.")).toBeTruthy();
  await act(() => c.refresh());
  expect(screen.queryByText("You're logged out of YouTube in Brave.")).toBeNull();
});

test('paused banner continues the operation', async () => {
  const kv = memoryKV();
  const op: Operation = {
    id: 'opP',
    kind: 'remove',
    label: 'Remove 2 videos',
    createdAt: 0,
    status: 'running',
    error: null,
    undoOf: null,
    items: [
      { videoId: vid(1), entryId: 'orig-1', title: 't1', state: 'queued' },
      { videoId: vid(2), entryId: 'orig-2', title: 't2', state: 'queued' },
    ],
  };
  await kv.set(KEYS.queue, [op]);
  const { c } = await renderManager(vids(5), { pageSize: 50 }, (f) => f, kv);
  const spy = vi.spyOn(c, 'continueOp');
  expect(screen.getByText('An unfinished removal was found: 0 of 2 done. Continue?')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(spy).toHaveBeenCalledWith('opP');
  await act(() => c.idle());
});

test('count mismatch warning renders', async () => {
  await renderManager(vids(3), { pageSize: 50, hidden: [vid(1)] });
  expect(screen.getByText("Loaded 2 of 3 — some entries couldn't be loaded")).toBeTruthy();
});
