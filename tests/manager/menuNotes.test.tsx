// @vitest-environment happy-dom
// The right-click menu, the note editor, tags on cards and the duplicate marker.
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { renderLists } from './renderLists';

afterEach(cleanup);
const card = (container: HTMLElement, videoId: string) => container.querySelector(`[data-video-id="${videoId}"]`) as HTMLElement;

test('right-click opens the menu for that video; its note editor saves a note and tags', async () => {
  const yt = new FakeYouTube(['w1', 'w2']);
  yt.seedList('PL1', 'Podcasts', [], { marker: true });
  const { c, container } = await renderLists(yt);
  fireEvent.contextMenu(card(container, 'w1'), { clientX: 100, clientY: 100 });
  const menu = await screen.findByRole('menu');
  expect(within(menu).getByRole('menuitem', { name: /Copy link/ })).toBeTruthy();
  expect(within(menu).getByRole('menuitem', { name: /Remove from Watch Later/ })).toBeTruthy();
  fireEvent.click(within(menu).getByRole('menuitem', { name: /Note and tags/ }));
  const dialog = screen.getByRole('dialog', { name: 'Note and tags' });
  fireEvent.change(within(dialog).getByLabelText('Note'), { target: { value: 'Watch with Ali' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));
  expect(c.getState().notes.w1).toEqual({ text: 'Watch with Ali' });
  expect(within(card(container, 'w1')).getByLabelText('Note: Watch with Ali')).toBeTruthy();

  act(() => c.tagVideos(['w1'], ['later']));
  expect(within(card(container, 'w1')).getByText('#later')).toBeTruthy();
});

test('the menu acts on the whole selection when the clicked video is selected', async () => {
  const yt = new FakeYouTube(['w1', 'w2', 'w3']);
  const { c, container } = await renderLists(yt);
  const rows = c.visible();
  act(() => {
    c.toggle(rows[0]!.entryId);
    c.toggle(rows[1]!.entryId);
  });
  fireEvent.contextMenu(card(container, rows[1]!.videoId), { clientX: 50, clientY: 50 });
  const menu = await screen.findByRole('menu');
  fireEvent.click(within(menu).getByRole('menuitem', { name: /^Mark as watched \(2\)/ }));
  expect([...c.getState().watched].sort()).toEqual([rows[0]!.videoId, rows[1]!.videoId].sort());
});

test('a video in more than one place shows how many, not counting ones being removed', async () => {
  const yt = new FakeYouTube(['w1', 'w2']);
  yt.seedList('PL1', 'Podcasts', ['w1'], { marker: true });
  yt.seedList('PL2', 'Talks', ['w1', 'w1'], { marker: true });
  const { c, container } = await renderLists(yt);
  await act(() => c.openSource({ kind: 'list', id: 'PL1' }));
  await act(() => c.openSource({ kind: 'list', id: 'PL2' }));
  await act(() => c.openSource({ kind: 'wl' }));
  expect(within(card(container, 'w1')).getByText('4×')).toBeTruthy();
  expect(within(card(container, 'w2')).queryByText(/×$/)).toBeNull();
});
