// Runs inside YouTube's page (MAIN world). Signs and sends InnerTube requests the same
// way YouTube's own web client does, using the page's ytcfg and the browser's cookies.

import { buildAuthorization } from './auth';
import { readCookie } from './cookies';
import { WlmError, formatChanged } from './errors';

export interface YtConfig {
  loggedIn: boolean;
  context: Record<string, unknown>;
  apiKey: string | null;
  clientName: string;
  clientVersion: string;
  sessionIndex: string;
  delegatedSessionId: string | null;
  visitorData: string | null;
}

export type Endpoint = 'browse' | 'browse/edit_playlist' | 'playlist/create' | 'playlist/delete' | 'playlist/get_add_to_playlist';

export interface TransportResponse {
  httpStatus: number;
  json: unknown;
}

export interface SessionStatus {
  loggedIn: boolean;
  clientVersion: string;
  hl: string | null;
  gl: string | null;
  authUser: string;
  hasDelegatedSession: boolean;
}

export interface Transport {
  status(): Promise<SessionStatus>;
  post(endpoint: Endpoint, body: Record<string, unknown>): Promise<TransportResponse>;
}

export interface TransportDeps {
  getConfig: () => YtConfig;
  getCookieString: () => string;
  fetch: typeof fetch;
  nowSec: () => number;
  origin: string;
}

const optString = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

export function readYtConfig(get: (key: string) => unknown): YtConfig {
  const context = get('INNERTUBE_CONTEXT');
  if (typeof context !== 'object' || context === null) throw formatChanged('ytcfg.INNERTUBE_CONTEXT');
  const clientName = get('INNERTUBE_CONTEXT_CLIENT_NAME');
  const sessionIndex = get('SESSION_INDEX');
  return {
    loggedIn: get('LOGGED_IN') === true,
    context: context as Record<string, unknown>,
    apiKey: optString(get('INNERTUBE_API_KEY')),
    clientName: clientName === undefined || clientName === null ? '1' : String(clientName),
    clientVersion: String(get('INNERTUBE_CLIENT_VERSION') ?? ''),
    sessionIndex: sessionIndex === undefined || sessionIndex === null || sessionIndex === '' ? '0' : String(sessionIndex),
    delegatedSessionId: optString(get('DELEGATED_SESSION_ID')),
    visitorData: optString(get('VISITOR_DATA')),
  };
}

export function createTransport(deps: TransportDeps): Transport {
  return {
    async status() {
      const c = deps.getConfig();
      const client = (c.context.client ?? {}) as Record<string, unknown>;
      return {
        loggedIn: c.loggedIn,
        clientVersion: c.clientVersion,
        hl: optString(client.hl),
        gl: optString(client.gl),
        authUser: c.sessionIndex,
        hasDelegatedSession: c.delegatedSessionId !== null,
      };
    },

    async post(endpoint, body) {
      const c = deps.getConfig();
      if (!c.loggedIn) throw new WlmError('NotLoggedIn', 'YouTube says you are not logged in in this tab.');
      const cookies = deps.getCookieString();
      const authorization = await buildAuthorization(
        {
          sapisid: readCookie(cookies, 'SAPISID'),
          sapisid1p: readCookie(cookies, '__Secure-1PAPISID'),
          sapisid3p: readCookie(cookies, '__Secure-3PAPISID'),
        },
        deps.origin,
        deps.nowSec(),
      );

      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Authorization: authorization,
        'X-Origin': deps.origin,
        'X-Goog-AuthUser': c.sessionIndex,
        'X-Youtube-Client-Name': c.clientName,
        'X-Youtube-Client-Version': c.clientVersion,
      };
      if (c.delegatedSessionId !== null) headers['X-Goog-PageId'] = c.delegatedSessionId;
      if (c.visitorData !== null) headers['X-Goog-Visitor-Id'] = c.visitorData;

      let url = `${deps.origin}/youtubei/v1/${endpoint}?prettyPrint=false`;
      if (c.apiKey !== null) url += `&key=${encodeURIComponent(c.apiKey)}`;

      let res: Response;
      try {
        res = await deps.fetch(url, {
          method: 'POST',
          credentials: 'include',
          headers,
          body: JSON.stringify({ context: c.context, ...body }),
        });
      } catch (e) {
        throw new WlmError('RequestFailed', `Network error: ${e instanceof Error ? e.message : String(e)}`, {
          status: 0,
          uncertain: true,
        });
      }

      const text = await res.text();
      try {
        return { httpStatus: res.status, json: JSON.parse(text) as unknown };
      } catch {
        throw new WlmError('RequestFailed', `YouTube returned a non-JSON response (HTTP ${res.status}).`, {
          status: res.status,
        });
      }
    },
  };
}
