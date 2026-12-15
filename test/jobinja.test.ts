import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, fixtureJson, fakeFetch } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { JobinjaAdapter, buildJobinjaSearchUrl, parseJobinjaSearch, parseJobinjaJob, type JobinjaMeta } from '../src/adapters/jobinja.ts';

const meta: JobinjaMeta = fixtureJson('jobinja-meta.json').data;
const NOW = new Date('2026-12-13T10:00:00Z');

test('search page gives the total and one job per result', () => {
  const res = parseJobinjaSearch(fixture('jobinja-search.html'), NOW);
  assert.equal(res.total, 11);
  assert.equal(res.jobs.length, 11);
});

test('search result maps id, clean URL, company halves and province/city order', () => {
  const job = parseJobinjaSearch(fixture('jobinja-search.html'), NOW).jobs[0]!;
  assert.equal(job.site, 'jobinja');
  assert.equal(job.siteJobId, 'second-sample/zz01');
  assert.equal(job.url, 'https://jobinja.ir/companies/second-sample/jobs/zz01');
  assert.equal(job.title, 'کارشناس هوش مصنوعی (دورکاری)');
  assert.equal(job.company, 'نمونه دوم');
  assert.equal(job.companyEn, 'second-sample');
  assert.equal(job.province, 'تهران');
  assert.equal(job.city, 'تهران');
  assert.equal(job.isRemote, true);
  assert.equal(job.workType, 'دورکاری');
});

test('no returned URL carries the tracking parameters that encode the caller IP', () => {
  for (const job of parseJobinjaSearch(fixture('jobinja-search.html'), NOW).jobs) {
    assert.ok(!job.url.includes('?'), job.url);
  }
});

test('"N days ago" becomes a date relative to now', () => {
  assert.equal(parseJobinjaSearch(fixture('jobinja-search.html'), NOW).jobs[0]!.postedAt, '2026-12-10');
});

test('a salary hidden behind login is null, not zero', () => {
  assert.equal(parseJobinjaSearch(fixture('jobinja-search.html'), NOW).jobs[0]!.salary, null);
});

test('job page maps structured data and the info boxes', () => {
  const job = parseJobinjaJob(fixture('jobinja-job.html'), 'sampleco/aB1c');
  assert.equal(job.title, 'متخصص ارشد Python (ساخت دوره-دورکاری)');
  assert.equal(job.company, 'آزمون نمونه');
  assert.equal(job.companyEn, 'Sampleco');
  assert.equal(job.url, 'https://jobinja.ir/companies/sampleco/jobs/aB1c');
  assert.equal(job.postedAt, '2026-11-17');
  assert.equal(job.workType, 'تمام وقت');
  assert.equal(job.isRemote, true);
  assert.equal(job.minExperienceYears, 3);
  assert.deepEqual(job.salary, { minToman: 30_000_000, maxToman: null, text: 'از ۳۰,۰۰۰,۰۰۰ تومان' });
  assert.deepEqual(job.skills.map((s) => s.name), ['Python', 'OOP', 'Django', 'FastApi']);
  assert.deepEqual(job.categories, ['وب،‌ برنامه‌نویسی و نرم‌افزار']);
  assert.deepEqual(job.requirements['جنسیت'], ['مهم نیست']);
  assert.ok(job.descriptionText?.includes('تسلط حرفه‌ای بر زبان Python'));
  assert.ok(!job.descriptionText?.includes('<'));
});

test('search URL maps the common filters to Jobinja parameters', () => {
  const { url, warnings } = buildJobinjaSearchUrl(
    { keyword: 'python', city: 'تهران', remote: true, workType: 'full-time', experienceYears: 4, minSalaryMillionToman: 45, sort: 'newest', page: 2 },
    meta,
  );
  const p = new URL(url).searchParams;
  assert.equal(new URL(url).pathname, '/jobs');
  assert.equal(p.get('filters[keywords][0]'), 'python');
  assert.equal(p.get('filters[locations][0]'), 'تهران');
  assert.equal(p.get('filters[remote]'), '1');
  assert.equal(p.get('filters[job_types][0]'), 'is_fulltime');
  assert.deepEqual(p.getAll('filters[w_e][]'), ['under_two', '3_6']);
  assert.equal(p.get('filters[sal_min][0]'), '40000000:');
  assert.equal(p.get('sort_by'), 'published_at_desc');
  assert.equal(p.get('page'), '2');
  assert.deepEqual(warnings, []);
});

test('a city goes to the site by its own name, without a warning', () => {
  const { url, warnings } = buildJobinjaSearchUrl({ city: 'کرج' }, meta);
  assert.equal(new URL(url).searchParams.get('filters[locations][0]'), 'کرج');
  assert.deepEqual(warnings, []);
});

test('filters Jobinja does not have are reported', () => {
  const { warnings } = buildJobinjaSearchUrl({ postedWithinDays: 3, workType: 'project-based' }, meta);
  assert.equal(warnings.length, 2);
});

test('adapter.search fetches the search page and returns canonical jobs', async () => {
  const { fetchImpl, calls } = fakeFetch([
    [/job_search_meta/, { body: fixture('jobinja-meta.json') }],
    [/jobinja\.ir\/jobs\?/, { body: fixture('jobinja-search.html'), contentType: 'text/html' }],
  ]);
  const adapter = new JobinjaAdapter(new HttpClient({ fetchImpl, minIntervalMs: 0 }));
  const res = await adapter.search({ keyword: 'python', remote: true });
  assert.equal(res.total, 11);
  assert.equal(res.pageSize, 20);
  assert.ok(calls.some((c) => c.url.includes('filters%5Bkeywords%5D%5B0%5D=python')));
});

test('adapter.getJob rejects an id that is not "<company>/<shortId>"', async () => {
  const { fetchImpl, calls } = fakeFetch([]);
  const adapter = new JobinjaAdapter(new HttpClient({ fetchImpl, minIntervalMs: 0 }));
  await assert.rejects(() => adapter.getJob('../../account'), /شناسه/);
  assert.equal(calls.length, 0);
});

test('"more than six years" is read as at least seven, and the raw text is kept', () => {
  const html = fixture('jobinja-job.html').replace('سه تا شش سال', 'بیش از شش سال');
  const job = parseJobinjaJob(html, 'sampleco/aB1c');
  assert.equal(job.minExperienceYears, 7);
  assert.deepEqual(job.requirements['حداقل سابقه کار'], ['بیش از شش سال']);
});

test('"less than three years" is read as no minimum', () => {
  const job = parseJobinjaJob(fixture('jobinja-job.html').replace('سه تا شش سال', 'کمتر از سه سال'), 'sampleco/aB1c');
  assert.equal(job.minExperienceYears, 0);
});

test('experience maps to the candidate bucket and the one below it', () => {
  const p = (years: number) => new URL(buildJobinjaSearchUrl({ experienceYears: years }, meta).url).searchParams.getAll('filters[w_e][]');
  assert.deepEqual(p(1), ['under_two']);
  assert.deepEqual(p(4), ['under_two', '3_6']);
  assert.deepEqual(p(9), ['3_6', '7_plus']);
});

test('a full Jobinja job URL is accepted as the id', async () => {
  const { fetchImpl, calls } = fakeFetch([[/jobinja\.ir\/companies\//, { body: fixture('jobinja-job.html'), contentType: 'text/html' }]]);
  const adapter = new JobinjaAdapter(new HttpClient({ fetchImpl, minIntervalMs: 0 }));
  const job = await adapter.getJob('https://jobinja.ir/companies/sampleco/jobs/aB1c/%D8%A7%D8%B3?_ref=16&_t=abc');
  assert.equal(job.siteJobId, 'sampleco/aB1c');
  assert.equal(calls[0]?.url, 'https://jobinja.ir/companies/sampleco/jobs/aB1c');
});

test('a missing Jobinja job is reported in plain words', async () => {
  const { fetchImpl } = fakeFetch([[/jobinja\.ir\/companies\//, { status: 404, body: 'nf', contentType: 'text/html' }]]);
  const adapter = new JobinjaAdapter(new HttpClient({ fetchImpl, minIntervalMs: 0 }));
  await assert.rejects(() => adapter.getJob('sampleco/zzzz'), /آگهی.*منقضی/);
});

test('the page is returned as the site filtered it for a city', async () => {
  const { fetchImpl, calls } = fakeFetch([
    [/job_search_meta/, { body: fixture('jobinja-meta.json') }],
    [/jobinja\.ir\/jobs\?/, { body: fixture('jobinja-search.html'), contentType: 'text/html' }],
  ]);
  const adapter = new JobinjaAdapter(new HttpClient({ fetchImpl, minIntervalMs: 0 }));
  const res = await adapter.search({ keyword: 'python', city: 'اسلامشهر' });
  assert.equal(new URL(calls.at(-1)!.url).searchParams.get('filters[locations][0]'), 'اسلامشهر');
  assert.equal(res.jobs.length, 11);
});
