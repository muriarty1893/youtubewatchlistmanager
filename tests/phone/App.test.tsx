// @vitest-environment happy-dom
// The phone app's shell and its full-screen states (spec §7).
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { PhoneRoot } from '../../src/phone/App';
import { snapshotWith, stubClient, video } from './stubClient';

afterEach(cleanup);

const renderApp = (s: ReturnType<typeof stubClient>) => render(<PhoneRoot client={s.client} env="test" />);

test('shows the rail', () => {
  renderApp(stubClient({ snapshot: snapshotWith() }));
  for (const name of ['Home', 'Watch Later']) expect(screen.getByRole('button', { name })).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'Lists' })).toBeNull();
});

test("can't reach the laptop", () => {
  renderApp(stubClient({ connection: 'offline' }));
  expect(screen.getByText("Can't reach the laptop")).toBeTruthy();
});

test('a schema error is shown instead of guessing', () => {
  renderApp(stubClient({ schemaError: 'The laptop runs a different version (schema 2). Update the extension and the hub.' }));
  expect(screen.getByText(/different version \(schema 2\)/)).toBeTruthy();
});

test('manager closed: banner and grey dot', () => {
  const s = stubClient({ snapshot: snapshotWith(), managerOpen: false });
  const { container } = renderApp(s);
  expect(within(screen.getByRole('navigation')).getByText('View only')).toBeTruthy();
  expect(container.querySelector('[data-status]')!.getAttribute('data-status')).toBe('closed');
});

test('the status dot shows open, then busy with a count', () => {
  const s = stubClient({ snapshot: snapshotWith({ wl: { total: 1, entries: [video('va')] } }) });
  const { container } = renderApp(s);
  const dot = () => container.querySelector('[data-status]')!;
  expect(dot().getAttribute('data-status')).toBe('open');
  act(() =>
    s.set({
      snapshot: snapshotWith({ pending: [{ opId: 'o1', kind: 'remove', label: 'Remove', status: 'running', videoIds: ['va'], playlistId: 'WL' }, { opId: 'o2', kind: 'add', label: 'Add', status: 'queued', videoIds: ['vb'], playlistId: 'PL1' }] }),
    }),
  );
  expect(dot().getAttribute('data-status')).toBe('busy');
  expect(dot().querySelector('.p-status-dot')!.textContent).toBe('2');
});
