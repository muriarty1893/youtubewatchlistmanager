// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { EMPTY_QUERY } from '../../src/view/query';
import type { Entry } from '../../src/youtube/types';
import { renderManager, vid, vids } from './render';

afterEach(cleanup);

/** 30 videos over three channels: Alpha (0–9), Beta (10–19), Gamma (20–29). */
function threeChannels(): Record<string, Partial<Entry>> {
  const names = ['Alpha', 'Beta', 'Gamma'];
  return Object.fromEntries(vids(30).map((v, i) => [v, { channelName: names[Math.floor(i / 10)]! }]));
}
/** the manager with the side panel's Filters page open */
async function setup() {
  const r = await renderManager(vids(30), { pageSize: 100, details: threeChannels() });
  fireEvent.click(screen.getByRole('radio', { name: /Filters/ }));
  return r;
}

test('the Watch Later item shows the total; Filters is its own page of the side panel', async () => {
  const { c } = await renderManager(vids(30), { pageSize: 100, details: threeChannels() });
  expect(screen.queryByRole('checkbox', { name: 'Alpha' })).toBeNull();
  fireEvent.click(screen.getByRole('radio', { name: /Filters/ }));
  expect(within(screen.getByRole('complementary', { name: 'Sidebar' })).queryByRole('button', { name: /Watch Later/ })).toBeNull();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Alpha' }));
  // the page's label counts the filters that are on
  expect(screen.getByLabelText('1 on')).toBeTruthy();
  act(() => c.setQuery({ channels: [] }));
  fireEvent.click(screen.getByRole('radio', { name: /Lists/ }));
  expect(within(screen.getByRole('complementary', { name: 'Sidebar' })).getByRole('button', { name: /^Watch Later/ }).textContent).toContain('30');
});

test('checking a channel filters to it', async () => {
  const { c } = await setup();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Alpha' }));
  expect(c.getState().query.channels).toEqual(['Alpha']);
  expect(c.visible()).toHaveLength(10);
});

test('the channel search narrows the list of channels', async () => {
  await setup();
  fireEvent.change(screen.getByPlaceholderText('Find a channel'), { target: { value: 'gam' } });
  expect(screen.queryByRole('checkbox', { name: 'Alpha' })).toBeNull();
  expect(screen.getByRole('checkbox', { name: 'Gamma' })).toBeTruthy();
});

test('length chips set the duration filter and clicking again clears it', async () => {
  const { c } = await setup();
  fireEvent.click(screen.getByRole('checkbox', { name: '20–60 min' }));
  expect(c.getState().query.duration).toBe('20to60');
  fireEvent.click(screen.getByRole('checkbox', { name: '20–60 min' }));
  expect(c.getState().query.duration).toBeNull();
});

test('Custom length uses the minute fields', async () => {
  const { c } = await setup();
  fireEvent.click(screen.getByRole('checkbox', { name: 'Custom' }));
  fireEvent.change(screen.getByLabelText('Minimum minutes'), { target: { value: '10' } });
  fireEvent.change(screen.getByLabelText('Maximum minutes'), { target: { value: '30' } });
  expect(c.getState().query.duration).toEqual({ minSec: 600, maxSec: 1800 });
});

test('Only the oldest sets oldestN', async () => {
  const { c } = await setup();
  fireEvent.change(screen.getByLabelText('Only the oldest'), { target: { value: '5' } });
  expect(c.getState().query.oldestN).toBe(5);
  expect(c.visible().map((e) => e.videoId)).toEqual([25, 26, 27, 28, 29].map(vid));
  fireEvent.change(screen.getByLabelText('Only the oldest'), { target: { value: '' } });
  expect(c.getState().query.oldestN).toBeNull();
});

test('Only unavailable videos sets unavailableOnly', async () => {
  const { c } = await setup();
  fireEvent.click(screen.getByRole('switch', { name: 'Only unavailable videos' }));
  expect(c.getState().query.unavailableOnly).toBe(true);
});

test('Clear resets every filter', async () => {
  const { c } = await setup();
  act(() => c.setQuery({ search: 'x', sort: 'title', desc: true }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Beta' }));
  fireEvent.click(screen.getByRole('checkbox', { name: 'Shorts' }));
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(c.getState().query).toEqual({ ...EMPTY_QUERY, sort: 'title', desc: true });
});

test('watched videos: the eye button marks one, W marks the focused, and the filter hides them', async () => {
  const { c, container } = await setup();
  const first = c.visible()[0]!;
  fireEvent.click(screen.getByRole('button', { name: `Mark as watched: ${first.title}` }));
  expect(c.getState().watched.has(first.videoId)).toBe(true);
  expect(screen.getByRole('button', { name: `Mark as not watched: ${first.title}` })).toBeTruthy();
  const app = container.querySelector('[data-app]') as HTMLElement;
  fireEvent.keyDown(app, { key: 'j' });
  fireEvent.keyDown(app, { key: 'w' });
  expect(c.getState().watched.has(first.videoId)).toBe(false);
  fireEvent.keyDown(app, { key: 'j' });
  fireEvent.keyDown(app, { key: 'w' });
  expect(c.getState().watched.size).toBe(1);
  fireEvent.click(screen.getByRole('radio', { name: 'Unwatched' }));
  expect(c.visible()).toHaveLength(29);
  fireEvent.click(screen.getByRole('radio', { name: 'Watched' }));
  expect(c.visible()).toHaveLength(1);
  fireEvent.click(screen.getByRole('button', { name: 'Clear' }));
  expect(c.getState().query.watched).toBe('all');
});
