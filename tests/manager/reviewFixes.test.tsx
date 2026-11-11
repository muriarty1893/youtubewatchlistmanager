// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ManagerRoot } from '../../src/manager/ManagerRoot';
import { SelfTestModal } from '../../src/manager/SelfTestModal';
import { theme } from '../../src/manager/theme';
import { FakeWatchLater } from '../helpers/fakeWatchLater';
import { fakeTransport } from '../helpers/fakeTransport';
import { makeController, renderManager, vid, vids } from './render';

afterEach(() => {
  vi.useRealTimers();
  cleanup();
});

test('the connection test shows its panel with real transitions (not only in test mode)', async () => {
  const c = makeController(new FakeWatchLater(vids(3)));
  render(
    <MantineProvider theme={theme} forceColorScheme="dark">
      <SelfTestModal opened onClose={() => {}} transport={fakeTransport([]).transport} controller={c} />
    </MantineProvider>,
  );
  expect(await screen.findByRole('button', { name: 'Run test' }, { timeout: 2000 })).toBeTruthy();
});

async function inTriage(n = 5) {
  const r = await renderManager(vids(n));
  fireEvent.click(screen.getByRole('button', { name: /^Triage/ }));
  return { ...r, view: screen.getByRole('dialog', { name: 'Triage' }) };
}

test('triage buttons keep the focus on triage, and a held Enter on a focused button does nothing more', async () => {
  const { c } = await inTriage();
  const remove = screen.getByRole('button', { name: /^Remove from Watch Later(?!:)/ });
  expect(fireEvent.mouseDown(remove)).toBe(false); // a click doesn't move the focus onto the button
  fireEvent.click(remove);
  expect(fireEvent.keyDown(remove, { key: 'Enter', repeat: true })).toBe(false); // the repeat is swallowed
  await act(() => c.idle());
});

test('Space on a focused triage button presses that button instead of Keep', async () => {
  const { view } = await inTriage();
  const exit = screen.getByRole('button', { name: /^Exit/ });
  const keep = fireEvent.keyDown(exit, { key: ' ' });
  expect(keep).toBe(true); // the button's own action goes ahead
  expect(view.textContent).toContain('1 of 5'); // nothing was decided
});

test('messages move above the selection bar while it is open', async () => {
  const { c, container, entryOf } = await renderManager(vids(5));
  const stack = container.querySelector('[data-toasts]')!;
  expect(stack.getAttribute('data-raised')).toBe('false');
  act(() => c.toggle(entryOf(vid(1))));
  expect(stack.getAttribute('data-raised')).toBe('true');
});

test('a new change with the same message gets its own 6 seconds', async () => {
  const { c, entryOf } = await renderManager(vids(5));
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  await act(() => c.idle());
  act(() => vi.advanceTimersByTime(4000));
  act(() => {
    c.remove([entryOf(vid(2))]);
  });
  await act(() => c.idle());
  act(() => vi.advanceTimersByTime(3000)); // 7 s after the first change, 3 s after the second
  expect(screen.queryByText('Removed 1 of 1 — confirmed by YouTube')).not.toBeNull();
  act(() => vi.advanceTimersByTime(3500));
  expect(screen.queryByText('Removed 1 of 1 — confirmed by YouTube')).toBeNull();
});

test('before the first load finishes, nothing claims the list is empty', async () => {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const c = makeController(new FakeWatchLater(vids(250), { pageSize: 100 }), (f) => ({
    loadPage: async (o) => {
      await gate;
      return f.loadPage(o);
    },
    addVideos: (ids) => f.addVideos(ids),
    removeEntries: (ids) => f.removeEntries(ids),
  }));
  render(<ManagerRoot controller={c} env="test" initialRect={{ width: 1200, height: 3000 }} />);
  const starting = c.start();
  expect(await screen.findByText('Loading your list…')).toBeTruthy();
  expect(screen.queryByText('0 videos')).toBeNull();
  expect(screen.queryByText('5,000 free')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Triage 0' })).toBeNull();
  open();
  await act(() => starting);
  expect(screen.getByText('250 videos')).toBeTruthy();
});
