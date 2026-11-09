// Messages between the host content script (in YouTube's tab) and the app iframe.
// The port itself arrives as a window message; host events then share that port with the bridge,
// which ignores them (they carry no channel).

import { NS } from '../bridge/protocol';

/** Sent by the host to the iframe's window, with the app's MessagePort attached. */
export const PORT_MESSAGE = { ns: NS, kind: 'port' } as const;

export type HostEvent =
  /** app → host: whether changes are running (the host warns before the tab closes) */
  | { ns: typeof NS; kind: 'busy'; value: boolean }
  /** host → app: the host couldn't reach YouTube's page */
  | { ns: typeof NS; kind: 'host-error'; message: string };

export function isHostEvent(m: unknown): m is HostEvent {
  if (typeof m !== 'object' || m === null) return false;
  const o = m as Record<string, unknown>;
  if (o.ns !== NS) return false;
  if (o.kind === 'busy') return typeof o.value === 'boolean';
  if (o.kind === 'host-error') return typeof o.message === 'string';
  return false;
}
