// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { ManagerRoot } from '../../src/manager/ManagerRoot';
import { gridColumns } from '../../src/manager/VideoGrid';
import type { WatchLaterApi } from '../../src/youtube/api';
import { renderManager, vid, vids } from './render';

afterEach(cleanup);

const checkbox = (videoId: string) => screen.getByLabelText(`Select Title ${videoId}`);
const card = (container: HTMLElement, videoId: string) => container.querySelector(`[data-video-id="${videoId}"]`) as HTMLElement;
const scroller = (container: HTMLElement) => container.querySelector('[data-scroller]') as HTMLElement;
const selected = (c: { getState: () => { selection: { ids: ReadonlySet<string> } } }) => [...c.getState().selection.ids].sort();
const clickCard = (container: HTMLElement, videoId: string, shiftKey = false) => {
  fireEvent.pointerDown(card(container, videoId).querySelector('[data-meta]')!, { button: 0, buttons: 1, shiftKey });
  fireEvent.pointerUp(scroller(container), { button: 0, shiftKey });
};

test('the column count follows the width', () => {
  expect(gridColumns(1000)).toBe(3);
  expect(gridColumns(1100)).toBe(4);
  expect(gridColumns(200)).toBe(1);
});

test('cards render titles', async () => {
  await renderManager(vids(3));
  expect(screen.getByText(`Title ${vid(0)}`)).toBeTruthy();
  expect(screen.getByText(`Title ${vid(2)}`)).toBeTruthy();
});

test('unavailable and new chips render', async () => {
  const { c, fake } = await renderManager(vids(3), { pageSize: 50, hidden: [vid(1)], unavailableParams: 'P' });
  expect(screen.getAllByText('Unavailable')).toHaveLength(1);
  fake.addElsewhere('NEWVIDEO001');
  await act(() => c.refresh(true));
  expect(screen.getAllByText('New')).toHaveLength(1);
});

test('pending cards show "Removing…"', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const { c, entryOf } = await renderManager(vids(3), { pageSize: 50 }, (fake) => ({
    loadPage: (o) => fake.loadPage(o),
    addVideos: (ids) => fake.addVideos(ids),
    removeEntries: async (ids) => {
      await gate;
      return fake.removeEntries(ids);
    },
  }) satisfies WatchLaterApi);
  act(() => {
    c.remove([entryOf(vid(1))]);
  });
  expect(await screen.findByText('Removing…')).toBeTruthy();
  release();
  await act(() => c.idle());
  expect(screen.queryByText('Removing…')).toBeNull();
});

test('shift-click selects a range', async () => {
  const { c, entryOf } = await renderManager(vids(10));
  fireEvent.click(checkbox(vid(1)));
  fireEvent.click(checkbox(vid(4)), { shiftKey: true });
  expect(selected(c)).toEqual([1, 2, 3, 4].map((i) => entryOf(vid(i))).sort());
});

test('clicking a card (not a link or the checkbox) selects it, and clicking again unselects it', async () => {
  const { c, container, entryOf } = await renderManager(vids(10));
  clickCard(container, vid(2));
  expect(selected(c)).toEqual([entryOf(vid(2))]);
  clickCard(container, vid(2));
  expect(selected(c)).toEqual([]);
});

test('shift-clicking a card selects a range', async () => {
  const { c, container, entryOf } = await renderManager(vids(10));
  fireEvent.click(checkbox(vid(1)));
  clickCard(container, vid(3), true);
  expect(selected(c)).toEqual([1, 2, 3].map((i) => entryOf(vid(i))).sort());
});

test('only the visible rows are rendered', async () => {
  const { container } = await renderManager(vids(4612), { pageSize: 1000 }, undefined, undefined, { initialRect: { width: 1000, height: 800 } });
  const cards = container.querySelectorAll('[data-video-id]').length;
  expect(cards).toBeGreaterThan(0);
  expect(cards).toBeLessThan(60);
});

test('resizing keeps the selection and the focus', async () => {
  const { c, container, entryOf, rerender } = await renderManager(vids(30));
  fireEvent.click(checkbox(vid(1)));
  clickCard(container, vid(5));
  expect(card(container, vid(5)).getAttribute('data-focused')).toBe('true');
  rerender(<ManagerRoot controller={c} env="test" initialRect={{ width: 600, height: 3000 }} />);
  expect(selected(c)).toEqual([entryOf(vid(1)), entryOf(vid(5))].sort());
  expect(card(container, vid(5)).getAttribute('data-focused')).toBe('true');
});

test('long titles and channels are clipped with the full text on hover', async () => {
  const long = `A ${'very '.repeat(60)}long title`;
  const channel = `The ${'Extremely '.repeat(10)}Long Channel`;
  const { container } = await renderManager(vids(3), { pageSize: 50, details: { [vid(0)]: { title: long, channelName: channel } } });
  expect(screen.getByText(long).getAttribute('title')).toBe(long);
  expect(card(container, vid(0)).querySelector('[data-meta]')!.getAttribute('title')).toContain(channel);
});
