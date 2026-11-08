import { WlmError, deserializeError } from '../youtube/errors';
import type { SessionStatus, Transport, TransportResponse } from '../youtube/transport';
import { NS, isBridgeMessage, type BridgeMethod, type MessagePortLike } from './protocol';

interface Pending {
  resolve: (v: unknown) => void;
  reject: (e: unknown) => void;
  timer: ReturnType<typeof setTimeout>;
}

/** Connects to the MAIN-world connector and returns a Transport that tunnels through it. */
export async function connectBridge(
  port: MessagePortLike,
  opts: { handshakeTimeoutMs?: number; requestTimeoutMs?: number } = {},
): Promise<Transport> {
  const handshakeTimeoutMs = opts.handshakeTimeoutMs ?? 5000;
  const requestTimeoutMs = opts.requestTimeoutMs ?? 60000;
  const channel = crypto.randomUUID();
  const pending = new Map<number, Pending>();
  let nextId = 1;
  let onReady!: () => void;
  const ready = new Promise<void>((r) => (onReady = r));

  const unsubscribe = port.subscribe((m) => {
    if (!isBridgeMessage(m) || m.channel !== channel) return;
    if (m.kind === 'ready') {
      onReady();
    } else if (m.kind === 'res') {
      const p = pending.get(m.id);
      if (!p) return;
      pending.delete(m.id);
      clearTimeout(p.timer);
      if (m.ok) p.resolve(m.value);
      else p.reject(deserializeError(m.error));
    }
  });

  const hello = { ns: NS, kind: 'hello', channel };
  port.post(hello);
  const helloTimer = setInterval(() => port.post(hello), 100);
  let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      ready,
      new Promise<never>((_, reject) => {
        timeoutTimer = setTimeout(
          () => reject(new WlmError('ConnectorUnavailable', "Couldn't connect to YouTube's page. Reload this tab.")),
          handshakeTimeoutMs,
        );
      }),
    ]);
  } catch (e) {
    unsubscribe();
    throw e;
  } finally {
    clearInterval(helloTimer);
    clearTimeout(timeoutTimer);
  }

  const call = (method: BridgeMethod, args: unknown[]) =>
    new Promise<unknown>((resolve, reject) => {
      const id = nextId++;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(
          new WlmError('RequestFailed', `No answer from YouTube's page within ${requestTimeoutMs} ms.`, {
            status: 0,
            uncertain: true,
            timeout: true,
          }),
        );
      }, requestTimeoutMs);
      pending.set(id, { resolve, reject, timer });
      port.post({ ns: NS, kind: 'req', channel, id, method, args });
    });

  return {
    status: () => call('status', []) as Promise<SessionStatus>,
    post: (endpoint, body) => call('post', [endpoint, body]) as Promise<TransportResponse>,
  };
}
