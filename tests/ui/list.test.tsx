// @vitest-environment happy-dom
import { act, cleanup, screen } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import type { WatchLaterApi } from '../../src/youtube/api';
import { renderApp, vid, vids } from './helpers';

afterEach(cleanup);

test('rows render with the count', async () => {
  await renderApp(vids(3));
  expect(screen.getByText(`Title ${vid(0)}`)).toBeTruthy();
  expect(screen.getByText(`Title ${vid(2)}`)).toBeTruthy();
  expect(screen.getByText('3 videos · 4,997 free')).toBeTruthy();
});

test('unavailable and new chips render', async () => {
  const { c, fake } = await renderApp(vids(3), { pageSize: 50, hidden: [vid(1)], unavailableParams: 'P' });
  expect(screen.getAllByText('unavailable')).toHaveLength(1);
  fake.addElsewhere('NEWVIDEO001');
  await act(() => c.refresh(true));
  expect(screen.getAllByText('new')).toHaveLength(1);
});

test('pending rows show "removing…"', async () => {
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const { c, entryOf } = await renderApp(vids(3), { pageSize: 50 }, (fake) => ({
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
  expect(await screen.findByText('removing…')).toBeTruthy();
  release();
  await act(() => c.idle());
  expect(screen.queryByText('removing…')).toBeNull();
});

test('count mismatch warning renders', async () => {
  await renderApp(vids(3), { pageSize: 50, hidden: [vid(1)] });
  expect(screen.getByText("Loaded 2 of 3 — some entries couldn't be loaded")).toBeTruthy();
});
