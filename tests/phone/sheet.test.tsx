// @vitest-environment happy-dom
// A card shows no buttons until its title is tapped; then Watched and Remove slide in over its thumbnail.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { PhoneRoot } from '../../src/phone/App';
import { snapshotWith, stubClient, video } from './stubClient';

afterEach(cleanup);
const RECT = { width: 800, height: 380 };
function setup(over: Parameters<typeof stubClient>[0] = {}) {
  const s = stubClient({
    snapshot: snapshotWith({ wl: { total: 3, entries: [video('v1', { title: 'One' }), video('v2', { title: 'Two' }), video('v3', { title: 'Three' })] } }),
    ...over,
  });
  render(<PhoneRoot client={s.client} env="test" initialRect={RECT} />);
  return s;
}
const tap = (el: Element) => {
  fireEvent.pointerDown(el, { clientX: 5, clientY: 5, pointerId: 1 });
  fireEvent.pointerUp(el, { clientX: 5, clientY: 5, pointerId: 1 });
  fireEvent.click(el);
};
const cardEl = (videoId: string) => document.querySelector(`[data-row="${videoId}"]`) as HTMLElement;
const title = (videoId: string) => cardEl(videoId).querySelector('.p-row-title')!;
const thumb = (videoId: string) => cardEl(videoId).querySelector('.p-thumb')!;
const actionsOf = (videoId: string) => within(cardEl(videoId)).queryByRole('group', { name: 'Video actions' });
const openCards = () => screen.queryAllByRole('group', { name: 'Video actions' }).length;
/** a tap on the space around the buttons */
const closeVia = (videoId: string) => tap(actionsOf(videoId)!);

test('a card shows no buttons until its title is tapped', () => {
  setup();
  for (const id of ['v1', 'v2', 'v3']) expect(within(cardEl(id)).queryAllByRole('button').filter((b) => !b.classList.contains('p-thumb'))).toHaveLength(0);
  expect(openCards()).toBe(0);
});

test('a title tap fills the whole card with Watched and Remove; a tap around them closes it', () => {
  setup();
  tap(title('v2'));
  const acts = actionsOf('v2')!;
  expect(acts.classList.contains('p-cardacts')).toBe(true);
  expect(acts.parentElement).toBe(cardEl('v2'));
  const names = within(acts).getAllByRole('button').map((b) => b.getAttribute('aria-label'));
  expect(names).toEqual(['Mark watched', 'Remove']);
  expect(screen.queryByText('Play on laptop')).toBeNull();
  closeVia('v2');
  expect(openCards()).toBe(0);
});

test('a tap anywhere outside the open card closes it', () => {
  setup();
  tap(title('v2'));
  fireEvent.pointerDown(screen.getByRole('complementary', { name: 'Lists' }), { clientX: 5, clientY: 5, pointerId: 1 });
  expect(openCards()).toBe(0);
});

test('open, close, then tap again: everything still answers normally', async () => {
  const s = setup();
  tap(title('v1'));
  closeVia('v1');
  tap(title('v2'));
  expect(actionsOf('v2')).not.toBeNull();
  expect(openCards()).toBe(1);
  closeVia('v2');
  await act(async () => tap(thumb('v3')));
  expect(s.played).toEqual(['v3']);
  tap(title('v3'));
  expect(actionsOf('v3')).not.toBeNull();
  tap(title('v1'));
  expect(actionsOf('v1')).not.toBeNull();
  expect(openCards()).toBe(1);
});

test("while open, a tap on that card's thumbnail closes it instead of playing", async () => {
  const s = setup();
  tap(title('v1'));
  await act(async () => tap(thumb('v1')));
  expect(s.played).toEqual([]);
  expect(openCards()).toBe(0);
});

test('Watched and Remove act, then close', async () => {
  const s = setup();
  tap(title('v1'));
  await act(async () => void fireEvent.click(within(actionsOf('v1')!).getByRole('button', { name: 'Mark watched' })));
  expect(s.sent.at(-1)).toMatchObject({ kind: 'mark-watched', args: { videoIds: ['v1'], on: true } });
  expect(openCards()).toBe(0);
  tap(title('v2'));
  await act(async () => void fireEvent.click(within(actionsOf('v2')!).getByRole('button', { name: 'Remove' })));
  expect(s.sent.at(-1)).toMatchObject({ kind: 'remove', args: { entryIds: ['e-v2'] } });
  expect(openCards()).toBe(0);
});

test('with the manager closed the buttons are disabled', () => {
  setup({ managerOpen: false });
  tap(title('v1'));
  for (const b of within(actionsOf('v1')!).getAllByRole('button')) expect((b as HTMLButtonElement).disabled).toBe(true);
});
