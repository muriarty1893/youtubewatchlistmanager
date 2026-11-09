// @vitest-environment happy-dom
import { MantineProvider } from '@mantine/core';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import type { Controller } from '../../src/app/controller';
import { theme } from '../../src/manager/theme';
import { Toolbar } from '../../src/manager/Toolbar';
import { useController } from '../../src/manager/useController';
import { FakeWatchLater } from '../helpers/fakeWatchLater';
import { makeController, vids } from './render';

afterEach(cleanup);

function Harness({ c, onView, onTriage }: { c: Controller; onView: (v: 'grid' | 'list') => void; onTriage: () => void }) {
  const state = useController(c);
  return <Toolbar controller={c} state={state} matching={c.visible().length} view="grid" onView={onView} onTriage={onTriage} />;
}

async function setup() {
  const names = ['Alpha', 'Beta', 'Gamma'];
  const details = Object.fromEntries(vids(30).map((v, i) => [v, { channelName: names[Math.floor(i / 10)]! }]));
  const c = makeController(new FakeWatchLater(vids(30), { pageSize: 100, details }));
  await c.start();
  const onView = vi.fn();
  const onTriage = vi.fn();
  render(
    <MantineProvider theme={theme} forceColorScheme="dark" env="test">
      <Harness c={c} onView={onView} onTriage={onTriage} />
    </MantineProvider>,
  );
  return { c, onView, onTriage };
}

test('shows "N of M match" only when filtered', async () => {
  const { c } = await setup();
  expect(screen.getByText('30 videos')).toBeTruthy();
  act(() => c.setQuery({ channels: ['Alpha'] }));
  expect(screen.getByText('10 of 30 match')).toBeTruthy();
});

test('removing a pill clears just that filter', async () => {
  const { c } = await setup();
  act(() => c.setQuery({ channels: ['Alpha', 'Beta'], duration: 'shorts', oldestN: 5, unavailableOnly: true }));
  expect(screen.getByText('Oldest 5')).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Alpha' }));
  expect(c.getState().query).toMatchObject({ channels: ['Beta'], duration: 'shorts', oldestN: 5, unavailableOnly: true });
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Shorts' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Oldest 5' }));
  fireEvent.click(screen.getByRole('button', { name: 'Remove filter: Unavailable' }));
  expect(c.getState().query).toMatchObject({ channels: ['Beta'], duration: null, oldestN: null, unavailableOnly: false });
});

test('a custom length shows its range as a pill', async () => {
  const { c } = await setup();
  act(() => c.setQuery({ duration: { minSec: 600, maxSec: 1800 } }));
  expect(screen.getByText('10–30 min')).toBeTruthy();
});

test('Sort and Reverse change the query', async () => {
  const { c } = await setup();
  fireEvent.change(screen.getByLabelText('Sort'), { target: { value: 'title' } });
  expect(c.getState().query.sort).toBe('title');
  fireEvent.click(screen.getByRole('button', { name: 'Reverse sort' }));
  expect(c.getState().query.desc).toBe(true);
});

test('Grid/List calls onView', async () => {
  const { onView } = await setup();
  fireEvent.click(screen.getByLabelText('List'));
  expect(onView).toHaveBeenCalledWith('list');
});

test('Triage shows the matching count and is disabled when nothing matches', async () => {
  const { c, onTriage } = await setup();
  fireEvent.click(screen.getByRole('button', { name: 'Triage 30' }));
  expect(onTriage).toHaveBeenCalled();
  act(() => c.setQuery({ search: 'nothing matches this' }));
  expect((screen.getByRole('button', { name: 'Triage 0' }) as HTMLButtonElement).disabled).toBe(true);
});
