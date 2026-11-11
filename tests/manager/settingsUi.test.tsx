// @vitest-environment happy-dom
// Settings, the keyboard shortcuts panel, and list sync in the header.
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { KEYS, memoryKV } from '../../src/store/kv';
import { renderLists } from './renderLists';

afterEach(cleanup);

const sidebar = () => screen.getByRole('complementary', { name: 'Sidebar' });
const order = (yt: FakeYouTube, id: string) => (id === 'WL' ? yt.wl : yt.list(id)!).entries().map((e) => e.videoId);
function oneList() {
  const yt = new FakeYouTube(['w1', 'w2', 'w3']);
  yt.seedList('PL1', 'Podcasts', [], { marker: true });
  return yt;
}
const openSettings = () => {
  fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
  return screen.getByRole('dialog', { name: 'Settings' });
};
function dragCardTo(container: HTMLElement, videoId: string, target: HTMLElement) {
  const data: Record<string, string> = {};
  const dt = {
    types: [] as string[],
    getData: (t: string) => data[t] ?? '',
    setData: (t: string, v: string) => {
      data[t] = v;
      dt.types.push(t);
    },
    effectAllowed: 'all',
    dropEffect: 'none',
  };
  fireEvent.dragStart(container.querySelector(`[data-video-id="${videoId}"]`) as HTMLElement, { dataTransfer: dt });
  fireEvent.dragOver(target, { dataTransfer: dt });
  fireEvent.drop(target, { dataTransfer: dt });
}

test('the gear opens Settings, and a change is saved', async () => {
  const { c } = await renderLists(oneList());
  const dialog = openSettings();
  const sync = within(dialog).getByRole('switch', { name: /^Sync my lists with Watch Later/ }) as HTMLInputElement;
  expect(sync.checked).toBe(true);
  fireEvent.click(sync);
  expect(c.getState().settings.syncLists).toBe(false);
});

test('with "dragging moves" off, a drop from Watch Later only adds', async () => {
  const yt = oneList();
  const { c, container } = await renderLists(yt);
  const dialog = openSettings();
  fireEvent.click(within(dialog).getByRole('switch', { name: /^Dragging from Watch Later onto a list moves/ }));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }));
  dragCardTo(container, 'w1', within(sidebar()).getByRole('button', { name: /Podcasts/ }));
  await act(() => c.idle());
  expect(order(yt, 'PL1')).toEqual(['w1']);
  expect(order(yt, 'WL')).toEqual(['w1', 'w2', 'w3']);
});

test('with "start as a move" on, the Add to list menu opens with the switch on', async () => {
  const { c } = await renderLists(oneList());
  act(() => c.setSettings({ moveByDefault: true }));
  act(() => c.toggle(c.getState().list!.entries[0]!.entryId));
  fireEvent.click(screen.getByRole('button', { name: 'Add to list' }));
  const menu = screen.getByRole('dialog', { name: 'Add 1 video to' });
  expect((within(menu).getByRole('switch', { name: /^Also remove from Watch Later/ }) as HTMLInputElement).checked).toBe(true);
});

test('Grid or List is remembered', async () => {
  const kv = memoryKV();
  const yt = oneList();
  const first = await renderLists(yt, kv);
  fireEvent.click(screen.getByLabelText('List'));
  expect(first.container.querySelector('[data-row]')).toBeTruthy();
  await act(() => first.c.idle());
  expect(await kv.get(KEYS.settings)).toMatchObject({ view: 'list' });
  first.unmount();
  const second = await renderLists(yt, kv);
  expect(second.container.querySelector('[data-row]')).toBeTruthy();
});

test('? opens the keyboard shortcuts, and so does the header button', async () => {
  const { container } = await renderLists(oneList());
  fireEvent.keyDown(container.querySelector('[data-app]')!, { key: '?' });
  const panel = screen.getByRole('dialog', { name: 'Keyboard shortcuts' });
  expect(within(panel).getByText('Add selected to a list')).toBeTruthy();
  expect(within(panel).getByText('Add to your lists 1–9')).toBeTruthy();
  fireEvent.click(within(panel).getByRole('button', { name: 'Close' }));
  expect(screen.queryByRole('dialog', { name: 'Keyboard shortcuts' })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Keyboard shortcuts' }));
  expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
});

test('the header says which list is being checked during a sync', async () => {
  const yt = oneList();
  const list = yt.seedList('PL2', 'Talks', ['t1'], { marker: true });
  const { c } = await renderLists(yt);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const load = list.loadPage.bind(list);
  list.loadPage = async (o) => {
    await gate;
    return load(o);
  };
  let done!: Promise<void>;
  await act(async () => {
    done = c.refresh(true);
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
  expect(screen.getByText('Checking lists 2 of 2')).toBeTruthy();
  release();
  await act(() => done);
  expect(screen.queryByText(/^Checking lists/)).toBeNull();
});
