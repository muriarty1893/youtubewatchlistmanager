import { WlmError, serializeError } from '../youtube/errors';
import type { Endpoint, Transport } from '../youtube/transport';
import { NS, isBridgeMessage, type MessagePortLike } from './protocol';

/** Serves `transport` to the first client that says hello; all other channels are ignored. */
export function startBridgeServer(port: MessagePortLike, transport: Transport): () => void {
  let channel: string | null = null;

  return port.subscribe((m) => {
    if (!isBridgeMessage(m)) return;
    if (m.kind === 'hello') {
      channel ??= m.channel;
      if (m.channel === channel) port.post({ ns: NS, kind: 'ready', channel });
      return;
    }
    if (m.kind !== 'req' || m.channel !== channel) return;
    const { id } = m;
    const ch = channel;
    const run = async (): Promise<unknown> => {
      if (m.method === 'status') return transport.status();
      if (m.method === 'post') {
        return transport.post(m.args[0] as Endpoint, m.args[1] as Record<string, unknown>);
      }
      throw new WlmError('Unknown', `Unknown bridge method: ${String(m.method)}`);
    };
    run().then(
      (value) => port.post({ ns: NS, kind: 'res', channel: ch, id, ok: true, value }),
      (e: unknown) => port.post({ ns: NS, kind: 'res', channel: ch, id, ok: false, error: serializeError(e) }),
    );
  });
}
