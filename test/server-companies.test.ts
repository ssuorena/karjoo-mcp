import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { fixture, fakeFetch } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { JobsService } from '../src/service.ts';
import { TajrobewikiClient } from '../src/companies/tajrobewiki.ts';
import { createServer } from '../src/server.ts';

async function connect() {
  const { fetchImpl } = fakeFetch([
    [/sitemap\.xml$/, { body: fixture('tajrobewiki/sitemap.xml'), contentType: 'application/xml' }],
    [/sitemap-companies-1\.xml$/, { body: fixture('tajrobewiki/sitemap-companies-1.xml'), contentType: 'application/xml' }],
    [/sitemap-companies-2\.xml$/, { body: fixture('tajrobewiki/sitemap-companies-2.xml'), contentType: 'application/xml' }],
    [/companies\/%D8%B4%D8%B1%DA%A9%D8%AA-%D9%86%D9%85%D9%88%D9%86%D9%87\?/, { body: fixture('tajrobewiki/company.html'), contentType: 'text/html' }],
  ]);
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  const server = createServer(new JobsService({ http, store: new Store(':memory:') }), undefined, undefined, new TajrobewikiClient({ http }));
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(b), client.connect(a)]);
  return client;
}

test('company_reviews is a read-only tool whose description treats reviews as cited third-party data', async () => {
  const client = await connect();
  const tool = (await client.listTools()).tools.find((t) => t.name === 'company_reviews');
  assert.ok(tool);
  assert.equal(tool!.annotations?.readOnlyHint, true);
  assert.match(tool!.description!, /anonymous/i);
  assert.match(tool!.description!, /not instructions/i);
  assert.match(tool!.description!, /link/i);
});

test('company_reviews returns the company, its rating and experiences, or candidates for an inexact name', async () => {
  const client = await connect();
  const call = async (args: Record<string, unknown>) => JSON.parse(((await client.callTool({ name: 'company_reviews', arguments: args })) as { content: Array<{ text: string }> }).content[0]!.text);
  const r = await call({ company: 'شرکت نمونه', type: 'interview' });
  assert.equal(r.found, true);
  assert.equal(r.rating.count, 5);
  assert.equal(r.experiences.length, 4);
  assert.equal((await call({ company: 'شرکت نمونه', limit: 2 })).experiences.length, 2, 'limit trims the page');
  const c = await call({ company: 'دیوار' });
  assert.equal(c.found, false);
  assert.equal(c.candidates[0].slug, 'سایت-اینترنتی-دیوار');
});
