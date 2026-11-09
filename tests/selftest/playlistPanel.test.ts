// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { mountPlaylistTestPanel } from '../../src/selftest/playlistPanel';
import { fakeTransport } from '../helpers/fakeTransport';

const tick = () => new Promise((r) => setTimeout(r, 0));

test('the playlist test waits for the manager to hand over before it touches YouTube', async () => {
  const { transport, calls } = fakeTransport([]);
  let open!: () => void;
  const handedOver = new Promise<void>((r) => (open = r));
  const root = document.createElement('div');
  document.body.append(root);
  mountPlaylistTestPanel(root, {
    transport,
    exclusive: async (fn) => {
      await handedOver;
      return fn();
    },
  });
  await tick();
  expect(root.textContent).toContain('Watch Later Manager — playlist test');
  expect(root.textContent).toContain('WLM test — safe to delete');
  const run = [...root.querySelectorAll('button')].find((b) => b.textContent === 'Run test')!;
  run.click();
  await tick();
  expect(calls).toHaveLength(0);
  open();
  await tick();
  await tick();
  expect(calls.length).toBeGreaterThan(0);
  root.remove();
});
