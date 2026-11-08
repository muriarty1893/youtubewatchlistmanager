import type { Endpoint, SessionStatus, Transport, TransportResponse } from '../../src/youtube/transport';

export const FAKE_STATUS: SessionStatus = {
  loggedIn: true,
  clientVersion: '2.x',
  hl: 'en',
  gl: 'US',
  authUser: '0',
  hasDelegatedSession: false,
};

type Step = TransportResponse | ((endpoint: Endpoint, body: Record<string, unknown>) => TransportResponse);

/** A Transport that answers with scripted responses, in order, and records every call. */
export function fakeTransport(script: Step[]) {
  const calls: Array<{ endpoint: Endpoint; body: Record<string, unknown> }> = [];
  let i = 0;
  const transport: Transport = {
    status: async () => FAKE_STATUS,
    async post(endpoint, body) {
      calls.push({ endpoint, body });
      const step = script[i++];
      if (step === undefined) throw new Error(`fakeTransport: no scripted response for call ${i}`);
      return typeof step === 'function' ? step(endpoint, body) : step;
    },
  };
  return { transport, calls };
}

export const ok = (json: unknown): TransportResponse => ({ httpStatus: 200, json });
