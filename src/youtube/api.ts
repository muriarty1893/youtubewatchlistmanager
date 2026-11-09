// Watch Later operations on top of a Transport. Maps HTTP results to typed errors and
// parses every response strictly.

import { WlmError } from './errors';
import { assertLoggedIn, parseBrowsePage, parseEditResponse } from './parse';
import type { Endpoint, Transport } from './transport';
import type { EditOutcome, ParsedPage } from './types';

export interface WatchLaterApi {
  loadPage(o: { continuation: string | null; startPosition: number; showUnavailableParams?: string | null }): Promise<ParsedPage>;
  addVideos(videoIds: string[]): Promise<EditOutcome>;
  removeEntries(entryIds: string[]): Promise<EditOutcome>;
}

export interface RawExchange {
  endpoint: Endpoint;
  body: Record<string, unknown>;
  httpStatus: number;
  json: unknown;
}

function errorReason(json: unknown): string | null {
  if (typeof json !== 'object' || json === null) return null;
  const error = (json as Record<string, unknown>).error;
  if (typeof error !== 'object' || error === null) return null;
  const message = (error as Record<string, unknown>).message;
  return typeof message === 'string' ? message : null;
}

export interface ApiHooks {
  /** every exchange with YouTube, before it is checked */
  onRaw?: (x: RawExchange) => void;
  /** exchanges that failed: non-2xx status or a response that didn't parse */
  onFailure?: (x: RawExchange, error: unknown) => void;
}

/** Maps an HTTP result to the typed errors every caller relies on. */
export function checkHttp(s: number, json: unknown): void {
  if (s >= 200 && s < 300) return;
  if (s === 401 || s === 403) {
    throw new WlmError('NotLoggedIn', `YouTube refused the request (HTTP ${s}). Are you still logged in?`, { status: s });
  }
  if (s === 429) throw new WlmError('RateLimited', 'YouTube is rate-limiting requests (HTTP 429).', { status: s });
  if (s === 400) {
    const reason = errorReason(json);
    throw new WlmError('Rejected', `YouTube rejected the request${reason ? `: ${reason}` : ''}.`, { status: s, reason });
  }
  throw new WlmError('RequestFailed', `YouTube request failed (HTTP ${s}).`, { status: s });
}

/** Sends, maps HTTP errors, then runs `parse`; any failure is reported with its exchange. */
export function createSender(t: Transport, hooks: ApiHooks = {}) {
  return async function send<T>(endpoint: Endpoint, body: Record<string, unknown>, parse: (json: unknown) => T): Promise<T> {
    const res = await t.post(endpoint, body);
    const exchange: RawExchange = { endpoint, body, httpStatus: res.httpStatus, json: res.json };
    hooks.onRaw?.(exchange);
    try {
      checkHttp(res.httpStatus, res.json);
      return parse(res.json);
    } catch (e) {
      hooks.onFailure?.(exchange, e);
      throw e;
    }
  };
}

export function createWatchLaterApi(t: Transport, hooks: ApiHooks = {}): WatchLaterApi {
  const send = createSender(t, hooks);

  function edit(actions: Array<Record<string, string>>): Promise<EditOutcome> {
    return send('browse/edit_playlist', { playlistId: 'WL', actions }, (json) => {
      assertLoggedIn(json);
      const outcome = parseEditResponse(json);
      if (!outcome.ok) {
        throw new WlmError('Rejected', `YouTube did not apply the change (${outcome.status}).`, { status: outcome.status });
      }
      return outcome;
    });
  }

  const noop = (): EditOutcome => ({ ok: true, status: 'NOOP', addedSetVideoIds: {} });

  return {
    async loadPage({ continuation, startPosition, showUnavailableParams }) {
      const body: Record<string, unknown> =
        continuation !== null
          ? { continuation }
          : { browseId: 'VLWL', ...(showUnavailableParams ? { params: showUnavailableParams } : {}) };
      return send('browse', body, (json) => parseBrowsePage(json, startPosition));
    },
    async addVideos(videoIds) {
      if (videoIds.length === 0) return noop();
      return edit(videoIds.map((id) => ({ action: 'ACTION_ADD_VIDEO', addedVideoId: id })));
    },
    async removeEntries(entryIds) {
      if (entryIds.length === 0) return noop();
      return edit(entryIds.map((id) => ({ action: 'ACTION_REMOVE_VIDEO', setVideoId: id })));
    },
  };
}
