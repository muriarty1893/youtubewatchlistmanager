// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { FakeYouTube } from '../../src/dev/fakeYouTube';
import { renderLists } from './renderLists';

afterEach(cleanup);

test('with a list open the drop overlay names it', async () => {
  const yt = new FakeYouTube(['w1']);
  yt.seedList('PL1', 'Podcasts', [], { marker: true });
  const { c, container } = await renderLists(yt);
  const root = container.querySelector('[data-app]') as HTMLElement;
  const dt = { types: ['text/uri-list'], getData: () => '', setData: () => {}, dropEffect: 'none', effectAllowed: 'all' };
  fireEvent.dragEnter(root, { dataTransfer: dt });
  expect(screen.getByText('Drop to add to Watch Later')).toBeTruthy();
  fireEvent.dragLeave(root, { dataTransfer: dt });

  fireEvent.click(within(screen.getByRole('complementary', { name: 'Sidebar' })).getByRole('button', { name: /Podcasts/ }));
  await act(() => c.idle());
  fireEvent.dragEnter(root, { dataTransfer: dt });
  expect(screen.getByText('Drop to add to Watch Later and to Podcasts')).toBeTruthy();
});
