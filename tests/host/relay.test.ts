import { afterEach, expect, test } from 'vitest';
import { connectBridge } from '../../src/bridge/client';
import { messagePortAdapter } from '../../src/bridge/protocol';
import { startBridgeServer } from '../../src/bridge/server';
import { isHostEvent, type HostEvent } from '../../src/host/messages';
import type { Transport } from '../../src/youtube/transport';
import { FAKE_STATUS } from '../helpers/fakeTransport';
import { memoryPortPair } from '../helpers/memoryPort';

const open: MessagePort[] = [];
afterEach(() => {
  for (const p of open.splice(0)) p.close();
});

/** page connector ← (window bus) ← host relay ← (MessageChannel) ← iframe */
async function relayChain() {
  const calls: Array<{ endpoint: string; body: unknown }> = [];
  const page: Transport = {
    status: async () => FAKE_STATUS,
    post: async (endpoint, body) => {
      calls.push({ endpoint, body });
      return { httpStatus: 200, json: { ok: 1 } };
    },
  };
  const [pagePort, hostPort] = memoryPortPair();
  startBridgeServer(pagePort, page);
  const upstream = await connectBridge(hostPort);
  const ch = new MessageChannel();
  open.push(ch.port1, ch.port2);
  const hostSide = messagePortAdapter(ch.port1);
  startBridgeServer(hostSide, upstream);
  const appSide = messagePortAdapter(ch.port2);
  const iframeTransport = await connectBridge(appSide);
  return { calls, iframeTransport, hostSide, appSide };
}

test('a request crosses two bridges: iframe → host relay → page connector', async () => {
  const { calls, iframeTransport } = await relayChain();
  expect(await iframeTransport.status()).toEqual(FAKE_STATUS);
  const res = await iframeTransport.post('browse', { browseId: 'VLWL' });
  expect(res).toEqual({ httpStatus: 200, json: { ok: 1 } });
  expect(calls).toEqual([{ endpoint: 'browse', body: { browseId: 'VLWL' } }]);
});

test('host events ride the same port and are ignored by the bridge', async () => {
  const { iframeTransport, hostSide, appSide } = await relayChain();
  const received: HostEvent[] = [];
  hostSide.subscribe((m) => {
    if (isHostEvent(m)) received.push(m);
  });
  appSide.post({ ns: 'wlm', kind: 'busy', value: true });
  expect(await iframeTransport.status()).toEqual(FAKE_STATUS);
  expect(received).toEqual([{ ns: 'wlm', kind: 'busy', value: true }]);
});

test('isHostEvent accepts only well-formed host events', () => {
  expect(isHostEvent({ ns: 'wlm', kind: 'busy', value: false })).toBe(true);
  expect(isHostEvent({ ns: 'wlm', kind: 'host-error', message: 'x' })).toBe(true);
  expect(isHostEvent({ ns: 'wlm', kind: 'busy', value: 'yes' })).toBe(false);
  expect(isHostEvent({ ns: 'wlm', kind: 'req', channel: 'c', id: 1 })).toBe(false);
  expect(isHostEvent(null)).toBe(false);
});
