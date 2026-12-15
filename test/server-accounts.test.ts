import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { fixture, fakeFetch } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { JobsService } from '../src/service.ts';
import { AccountService } from '../src/account/service.ts';
import { SessionVault, type KeyProvider } from '../src/auth/vault.ts';
import { LoginManager } from '../src/auth/login.ts';
import { createServer } from '../src/server.ts';

async function connect(opts: { jobinjaConnected?: boolean } = {}) {
  const { fetchImpl, calls } = fakeFetch([
    [/JobPost\/List$/, { body: fixture('jobvision-search.json') }],
    [/GetAllSearchFilters/, { body: fixture('jobvision-filters.json') }],
    [/GetListOfMultiLevelLocationWrapper/, { body: fixture('jobvision-locations.json') }],
    [/job_search_meta/, { body: fixture('jobinja-meta.json') }],
    [/jobinja\.ir\/jobs\?/, { body: fixture('jobinja-search.html'), contentType: 'text/html' }],
    [/jobinja\.ir\/api\/v10\/notifications/, { body: fixture('account/jb-notifications.json') }],
  ]);
  let k: string | null = null;
  const kp: KeyProvider = { kind: 'keychain', get: () => k, set: (v) => { k = v; } };
  const vault = new SessionVault({ dir: mkdtempSync(join(tmpdir(), 'srv-')), keyProvider: kp });
  if (opts.jobinjaConnected) vault.save({ site: 'jobinja', cookies: [{ name: 'remember_x', value: 'R', domain: 'jobinja.ir', path: '/', expires: 1930000000 }], connectedAt: '2026-12-12T10:00:00Z' });
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  const store = new Store(':memory:');
  const opened: string[] = [];
  const login = new LoginManager({ vault, launcher: async (u) => { opened.push(u); throw new Error('no browser in tests'); } });
  const accounts = new AccountService({ http, store, vault, login });
  const server = createServer(new JobsService({ http, store }), accounts);
  const [c, s] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(s), client.connect(c)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    const text = res.content[0]?.text ?? '';
    return { isError: res.isError === true, text, json: res.isError ? null : JSON.parse(text) };
  };
  return { client, call, calls, opened };
}

const ACCOUNT_TOOLS = ['connect_account', 'account_status', 'disconnect_account', 'get_site_profile', 'list_applications', 'list_notifications', 'bookmark_job', 'list_job_alerts', 'get_recommended_jobs', 'who_viewed_my_resume'];

test('with accounts enabled the account tools are listed next to the search tools', async () => {
  const { client } = await connect();
  const names = (await client.listTools()).tools.map((t) => t.name);
  for (const n of [...ACCOUNT_TOOLS, 'search_jobs', 'rank_jobs']) assert.ok(names.includes(n), n);
});

test('only bookmark_job, connect_account and disconnect_account are marked as changing anything', async () => {
  const { client } = await connect();
  const tools = (await client.listTools()).tools.filter((t) => ACCOUNT_TOOLS.includes(t.name));
  const writes = tools.filter((t) => t.annotations?.readOnlyHint !== true).map((t) => t.name).sort();
  assert.deepEqual(writes, ['bookmark_job', 'connect_account', 'disconnect_account']);
  assert.equal(tools.find((t) => t.name === 'disconnect_account')!.annotations?.destructiveHint, true);
});

test('search keeps working with no account connected', async () => {
  const { call } = await connect();
  const r = await call('search_jobs', { keyword: 'python' });
  assert.equal(r.isError, false);
  assert.ok(r.json.jobs.length > 0);
});

test('an account tool without a connection explains how to connect', async () => {
  const { call } = await connect();
  const r = await call('list_notifications', { site: 'jobinja' });
  assert.equal(r.isError, true);
  assert.match(r.text, /connect_account/);
});

test('notifications come back with the employer text marked as data', async () => {
  const { call } = await connect({ jobinjaConnected: true });
  const r = await call('list_notifications', { site: 'jobinja' });
  assert.equal(r.isError, false);
  assert.equal(r.json.items.length, 2);
  assert.match(r.json.note, /data/i);
});

test('connect_account reports a browser that cannot open instead of hanging', async () => {
  const { call, opened } = await connect();
  const r = await call('connect_account', { site: 'jobvision' });
  assert.equal(opened.length, 1);
  assert.equal(r.json.state, 'failed');
});

test('account_status never contains cookies or tokens', async () => {
  const { call } = await connect({ jobinjaConnected: true });
  const r = await call('account_status');
  assert.equal(r.json.accounts.find((a: any) => a.site === 'jobinja').connected, true);
  assert.ok(!r.text.includes('remember_x') && !r.text.includes('"R"'));
});

test('list_notifications accepts "since" and refuses a time it cannot read', async () => {
  const { call } = await connect({ jobinjaConnected: true });
  assert.equal((await call('list_notifications', { site: 'jobinja', since: '2026-01-01T00:00:00Z' })).json.newSinceLastCheck, 2);
  const bad = await call('list_notifications', { site: 'jobinja', since: 'دیروز' });
  assert.equal(bad.isError, true);
  assert.match(bad.text, /ISO/);
});
