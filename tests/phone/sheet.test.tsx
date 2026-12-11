// @vitest-environment happy-dom
// A tap on a video's title fills its own card with the actions (no side panel).
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { PhoneRoot } from '../../src/phone/App';
import { snapshotWith, stubClient, video } from './stubClient';

afterEach(cleanup);
const RECT = { width: 800, height: 380 };
function setup() {
  const s = stubClient({
    snapshot: snapshotWith({
      wl: { total: 3, entries: [video('v1', { title: 'One' }), video('v2', { title: 'Two' }), video('v3', { title: 'Three' })] },
      lists: [{ id: 'PL1', title: 'Podcasts', count: 1, depth: 0, pinned: false, color: 0, archive: false }],
      listEntries: { PL1: [video('v9', { entryId: 'le-9', title: 'Nine' })] },
    }),
  });
  render(<PhoneRoot client={s.client} env="test" initialRect={RECT} />);
  return s;
}
const tap = (el: Element) => {
  fireEvent.pointerDown(el, { clientX: 5, clientY: 5, pointerId: 1 });
  fireEvent.pointerUp(el, { clientX: 5, clientY: 5, pointerId: 1 });
};
const title = (videoId: string) => document.querySelector(`[data-row="${videoId}"] .p-row-title`)!;
const sheets = () => screen.queryAllByRole('group', { name: 'Video actions' });

test("a title tap fills that card with its actions; there is no side panel", () => {
  setup();
  tap(title('v2'));
  expect(screen.queryByRole('dialog', { name: 'Video' })).toBeNull();
  expect(sheets()).toHaveLength(1);
  expect(document.querySelector('[data-row="v2"]')!.contains(sheets()[0]!)).toBe(true);
  const sheet = within(sheets()[0]!);
  for (const name of ['Play on laptop', 'Add to list', 'Move to list', 'Watched', 'Remove']) expect(sheet.getByRole('button', { name })).toBeTruthy();
});

test('one card at a time; × closes it', () => {
  setup();
  tap(title('v1'));
  tap(title('v3'));
  expect(sheets()).toHaveLength(1);
  expect(document.querySelector('[data-row="v3"]')!.contains(sheets()[0]!)).toBe(true);
  fireEvent.click(within(sheets()[0]!).getByRole('button', { name: 'Close' }));
  expect(sheets()).toHaveLength(0);
});

test('Play on laptop plays and closes; Remove removes and closes', async () => {
  const s = setup();
  tap(title('v1'));
  await act(async () => void fireEvent.click(within(sheets()[0]!).getByRole('button', { name: 'Play on laptop' })));
  expect(s.played).toEqual(['v1']);
  expect(sheets()).toHaveLength(0);
  tap(title('v2'));
  await act(async () => void fireEvent.click(within(sheets()[0]!).getByRole('button', { name: 'Remove' })));
  expect(s.sent.at(-1)).toMatchObject({ kind: 'remove', args: { entryIds: ['e-v2'] } });
  expect(sheets()).toHaveLength(0);
});

test('in a list the actions have no Move', () => {
  setup();
  fireEvent.click(within(screen.getByRole('complementary', { name: 'Lists' })).getByRole('button', { name: /Podcasts/ }));
  tap(title('v9'));
  expect(within(sheets()[0]!).queryByRole('button', { name: 'Move to list' })).toBeNull();
  expect(within(sheets()[0]!).getByRole('button', { name: 'Add to list' })).toBeTruthy();
});
