import type { MessagePortLike } from '../../src/bridge/protocol';

/**
 * In-memory stand-in for window.postMessage: one shared bus where every posted message
 * is delivered (asynchronously) to every subscriber, including the sender — like a real
 * window, where both worlds see all messages.
 * Returns [portA, portB, inject, log].
 */
export function memoryPortPair(): [MessagePortLike, MessagePortLike, (msg: unknown) => void, unknown[]] {
  const handlers = new Set<(msg: unknown) => void>();
  const log: unknown[] = [];
  const deliver = (msg: unknown) => {
    log.push(msg);
    const copy = structuredClone(msg);
    queueMicrotask(() => {
      for (const h of [...handlers]) h(copy);
    });
  };
  const port = (): MessagePortLike => ({
    post: deliver,
    subscribe(h) {
      handlers.add(h);
      return () => handlers.delete(h);
    },
  });
  return [port(), port(), deliver, log];
}
