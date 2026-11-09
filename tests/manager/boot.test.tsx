// @vitest-environment happy-dom
import { afterEach, expect, test, vi } from 'vitest';
import { PORT_MESSAGE } from '../../src/host/messages';
import { bootApp } from '../../src/manager/boot';
import { memoryKV } from '../../src/store/kv';

const ports: MessagePort[] = [];
let root: HTMLElement;
afterEach(() => {
  for (const p of ports.splice(0)) p.close();
  root?.remove();
});

function mount(): HTMLElement {
  root = document.createElement('div');
  document.body.append(root);
  return root;
}

test('shows the connection message when no port arrives', async () => {
  const el = mount();
  await bootApp(window, el, { kv: memoryKV(), portTimeoutMs: 20 });
  await vi.waitFor(() => expect(el.textContent).toContain("Couldn't connect to YouTube's page. Reload this tab."));
});

test('shows a host error sent over the port', async () => {
  const el = mount();
  const booting = bootApp(window, el, { kv: memoryKV(), portTimeoutMs: 1000, bridgeTimeoutMs: 200 });
  const ch = new MessageChannel();
  ports.push(ch.port1, ch.port2);
  window.dispatchEvent(new MessageEvent('message', { data: PORT_MESSAGE, origin: 'https://www.youtube.com', source: window.parent, ports: [ch.port2] }));
  ch.port1.postMessage({ ns: 'wlm', kind: 'host-error', message: 'boom' });
  await booting;
  await vi.waitFor(() => expect(el.textContent).toContain('boom'));
});
