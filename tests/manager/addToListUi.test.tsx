// @vitest-environment happy-dom
// Add to list menu, the selection bar in a list, the L key, dragging cards to lists (Plan 3b-2 Task 10).
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { renderLists } from './renderLists';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const sidebar = () => screen.getByRole('complementary', { name: 'Sidebar' });
const order = (yt: FakeYouTube, id: string) => (id === 'WL' ? yt.wl : yt.list(id)!).entries().map((e) => e.videoId);
function twoLists() {
  const yt = new FakeYouTube(['w1', 'w2', 'w3']);
  yt.seedList('PL1', 'Podcasts', [], { marker: true });
  yt.seedList('PL2', 'Talks', [], { marker: true });
  return yt;
}
async function selectWl(c: Awaited<ReturnType<typeof renderLists>>['c'], ...videoIds: string[]) {
  const entries = c.getState().list!.entries;
  act(() => {
    for (const v of videoIds) c.toggle(entries.find((e) => e.videoId === v)!.entryId);
  });
}
const menu = () => screen.getByRole('dialog', { name: /^Add \d+ videos? to$/ });

test('Add to list adds the selection to the ticked lists', async () => {
  const yt = twoLists();
  const { c } = await renderLists(yt);
  await selectWl(c, 'w1', 'w2');
  fireEvent.click(screen.getByRole('button', { name: 'Add to list' }));
  const m = menu();
  expect(within(m).getByText('Add 2 videos to')).toBeTruthy();
  const confirm = within(m).getByRole('button', { name: /^Add to/ }) as HTMLButtonElement;
  expect(confirm.disabled).toBe(true);
  fireEvent.click(within(m).getByRole('checkbox', { name: /Podcasts/ }));
  expect(within(m).getByRole('button', { name: 'Add to Podcasts' })).toBeTruthy();
  fireEvent.click(within(m).getByRole('checkbox', { name: /Talks/ }));
  fireEvent.click(within(m).getByRole('button', { name: 'Add to 2 lists' }));
  await act(() => c.idle());
  expect(order(yt, 'PL1')).toEqual(['w1', 'w2']);
  expect(order(yt, 'PL2')).toEqual(['w1', 'w2']);
  expect(order(yt, 'WL')).toEqual(['w1', 'w2', 'w3']);
  expect(screen.queryByRole('dialog', { name: /^Add/ })).toBeNull();
});

test('New list in the menu creates the list with the selection', async () => {
  const yt = twoLists();
  const { c } = await renderLists(yt);
  await selectWl(c, 'w1');
  fireEvent.click(screen.getByRole('button', { name: 'Add to list' }));
  fireEvent.click(within(menu()).getByRole('button', { name: 'New list…' }));
  const field = within(menu()).getByLabelText('New list name');
  fireEvent.change(field, { target: { value: 'podcasts' } });
  fireEvent.click(within(menu()).getByRole('button', { name: 'Add to podcasts' }));
  await act(async () => {});
  expect(within(menu()).getByText('You already have a list with that name.')).toBeTruthy();
  fireEvent.change(within(menu()).getByLabelText('New list name'), { target: { value: 'Later' } });
  fireEvent.click(within(menu()).getByRole('button', { name: 'Add to Later' }));
  await act(() => c.idle());
  expect(order(yt, 'PLfake1')).toEqual(['w1']);
  expect(within(sidebar()).getByRole('button', { name: /^Later/ })).toBeTruthy();
});

test('the move switch frees only what is in Watch Later', async () => {
  const yt = twoLists();
  yt.seedList('PL3', 'Old', ['x9'], { marker: true });
  const { c } = await renderLists(yt);
  await selectWl(c, 'w1', 'w2');
  fireEvent.click(screen.getByRole('button', { name: 'Add to list' }));
  expect(within(menu()).getByText('Frees 2 of your 5,000 places')).toBeTruthy();
  fireEvent.click(within(menu()).getByRole('checkbox', { name: /Podcasts/ }));
  fireEvent.click(within(menu()).getByRole('switch', { name: /^Also remove from Watch Later/ }));
  fireEvent.click(within(menu()).getByRole('button', { name: 'Move to Podcasts' }));
  await act(() => c.idle());
  expect(order(yt, 'PL1')).toEqual(['w1', 'w2']);
  expect(order(yt, 'WL')).toEqual(['w3']);

  // in a list view there is no switch
  fireEvent.click(within(sidebar()).getByRole('button', { name: /Old/ }));
  await act(() => c.idle());
  act(() => c.selectAllMatching());
  fireEvent.click(screen.getByRole('button', { name: 'Add to list' }));
  expect(within(menu()).queryByRole('switch')).toBeNull();
});

test('in a list view, Remove from list asks first for several and backs up the list', async () => {
  const yt = new FakeYouTube(['a']);
  yt.seedList('PL1', 'Podcasts', ['a', 'b', 'c'], { marker: true });
  const { c } = await renderLists(yt);
  fireEvent.click(within(sidebar()).getByRole('button', { name: /Podcasts/ }));
  await act(() => c.idle());
  const rows = c.visible();
  act(() => {
    // newest on top: c, b, a
    c.toggle(rows[0]!.entryId);
    c.toggle(rows[1]!.entryId);
  });
  // b and c aren't in Watch Later
  expect(screen.queryByRole('button', { name: /Remove from Watch Later/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Remove from list' }));
  const dialog = screen.getByRole('dialog', { name: 'Remove 2 videos from Podcasts?' });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Remove' }));
  await act(() => c.idle());
  expect(order(yt, 'PL1')).toEqual(['a']);
  expect(c.getState().backups[0]?.reason).toBe('Remove 2 videos from Podcasts');

  act(() => c.toggle(c.visible()[0]!.entryId));
  expect(screen.getByRole('button', { name: 'Remove from Watch Later 1' })).toBeTruthy();
  const spy = vi.spyOn(c, 'moveInListOrder');
  fireEvent.click(screen.getByRole('button', { name: 'Move to bottom' }));
  expect(spy).toHaveBeenCalledWith('PL1', [c.visible()[0]!.entryId], 'bottom');
  await act(() => c.idle());
});

test('L opens the menu', async () => {
  const { c, container } = await renderLists(twoLists());
  await selectWl(c, 'w1');
  fireEvent.keyDown(container.querySelector('[data-app]')!, { key: 'l' });
  expect(within(menu()).getByText('Add 1 video to')).toBeTruthy();
});

test('dropping dragged cards on a sidebar list adds them', async () => {
  const yt = twoLists();
  const { c, container } = await renderLists(yt);
  await selectWl(c, 'w1', 'w2');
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
  const card = container.querySelector('[data-video-id="w1"]') as HTMLElement;
  expect(card.getAttribute('draggable')).toBe('true');
  fireEvent.dragStart(card, { dataTransfer: dt });
  const target = within(sidebar()).getByRole('button', { name: /Podcasts/ });
  fireEvent.dragOver(target, { dataTransfer: dt });
  fireEvent.drop(target, { dataTransfer: dt });
  await act(() => c.idle());
  expect(order(yt, 'PL1')).toEqual(['w1', 'w2']);
  // dragged from Watch Later: moved, so they leave Watch Later once the list has them
  expect(order(yt, 'WL')).toEqual(['w3']);
  expect(c.getState().history[0]).toMatchObject({ kind: 'move', label: 'Move 2 videos to Podcasts' });
});

test('dragging from a list onto another list only adds', async () => {
  const yt = twoLists();
  yt.seedList('PL3', 'Old', ['w1'], { marker: true });
  const { c, container } = await renderLists(yt);
  fireEvent.click(within(sidebar()).getByRole('button', { name: /Old/ }));
  await act(() => c.idle());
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
  fireEvent.dragStart(container.querySelector('[data-video-id="w1"]') as HTMLElement, { dataTransfer: dt });
  const target = within(sidebar()).getByRole('button', { name: /Podcasts/ });
  fireEvent.dragOver(target, { dataTransfer: dt });
  fireEvent.drop(target, { dataTransfer: dt });
  await act(() => c.idle());
  expect(order(yt, 'PL1')).toEqual(['w1']);
  expect(order(yt, 'WL')).toEqual(['w1', 'w2', 'w3']);
});
