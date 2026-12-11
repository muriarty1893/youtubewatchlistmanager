// @vitest-environment happy-dom
// Changes show on the phone the moment they are tapped, not when YouTube has confirmed them; a refused
// change comes back. And a sideways swipe turns the PhoneBox page, which the app would otherwise swallow.
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test } from 'vitest';
import { PhoneRoot } from '../../src/phone/App';
import type { PhoneList, Snapshot } from '../../src/phonelink/protocol';
import { snapshotWith, stubClient, video } from './stubClient';

afterEach(cleanup);
const RECT = { width: 800, height: 380 };
const list = (id: string, title: string, archive = false): PhoneList => ({ id, title, count: 1, depth: 0, pinned: false, color: 0, archive });
const world = (over: Partial<Snapshot> = {}): Snapshot =>
  snapshotWith({
    wl: { total: 3, entries: [video('v1', { title: 'One' }), video('v2', { title: 'Two' }), video('v3', { title: 'Three' })] },
    lists: [list('PL1', 'Podcasts')],
    listEntries: { PL1: [video('v2', { entryId: 'le-2', title: 'Two' })] },
    ...over,
  });
function setup(snapshot: Snapshot = world()) {
  const s = stubClient({ snapshot });
  render(<PhoneRoot client={s.client} env="test" initialRect={RECT} />);
  return s;
}
const shown = () => [...document.querySelectorAll('[data-row]')].map((e) => e.getAttribute('data-row'));
const card = (videoId: string) => within(document.querySelector(`[data-row="${videoId}"]`) as HTMLElement);
const column = () => within(screen.getByRole('complementary', { name: 'Lists' }));
/** taps the title and returns the card's actions */
const actions = (videoId: string) => {
  const t = document.querySelector(`[data-row="${videoId}"] .p-row-title`)!;
  fireEvent.pointerDown(t, { clientX: 5, clientY: 5, pointerId: 1 });
  fireEvent.pointerUp(t, { clientX: 5, clientY: 5, pointerId: 1 });
  return within(card(videoId).getByRole('group', { name: 'Video actions' }));
};

test('Remove: the card is gone at once; if the laptop refuses, it comes back with the reason', async () => {
  const s = setup();
  const actsv2 = actions('v2');
  await act(async () => void fireEvent.click(actsv2.getByRole('button', { name: 'Remove' })));
  expect(shown()).toEqual(['v1', 'v3']);
  expect(column().getByRole('button', { name: /Watch Later\s*2/ })).toBeTruthy();
  act(() => s.result({ commandId: s.sent[0]!.id, state: 'rejected', message: 'No longer in Watch Later' }));
  expect(shown()).toEqual(['v1', 'v2', 'v3']);
  expect(screen.getByText('No longer in Watch Later')).toBeTruthy();
});

test('a change that could not be sent comes back at once', async () => {
  const s = setup();
  s.answerSendWith({ ok: false, error: 'offline' });
  const actsv1 = actions('v1');
  await act(async () => void fireEvent.click(actsv1.getByRole('button', { name: 'Remove' })));
  expect(shown()).toEqual(['v1', 'v2', 'v3']);
});

test('Move to list: the card leaves Watch Later at once', async () => {
  setup();
  const c3 = document.querySelector('[data-row="v3"]')!;
  fireEvent.pointerDown(c3, { clientX: 5, clientY: 5, pointerId: 1 });
  await act(() => new Promise((r) => setTimeout(r, 480)));
  fireEvent.pointerUp(c3, { clientX: 5, clientY: 5, pointerId: 1 });
  fireEvent.click(screen.getByRole('button', { name: 'Move to list' }));
  await act(async () => void fireEvent.click(within(screen.getByRole('dialog', { name: 'Choose a list' })).getByRole('button', { name: /Podcasts/ })));
  expect(shown()).toEqual(['v1', 'v2']);
});

test('Mark watched: shows as watched at once; with a Watched list it leaves Watch Later and other lists at once', async () => {
  setup();
  const actsv1 = actions('v1');
  await act(async () => void fireEvent.click(actsv1.getByRole('button', { name: 'Mark watched' })));
  expect(actions('v1').getByRole('button', { name: 'Mark unwatched' })).toBeTruthy();
  cleanup();
  setup(world({ lists: [list('PL1', 'Podcasts'), list('PLw', 'Watched', true)], listEntries: { PL1: [video('v2', { entryId: 'le-2' })], PLw: [] } }));
  const actsv2 = actions('v2');
  await act(async () => void fireEvent.click(actsv2.getByRole('button', { name: 'Mark watched' })));
  expect(shown()).toEqual(['v1', 'v3']);
  fireEvent.click(column().getByRole('button', { name: /Podcasts/ }));
  expect(shown()).toEqual([]);
});

test('Undo brings an accepted change back at once', async () => {
  const s = setup();
  const actsv2 = actions('v2');
  await act(async () => void fireEvent.click(actsv2.getByRole('button', { name: 'Remove' })));
  act(() => s.result({ commandId: s.sent[0]!.id, state: 'accepted', opId: 'op1' }));
  expect(shown()).toEqual(['v1', 'v3']);
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Undo' })));
  expect(shown()).toEqual(['v1', 'v2', 'v3']);
});

test('once the laptop reports the change, the phone follows the laptop again', async () => {
  const s = setup();
  const actsv2 = actions('v2');
  await act(async () => void fireEvent.click(actsv2.getByRole('button', { name: 'Remove' })));
  act(() => s.result({ commandId: s.sent[0]!.id, state: 'accepted', opId: 'op1' }));
  act(() => s.set({ snapshot: world({ version: 2, wl: { total: 2, entries: [video('v1', { title: 'One' }), video('v3', { title: 'Three' })] } }) }));
  expect(shown()).toEqual(['v1', 'v3']);
  // a later snapshot with the video again (put back on the laptop) shows it
  act(() => s.set({ snapshot: world({ version: 3 }) }));
  expect(shown()).toEqual(['v1', 'v2', 'v3']);
});

const swipe = (el: Element, dx: number, dy: number) => {
  fireEvent.pointerDown(el, { clientX: 400, clientY: 200, pointerId: 1 });
  fireEvent.pointerMove(el, { clientX: 400 + dx / 2, clientY: 200 + dy / 2, pointerId: 1 });
  fireEvent.pointerUp(el, { clientX: 400 + dx, clientY: 200 + dy, pointerId: 1 });
};

test('a sideways swipe turns the PhoneBox page; a scroll or a tap does not', () => {
  const s = setup();
  const grid = document.querySelector('.p-grid')!;
  swipe(grid, -160, 10);
  swipe(grid, 160, -12);
  swipe(grid, 20, -200);
  swipe(grid, 0, 0);
  expect(s.steps).toEqual(['next', 'prev']);
  expect(screen.queryByRole('group', { name: 'Video actions' })).toBeNull();
});
