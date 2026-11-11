// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { renderLists } from './renderLists';

afterEach(cleanup);

const sidebar = () => screen.getByRole('complementary', { name: 'Sidebar' });
function podcasts() {
  const yt = new FakeYouTube(['w1', 'w2']);
  yt.seedList('PL1', 'Podcasts', ['w1', 'x8', 'x9'], { marker: true });
  yt.seedList('PL2', 'Music', ['c']);
  return yt;
}
async function openPodcasts(c: { idle(): Promise<void> }) {
  fireEvent.click(within(sidebar()).getByRole('button', { name: /Podcasts/ }));
  await act(() => c.idle());
}

test('lists made here show in the sidebar with their counts', async () => {
  await renderLists(podcasts());
  const item = within(sidebar()).getByRole('button', { name: /Podcasts/ });
  expect(item.textContent).toContain('3');
  expect(within(sidebar()).queryByRole('button', { name: /Music/ })).toBeNull();
  expect(within(sidebar()).getByText('My lists')).toBeTruthy();
});

test('New list makes a draft; a taken name shows the error', async () => {
  const { c } = await renderLists(podcasts());
  fireEvent.click(within(sidebar()).getByRole('button', { name: 'New list' }));
  const field = screen.getByLabelText('New list name');
  fireEvent.change(field, { target: { value: 'Later' } });
  fireEvent.keyDown(field, { key: 'Enter' });
  await act(() => c.idle());
  const draft = within(sidebar()).getByRole('button', { name: /^Later/ });
  expect(draft.textContent).toContain('Empty');
  expect(c.getState().drafts.map((d) => d.name)).toEqual(['Later']);

  fireEvent.click(within(sidebar()).getByRole('button', { name: 'New list' }));
  const again = screen.getByLabelText('New list name');
  fireEvent.change(again, { target: { value: 'podcasts' } });
  fireEvent.keyDown(again, { key: 'Enter' });
  expect(screen.getByText('You already have a list with that name.')).toBeTruthy();
  fireEvent.keyDown(again, { key: 'Escape' });
  expect(screen.queryByLabelText('New list name')).toBeNull();
});

test('opening a list shows its header and videos', async () => {
  const { c } = await renderLists(podcasts());
  await openPodcasts(c);
  expect(screen.getByRole('heading', { name: 'Podcasts' })).toBeTruthy();
  expect(screen.getByText('3 videos · 2 not in Watch Later')).toBeTruthy();
  expect(screen.getByText('Title x9')).toBeTruthy();
  // back to Watch Later
  fireEvent.click(within(sidebar()).getByRole('button', { name: /Watch Later/ }));
  expect(screen.queryByRole('heading', { name: 'Podcasts' })).toBeNull();
  expect(c.getState().source).toEqual({ kind: 'wl' });
});

test('rename shows Renaming… until YouTube confirms', async () => {
  const { c, yt } = await renderLists(podcasts());
  await openPodcasts(c);
  fireEvent.click(screen.getByRole('button', { name: 'List menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Rename…' }));
  const dialog = screen.getByRole('dialog', { name: 'Rename list' });
  fireEvent.change(within(dialog).getByLabelText('Name'), { target: { value: 'Talks' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  const item = within(sidebar()).getByRole('button', { name: /Talks/ });
  expect(item.textContent).toContain('Renaming…');
  await act(() => c.idle());
  expect(within(sidebar()).getByRole('button', { name: /Talks/ }).textContent).not.toContain('Renaming…');
  expect(yt.meta('PL1')?.title).toBe('Talks');
});

test('Delete asks first, says the playlist is deleted on YouTube, and Undo in Activity brings it back', async () => {
  const { c, yt } = await renderLists(podcasts());
  await openPodcasts(c);
  fireEvent.click(screen.getByRole('button', { name: 'List menu' }));
  fireEvent.click(screen.getByRole('menuitem', { name: 'Delete list…' }));
  const dialog = screen.getByRole('dialog', { name: 'Delete “Podcasts”?' });
  expect(dialog.textContent).toContain('This deletes the playlist on YouTube.');
  expect(dialog.textContent).toContain('2 of its 3 videos aren’t in Watch Later.');
  expect(dialog.textContent).toContain('A backup is saved first, and you can undo this in Activity.');
  await vi.waitFor(() => expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Cancel' })));
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete list' }));
  await act(() => c.idle());
  expect(within(sidebar()).queryByRole('button', { name: /Podcasts/ })).toBeNull();
  expect(yt.list('PL1')).toBeUndefined();

  fireEvent.click(screen.getByRole('button', { name: /^Activity/ }));
  const drawer = screen.getByRole('dialog', { name: 'Activity' });
  // list steps have no videos to count
  expect(within(drawer).getByText('Delete list Podcasts')).toBeTruthy();
  expect(within(drawer).queryByText('0 of 0 done')).toBeNull();
  fireEvent.click(within(drawer).getByRole('tab', { name: 'Undo history' }));
  const row = within(drawer).getByText('Delete list Podcasts').closest('div')!.parentElement!;
  fireEvent.click(within(row).getByRole('button', { name: 'Undo' }));
  await act(() => c.idle());
  expect(within(sidebar()).getByRole('button', { name: /Podcasts/ }).textContent).toContain('3');
});

test('without playlists the lists section is hidden', async () => {
  const { renderManager, vids } = await import('./render');
  await renderManager(vids(3));
  expect(screen.queryByText('My lists')).toBeNull();
});

test('undoing a new list asks before deleting the playlist on YouTube', async () => {
  const yt = new FakeYouTube(['w1']);
  const { c } = await renderLists(yt);
  await act(async () => {
    await c.addToLists(['w1'], [{ newName: 'Later' }]);
  });
  await act(() => c.idle());
  const rec = c.getState().history.find((r) => r.kind === 'list-create')!;
  fireEvent.click(screen.getByRole('button', { name: /^Activity/ }));
  const drawer = screen.getByRole('dialog', { name: 'Activity' });
  fireEvent.click(within(drawer).getByRole('tab', { name: 'Undo history' }));
  const row = within(drawer).getByText(rec.label).closest('div')!.parentElement!;
  fireEvent.click(within(row).getByRole('button', { name: 'Undo' }));
  const dialog = screen.getByRole('dialog', { name: 'Delete “Later”?' });
  expect(dialog.textContent).toContain('This deletes the playlist on YouTube.');
  fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
  await act(() => c.idle());
  expect(yt.list('PLfake1')).toBeDefined();

  fireEvent.click(within(row).getByRole('button', { name: 'Undo' }));
  fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete “Later”?' })).getByRole('button', { name: 'Delete list' }));
  await act(() => c.idle());
  expect(yt.list('PLfake1')).toBeUndefined();
});
