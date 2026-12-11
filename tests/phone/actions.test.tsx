// @vitest-environment happy-dom
// Acting on videos from the phone: the panel, selection, the list picker and toasts (spec §6, §7).
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { PhoneRoot } from '../../src/phone/App';
import type { Snapshot } from '../../src/phonelink/protocol';
import { snapshotWith, stubClient, video } from './stubClient';

afterEach(cleanup);
const RECT = { width: 800, height: 380 };

const world = (): Snapshot =>
  snapshotWith({
    wl: { total: 3, entries: [video('v1', { title: 'First' }), video('v2', { title: 'Second' }), video('v3', { title: 'Third' })] },
    lists: [
      { id: 'PL1', title: 'Podcasts', count: 1, depth: 0, pinned: false, color: 0, archive: false },
      { id: 'PL2', title: 'Coding', count: 0, depth: 0, pinned: false, color: 1, archive: false },
    ],
    listEntries: { PL1: [video('v9', { entryId: 'le-9', title: 'In the list' })], PL2: [] },
  });

function setup(over: Parameters<typeof stubClient>[0] = {}) {
  const s = stubClient({ snapshot: world(), ...over });
  render(<PhoneRoot client={s.client} env="test" initialRect={RECT} />);
  return s;
}
const tap = (el: Element) => {
  fireEvent.pointerDown(el, { clientX: 5, clientY: 5, pointerId: 1 });
  fireEvent.pointerUp(el, { clientX: 5, clientY: 5, pointerId: 1 });
};
const row = (videoId: string) => document.querySelector(`[data-row="${videoId}"]`)!;
/** the actions filling the tapped card */
const panel = () => within(screen.getByRole('group', { name: 'Video actions' }));
/** the app opens on Watch Later */
const openWl = () => {};

test('Play works with the manager closed; writes are disabled then', async () => {
  const s = setup({ managerOpen: false });
  openWl();
  tap(row('v2'));
  expect((panel().getByRole('button', { name: 'Remove' }) as HTMLButtonElement).disabled).toBe(true);
  tap(row('v2'));
  await act(async () => tap(row('v2').querySelector('.p-thumb')!));
  expect(s.played).toEqual(['v2']);
  expect(screen.getByText('Playing on the laptop')).toBeTruthy();
});

test('Remove in Watch Later sends remove, and the toast can undo it', async () => {
  const s = setup();
  openWl();
  tap(row('v1'));
  await act(async () => void fireEvent.click(panel().getByRole('button', { name: 'Remove' })));
  expect(s.sent[0]).toMatchObject({ kind: 'remove', args: { entryIds: ['e-v1'] } });
  act(() => s.result({ commandId: s.sent[0]!.id, state: 'accepted', opId: 'op7' }));
  expect(screen.getByText('1 video removed')).toBeTruthy();
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Undo' })));
  expect(s.sent[1]).toMatchObject({ kind: 'undo', args: { opId: 'op7' } });
});

test('Remove in a list view takes it out of that list; no Move there', async () => {
  const s = setup();
  openWl();
  fireEvent.click(within(screen.getByRole('complementary', { name: 'Lists' })).getByRole('button', { name: /Podcasts/ }));
  tap(row('v9'));
  expect(panel().queryByRole('button', { name: 'Move to list' })).toBeNull();
  await act(async () => void fireEvent.click(panel().getByRole('button', { name: 'Remove' })));
  expect(s.sent[0]).toMatchObject({ kind: 'remove-from-list', args: { listId: 'PL1', entryIds: ['le-9'] } });
});

test('Move to list picks a list and sends a move', async () => {
  const s = setup();
  openWl();
  const r2 = row('v2');
  fireEvent.pointerDown(r2, { clientX: 5, clientY: 5, pointerId: 1 });
  await act(() => new Promise((r) => setTimeout(r, 480)));
  fireEvent.pointerUp(r2, { clientX: 5, clientY: 5, pointerId: 1 });
  fireEvent.click(screen.getByRole('button', { name: 'Move to list' }));
  await act(async () => void fireEvent.click(within(screen.getByRole('dialog', { name: 'Choose a list' })).getByRole('button', { name: /Coding/ })));
  expect(s.sent[0]).toMatchObject({ kind: 'add-to-lists', args: { videoIds: ['v2'], listIds: ['PL2'], move: true } });
  act(() => s.result({ commandId: s.sent[0]!.id, state: 'accepted', opId: 'op8' }));
  expect(screen.getByText('Moved 1 video to Coding')).toBeTruthy();
});

test('selection: long press, tap more, then Watched for all of them', async () => {
  const s = setup();
  openWl();
  const r1 = row('v1');
  fireEvent.pointerDown(r1, { clientX: 5, clientY: 5, pointerId: 1 });
  await act(() => new Promise((r) => setTimeout(r, 480)));
  fireEvent.pointerUp(r1, { clientX: 5, clientY: 5, pointerId: 1 });
  tap(row('v2'));
  tap(row('v3'));
  expect(screen.getByText('3 selected')).toBeTruthy();
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Watched' })));
  expect(s.sent[0]).toMatchObject({ kind: 'mark-watched', args: { videoIds: ['v1', 'v2', 'v3'], on: true } });
  expect(screen.queryByText('3 selected')).toBeNull();
});

test('a rejected command shows its message', async () => {
  const s = setup();
  openWl();
  tap(row('v1'));
  await act(async () => void fireEvent.click(panel().getByRole('button', { name: 'Remove' })));
  act(() => s.result({ commandId: s.sent[0]!.id, state: 'rejected', message: 'No longer in Watch Later' }));
  expect(screen.getByText('No longer in Watch Later')).toBeTruthy();
});

test('a closed manager is reported when sending', async () => {
  const s = setup();
  s.answerSendWith({ ok: false, error: 'manager-closed' });
  openWl();
  tap(row('v1'));
  await act(async () => void fireEvent.click(panel().getByRole('button', { name: 'Remove' })));
  expect(screen.getByText('Manager closed on the laptop')).toBeTruthy();
});

test('an action the laptop never answers ends in a message, not silence', async () => {
  vi.useFakeTimers();
  const s = setup();
  openWl();
  tap(row('v1'));
  await act(async () => void fireEvent.click(panel().getByRole('button', { name: 'Remove' })));
  expect(s.sent).toHaveLength(1);
  act(() => void vi.advanceTimersByTime(40_000));
  expect(screen.getByText('No answer from the laptop')).toBeTruthy();
  act(() => s.result({ commandId: s.sent[0]!.id, state: 'accepted', opId: 'op1' }));
  expect(screen.queryByText('1 video removed')).toBeNull();
  vi.useRealTimers();
});
