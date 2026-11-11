// @vitest-environment happy-dom
// Empty states and loading placeholders (redesign §5.10; UX guidelines: empty states, loading indicators).
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { createController } from '../../src/app/controller';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { ManagerRoot } from '../../src/manager/ManagerRoot';
import { KEYS, memoryKV } from '../../src/store/kv';
import { renderLists } from './renderLists';

afterEach(cleanup);

const sidebar = () => screen.getByRole('complementary', { name: 'Sidebar' });

test('an empty Watch Later says how to add videos', async () => {
  await renderLists(new FakeYouTube([]));
  expect(screen.getByText('Your Watch Later is empty')).toBeTruthy();
  expect(screen.getByText('Drop or paste YouTube links anywhere to add them.')).toBeTruthy();
});

test('no matches offers to clear the filters', async () => {
  const { c } = await renderLists(new FakeYouTube(['w1', 'w2']));
  fireEvent.change(screen.getByPlaceholderText('Search titles and channels'), { target: { value: 'nothing like this' } });
  expect(screen.getByText('No videos match these filters')).toBeTruthy();
  fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Clear filters' }));
  expect(c.getState().query.search).toBe('');
  expect(c.visible()).toHaveLength(2);
  expect(screen.queryByText('No videos match these filters')).toBeNull();
});

test('an empty list, and a draft, say how to add videos', async () => {
  const yt = new FakeYouTube(['w1']);
  yt.seedList('PL1', 'Podcasts', [], { marker: true });
  const { c } = await renderLists(yt);
  fireEvent.click(within(sidebar()).getByRole('button', { name: /Podcasts/ }));
  await act(() => c.idle());
  expect(screen.getByText('This list is empty')).toBeTruthy();
  expect(screen.getByText('Add videos with L, or drag them here.')).toBeTruthy();
  const { id } = c.createDraft('Later') as { id: string };
  await act(() => c.openSource({ kind: 'draft', id }));
  expect(screen.getByText('This list is empty')).toBeTruthy();
});

test('Watch Later shows placeholders until its first load', async () => {
  const yt = new FakeYouTube(['w1']);
  let n = 0;
  const c = createController({ api: yt.wl, playlists: yt, kv: memoryKV(), now: () => Date.now(), sleep: async () => {}, newId: () => `id${++n}` });
  render(<ManagerRoot controller={c} env="test" initialRect={{ width: 1200, height: 3000 }} />);
  const placeholder = screen.getByLabelText('Loading videos');
  expect(placeholder.getAttribute('aria-busy')).toBe('true');
  expect(screen.queryByText('Your Watch Later is empty')).toBeNull();
  await act(() => c.start());
  expect(screen.queryByLabelText('Loading videos')).toBeNull();
  expect(screen.getByText('Title w1')).toBeTruthy();
});

test("a list shows placeholders while it loads the first time", async () => {
  const yt = new FakeYouTube(['w1']);
  const list = yt.seedList('PL1', 'Podcasts', ['a'], { marker: true });
  const kv = memoryKV();
  await kv.set(KEYS.settings, { syncLists: false });
  const { c } = await renderLists(yt, kv);
  let release!: () => void;
  const gate = new Promise<void>((r) => (release = r));
  const load = list.loadPage.bind(list);
  list.loadPage = async (o) => {
    await gate;
    return load(o);
  };
  let opened!: Promise<void>;
  act(() => {
    opened = c.openSource({ kind: 'list', id: 'PL1' });
  });
  expect(screen.getByLabelText('Loading videos')).toBeTruthy();
  expect(screen.queryByText('This list is empty')).toBeNull();
  release();
  await act(() => opened);
  expect(screen.queryByLabelText('Loading videos')).toBeNull();
  expect(screen.getByText('Title a')).toBeTruthy();
});
