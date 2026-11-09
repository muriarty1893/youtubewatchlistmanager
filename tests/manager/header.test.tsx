// @vitest-environment happy-dom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { ManagerRoot } from '../../src/manager/ManagerRoot';
import { WlmError } from '../../src/youtube/errors';
import { FakeWatchLater } from '../helpers/fakeWatchLater';
import { makeController, renderManager, vid, vids } from './render';

afterEach(cleanup);

test('shows the count, the free places and the sync status', async () => {
  await renderManager(vids(4612), { pageSize: 1000 });
  expect(screen.getByText('4,612 of 5,000')).toBeTruthy();
  expect(screen.getByText('388 free')).toBeTruthy();
  expect(screen.getByText('Synced just now')).toBeTruthy();
});

test('the capacity bar turns amber above 90%', async () => {
  const { unmount } = await renderManager(vids(4612), { pageSize: 1000 });
  expect(screen.getByTestId('capacity').getAttribute('data-full')).toBe('true');
  unmount();
  await renderManager(vids(30));
  expect(screen.getByTestId('capacity').getAttribute('data-full')).toBe('false');
});

test('typing in search filters the list', async () => {
  const { c } = await renderManager(vids(30));
  fireEvent.change(screen.getByPlaceholderText('Search titles and channels'), { target: { value: 'x00000000' } });
  expect(c.getState().query.search).toBe('x00000000');
});

test('Refresh reloads the whole list', async () => {
  const { c } = await renderManager(vids(30));
  const spy = vi.spyOn(c, 'refresh');
  fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
  expect(spy).toHaveBeenCalledWith(true);
  await act(() => c.idle());
});

test('while loading it shows "Loading N of M"', async () => {
  let open!: () => void;
  const gate = new Promise<void>((r) => (open = r));
  const fake = new FakeWatchLater(vids(250), { pageSize: 100 });
  const c = makeController(fake, (f) => ({
    loadPage: async (o) => {
      if (o.continuation !== null) await gate;
      return f.loadPage(o);
    },
    addVideos: (ids) => f.addVideos(ids),
    removeEntries: (ids) => f.removeEntries(ids),
  }));
  render(<ManagerRoot controller={c} env="test" initialRect={{ width: 1200, height: 3000 }} />);
  const starting = c.start();
  expect(await screen.findByText(/Loading [\d,]+ of [\d,]+/)).toBeTruthy();
  open();
  await act(() => starting);
});

test('the Activity badge counts changes that need attention', async () => {
  const loggedOut = new WlmError('NotLoggedIn', 'logged out', { status: 401 });
  const { c, entryOf } = await renderManager(vids(5), { pageSize: 100, failOn: [{ method: 'removeEntries', call: 1, error: loggedOut }] });
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  await act(() => c.idle());
  expect(screen.getByRole('button', { name: /Activity/ }).textContent).toContain('1');
});
