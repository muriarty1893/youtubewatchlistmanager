import { expect, test } from 'vitest';
import { connectBridge } from '../../src/bridge/client';
import { startBridgeServer } from '../../src/bridge/server';
import { WlmError } from '../../src/youtube/errors';
import type { SessionStatus, Transport, TransportResponse } from '../../src/youtube/transport';
import { memoryPortPair } from '../helpers/memoryPort';

const STATUS: SessionStatus = {
  loggedIn: true,
  clientVersion: '2.x',
  hl: 'en',
  gl: 'US',
  authUser: '0',
  hasDelegatedSession: false,
};

function fakeTransport(post: Transport['post']): Transport {
  return { status: async () => STATUS, post };
}

test('status and post round-trip', async () => {
  const [a, b] = memoryPortPair();
  const seen: unknown[] = [];
  startBridgeServer(
    a,
    fakeTransport(async (endpoint, body) => {
      seen.push([endpoint, body]);
      return { httpStatus: 200, json: { echo: body } };
    }),
  );
  const client = await connectBridge(b);
  expect(await client.status()).toEqual(STATUS);
  expect(await client.post('browse', { browseId: 'VLWL' })).toEqual({
    httpStatus: 200,
    json: { echo: { browseId: 'VLWL' } },
  });
  expect(seen).toEqual([['browse', { browseId: 'VLWL' }]]);
});

test('typed errors survive the bridge', async () => {
  const [a, b] = memoryPortPair();
  startBridgeServer(
    a,
    fakeTransport(async () => {
      throw new WlmError('Rejected', 'x', { status: 400 });
    }),
  );
  const client = await connectBridge(b);
  const err = await client.post('browse', {}).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(WlmError);
  expect(err).toMatchObject({ name: 'Rejected', message: 'x', details: { status: 400 } });
});

test('ignores foreign channel and namespace', async () => {
  const [a, b, inject, log] = memoryPortPair();
  let release!: (r: TransportResponse) => void;
  startBridgeServer(a, fakeTransport(() => new Promise((r) => (release = r))));
  const client = await connectBridge(b);
  const channel = (log.find((m) => (m as { kind?: string }).kind === 'hello') as { channel: string }).channel;
  const result = client.post('browse', {});
  await new Promise((r) => setTimeout(r, 5));
  inject({ ns: 'wlm', kind: 'res', channel: 'someone-else', id: 1, ok: true, value: 'evil' });
  inject({ ns: 'other', kind: 'res', channel, id: 1, ok: true, value: 'evil' });
  await new Promise((r) => setTimeout(r, 5));
  release({ httpStatus: 200, json: 'real' });
  expect(await result).toEqual({ httpStatus: 200, json: 'real' });
});

test('handshake timeout → ConnectorUnavailable', async () => {
  const [, b] = memoryPortPair();
  await expect(connectBridge(b, { handshakeTimeoutMs: 50 })).rejects.toMatchObject({ name: 'ConnectorUnavailable' });
});

test('request timeout → RequestFailed uncertain', async () => {
  const [a, b] = memoryPortPair();
  startBridgeServer(a, fakeTransport(() => new Promise(() => {})));
  const client = await connectBridge(b, { requestTimeoutMs: 50 });
  await expect(client.post('browse/edit_playlist', {})).rejects.toMatchObject({
    name: 'RequestFailed',
    details: { status: 0, uncertain: true, timeout: true },
  });
});

test('server ignores a second channel', async () => {
  const [a, b] = memoryPortPair();
  startBridgeServer(a, fakeTransport(async () => ({ httpStatus: 200, json: {} })));
  await connectBridge(b);
  await expect(connectBridge(b, { handshakeTimeoutMs: 50 })).rejects.toMatchObject({ name: 'ConnectorUnavailable' });
});
