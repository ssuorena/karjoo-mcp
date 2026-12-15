import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { fixture, fixtureJson } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { JobsService } from '../src/service.ts';
import { AccountService } from '../src/account/service.ts';
import { SessionVault, type KeyProvider } from '../src/auth/vault.ts';
import { ApplicationService } from '../src/apply/service.ts';
import { MarketService } from '../src/market/service.ts';
import { CompanyDirectory } from '../src/companies/directory.ts';
import { createServer } from '../src/server.ts';
import { TajrobewikiClient } from '../src/companies/tajrobewiki.ts';
import type { FetchLike } from '../src/types.ts';

async function connect() {
  const dir = mkdtempSync(join(tmpdir(), 'srvapp-'));
  let k: string | null = null;
  const kp: KeyProvider = { kind: 'keychain', get: () => k, set: (v) => { k = v; } };
  const vault = new SessionVault({ dir, keyProvider: kp });
  vault.save({ site: 'jobvision', cookies: [{ name: 'idsrv_v2', value: 'I', domain: 'account.jobvision.ir', path: '/', expires: 0 }], accessToken: 'T', accessTokenExpiresAt: '2099-01-01T00:00:00Z', connectedAt: 'x' });
  const detail = fixtureJson('jobvision-detail.json');
  detail.data.userJobPostInfo = { isApplied: false };
  const fetchImpl: FetchLike = async (url) => {
    const json = (t: string) => new Response(t, { status: 200, headers: { 'content-type': 'application/json' } });
    if (url.includes('JobPost/Detail')) return json(JSON.stringify(detail));
    if (url.includes('MyCv/GetMyCv')) return json(fixture('account/jv-mycv.json'));
    if (url.includes('GetCvProgressStage')) return json(fixture('account/jv-progress.json'));
    return new Response('nf', { status: 404 });
  };
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  const store = new Store(':memory:');
  const jobs = new JobsService({ http, store });
  const accounts = new AccountService({ http, store, vault });
  const opened: string[] = [];
  const apps = new ApplicationService({
    jobs, accounts, store, resumesDir: join(dir, 'resumes'),
    opener: async (u) => { opened.push(u); },
    pdf: async (_h, out) => { writeFileSync(out, '%PDF fake'); return { path: out, pages: 1 }; },
  });
  const server = createServer(jobs, accounts, apps, new TajrobewikiClient({ http }), { market: new MarketService({ http, jobs }), companies: new CompanyDirectory(http) });
  const [c, s] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(s), client.connect(c)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ text: string }> };
    const text = res.content[0]?.text ?? '';
    return { isError: res.isError === true, text, json: res.isError ? null : JSON.parse(text) };
  };
  return { client, call, opened };
}

const APPLY_TOOLS = ['generate_resume_pdf', 'prepare_application', 'list_send_queue', 'request_send', 'discard_application'];

test('the resume and send-queue tools are listed, and none of them submits an application', async () => {
  const { client } = await connect();
  const tools = (await client.listTools()).tools;
  const names = tools.map((t) => t.name);
  for (const n of APPLY_TOOLS) assert.ok(names.includes(n), n);
  assert.ok(!names.some((n) => /^apply|submit|send_application/.test(n)));
  const send = tools.find((t) => t.name === 'request_send')!;
  assert.match(send.description!, /browser/i);
  assert.match(send.description!, /does not send|never sends|sends nothing/i);
});

test('the prompts for tailoring, cover letters and building a profile are listed and carry the honesty rule', async () => {
  const { client } = await connect();
  const names = (await client.listPrompts()).prompts.map((p) => p.name);
  for (const n of ['tailor_resume_for_job', 'write_cover_letter', 'build_profile_interview']) assert.ok(names.includes(n), n);
  const p = await client.getPrompt({ name: 'tailor_resume_for_job', arguments: { site: 'jobvision', job: '1000001', language: 'fa' } });
  const text = (p.messages[0]!.content as { text: string }).text;
  assert.match(text, /1000001/);
  assert.match(text, /get_site_profile/);
  assert.match(text, /ref/);
  assert.match(text, /generate_resume_pdf/);
  assert.match(text, /never invent|do not invent|Never add/i);
});

test('the whole flow over MCP: resume, draft, then the ad opens in the browser', async () => {
  const { call, opened } = await connect();
  const pdf = await call('generate_resume_pdf', {
    resume: { language: 'fa', headline: 'برنامه‌نویس', skills: ['Python'], experiences: [{ ref: 'jobvision:exp:0' }], educations: [] },
  });
  assert.equal(pdf.isError, false, pdf.text);
  assert.ok(!pdf.text.includes('test@example.com'));
  const bad = await call('generate_resume_pdf', { resume: { language: 'fa', headline: 'x', skills: [], experiences: [{ ref: 'jobvision:exp:77' }], educations: [] } });
  assert.equal(bad.isError, true);
  const draft = await call('prepare_application', { site: 'jobvision', job: '1000001', coverLetter: 'سلام' });
  assert.equal(draft.isError, false, draft.text);
  assert.equal((await call('list_send_queue')).json.drafts.length, 1);
  const sent = await call('request_send', { draftId: draft.json.draft.id });
  assert.equal(sent.isError, false, sent.text);
  assert.deepEqual(opened, ['https://jobvision.ir/jobs/1000001']);
  assert.match(sent.text, /ارسال رزومه/);
});

test('assess_fit is listed with a prompt that makes the model quote the ad and point to the resume', async () => {
  const { client } = await connect();
  const tool = (await client.listTools()).tools.find((t) => t.name === 'assess_fit');
  assert.ok(tool);
  assert.match(tool!.description!, /quote/i);
  assert.match(tool!.description!, /not a hiring chance|not .*chance/i);
  const p = await client.getPrompt({ name: 'assess_fit_for_job', arguments: { site: 'jobvision', job: '1000001' } });
  const text = (p.messages[0]!.content as { text: string }).text;
  for (const w of ['get_job', 'get_match_criteria', 'get_site_profile', 'assess_fit', 'quote', 'condition']) assert.ok(text.includes(w), w);
  const r = await client.callTool({ name: 'assess_fit', arguments: { site: 'jobvision', job: '1000001', requirements: [
    { quote: 'Python', label: 'Python', category: 'skill', importance: 'must', status: 'met', evidence: [{ type: 'skill', ref: 'Python' }] },
  ] } });
  assert.ok(!r.isError, JSON.stringify(r.content));
  const body = JSON.parse((r.content as Array<{ text: string }>)[0]!.text);
  assert.equal(body.score, 100);
  assert.match(body.reportPath, /\.html$/);
  assert.equal(body.requirements, undefined, 'the long per-requirement list stays in the report; the model gets a summary');
});

test('start_here introduces every capability by its real tool and asks for the first step', async () => {
  const { client } = await connect();
  const prompts = (await client.listPrompts()).prompts;
  const start = prompts.find((p) => p.name === 'start_here');
  assert.ok(start, 'start_here is listed');
  assert.equal(prompts[0]!.name, 'start_here', 'it is the first prompt a client shows');
  const text = ((await client.getPrompt({ name: 'start_here', arguments: {} })).messages[0]!.content as { text: string }).text;
  const tools = new Set((await client.listTools()).tools.map((t) => t.name));
  const named = [...text.matchAll(/\b([a-z]+(?:_[a-z]+)+)\b/g)].map((m) => m[1]!);
  for (const n of named.filter((x) => !['start_here', 'build_profile_interview', 'assess_fit_for_job', 'tailor_resume_for_job', 'write_cover_letter'].includes(x))) assert.ok(tools.has(n), `${n} is a real tool`);
  for (const n of ['search_jobs', 'rank_jobs', 'save_local_profile', 'connect_account', 'list_applications', 'list_notifications', 'assess_fit', 'company_reviews', 'prepare_application', 'check_new_jobs']) assert.match(text, new RegExp(n), n);
  assert.match(text, /Persian/);
  assert.match(text, /never sends|does not send/i);
  assert.match(text, /no resume|build_profile_interview/);
});

test('the server instructions tell the model how to introduce the server to a new user', async () => {
  const { client } = await connect();
  const text = client.getInstructions() ?? '';
  assert.match(text, /what (it|this server|you) can do/i);
  assert.match(text, /start_here/);
});
