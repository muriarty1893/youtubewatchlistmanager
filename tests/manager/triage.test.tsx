// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { renderManager, vids } from './render';

afterEach(cleanup);

async function startTriage(n = 20) {
  const r = await renderManager(vids(n));
  const spy = vi.spyOn(r.c, 'remove');
  fireEvent.click(screen.getByRole('button', { name: /^Triage/ }));
  const view = screen.getByRole('dialog', { name: 'Triage' });
  const press = (key: string, extra: Record<string, unknown> = {}) => fireEvent.keyDown(view, { key, ...extra });
  return { ...r, spy, press, view };
}

test('10 removals are sent as one batch', async () => {
  const { c, spy, press } = await startTriage();
  for (let i = 0; i < 10; i++) press('d');
  expect(spy).toHaveBeenCalledTimes(1);
  expect(spy.mock.calls[0]![0]).toHaveLength(10);
  expect(spy.mock.calls[0]![1]).toBe('Triage: remove 10 videos');
  await act(() => c.idle());
});

test('leaving sends what is pending', async () => {
  const { c, spy, press } = await startTriage();
  press('d');
  press('d');
  press('d');
  expect(spy).not.toHaveBeenCalled();
  press('Escape');
  expect(spy).toHaveBeenCalledTimes(1);
  expect(spy.mock.calls[0]![0]).toHaveLength(3);
  expect(screen.queryByRole('dialog', { name: 'Triage' })).toBeNull();
  await act(() => c.idle());
});

test('changing an unsent decision cancels it', async () => {
  const { spy, press } = await startTriage();
  press('d');
  press('ArrowLeft');
  press('k');
  press('Escape');
  expect(spy).not.toHaveBeenCalled();
});

test('counter and end screen', async () => {
  const { c, press } = await startTriage(3);
  expect(screen.getByText('1 of 3')).toBeTruthy();
  press('k');
  expect(screen.getByText('2 of 3')).toBeTruthy();
  press('d');
  press('k');
  expect(screen.getByText('Kept 2 · Removed 1')).toBeTruthy();
  await act(() => c.idle());
});

test('the buttons do what the keys do', async () => {
  const { c, spy } = await startTriage(3);
  fireEvent.click(screen.getByRole('button', { name: /^Remove from Watch Later(?!:)/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Keep/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Keep/ }));
  expect(spy).toHaveBeenCalledTimes(1);
  expect(screen.getByText('Kept 2 · Removed 1')).toBeTruthy();
  await act(() => c.idle());
});

test('triage keys do not reach the list shortcuts', async () => {
  const { c, press } = await startTriage(5);
  press('x');
  press('Delete');
  expect(c.getState().selection.ids.size).toBe(0);
});

test('a held D in triage removes only one video', async () => {
  const { c, press } = await startTriage(20);
  press('d');
  for (let i = 0; i < 5; i++) press('d', { repeat: true });
  expect(screen.getByText('2 of 20')).toBeTruthy();
  await act(() => c.idle());
});

test('"keep" on a video already sent for removal keeps it counted as removed', async () => {
  const { c, press } = await startTriage(12);
  for (let i = 0; i < 10; i++) press('d'); // the 10th sends the batch
  press('ArrowLeft');
  press('k');
  expect(screen.getByText('Already sent — use Undo in Activity')).toBeTruthy();
  press('k');
  press('k');
  expect(screen.getByText('Kept 2 · Removed 10')).toBeTruthy();
  await act(() => c.idle());
});

test('I9: one triage session saves one backup', async () => {
  const { c, press } = await startTriage(30);
  for (let i = 0; i < 20; i++) press('d');
  await act(() => c.idle());
  expect(c.getState().backups).toHaveLength(1);
});

test('the selection bar hides while triage is open', async () => {
  const r = await renderManager(vids(5));
  act(() => r.c.toggle(r.entryOf(vids(5)[1]!)));
  expect(screen.getByText('1 selected')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: /^Triage/ }));
  expect(screen.queryByText('1 selected')).toBeNull();
  fireEvent.keyDown(screen.getByRole('dialog', { name: 'Triage' }), { key: 'Escape' });
  expect(screen.getByText('1 selected')).toBeTruthy();
});

test('an unavailable video shows what it is in place of the thumbnail', async () => {
  const r = await renderManager(vids(3), { pageSize: 50, details: { [vids(3)[0]!]: { title: 'Deleted video', channelName: null, durationSec: null, available: false } } });
  fireEvent.click(screen.getByRole('button', { name: /^Triage/ }));
  const view = screen.getByRole('dialog', { name: 'Triage' });
  expect(view.querySelector('[data-thumb]')!.textContent).toBe('Deleted video');
  await act(() => r.c.idle());
});
