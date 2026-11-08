// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Operation } from '../../src/app/types';
import { KEYS, memoryKV } from '../../src/store/kv';
import { WlmError } from '../../src/youtube/errors';
import { renderApp, vid, vids } from './helpers';

afterEach(cleanup);

const openActivity = () => fireEvent.click(screen.getByRole('button', { name: /^Activity/ }));

test('a failed op shows Retry and the logged-out banner', async () => {
  const loggedOut = new WlmError('NotLoggedIn', 'logged out', { status: 401 });
  const { c, entryOf } = await renderApp(vids(5), { pageSize: 50, failOn: [{ method: 'removeEntries', call: 1, error: loggedOut }] });
  const spy = vi.spyOn(c, 'retry');
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  await act(() => c.idle());
  expect(screen.getByText("You're logged out of YouTube in Brave.")).toBeTruthy();
  openActivity();
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(spy).toHaveBeenCalledWith(c.getState().operations[0]!.id);
  await act(() => c.idle());
});

test('history Undo calls controller.undo with the record', async () => {
  const { c, entryOf } = await renderApp(vids(5));
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  await act(() => c.idle());
  const spy = vi.spyOn(c, 'undo');
  openActivity();
  fireEvent.click(screen.getByRole('button', { name: 'Undo' }));
  expect(spy).toHaveBeenCalledWith(c.getState().history[0]!.opId);
  await act(() => c.idle());
});

test('notice renders and dismisses', async () => {
  const { c, entryOf } = await renderApp(vids(5));
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  await act(() => c.idle());
  expect(screen.getByText('Removed 1 of 1 — confirmed by YouTube')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
  expect(screen.queryByText('Removed 1 of 1 — confirmed by YouTube')).toBeNull();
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
  const { c } = await renderApp(vids(5), { pageSize: 50 }, (f) => f, kv);
  const spy = vi.spyOn(c, 'continueOp');
  expect(screen.getByText('An unfinished removal was found: 0 of 2 done. Continue?')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(spy).toHaveBeenCalledWith('opP');
  await act(() => c.idle());
});
