import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, fixtureJson, fakeFetch } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import {
  JobvisionAdapter,
  mapJobvisionSearchItem,
  mapJobvisionDetail,
  mapJobvisionMatchConfig,
  buildJobvisionSearchBody,
  type JobvisionRefData,
} from '../src/adapters/jobvision.ts';

const search = fixtureJson('jobvision-search.json');
const detail = fixtureJson('jobvision-detail.json');
const match = fixtureJson('jobvision-match.json');
const ref: JobvisionRefData = {
  filters: fixtureJson('jobvision-filters.json').data,
  locations: fixtureJson('jobvision-locations.json').data,
};

test('search item maps id, title, company and location', () => {
  const job = mapJobvisionSearchItem(search.data.jobPosts[0]);
  assert.equal(job.site, 'jobvision');
  assert.equal(job.siteJobId, '1000002');
  assert.equal(job.url, 'https://jobvision.ir/jobs/1000002');
  assert.equal(job.company, 'نمونه‌الف');
  assert.equal(job.companyEn, 'sample-a');
  assert.equal(job.city, 'تهران');
  assert.equal(job.province, 'تهران');
  assert.equal(job.isRemote, true);
  assert.equal(job.minExperienceYears, 3);
  assert.equal(job.workType, 'پاره وقت');
  assert.equal(job.descriptionText, null);
});

test('dates come from the date fields and are marked as Tehran time, which is what the site really sends despite the Z', () => {
  const job = mapJobvisionSearchItem(search.data.jobPosts[0]);
  assert.equal(job.postedAt, '2026-12-13T12:24:49+03:30');
  assert.equal(job.expiresAt, '2027-02-11T12:24:49+03:30');
});

test('salary in millions is converted to full tomans', () => {
  const job = mapJobvisionSearchItem(search.data.jobPosts[3]);
  assert.deepEqual(job.salary, { minToman: 45_000_000, maxToman: 85_000_000, text: '45 - 85 میلیون تومان' });
});

test('a hidden salary stays null instead of becoming zero', () => {
  assert.equal(mapJobvisionSearchItem(search.data.jobPosts[0]).salary, null);
});

test('detail maps the nested company shape, skills with levels and plain-text description', () => {
  const job = mapJobvisionDetail(detail.data);
  assert.equal(job.siteJobId, '1000001');
  assert.equal(job.company, 'پرداخت نمونه');
  assert.equal(job.companyEn, 'Sample Pay Co');
  assert.equal(job.seniority, 'کارشناس ارشد');
  assert.equal(job.isRemote, true);
  assert.deepEqual(job.skills.find((s) => s.name === 'Python'), { name: 'Python', level: 'Intermediate' });
  assert.equal(job.skills.length, 7);
  assert.ok(job.descriptionText?.startsWith('شرح شغل و وظایف\nما در SamplePay'));
  assert.ok(!job.descriptionText?.includes('<'));
  assert.deepEqual(job.requirements['تحصیلات'], ['کارشناسی کامپیوتر / فناوری اطلاعات']);
});

test('match configuration keeps only criteria the employer weighted', () => {
  const criteria = mapJobvisionMatchConfig(match.data);
  assert.deepEqual(criteria.map((c) => c.name), ['نرم‌افزار و مهارت', 'سابقه در گروه شغلی']);
  assert.equal(criteria[0]?.weight, 55);
  assert.ok(criteria[0]?.expected.includes('Python (Intermediate)'));
});

test('search body maps the common filters to site values', () => {
  const { body, warnings } = buildJobvisionSearchBody(
    { keyword: 'python', city: 'تهران', remote: true, workType: 'full-time', experienceYears: 4, minSalaryMillionToman: 50, postedWithinDays: 7, sort: 'newest', page: 2 },
    ref,
  );
  assert.deepEqual(body, {
    pageSize: 30,
    requestedPage: 2,
    sortBy: 0,
    keyword: 'python',
    locationWrapper: 'tehran',
    isRemote: true,
    workTypes: ['full-time'],
    workExperiences: [-1, 1, 2],
    salaryRanges: [6, 8, 9, 10, 11, 12],
    searchTimeRange: 2,
    searchId: null,
  });
  assert.deepEqual(warnings, []);
});

test('search body accepts a city slug as well as a Persian name', () => {
  assert.equal(buildJobvisionSearchBody({ city: 'Isfahan' }, ref).body.locationWrapper, 'isfahan');
});

test('an unknown city is reported, not silently dropped', () => {
  const { body, warnings } = buildJobvisionSearchBody({ city: 'آتلانتیس' }, ref);
  assert.equal('locationWrapper' in body, false);
  assert.match(warnings[0] ?? '', /آتلانتیس/);
});

test('adapter.search posts to JobPost/List and returns canonical jobs with the total', async () => {
  const { fetchImpl, calls } = fakeFetch([
    [/JobPost\/List$/, { body: fixture('jobvision-search.json') }],
    [/GetAllSearchFilters/, { body: fixture('jobvision-filters.json') }],
    [/GetListOfMultiLevelLocationWrapper/, { body: fixture('jobvision-locations.json') }],
  ]);
  const adapter = new JobvisionAdapter(new HttpClient({ fetchImpl, minIntervalMs: 0 }));
  const res = await adapter.search({ keyword: 'python', remote: true });
  assert.equal(res.total, 76);
  assert.equal(res.jobs.length, 5);
  assert.equal(res.jobs[4]?.title, 'Python Developer');
  const post = calls.find((c) => c.method === 'POST');
  assert.equal(post?.url, 'https://candidateapi.jobvision.ir/api/v1/JobPost/List');
  assert.equal((post?.body as any).keyword, 'python');
});

test('adapter.getJob reports a site error instead of returning an empty job', async () => {
  const { fetchImpl } = fakeFetch([[/JobPost\/Detail/, { body: JSON.stringify({ isSuccess: false, message: 'آگهی یافت نشد', data: null }) }]]);
  const adapter = new JobvisionAdapter(new HttpClient({ fetchImpl, minIntervalMs: 0 }));
  await assert.rejects(() => adapter.getJob('1'), /آگهی یافت نشد/);
});

test('a non-numeric Jobvision id is refused before any request', async () => {
  const { fetchImpl, calls } = fakeFetch([]);
  const adapter = new JobvisionAdapter(new HttpClient({ fetchImpl, minIntervalMs: 0 }));
  await assert.rejects(() => adapter.getJob('abc'), /شناسه/);
  assert.equal(calls.length, 0);
});

test('a Jobvision job URL is accepted as the id', async () => {
  const { fetchImpl, calls } = fakeFetch([[/JobPost\/Detail/, { body: fixture('jobvision-detail.json') }]]);
  const adapter = new JobvisionAdapter(new HttpClient({ fetchImpl, minIntervalMs: 0 }));
  await adapter.getJob('https://jobvision.ir/jobs/1000001/استخدام-توسعه-دهنده');
  assert.match(calls[0]?.url ?? '', /jobPostId=1000001$/);
});

test('a missing Jobvision job is reported in plain words', async () => {
  const { fetchImpl } = fakeFetch([[/JobPost\/Detail/, { status: 404, body: '{}' }]]);
  const adapter = new JobvisionAdapter(new HttpClient({ fetchImpl, minIntervalMs: 0 }));
  await assert.rejects(() => adapter.getJob('1'), /آگهی.*منقضی/);
});

test('an empty answer flagged as success is not described as a site error', async () => {
  const { fetchImpl } = fakeFetch([[/GetMatchConfiguration/, { body: JSON.stringify({ isSuccess: true, message: 'عملیات با موفقیت انجام شد', data: null }) }]]);
  const adapter = new JobvisionAdapter(new HttpClient({ fetchImpl, minIntervalMs: 0 }));
  await assert.rejects(() => adapter.getMatchCriteria('1'), (e: Error) => !e.message.includes('موفقیت') && e.message.includes('داده'));
});

test('no experience maps to the "without experience" bucket only', () => {
  assert.deepEqual(buildJobvisionSearchBody({ experienceYears: 0 }, ref).body.workExperiences, [-1]);
});

test('one year of experience also includes jobs that need none', () => {
  assert.deepEqual(buildJobvisionSearchBody({ experienceYears: 1 }, ref).body.workExperiences, [-1, 1]);
});
