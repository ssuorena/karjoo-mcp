import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, fixtureJson, fakeFetch } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { JobsService } from '../src/service.ts';
import type { Profile } from '../src/types.ts';

type Routes = Parameters<typeof fakeFetch>[0];
const JV: Routes = [
  [/JobPost\/List$/, { body: fixture('jobvision-search.json') }],
  [/GetAllSearchFilters/, { body: fixture('jobvision-filters.json') }],
  [/GetListOfMultiLevelLocationWrapper/, { body: fixture('jobvision-locations.json') }],
  [/JobPost\/Detail/, { body: fixture('jobvision-detail.json') }],
  [/GetMatchConfiguration/, { body: fixture('jobvision-match.json') }],
];
const JBJ: Routes = [
  [/job_search_meta/, { body: fixture('jobinja-meta.json') }],
  [/jobinja\.ir\/jobs\?/, { body: fixture('jobinja-search.html'), contentType: 'text/html' }],
  [/jobinja\.ir\/companies\//, { body: fixture('jobinja-job.html'), contentType: 'text/html' }],
];

function make(routes: Routes) {
  const { fetchImpl, calls } = fakeFetch(routes);
  const store = new Store(':memory:');
  const service = new JobsService({ http: new HttpClient({ fetchImpl, minIntervalMs: 0 }), store });
  return { service, store, calls };
}

const PROFILE: Profile = {
  targetRoles: ['Python Developer'],
  skills: [{ name: 'Python' }, { name: 'Django' }, { name: 'Docker' }],
  totalExperienceYears: 4,
  preferences: { cities: ['تهران'], remoteOk: true },
};

test('search covers every site and reports each site total', async () => {
  const { service } = make([...JV, ...JBJ, ...ITR]);
  const res = await service.searchJobs({ keyword: 'python' });
  assert.deepEqual(res.sites.map((s) => [s.site, s.total, s.returned]), [['jobvision', 76, 5], ['jobinja', 11, 11], ['irantalent', 62, 4]]);
  assert.equal(res.jobs.length, 20);
  assert.deepEqual(res.errors, []);
});

test('when one site refuses, the other site results still come back with the error named', async () => {
  const { service } = make([...JV, [/jobinja\.ir/, { status: 403, body: 'forbidden' }], ...ITR]);
  const res = await service.searchJobs({ keyword: 'python' });
  assert.equal(res.jobs.length, 9);
  assert.equal(res.errors.length, 1);
  assert.equal(res.errors[0]?.site, 'jobinja');
  assert.match(res.errors[0]?.message ?? '', /403/);
});

test('a Latin city slug is translated to its Persian name for Jobinja', async () => {
  const { service, calls } = make([...JV, ...JBJ]);
  await service.searchJobs({ keyword: 'python', city: 'tehran' });
  const jbj = calls.find((c) => c.url.startsWith('https://jobinja.ir/jobs?'));
  assert.equal(new URL(jbj!.url).searchParams.get('filters[locations][0]'), 'تهران');
});

test('search can be limited to one site', async () => {
  const { service, calls } = make([...JV, ...JBJ]);
  const res = await service.searchJobs({ keyword: 'python' }, ['jobinja']);
  assert.equal(res.jobs.length, 11);
  assert.ok(!calls.some((c) => c.url.includes('jobvision')));
});

test('match criteria on Jobinja explains that the site has none', async () => {
  const { service } = make(JBJ);
  await assert.rejects(() => service.getMatchCriteria('jobinja', 'sampleco/aB1c'), /جاب‌ویژن/);
});

test('ranking without a saved profile says what to do first', async () => {
  const { service } = make([...JV, ...JBJ]);
  await assert.rejects(() => service.rankJobs({ query: { keyword: 'python' } }), /save_local_profile/);
});

test('ranking fetches details for the top jobs and scores them on the listed skills', async () => {
  const { service, store, calls } = make(JV);
  store.saveProfile(PROFILE);
  const res = await service.rankJobs({ query: { keyword: 'python' }, sites: ['jobvision'], fetchDetails: 2, now: new Date('2026-12-13T10:00:00Z') });
  assert.equal(calls.filter((c) => c.url.includes('JobPost/Detail')).length, 2);
  assert.equal(res.ranked.length, 5);
  assert.ok(res.ranked[0]!.score >= res.ranked[1]!.score);
  const full = res.ranked.filter((r) => r.detailLevel === 'full');
  assert.equal(full.length, 2);
  assert.equal(res.ranked.filter((r) => r.detailLevel === 'listing').length, 3);
  assert.deepEqual([...full[0]!.matchedSkills].sort(), ['Django', 'Docker', 'Python']);
});

test('the daily run reports only jobs that were not seen in an earlier run', async () => {
  const { service, store } = make([...JV, ...JBJ]);
  store.saveSearch('py', { keyword: 'python' });
  const first = await service.daily(new Date('2026-12-13T08:00:00Z'));
  assert.equal(first.newJobs.length, 16);
  const second = await service.daily(new Date('2026-12-14T08:00:00Z'));
  assert.equal(second.newJobs.length, 0);
  assert.equal(store.lastRunAt(), '2026-12-14T08:00:00.000Z');
});

test('the daily run with no saved search says so instead of doing nothing silently', async () => {
  const { service } = make([...JV, ...JBJ]);
  await assert.rejects(() => service.daily(), /saved_searches/);
});

test('after a scheduled run, new_jobs_since with no argument returns what that run found', async () => {
  const { service, store } = make([...JV, ...JBJ]);
  store.saveSearch('py', { keyword: 'python' });
  await service.daily(new Date('2026-12-13T08:00:00Z'));
  assert.equal(service.newJobsSince().jobs.length, 16);
  await service.daily(new Date('2026-12-14T08:00:00Z'));
  assert.equal(service.newJobsSince().jobs.length, 0);
  assert.equal(service.newJobsSince('2026-12-12T00:00:00Z').jobs.length, 16);
});

test('a job opened for ranking keeps the required experience from its listing when the job page omits it', async () => {
  const { service, store } = make(JV);
  store.saveProfile(PROFILE);
  const res = await service.rankJobs({ query: { keyword: 'python' }, sites: ['jobvision'], fetchDetails: 1, now: new Date('2026-12-13T10:00:00Z') });
  const full = res.ranked.find((r) => r.detailLevel === 'full')!;
  assert.notEqual(full.job.minExperienceYears, null);
});

// --- IranTalent as the third site ---
const ITR: Routes = [
  [/position\/search-by-slug/, { body: fixture('irantalent/search.json') }],
  [/employer\/position\/9001$/, { body: fixture('irantalent/detail.json') }],
  [/provinces-with-position/, { body: fixture('irantalent/provinces.json') }],
];

test('a search covers three sites; a narrowing filter leaves out the sites that lack it', async () => {
  const { service, calls } = make([...JV, ...JBJ, ...ITR]);
  const all = await service.searchJobs({ keyword: 'python' });
  assert.deepEqual(all.sites.map((s) => s.site), ['jobvision', 'jobinja', 'irantalent']);
  calls.length = 0;
  const gov = await service.searchJobs({ publicSector: true });
  assert.deepEqual(gov.jobs.map((g) => g.job.site).filter((s) => s !== 'jobvision'), []);
  assert.equal(gov.warnings.filter((w) => w.includes('کنار گذاشته شد')).length, 2);
  assert.ok(!calls.some((c) => /jobinja\.ir\/jobs\?|search-by-slug/.test(c.url)), 'no search request to the sites left out');
});

test('an IranTalent ad opens by site and id, and has no employer criteria', async () => {
  const { service } = make(ITR);
  assert.equal((await service.getJob('irantalent', '9001')).site, 'irantalent');
  await assert.rejects(() => service.getMatchCriteria('irantalent', '9001'), /جاب‌ویژن/);
});

test('the first daily run after a site is added says why so many ads look new', async () => {
  const { service, store } = make([...JV, ...JBJ, ...ITR]);
  store.saveSearch('py', { keyword: 'python' });
  assert.ok(!(await service.daily(new Date('2026-12-14T06:00:00Z'))).warnings.some((w) => w.includes('اولین بار')), 'not on the very first run');
  const old = make([...JV, ...JBJ]);
  old.store.saveSearch('py', { keyword: 'python' });
  await old.service.daily(new Date('2026-12-13T06:00:00Z'));
  const upgraded = new JobsService({ http: new HttpClient({ fetchImpl: fakeFetch([...JV, ...JBJ, ...ITR]).fetchImpl, minIntervalMs: 0 }), store: old.store });
  const r = await upgraded.daily(new Date('2026-12-14T06:00:00Z'));
  assert.ok(r.warnings.some((w) => /ایران‌تلنت.*اولین بار/.test(w)));
  assert.ok(!(await upgraded.daily(new Date('2026-12-15T06:00:00Z'))).warnings.some((w) => w.includes('اولین بار')));
});

test('similar jobs: each site by its own means, never the ad itself', async () => {
  const similar = JSON.stringify({ isSuccess: true, data: fixtureJson('jobvision-search.json').data.jobPosts });
  const { service } = make([[/Recommendation\/Similar\?jobPostId=1000002/, { body: similar }], ...JV, ...JBJ, ...ITR]);
  const jv = await service.similarJobs('jobvision', '1000002');
  assert.ok(jv.jobs.length > 0 && jv.jobs.every((j) => j.siteJobId !== '1000002'));
  assert.equal((await service.similarJobs('irantalent', '9001')).jobs.length, 3);
  assert.ok(Array.isArray((await service.similarJobs('jobinja', 'sampleco/aB1c')).jobs));
});
