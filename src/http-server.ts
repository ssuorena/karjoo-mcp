import { createServer as createHttpServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

/**
 * Streamable HTTP for clients that cannot start a local process (ChatGPT, through a tunnel).
 * The URL path carries a random secret, so the URL is the password: whoever has it can call the tools.
 * It listens on 127.0.0.1 only and refuses any Host it was not told about, so a web page cannot reach it
 * by DNS rebinding. Each request gets its own MCP server (stateless mode).
 */

const SECRET_FILE = 'http-secret';
const LOCAL_HOSTS = ['localhost', '127.0.0.1', '[::1]'];

export function loadOrCreateSecret(dir: string, rotate = false): string {
  const path = join(dir, SECRET_FILE);
  if (!rotate && existsSync(path)) {
    const s = readFileSync(path, 'utf8').trim();
    if (/^[A-Za-z0-9_-]{40,}$/.test(s)) return s;
  }
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const secret = randomBytes(32).toString('base64url');
  writeFileSync(path, `${secret}\n`, { mode: 0o600 });
  chmodSync(path, 0o600);
  return secret;
}

export interface HttpArgs {
  port: number;
  allowHosts: string[];
  withAccountTools: boolean;
  newSecret: boolean;
}

export function parseHttpArgs(argv: string[]): HttpArgs {
  const out: HttpArgs = { port: 8787, allowHosts: [], withAccountTools: false, newSecret: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--port') {
      const n = Number(argv[++i]);
      if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error('--port needs a number from 1 to 65535.');
      out.port = n;
    } else if (a === '--allow-host') {
      const h = argv[++i];
      if (!h) throw new Error('--allow-host needs a host name, e.g. abc.trycloudflare.com');
      out.allowHosts.push(h);
    } else if (a === '--with-account-tools') out.withAccountTools = true;
    else if (a === '--new-secret') out.newSecret = true;
    else throw new Error(`Unknown option ${a}. See karjoo-mcp --help.`);
  }
  return out;
}

/** "https://abc.example:443/x" -> "abc.example"; "[::1]:8787" -> "[::1]". */
function hostOnly(h: string): string {
  let s = h.trim().toLowerCase().replace(/^[a-z]+:\/\//, '').replace(/\/.*$/, '');
  if (s.startsWith('[')) return s.slice(0, s.indexOf(']') + 1);
  s = s.replace(/:\d+$/, '');
  return s;
}

function sameSecret(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function send(res: ServerResponse, status: number, message: string, headers: Record<string, string> = {}): void {
  if (res.headersSent) return;
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify({ jsonrpc: '2.0', error: { code: status === 400 ? -32700 : -32000, message }, id: null }));
}

class TooLarge extends Error {}

function readBody(req: IncomingMessage, max: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > max) {
        reject(new TooLarge());
        req.resume();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

export interface HttpServerOptions {
  port: number;
  secret: string;
  /** Extra Host names to accept, e.g. the tunnel's host. Local names are always accepted. */
  allowedHosts?: string[];
  makeServer: () => McpServer;
  maxBodyBytes?: number;
}

export async function startHttpServer(o: HttpServerOptions): Promise<{ url: string; port: number; address: string; close: () => Promise<void> }> {
  const allowed = new Set([...LOCAL_HOSTS, ...(o.allowedHosts ?? []).map(hostOnly)]);
  const path = `/mcp/${o.secret}`;
  const max = o.maxBodyBytes ?? 4 * 1024 * 1024;

  const handle = async (req: IncomingMessage, res: ServerResponse) => {
    const host = hostOnly(req.headers.host ?? '');
    if (!allowed.has(host)) return send(res, 403, `Host "${host}" is not allowed. If this is your tunnel, start with --allow-host ${host || '<tunnel host>'}.`);
    if (!sameSecret((req.url ?? '').split('?')[0]!, path)) return send(res, 404, 'Not found.');
    if (req.method !== 'POST') return send(res, 405, 'Only POST is supported (stateless server).', { allow: 'POST' });
    let body: unknown;
    try {
      body = JSON.parse(await readBody(req, max));
    } catch (e) {
      return e instanceof TooLarge ? send(res, 413, 'Request too large.') : send(res, 400, 'Body is not valid JSON.');
    }
    const server = o.makeServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  };

  const http = createHttpServer((req, res) => {
    handle(req, res).catch((e: unknown) => {
      process.stderr.write(`karjoo-mcp http: ${e instanceof Error ? e.message : String(e)}\n`);
      send(res, 500, 'Internal error.');
    });
  });
  await new Promise<void>((resolve, reject) => {
    http.once('error', reject);
    http.listen(o.port, '127.0.0.1', () => resolve());
  });
  const addr = http.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${addr.port}${path}`,
    port: addr.port,
    address: addr.address,
    close: () => new Promise((resolve) => {
      http.closeAllConnections();
      http.close(() => resolve());
    }),
  };
}
