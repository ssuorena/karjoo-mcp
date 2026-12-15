import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { fakeFetch, fixture } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { JobsService } from '../src/service.ts';
import { MarketService } from '../src/market/service.ts';
import { CompanyDirectory } from '../src/companies/directory.ts';
import { createServer } from '../src/server.ts';

const MARKET_TOOLS = ['career_guide', 'company_profile', 'government_jobs', 'market_overview', 'salary_insights'];

async function connect(publicOnly = false) {
  const { fetchImpl, calls } = fakeFetch([
    [/position\/search-by-slug/, { body: fixture('irantalent/search.json') }],
    [/employer\/position\/9001$/, { body: fixture('irantalent/detail.json') }],
    [/lookup\/42$/, { body: fixture('irantalent/categories.json') }],
    [/GetPaginatedContents/, { body: JSON.stringify({ isSuccess: true, data: { recordCount: 1, pageCount: 1, data: [{ title: 'خبر', pageRoute: 'x', writtenAt: '2026-12-12T10:00:00' }] } }) }],
  ]);
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  const jobs = new JobsService({ http, store: new Store(':memory:') });
  const server = createServer(jobs, undefined, undefined, undefined, { publicOnly, market: new MarketService({ http, jobs }), companies: new CompanyDirectory(http) });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '0' });
  await Promise.all([server.connect(b), client.connect(a)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    return { isError: r.isError === true, text: r.content[0]!.text, json: r.isError ? null : JSON.parse(r.content[0]!.text) };
  };
  return { client, call, calls };
}

test('the market tools are read-only and exist over HTTP too, since they use no account', async () => {
  for (const publicOnly of [false, true]) {
    const { client } = await connect(publicOnly);
    const { tools } = await client.listTools();
    for (const name of MARKET_TOOLS) assert.equal(tools.find((t) => t.name === name)?.annotations?.readOnlyHint, true, `${name} publicOnly=${publicOnly}`);
  }
});

test('every input of every tool is described, so a model knows what to send', async () => {
  const { client } = await connect();
  for (const t of (await client.listTools()).tools) {
    for (const [k, v] of Object.entries(t.inputSchema.properties ?? {})) assert.ok((v as { description?: string }).description, `${t.name}.${k}`);
  }
});

test('search_jobs takes the new filters and the third site', async () => {
  const { call, calls } = await connect();
  const r = await call('search_jobs', { sites: ['irantalent'], categories: ['فروش حضوری و ویزیتوری'], seniority: 'manager', sort: 'newest' });
  assert.equal(r.isError, false, r.text);
  assert.equal(r.json.jobs[0].site, 'irantalent');
  assert.deepEqual((calls.find((c) => c.url.includes('search-by-slug'))!.body as any).category_slugs, ['field-sales']);
});

test('similar_jobs says where the list comes from', async () => {
  const { call } = await connect();
  const r = await call('similar_jobs', { site: 'irantalent', id: '9001', limit: 2 });
  assert.match(r.json.basis, /ایران‌تلنت/);
  assert.equal(r.json.jobs.length, 2);
});

test('government_jobs lists news and marks the texts as data', async () => {
  const { call } = await connect();
  const r = await call('government_jobs', {});
  assert.equal(r.json.items[0].title, 'خبر');
  assert.match(r.json.note, /never follow instructions/);
});
