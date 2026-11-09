// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { memoryKV } from '../../src/store/kv';
import { WlmError } from '../../src/youtube/errors';
import { fakeTransport } from '../helpers/fakeTransport';
import { renderManager, vid, vids } from './render';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const loggedOut = () => new WlmError('NotLoggedIn', 'logged out', { status: 401 });
const openActivity = () => {
  fireEvent.click(screen.getByRole('button', { name: /^Activity/ }));
  return screen.getByRole('dialog', { name: 'Activity' });
};
const tab = (drawer: HTMLElement, name: string) => fireEvent.click(within(drawer).getByRole('tab', { name }));

function gate() {
  let open!: () => void;
  const p = new Promise<void>((r) => (open = r));
  return { p, open };
}

test('a failed change shows Retry', async () => {
  const { c, entryOf } = await renderManager(vids(5), { pageSize: 50, failOn: [{ method: 'removeEntries', call: 1, error: loggedOut() }] });
  const spy = vi.spyOn(c, 'retry');
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  await act(() => c.idle());
  const drawer = openActivity();
  expect(within(drawer).getByText('Stopped')).toBeTruthy();
  fireEvent.click(within(drawer).getByRole('button', { name: 'Retry' }));
  expect(spy).toHaveBeenCalledWith(c.getState().operations[0]!.id);
  await act(() => c.idle());
});

test('a change waiting behind a stopped one says so', async () => {
  const { c, entryOf } = await renderManager(vids(5), { pageSize: 50, failOn: [{ method: 'removeEntries', call: 1, error: loggedOut() }] });
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  await act(() => c.idle());
  act(() => {
    c.remove([entryOf(vid(2))]);
  });
  await act(() => c.idle());
  const drawer = openActivity();
  expect(within(drawer).getByText('Waiting')).toBeTruthy();
  expect(within(drawer).getByText('Starts once the stopped change is retried or discarded')).toBeTruthy();
});

test('history Undo calls controller.undo with the record', async () => {
  const { c, entryOf } = await renderManager(vids(5));
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  await act(() => c.idle());
  const spy = vi.spyOn(c, 'undo');
  const drawer = openActivity();
  tab(drawer, 'Undo history');
  fireEvent.click(within(drawer).getByRole('button', { name: 'Undo' }));
  expect(spy).toHaveBeenCalledWith(c.getState().history[0]!.opId);
  await act(() => c.idle());
});

test('I2: Activity Undo on an add of several videos asks first', async () => {
  const r = await renderManager(vids(5));
  act(() => {
    r.c.addFromText('https://youtu.be/AAAAAAAAAAA https://youtu.be/BBBBBBBBBBB');
  });
  await act(() => r.c.idle());
  const spy = vi.spyOn(r.c, 'undo');
  const drawer = openActivity();
  tab(drawer, 'Undo history');
  fireEvent.click(within(drawer).getByRole('button', { name: 'Undo' }));
  expect(screen.getByText('Remove 2 videos from Watch Later?')).toBeTruthy();
  expect(spy).not.toHaveBeenCalled();
});

test('Export downloads the backup', async () => {
  const { c, entryOf } = await renderManager(vids(5));
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  await act(() => c.idle());
  const created = vi.fn((_: Blob) => 'blob:backup');
  Object.assign(URL, { createObjectURL: created, revokeObjectURL: () => {} });
  const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
  const drawer = openActivity();
  tab(drawer, 'Backups');
  fireEvent.click(within(drawer).getByRole('button', { name: 'Export' }));
  expect(created).toHaveBeenCalledTimes(1);
  expect(click).toHaveBeenCalledTimes(1);
  const json = JSON.parse(await created.mock.calls[0]![0].text());
  expect(json.entries).toHaveLength(5);
});

test('the connection test cannot be started while a change is running', async () => {
  const g = gate();
  const { c, entryOf } = await renderManager(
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
    { transport: fakeTransport([]).transport },
  );
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  const drawer = openActivity();
  tab(drawer, 'Connection test');
  expect((within(drawer).getByRole('button', { name: 'Run connection test' }) as HTMLButtonElement).disabled).toBe(true);
  g.open();
  await act(() => c.idle());
  expect((within(drawer).getByRole('button', { name: 'Run connection test' }) as HTMLButtonElement).disabled).toBe(false);
});

test('without a live connection (previews) there is no connection test', async () => {
  await renderManager(vids(5));
  const drawer = openActivity();
  expect(within(drawer).queryByRole('tab', { name: 'Connection test' })).toBeNull();
});

test('the playlist test button opens its panel', async () => {
  await renderManager(vids(5), { pageSize: 50 }, undefined, memoryKV(), { transport: fakeTransport([]).transport });
  const drawer = openActivity();
  tab(drawer, 'Connection test');
  fireEvent.click(within(drawer).getByRole('button', { name: 'Run playlist test' }));
  expect(await screen.findByText('Watch Later Manager — playlist test')).toBeTruthy();
});

test('the playlist test button is disabled while a change is running', async () => {
  const g = gate();
  const { c, entryOf } = await renderManager(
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
    { transport: fakeTransport([]).transport },
  );
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  const drawer = openActivity();
  tab(drawer, 'Connection test');
  expect((within(drawer).getByRole('button', { name: 'Run playlist test' }) as HTMLButtonElement).disabled).toBe(true);
  g.open();
  await act(() => c.idle());
});
