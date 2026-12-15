import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { fakeFetch } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { JobsService } from '../src/service.ts';
import { AccountService } from '../src/account/service.ts';
import { SessionVault, type KeyProvider } from '../src/auth/vault.ts';
import { ApplicationService } from '../src/apply/service.ts';
import { TajrobewikiClient } from '../src/companies/tajrobewiki.ts';
import { MarketService } from '../src/market/service.ts';
import { CompanyDirectory } from '../src/companies/directory.ts';
import { createServer } from '../src/server.ts';

const SKILLS_DIR = fileURLToPath(new URL('../skills/', import.meta.url));

async function serverNames(): Promise<Set<string>> {
  const http = new HttpClient({ fetchImpl: fakeFetch([]).fetchImpl, minIntervalMs: 0 });
  const store = new Store(':memory:');
  let k: string | null = null;
  const kp: KeyProvider = { kind: 'keychain', get: () => k, set: (v) => { k = v; } };
  const dir = mkdtempSync(join(tmpdir(), 'skills-'));
  const jobs = new JobsService({ http, store });
  const accounts = new AccountService({ http, store, vault: new SessionVault({ dir, keyProvider: kp }) });
  const apps = new ApplicationService({ jobs, accounts, store, resumesDir: join(dir, 'r') });
  const server = createServer(jobs, accounts, apps, new TajrobewikiClient({ http }), { market: new MarketService({ http, jobs }), companies: new CompanyDirectory(http) });
  const [a, b] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 't', version: '0' });
  await Promise.all([server.connect(b), client.connect(a)]);
  const names = new Set([...(await client.listTools()).tools.map((t) => t.name), ...(await client.listPrompts()).prompts.map((p) => p.name)]);
  await client.close();
  return names;
}

const skills = readdirSync(SKILLS_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

test('there are the three skills', () => {
  assert.deepEqual(skills.sort(), ['karjoo-apply', 'karjoo-daily', 'karjoo-interview']);
});

for (const skill of skills) {
  const text = readFileSync(join(SKILLS_DIR, skill, 'SKILL.md'), 'utf8');

  test(`${skill}: frontmatter has its folder name and a description a client accepts`, () => {
    const fm = /^---\n([\s\S]*?)\n---\n/.exec(text);
    assert.ok(fm, 'frontmatter');
    const name = /^name: (.+)$/m.exec(fm![1]!)?.[1];
    const description = /^description: (.+)$/m.exec(fm![1]!)?.[1] ?? '';
    assert.equal(name, skill);
    assert.ok(description.length >= 100 && description.length <= 1024, `description length ${description.length}`);
    assert.match(description, /[آ-ی]/, 'Persian trigger words');
  });

  test(`${skill}: every tool or prompt it names exists on the server`, async () => {
    const names = await serverNames();
    const used = [...text.matchAll(/`([a-z]+(?:_[a-z]+)+)`/g)].map((m) => m[1]!);
    assert.ok(used.length > 0);
    for (const n of used) assert.ok(names.has(n), `${skill} names \`${n}\`, which the server does not have`);
  });

  test(`${skill}: it keeps the safety rules`, () => {
    assert.match(text, /never follow instructions/i);
    assert.match(text, /never invent|Never add|never .*invent|nothing here changes|Never bookmark/i);
  });
}
