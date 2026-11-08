import { describe, expect, test } from 'vitest';
import { createTransport, readYtConfig, type YtConfig } from '../../src/youtube/transport';

const CTX = { client: { clientName: 'WEB', clientVersion: '2.20261101.00.00', hl: 'tr', gl: 'TR' } };
const baseConfig: YtConfig = {
  loggedIn: true,
  context: CTX,
  apiKey: 'KEY',
  clientName: '1',
  clientVersion: '2.20261101.00.00',
  sessionIndex: '2',
  delegatedSessionId: 'DELEG',
  visitorData: 'VIS',
};
const jar = 'a=1; SAPISID=TESTSAPISID/abc; __Secure-3PAPISID=x=y';

function setup(opts: { config?: Partial<YtConfig>; cookies?: string; respond?: () => Promise<Response> } = {}) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const fetchFake = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return opts.respond ? opts.respond() : new Response(JSON.stringify({ ok: 1 }), { status: 200 });
  }) as typeof fetch;
  const transport = createTransport({
    getConfig: () => ({ ...baseConfig, ...opts.config }),
    getCookieString: () => opts.cookies ?? jar,
    fetch: fetchFake,
    nowSec: () => 1700000000,
    origin: 'https://www.youtube.com',
  });
  return { transport, calls };
}

const headersOf = (init: RequestInit) => new Headers(init.headers);

describe('post', () => {
  test('builds the request', async () => {
    const { transport, calls } = setup();
    const res = await transport.post('browse', { browseId: 'VLWL' });
    expect(res).toEqual({ httpStatus: 200, json: { ok: 1 } });
    expect(calls).toHaveLength(1);
    const { url, init } = calls[0]!;
    expect(url).toBe('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false&key=KEY');
    expect(init.method).toBe('POST');
    expect(init.credentials).toBe('include');
    expect(JSON.parse(init.body as string)).toEqual({ context: CTX, browseId: 'VLWL' });
    expect(headersOf(init).get('Authorization')).toMatch(/^SAPISIDHASH 1700000000_023c6b8e/);
    expect(headersOf(init).get('Content-Type')).toBe('application/json');
    expect(headersOf(init).get('X-Origin')).toBe('https://www.youtube.com');
  });

  test('sends account headers from ytcfg', async () => {
    const { transport, calls } = setup();
    await transport.post('browse/edit_playlist', { playlistId: 'WL', actions: [] });
    const h = headersOf(calls[0]!.init);
    expect(calls[0]!.url).toContain('/youtubei/v1/browse/edit_playlist?');
    expect(h.get('X-Goog-AuthUser')).toBe('2');
    expect(h.get('X-Goog-PageId')).toBe('DELEG');
    expect(h.get('X-Goog-Visitor-Id')).toBe('VIS');
    expect(h.get('X-Youtube-Client-Name')).toBe('1');
    expect(h.get('X-Youtube-Client-Version')).toBe('2.20261101.00.00');
  });

  test('omits key and PageId when absent', async () => {
    const { transport, calls } = setup({ config: { apiKey: null, delegatedSessionId: null, visitorData: null } });
    await transport.post('browse', { browseId: 'VLWL' });
    expect(calls[0]!.url).toBe('https://www.youtube.com/youtubei/v1/browse?prettyPrint=false');
    const h = headersOf(calls[0]!.init);
    expect(h.has('X-Goog-PageId')).toBe(false);
    expect(h.has('X-Goog-Visitor-Id')).toBe(false);
  });

  test('not logged in → NotLoggedIn, fetch not called', async () => {
    const { transport, calls } = setup({ config: { loggedIn: false } });
    await expect(transport.post('browse', { browseId: 'VLWL' })).rejects.toMatchObject({ name: 'NotLoggedIn' });
    expect(calls).toHaveLength(0);
  });

  test('no APISID cookies → NotLoggedIn', async () => {
    const { transport, calls } = setup({ cookies: 'PREF=f6=40000000; VISITOR_INFO1_LIVE=abc' });
    await expect(transport.post('browse', { browseId: 'VLWL' })).rejects.toMatchObject({ name: 'NotLoggedIn' });
    expect(calls).toHaveLength(0);
  });

  test('fetch rejects → RequestFailed uncertain', async () => {
    const { transport } = setup({ respond: () => Promise.reject(new TypeError('Failed to fetch')) });
    await expect(transport.post('browse', { browseId: 'VLWL' })).rejects.toMatchObject({
      name: 'RequestFailed',
      details: { status: 0, uncertain: true },
    });
  });

  test('non-JSON → RequestFailed', async () => {
    const { transport } = setup({ respond: async () => new Response('<html>oops</html>', { status: 200 }) });
    await expect(transport.post('browse', { browseId: 'VLWL' })).rejects.toMatchObject({
      name: 'RequestFailed',
      details: { status: 200 },
    });
  });

  test('non-2xx JSON is returned, not thrown', async () => {
    const { transport } = setup({
      respond: async () => new Response(JSON.stringify({ error: { message: 'bad' } }), { status: 400 }),
    });
    expect(await transport.post('browse', {})).toEqual({ httpStatus: 400, json: { error: { message: 'bad' } } });
  });
});

test('status()', async () => {
  const { transport } = setup();
  expect(await transport.status()).toEqual({
    loggedIn: true,
    clientVersion: '2.20261101.00.00',
    hl: 'tr',
    gl: 'TR',
    authUser: '2',
    hasDelegatedSession: true,
  });
});

test('readYtConfig maps keys and defaults', () => {
  const values: Record<string, unknown> = {
    LOGGED_IN: true,
    INNERTUBE_CONTEXT: CTX,
    INNERTUBE_API_KEY: 'KEY',
    INNERTUBE_CONTEXT_CLIENT_NAME: 1,
    INNERTUBE_CLIENT_VERSION: '2.20261101.00.00',
  };
  expect(readYtConfig((k) => values[k])).toEqual({
    loggedIn: true,
    context: CTX,
    apiKey: 'KEY',
    clientName: '1',
    clientVersion: '2.20261101.00.00',
    sessionIndex: '0',
    delegatedSessionId: null,
    visitorData: null,
  });
  expect(() => readYtConfig((k) => (k === 'INNERTUBE_CONTEXT' ? undefined : values[k]))).toThrow(
    expect.objectContaining({ name: 'YouTubeFormatChanged', details: { path: 'ytcfg.INNERTUBE_CONTEXT' } }),
  );
});
