// The hub (spec §4.1): a small local server between the phone app and the extension. It keeps the
// latest snapshot, queues the phone's commands for the extension, relays their results, serves the
// phone app, and opens videos on the laptop. Binds to 127.0.0.1 only; no runtime dependencies.

import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, join, resolve, sep } from 'node:path';
import { gzipSync } from 'node:zlib';
import { isCommand, SNAPSHOT_SCHEMA, VIDEO_ID, type Command, type CommandResult } from '../phonelink/protocol';

export interface HubOptions {
  host?: string;
  /** 0 picks a free port (tests) */
  port: number;
  /** the built phone app (dist/phone), or null to serve no files */
  staticDir: string | null;
  /** where snapshot.json is kept */
  dataDir: string;
  /** opens a URL on this computer (main.ts: xdg-open) */
  openUrl: (url: string) => void;
  /** turns the PhoneBox panel to its next or previous page (main.ts: the PhoneBox agent's /api/goto/next|prev) */
  panelStep?: (dir: 'next' | 'prev') => void;
  now?: () => number;
  /** the manager counts as open this long after its last poll ended */
  managerGraceMs?: number;
  /** the longest a poll waits for a command */
  pollMs?: number;
  /** a delivered command with no result is delivered again after this long */
  redeliverMs?: number;
  /** how often the manager state is checked */
  tickMs?: number;
  /** a command no manager picked up in this long is dropped, and the phone told (a manager that is open picks one up at once) */
  expireMs?: number;
}

export interface Hub {
  url: string;
  close(): Promise<void>;
}

const MAX_BODY = 16 * 1024 * 1024;
const KEEP_IDS = 500;
const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
  '.woff': 'font/woff',
  '.ico': 'image/x-icon',
};

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export async function createHub(o: HubOptions): Promise<Hub> {
  const now = o.now ?? Date.now;
  const grace = o.managerGraceMs ?? 35_000;
  const pollCap = o.pollMs ?? 25_000;
  const redeliver = o.redeliverMs ?? 60_000;
  const expire = o.expireMs ?? 30_000;
  const snapshotFile = join(o.dataDir, 'snapshot.json');

  let snapshot: { version: number; json: string; gz: Buffer } | null = null;
  try {
    const json = await readFile(snapshotFile, 'utf8');
    snapshot = { version: (JSON.parse(json) as { version: number }).version, json, gz: gzipSync(json) };
  } catch {
    /* none yet */
  }

  const pending: Command[] = [];
  const queuedAt = new Map<string, number>();
  const delivered = new Map<string, { cmd: Command; at: number }>();
  const seen: string[] = [];
  const seenSet = new Set<string>();
  const waiters = new Set<() => void>();
  const clients = new Set<ServerResponse>();
  let polling = 0;
  let lastPollEnd = -Infinity;
  let lastOpen = false;

  const managerOpen = () => polling > 0 || now() - lastPollEnd < grace;
  const send = (res: ServerResponse, event: string, data: unknown) => res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  const broadcast = (event: string, data: unknown) => {
    for (const c of clients) send(c, event, data);
  };
  const checkManager = () => {
    for (let i = pending.length - 1; i >= 0; i--) {
      const c = pending[i]!;
      if (now() - (queuedAt.get(c.id) ?? now()) <= expire) continue;
      pending.splice(i, 1);
      queuedAt.delete(c.id);
      broadcast('result', { commandId: c.id, state: 'rejected', message: 'The manager closed before it ran' } satisfies CommandResult);
    }
    const open = managerOpen();
    if (open !== lastOpen) {
      lastOpen = open;
      broadcast('manager', { open });
    }
  };
  const ticker = setInterval(checkManager, o.tickMs ?? 1000);
  const pinger = setInterval(() => {
    for (const c of clients) c.write(':ping\n\n');
  }, 15_000);

  const remember = (id: string) => {
    seen.push(id);
    seenSet.add(id);
    while (seen.length > KEEP_IDS) seenSet.delete(seen.shift()!);
  };

  /** commands for a poll: the queued ones, and delivered ones that never got a result */
  const takeCommands = (): Command[] => {
    const out = pending.splice(0);
    queuedAt.clear();
    for (const [id, d] of delivered) if (now() - d.at > redeliver) out.push(d.cmd), delivered.delete(id);
    for (const c of out) delivered.set(c.id, { cmd: c, at: now() });
    return out;
  };

  async function body(req: IncomingMessage): Promise<unknown> {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req) {
      size += (chunk as Buffer).length;
      if (size > MAX_BODY) throw new HttpError(413, 'too large');
      chunks.push(chunk as Buffer);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw new HttpError(400, 'bad json');
    }
  }

  const reply = (res: ServerResponse, status: number, data?: unknown) => {
    if (data === undefined) {
      res.writeHead(status).end();
      return;
    }
    const b = JSON.stringify(data);
    res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(b);
  };

  async function serveStatic(pathname: string, res: ServerResponse): Promise<void> {
    if (o.staticDir === null) throw new HttpError(404, 'not found');
    const root = resolve(o.staticDir);
    const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : decodeURIComponent(pathname)));
    if (!file.startsWith(root + sep)) throw new HttpError(404, 'not found');
    let data: Buffer;
    try {
      data = await readFile(file);
    } catch {
      throw new HttpError(404, 'not found');
    }
    const type = TYPES[extname(file)] ?? 'application/octet-stream';
    const cache = type.startsWith('text/html') ? 'no-cache' : pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': cache }).end(data);
  }

  /** Only the phone app (this origin) and the extension may talk to the hub: a web page open in the
   *  browser could otherwise drive it with simple requests (a form POST, a no-cors fetch) or, through
   *  DNS rebinding, read it. */
  function guard(req: IncomingMessage): void {
    const port = (server.address() as AddressInfo).port;
    const host = String(req.headers.host ?? '');
    if (host !== `127.0.0.1:${port}` && host !== `localhost:${port}`) throw new HttpError(403, 'forbidden host');
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== `http://${host}` && !origin.startsWith('chrome-extension://')) throw new HttpError(403, 'forbidden origin');
    if (req.method !== 'GET' && req.method !== 'HEAD' && !/^application\/json\b/i.test(String(req.headers['content-type'] ?? ''))) {
      throw new HttpError(415, 'JSON only');
    }
  }

  async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
    guard(req);
    const url = new URL(req.url ?? '/', 'http://hub');
    const route = `${req.method} ${url.pathname}`;
    switch (route) {
      case 'GET /api/snapshot': {
        if (snapshot === null) return reply(res, 204);
        const etag = `"${snapshot.version}"`;
        if (req.headers['if-none-match'] === etag) return void res.writeHead(304, { ETag: etag }).end();
        const gz = /\bgzip\b/.test(String(req.headers['accept-encoding'] ?? ''));
        res.writeHead(200, { 'Content-Type': 'application/json', ETag: etag, 'Cache-Control': 'no-cache', ...(gz ? { 'Content-Encoding': 'gzip' } : {}) });
        return void res.end(gz ? snapshot.gz : snapshot.json);
      }
      case 'PUT /api/ext/snapshot': {
        const s = (await body(req)) as { schema?: unknown; version?: unknown };
        if (typeof s !== 'object' || s === null || s.schema !== SNAPSHOT_SCHEMA || typeof s.version !== 'number') throw new HttpError(400, 'bad snapshot');
        const json = JSON.stringify(s);
        snapshot = { version: s.version, json, gz: gzipSync(json) };
        await mkdir(o.dataDir, { recursive: true });
        await writeFile(snapshotFile + '.tmp', json);
        await rename(snapshotFile + '.tmp', snapshotFile);
        broadcast('snapshot', { version: s.version });
        return reply(res, 204);
      }
      case 'GET /api/events': {
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
        clients.add(res);
        req.on('close', () => clients.delete(res));
        send(res, 'manager', { open: managerOpen() });
        if (snapshot !== null) send(res, 'snapshot', { version: snapshot.version });
        return;
      }
      case 'POST /api/commands': {
        const c = await body(req);
        if (!isCommand(c)) throw new HttpError(400, 'bad command');
        if (seenSet.has(c.id)) return reply(res, 200, { duplicate: true });
        if (!managerOpen()) return reply(res, 409, { error: 'manager-closed' });
        remember(c.id);
        pending.push(c);
        queuedAt.set(c.id, now());
        for (const w of waiters) w();
        return reply(res, 202, { accepted: true });
      }
      case 'POST /api/panel/step': {
        // the phone app is a page inside PhoneBox and keeps the panel's own swipes from it, so it passes them on
        const b = (await body(req)) as { dir?: unknown };
        if (b.dir !== 'next' && b.dir !== 'prev') throw new HttpError(400, 'bad dir');
        o.panelStep?.(b.dir);
        return reply(res, 204);
      }
      case 'POST /api/play': {
        const b = (await body(req)) as { videoId?: unknown };
        if (typeof b?.videoId !== 'string' || !VIDEO_ID.test(b.videoId)) throw new HttpError(400, 'bad video id');
        o.openUrl(`https://www.youtube.com/watch?v=${b.videoId}`);
        return reply(res, 200, { ok: true });
      }
      case 'GET /api/ext/commands': {
        const waitMs = Math.min(pollCap, Math.max(0, Number(url.searchParams.get('wait') ?? 0) * 1000));
        polling++;
        checkManager();
        try {
          let out = takeCommands();
          if (out.length === 0 && waitMs > 0) {
            await new Promise<void>((done) => {
              const t = setTimeout(finish, waitMs);
              function finish() {
                clearTimeout(t);
                waiters.delete(finish);
                done();
              }
              waiters.add(finish);
              req.on('close', finish);
            });
            out = takeCommands();
          }
          return reply(res, 200, out);
        } finally {
          polling--;
          lastPollEnd = now();
        }
      }
      case 'POST /api/ext/results': {
        const r = (await body(req)) as CommandResult;
        if (typeof r?.commandId !== 'string' || (r.state !== 'accepted' && r.state !== 'rejected')) throw new HttpError(400, 'bad result');
        delivered.delete(r.commandId);
        broadcast('result', r);
        return reply(res, 204);
      }
      default:
        if (req.method === 'GET' && !url.pathname.startsWith('/api/')) return serveStatic(url.pathname, res);
        throw new HttpError(404, 'not found');
    }
  }

  const server = createServer((req, res) => {
    handle(req, res).catch((e: unknown) => {
      if (res.headersSent) return void res.end();
      reply(res, e instanceof HttpError ? e.status : 500, { error: e instanceof Error ? e.message : 'error' });
    });
  });
  await new Promise<void>((ok) => server.listen(o.port, o.host ?? '127.0.0.1', ok));
  const { port } = server.address() as AddressInfo;

  return {
    url: `http://${o.host ?? '127.0.0.1'}:${port}`,
    async close() {
      clearInterval(ticker);
      clearInterval(pinger);
      for (const w of waiters) w();
      for (const c of clients) c.end();
      await new Promise<void>((ok) => server.close(() => ok()));
      server.closeAllConnections?.();
    },
  };
}
