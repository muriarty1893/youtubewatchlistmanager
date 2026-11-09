// Message protocol between the extension's isolated-world script (client) and the
// MAIN-world connector (server), carried over window.postMessage.

import type { SerializedWlmError } from '../youtube/errors';

export const NS = 'wlm' as const;

export type BridgeMethod = 'status' | 'post';

export type BridgeMessage =
  | { ns: typeof NS; kind: 'hello'; channel: string }
  | { ns: typeof NS; kind: 'ready'; channel: string }
  | { ns: typeof NS; kind: 'req'; channel: string; id: number; method: BridgeMethod; args: unknown[] }
  | { ns: typeof NS; kind: 'res'; channel: string; id: number; ok: true; value: unknown }
  | { ns: typeof NS; kind: 'res'; channel: string; id: number; ok: false; error: SerializedWlmError };

export function isBridgeMessage(m: unknown): m is BridgeMessage {
  if (typeof m !== 'object' || m === null) return false;
  const o = m as Record<string, unknown>;
  return o.ns === NS && typeof o.kind === 'string' && typeof o.channel === 'string';
}

export interface MessagePortLike {
  post(msg: unknown): void;
  subscribe(h: (msg: unknown) => void): () => void;
}

/** A port over the page's window. Only messages posted by this same window are delivered. */
export function windowPort(win: Window): MessagePortLike {
  return {
    post: (msg) => win.postMessage(msg, win.location.origin),
    subscribe(h) {
      const listener = (e: MessageEvent) => {
        if (e.source !== win) return;
        h(e.data);
      };
      win.addEventListener('message', listener);
      return () => win.removeEventListener('message', listener);
    },
  };
}

/** A port over a real MessagePort (the host ↔ app iframe channel). */
export function messagePortAdapter(port: MessagePort): MessagePortLike {
  port.start();
  return {
    post: (msg) => port.postMessage(msg),
    subscribe(h) {
      const listener = (e: MessageEvent) => h(e.data);
      port.addEventListener('message', listener);
      return () => port.removeEventListener('message', listener);
    },
  };
}
