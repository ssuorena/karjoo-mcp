import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { fixture, fakeFetch } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { JobsService } from '../src/service.ts';
import { createServer } from '../src/server.ts';

async function connect() {
  const { fetchImpl, calls } = fakeFetch([
    [/JobPost\/List$/, { body: fixture('jobvision-search.json') }],
    [/GetAllSearchFilters/, { body: fixture('jobvision-filters.json') }],
    [/GetListOfMultiLevelLocationWrapper/, { body: fixture('jobvision-locations.json') }],
    [/JobPost\/Detail/, { body: fixture('jobvision-detail.json') }],
    [/GetMatchConfiguration/, { body: fixture('jobvision-match.json') }],
    [/job_search_meta/, { body: fixture('jobinja-meta.json') }],
    [/jobinja\.ir\/jobs\?/, { body: fixture('jobinja-search.html'), contentType: 'text/html' }],
    [/jobinja\.ir\/companies\//, { body: fixture('jobinja-job.html'), contentType: 'text/html' }],
  ]);
  const service = new JobsService({ http: new HttpClient({ fetchImpl, minIntervalMs: 0 }), store: new Store(':memory:') });
  const server = createServer(service);
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'test', version: '0' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const res = (await client.callTool({ name, arguments: args })) as { isError?: boolean; content: Array<{ type: string; text: string }> };
    const text = res.content[0]?.text ?? '';
    return { isError: res.isError === true, text, json: res.isError ? null : JSON.parse(text) };
  };
  return { client, call, calls };
}

test('the server offers exactly the read-only phase 1 tools', async () => {
  const { client } = await connect();
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map((t) => t.name).sort(), [
    'check_new_jobs', 'get_job', 'get_local_profile', 'get_match_criteria', 'list_filter_options',
    'new_jobs_since', 'rank_jobs', 'save_local_profile', 'saved_searches', 'search_jobs', 'similar_jobs',
  ]);
});

test('no tool can send a resume or change anything on the sites', async () => {
  const { client } = await connect();
  const { tools } = await client.listTools();
  for (const t of tools) assert.ok(!/apply|send|submit|update_profile|bookmark/.test(t.name), t.name);
  for (const name of ['search_jobs', 'get_job', 'get_match_criteria', 'list_filter_options']) {
    assert.equal(tools.find((t) => t.name === name)?.annotations?.readOnlyHint, true, name);
  }
});

test('search_jobs returns compact jobs from both sites', async () => {
  const { call } = await connect();
  const res = await call('search_jobs', { keyword: 'python', remote: true });
  assert.equal(res.isError, false);
  assert.equal(res.json.jobs.length, 16);
  const first = res.json.jobs[0];
  assert.deepEqual(Object.keys(first).sort(), ['city', 'company', 'id', 'minExperienceYears', 'postedAt', 'remote', 'seniority', 'site', 'title', 'url', 'workType']);
  assert.equal(first.id, '1000002');
  assert.ok(!res.text.includes('_t='));
});

test('get_job returns the full job with its description', async () => {
  const { call } = await connect();
  const res = await call('get_job', { site: 'jobinja', id: 'sampleco/aB1c' });
  assert.equal(res.json.title, 'متخصص ارشد Python (ساخت دوره-دورکاری)');
  assert.ok(res.json.descriptionText.length > 200);
});

test('a failing tool call comes back as an error result with the reason', async () => {
  const { call } = await connect();
  const res = await call('rank_jobs', { query: { keyword: 'python' } });
  assert.equal(res.isError, true);
  assert.match(res.text, /save_local_profile/);
});

test('a saved profile is returned unchanged and then used for ranking', async () => {
  const { call } = await connect();
  const profile = { targetRoles: ['Python Developer'], skills: [{ name: 'Python' }, { name: 'Django' }], totalExperienceYears: 4, preferences: { cities: ['تهران'], remoteOk: true } };
  assert.equal((await call('save_local_profile', { profile })).isError, false);
  assert.deepEqual((await call('get_local_profile')).json.profile, profile);
  const ranked = await call('rank_jobs', { query: { keyword: 'python' }, sites: ['jobvision'], fetchDetails: 1 });
  assert.equal(ranked.json.ranked.length, 5);
  assert.equal(typeof ranked.json.ranked[0].score, 'number');
  assert.ok(Array.isArray(ranked.json.ranked[0].reasons));
});

test('list_filter_options narrows a long list with "contains"', async () => {
  const { call } = await connect();
  const res = await call('list_filter_options', { site: 'jobvision', field: 'city', contains: 'اصفهان' });
  assert.ok(res.json.options.length > 0 && res.json.options.length < 20);
  assert.ok(res.json.options.some((o: { value: string }) => o.value === 'isfahan'));
});

test('saved_searches saves, lists and deletes', async () => {
  const { call } = await connect();
  await call('saved_searches', { action: 'save', name: 'py', query: { keyword: 'python', remote: true } });
  assert.deepEqual((await call('saved_searches', { action: 'list' })).json.searches, [{ name: 'py', query: { keyword: 'python', remote: true } }]);
  assert.equal((await call('saved_searches', { action: 'delete', name: 'py' })).json.deleted, true);
});

test('check_new_jobs runs the saved searches and a second run finds nothing new', async () => {
  const { call } = await connect();
  await call('saved_searches', { action: 'save', name: 'py', query: { keyword: 'python' } });
  assert.equal((await call('check_new_jobs')).json.newJobs.length, 16);
  assert.equal((await call('check_new_jobs')).json.newJobs.length, 0);
});

test('an unknown site name is refused before any request is made', async () => {
  const { call, calls } = await connect();
  const res = await call('get_job', { site: 'linkedin', id: '1' });
  assert.equal(res.isError, true);
  assert.equal(calls.length, 0);
});
