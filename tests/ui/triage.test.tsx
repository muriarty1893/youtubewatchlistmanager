// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { renderApp, vids } from './helpers';

afterEach(cleanup);

async function startTriage(n = 20) {
  const r = await renderApp(vids(n));
  const spy = vi.spyOn(r.c, 'remove');
  fireEvent.click(screen.getByRole('button', { name: 'Triage' }));
  const view = screen.getByRole('dialog', { name: 'Triage' });
  const press = (key: string) => fireEvent.keyDown(view, { key });
  return { ...r, spy, press };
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
  expect(screen.getByText('1 / 3')).toBeTruthy();
  press('k');
  expect(screen.getByText('2 / 3')).toBeTruthy();
  press('d');
  press('k');
  expect(screen.getByText('Kept 2 · Removed 1')).toBeTruthy();
  await act(() => c.idle());
});

test('triage keys do not reach the list shortcuts', async () => {
  const { c, press } = await startTriage(5);
  press('x');
  press('Delete');
  expect(c.getState().selection.ids.size).toBe(0);
});
