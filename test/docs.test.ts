import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { fakeFetch } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { JobsService } from '../src/service.ts';
import { MarketService } from '../src/market/service.ts';
import { CompanyDirectory } from '../src/companies/directory.ts';
import { createServer, SERVER_VERSION } from '../src/server.ts';

const root = new URL('../', import.meta.url);
const read = (p: string) => readFileSync(new URL(p, root), 'utf8');
const [english, persian] = read('README.md').split('<a id="persian"></a>') as [string, string];

test('the README is English first, then Persian, and short enough for the npm page', () => {
  assert.ok(persian, 'a Persian half');
  assert.ok((english.match(/[؀-ۿ]/g) ?? []).length < english.length * 0.05, 'the first half is English');
  assert.ok((persian.match(/[؀-ۿ]/g) ?? []).length > persian.length * 0.3, 'the second half is Persian');
  assert.ok(Buffer.byteLength(read('README.md')) < 60_000);
});

test('both halves show the same commands and both guides name every public tool', async () => {
  const shell = (s: string) => [...s.matchAll(/```(?:bash|json)\n([\s\S]*?)```/g)].map((m) => m[1]!.trim());
  assert.deepEqual(shell(persian), shell(english));

  const http = new HttpClient({ fetchImpl: fakeFetch([]).fetchImpl, minIntervalMs: 0 });
  const jobs = new JobsService({ http, store: new Store(':memory:') });
  const server = createServer(jobs, undefined, undefined, undefined, { market: new MarketService({ http, jobs }), companies: new CompanyDirectory(http) });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '0' });
  await Promise.all([server.connect(b), client.connect(a)]);
  const account = ['connect_account', 'account_status', 'disconnect_account', 'get_site_profile', 'list_applications', 'list_notifications', 'bookmark_job', 'list_job_alerts', 'get_recommended_jobs', 'who_viewed_my_resume', 'generate_resume_pdf', 'prepare_application', 'list_send_queue', 'request_send', 'discard_application', 'assess_fit', 'company_reviews'];
  for (const t of [...(await client.listTools()).tools.map((x) => x.name), ...account])
    for (const doc of ['docs/guide.en.md', 'docs/guide.fa.md']) assert.ok(read(doc).includes(`\`${t}\``), `${t} in ${doc}`);
});

test('links between the documents lead somewhere, and versions agree', () => {
  for (const doc of ['README.md', 'docs/guide.en.md', 'docs/guide.fa.md'])
    for (const m of read(doc).matchAll(/\]\((?!https?:|#)([^)#]+)(?:#[^)]*)?\)/g)) assert.ok(existsSync(new URL(m[1]!, new URL(doc, root))), `${doc} -> ${m[1]}`);
  for (const m of read('README.md').matchAll(/<img src="(?!https?:)([^"]+)"/g)) assert.ok(existsSync(new URL(m[1]!, root)), m[1]);
  assert.equal(JSON.parse(read('package.json')).version, SERVER_VERSION);
});
