// @vitest-environment happy-dom
import { expect, test } from 'vitest';
import { mountSelfTestPanel } from '../../src/selftest/panel';
import { fakeTransport } from '../helpers/fakeTransport';

const tick = () => new Promise((r) => setTimeout(r, 0));

test('the connection test waits for the manager to hand over before it touches YouTube', async () => {
  const { transport, calls } = fakeTransport([]);
  let open!: () => void;
  const handedOver = new Promise<void>((r) => (open = r));
  const root = document.createElement('div');
  document.body.append(root);
  mountSelfTestPanel(root, {
    transport,
    exclusive: async (fn) => {
      await handedOver;
      return fn();
    },
  });
  await tick();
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
