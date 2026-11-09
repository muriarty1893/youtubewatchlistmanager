// The app iframe's side of the handshake: wait for the host to hand over its MessagePort.

import { WlmError } from '../youtube/errors';
import { PORT_MESSAGE } from './messages';

export const CONNECT_ERROR = "Couldn't connect to YouTube's page. Reload this tab.";

/** Accepts the first port posted by the parent window from `parentOrigin`; rejects after the timeout. */
export function waitForHostPort(win: Window, opts: { parentOrigin: string; timeoutMs?: number }): Promise<MessagePort> {
  return new Promise((resolve, reject) => {
    const done = () => {
      win.removeEventListener('message', onMessage);
      clearTimeout(timer);
    };
    const onMessage = (e: MessageEvent) => {
      const d = e.data as { ns?: unknown; kind?: unknown } | null;
      if (e.source !== win.parent || e.origin !== opts.parentOrigin) return;
      if (d?.ns !== PORT_MESSAGE.ns || d.kind !== PORT_MESSAGE.kind || !e.ports[0]) return;
      done();
      resolve(e.ports[0]);
    };
    const timer = setTimeout(() => {
      done();
      reject(new WlmError('ConnectorUnavailable', CONNECT_ERROR));
    }, opts.timeoutMs ?? 5000);
    win.addEventListener('message', onMessage);
  });
}
