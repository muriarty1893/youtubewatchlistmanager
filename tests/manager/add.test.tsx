// @vitest-environment happy-dom
import { act, cleanup, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { renderManager, vid, vids } from './render';

afterEach(cleanup);

const root = (container: HTMLElement) => container.querySelector('[data-app]') as HTMLElement;
const transfer = (data: Record<string, string>) => ({
  types: Object.keys(data),
  getData: (t: string) => data[t] ?? '',
  setData: vi.fn(),
  dropEffect: 'none',
  effectAllowed: 'all',
});

test('dropping links adds them', async () => {
  const { c, container } = await renderManager(vids(5));
  const spy = vi.spyOn(c, 'addFromText');
  const dt = transfer({ 'text/uri-list': 'https://youtu.be/AAAAAAAAAAA', 'text/plain': 'https://youtu.be/BBBBBBBBBBB' });
  fireEvent.dragEnter(root(container), { dataTransfer: dt });
  expect(screen.getByText('Drop to add to Watch Later')).toBeTruthy();
  fireEvent.drop(root(container), { dataTransfer: dt });
  expect(screen.queryByText('Drop to add to Watch Later')).toBeNull();
  expect(spy).toHaveBeenCalledTimes(1);
  expect(spy.mock.calls[0]![0]).toContain('AAAAAAAAAAA');
  expect(spy.mock.calls[0]![0]).toContain('BBBBBBBBBBB');
  expect(screen.getByText('Added to queue: 2 · Already in Watch Later: 0 · Not YouTube links: 0')).toBeTruthy();
  await act(() => c.idle());
});

test('paste adds links', async () => {
  const { c, container } = await renderManager(vids(5));
  const spy = vi.spyOn(c, 'addFromText');
  fireEvent.paste(root(container), { clipboardData: { getData: () => `https://youtu.be/${vid(1)}` } });
  expect(spy).toHaveBeenCalledWith(`https://youtu.be/${vid(1)}`);
  expect(screen.getByText('Added to queue: 0 · Already in Watch Later: 1 · Not YouTube links: 0')).toBeTruthy();
});

test('pasting into the search box types instead of adding', async () => {
  const { c } = await renderManager(vids(5));
  const spy = vi.spyOn(c, 'addFromText');
  fireEvent.paste(screen.getByPlaceholderText('Search titles and channels'), { clipboardData: { getData: () => 'https://youtu.be/AAAAAAAAAAA' } });
  expect(spy).not.toHaveBeenCalled();
});

test('over capacity shows the refusal', async () => {
  const { c, container } = await renderManager(vids(4999), { pageSize: 1000 });
  fireEvent.paste(root(container), { clipboardData: { getData: () => 'https://youtu.be/AAAAAAAAAAA https://youtu.be/BBBBBBBBBBB' } });
  expect(screen.getByText('Watch Later would exceed 5,000 videos — nothing added.')).toBeTruthy();
  await act(() => c.idle());
});
