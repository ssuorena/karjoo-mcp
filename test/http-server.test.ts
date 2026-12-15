import { test } from 'node:test';
import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { fakeFetch } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { JobsService } from '../src/service.ts';
import { SessionVault, type KeyProvider } from '../src/auth/vault.ts';
import { AccountService } from '../src/account/service.ts';
import { ApplicationService } from '../src/apply/service.ts';
import { createServer } from '../src/server.ts';
import { startHttpServer, loadOrCreateSecret, parseHttpArgs } from '../src/http-server.ts';

const SECRET = 'S'.repeat(43);

function factory(publicOnly: boolean) {
  const { fetchImpl } = fakeFetch([]);
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  const store = new Store(':memory:');
  let k: string | null = null;
  const kp: KeyProvider = { kind: 'keychain', get: () => k, set: (v) => { k = v; } };
  const dir = mkdtempSync(join(tmpdir(), 'http-'));
  const vault = new SessionVault({ dir, keyProvider: kp });
  const jobs = new JobsService({ http, store });
  const accounts = new AccountService({ http, store, vault });
  const apps = new ApplicationService({ jobs, accounts, store, resumesDir: join(dir, 'resumes'), localOnly: publicOnly });
  return () => createServer(jobs, accounts, apps, undefined, { publicOnly });
}

async function withServer<T>(opts: { publicOnly?: boolean; allowedHosts?: string[] }, fn: (h: Awaited<ReturnType<typeof startHttpServer>>) => Promise<T>): Promise<T> {
  const h = await startHttpServer({ port: 0, secret: SECRET, allowedHosts: opts.allowedHosts, makeServer: factory(opts.publicOnly ?? true) });
  try {
    return await fn(h);
  } finally {
    await h.close();
  }
}

async function mcpClient(url: string) {
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(new StreamableHTTPClientTransport(new URL(url)));
  return client;
}

function raw(port: number, opts: { path: string; method?: string; host?: string; body?: string }): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = request({ host: '127.0.0.1', port, path: opts.path, method: opts.method ?? 'POST', headers: { host: opts.host ?? `127.0.0.1:${port}`, 'content-type': 'application/json', accept: 'application/json, text/event-stream' } }, (res) => {
      let b = '';
      res.on('data', (c) => (b += c));
      res.on('end', () => resolve({ status: res.statusCode ?? 0, body: b }));
    });
    req.on('error', reject);
    req.end(opts.body ?? JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }));
  });
}

const INIT = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } } });

test('it listens on 127.0.0.1 only, at a path that carries the secret', async () => {
  await withServer({}, async (h) => {
    assert.equal(h.address, '127.0.0.1');
    assert.equal(h.url, `http://127.0.0.1:${h.port}/mcp/${SECRET}`);
  });
});

test('by default only tools that need no account are offered, and assess_fit cannot open a browser', async () => {
  await withServer({}, async (h) => {
    const client = await mcpClient(h.url);
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const n of ['search_jobs', 'get_job', 'rank_jobs', 'save_local_profile', 'assess_fit']) assert.ok(names.includes(n), n);
    for (const n of ['connect_account', 'account_status', 'get_site_profile', 'list_applications', 'list_notifications', 'bookmark_job', 'generate_resume_pdf', 'prepare_application', 'request_send', 'list_send_queue', 'who_viewed_my_resume']) assert.ok(!names.includes(n), n);
    const fit = (await client.listTools()).tools.find((t) => t.name === 'assess_fit')!;
    assert.ok(!('open' in ((fit.inputSchema as { properties?: object }).properties ?? {})));
    await client.close();
  });
});

test('a tool call goes through over HTTP', async () => {
  await withServer({}, async (h) => {
    const client = await mcpClient(h.url);
    const r = (await client.callTool({ name: 'get_local_profile', arguments: {} })) as { isError?: boolean; content: Array<{ text: string }> };
    assert.ok(!r.isError, r.content[0]?.text);
    await client.close();
  });
});

test('with account tools turned on, they are offered', async () => {
  await withServer({ publicOnly: false }, async (h) => {
    const client = await mcpClient(h.url);
    const names = (await client.listTools()).tools.map((t) => t.name);
    assert.ok(names.includes('connect_account') && names.includes('request_send'));
    await client.close();
  });
});

test('a wrong secret, a missing secret or another path gets 404', async () => {
  await withServer({}, async (h) => {
    for (const path of [`/mcp/${'T'.repeat(43)}`, '/mcp', '/mcp/', `/mcp/${SECRET}x`, `/x/${SECRET}`, '/']) {
      assert.equal((await raw(h.port, { path, body: INIT })).status, 404, path);
    }
  });
});

test('an unknown Host is refused, so a web page cannot reach it by DNS rebinding; an allowed tunnel host passes', async () => {
  await withServer({ allowedHosts: ['https://abc.trycloudflare.com/'] }, async (h) => {
    const bad = await raw(h.port, { path: `/mcp/${SECRET}`, host: 'evil.example', body: INIT });
    assert.equal(bad.status, 403);
    assert.match(bad.body, /evil\.example/);
    assert.equal((await raw(h.port, { path: `/mcp/${SECRET}`, host: 'abc.trycloudflare.com', body: INIT })).status, 200);
    assert.equal((await raw(h.port, { path: `/mcp/${SECRET}`, host: `localhost:${h.port}`, body: INIT })).status, 200);
  });
});

test('only POST is accepted, bad JSON is a 400 and a huge body a 413', async () => {
  await withServer({}, async (h) => {
    assert.equal((await raw(h.port, { path: `/mcp/${SECRET}`, method: 'GET', body: '' })).status, 405);
    assert.equal((await raw(h.port, { path: `/mcp/${SECRET}`, body: '{not json' })).status, 400);
    assert.equal((await raw(h.port, { path: `/mcp/${SECRET}`, body: 'x'.repeat(5 * 1024 * 1024) })).status, 413);
  });
});

test('the secret is made once, readable only by the owner, reused, and replaced on request', () => {
  const dir = mkdtempSync(join(tmpdir(), 'secret-'));
  const a = loadOrCreateSecret(dir);
  assert.match(a, /^[A-Za-z0-9_-]{40,}$/);
  assert.equal(statSync(join(dir, 'http-secret')).mode & 0o777, 0o600);
  assert.equal(loadOrCreateSecret(dir), a);
  const b = loadOrCreateSecret(dir, true);
  assert.notEqual(b, a);
  assert.equal(loadOrCreateSecret(dir), b);
});

test('command-line options for http mode', () => {
  assert.deepEqual(parseHttpArgs([]), { port: 8787, allowHosts: [], withAccountTools: false, newSecret: false });
  assert.deepEqual(parseHttpArgs(['--port', '9000', '--allow-host', 'a.example', '--allow-host', 'b.example', '--with-account-tools', '--new-secret']), { port: 9000, allowHosts: ['a.example', 'b.example'], withAccountTools: true, newSecret: true });
  assert.throws(() => parseHttpArgs(['--port', 'abc']), /port/);
  assert.throws(() => parseHttpArgs(['--port', '70000']), /port/);
  assert.throws(() => parseHttpArgs(['--bind', '0.0.0.0']), /--bind/);
});

test('in public mode the instructions and prompts point only to tools that exist there', async () => {
  await withServer({}, async (h) => {
    const client = await mcpClient(h.url);
    const text = client.getInstructions() ?? '';
    assert.ok(text.length > 100);
    for (const n of ['connect_account', 'get_site_profile', 'account_status', 'generate_resume_pdf', 'request_send', 'prepare_application']) assert.doesNotMatch(text, new RegExp(n), n);
    assert.match(text, /local profile/i);
    const prompts = (await client.listPrompts().catch(() => ({ prompts: [] }))).prompts;
    assert.deepEqual(prompts, []);
    await client.close();
  });
});
