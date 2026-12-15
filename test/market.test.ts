import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, fixtureJson, fakeFetch } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { JobsService } from '../src/service.ts';
import { MarketService } from '../src/market/service.ts';
import { parseSalaryReport } from '../src/market/salary.ts';

type Routes = Parameters<typeof fakeFetch>[0];
const J = (data: unknown) => ({ body: JSON.stringify({ isSuccess: true, data }) });
const bar = (y: number, p: number, v: string) => `<div class="srp-hbar" data-percentile="${p}" data-year="${y}"><span class="srp-hbar__label">x</span><strong class="srp-hbar__value">${v} میلیون تومان</strong></div>`;
const report = (place: string, table = true) => `<h1>حقوق</h1><p>میانه حقوق مورد انتظار ۱۴۰۵ و حقوق دریافتی ۱۴۰۴</p>
${bar(1405, 90, '۸۵')}${bar(1405, 75, '۷۱')}${bar(1405, 50, '۵۰٫۵')}${bar(1405, 25, '۳۷')}${bar(1405, 10, '۲۸')}${bar(1404, 50, '۳۵')}
<strong data-srp-mini-context>شهر: ${place} · سطح ارشدیت: کارشناس</strong>
${table ? '<table class="srp-table"><thead><tr><th>شهر</th><th>رشد پیشنهادی</th><th>میانه ۱۴۰۴</th><th>میانه ۱۴۰۵</th></tr></thead><tbody><tr><td>تهران</td><td>۴۲٪</td><td>۳۵ میلیون تومان</td><td>۵۰ میلیون تومان</td></tr><tr><td>شهرهای بزرگ</td><td>۴۸٪</td><td>۲۵ میلیون تومان</td><td>۳۷ میلیون تومان</td></tr></tbody></table>' : ''}`;

const SPECIALTIES = [{ id: 1, name: 'علوم داده / هوش مصنوعی', slug: 'data-science-ai' }, { id: 2, name: 'برنامه‌نویسی Python و Django', slug: 'python-django-etc' }, { id: 3, name: 'برنامه‌نویسی Java', slug: 'java' }];
const SENIORITIES = [{ id: 10, name: 'کارشناس', slug: 'expert' }, { id: 11, name: 'مدیر', slug: 'manager' }];
const REPORTS = [
  { slug: 'data-science-ai-expert-salary', title: { rendered: 'حقوق کارشناس' }, 'salary-specialty': [1], 'salary-seniority': [10] },
  { slug: 'data-science-ai-manager-salary', title: { rendered: 'حقوق مدیر' }, 'salary-specialty': [1], 'salary-seniority': [11] },
];
const CAREERS = [
  { id: 1, pageRoute: 'data-analyst', title: 'کارشناس تحلیل داده', totalSatisfactionScore: 3.456, jobPostCount: 110, medianSalary: 50000000 },
  { id: 2, pageRoute: 'python', title: 'برنامه نویس پایتون', totalSatisfactionScore: 3.9, jobPostCount: 90, medianSalary: 60000000 },
  { id: 3, pageRoute: 'java', title: 'برنامه نویس جاوا', totalSatisfactionScore: 3.8, jobPostCount: 80, medianSalary: 70000000 },
];
const CAREER = {
  basic: { title: 'برنامه نویس پایتون', pageRoute: 'python', description: '<p>کد می&zwnj;نویسد.</p>', medianSalary: 60000000, jobPostCount: 90, jobGrowthPercentage: 7, totalSatisfactionScore: 3.9,
    careerGuideDuties: [{ titleFa: 'نوشتن کد' }], careerGuideSkills: [{ titleFa: 'پایتون' }], careerGuideSteps: [{ titleFa: 'یادگیری' }], careerGuideJourneys: [], careerGuideTransitionPossibilities: [{ titleFa: 'مهندس داده' }] },
  salaryHistogram: { minSalaryRange: 15000000, maxSalaryRange: 24000000, medianSalaryRange: 42000000, numberOfParticipants: 444, bars: [{ min: 15000000, max: 24000000, percent: 60, isMedian: false }, { min: 24000000, max: 300000000, percent: 40, isMedian: true }] },
  jobGrowth: [{ citySizeGroup: null, growth: { startPeriodJobPostsCount: 100, endPeriodJobPostsCount: 107, jobGrowthPercentage: 7 } }, { citySizeGroup: { titleFa: 'تهران' }, growth: { startPeriodJobPostsCount: 50, endPeriodJobPostsCount: 40, jobGrowthPercentage: -20 } }],
  statistics: { totalSurveyCount: 900, opinionScale: [{ opinionTitle: 'امنیت شغلی', scaleValue: 3.7 }] },
};
const NEWS = { pageNumber: 1, pageSize: 10, pageCount: 62, recordCount: 616, data: [{ title: 'استخدام بانک نمونه ۱۴۰۵', pageRoute: 'استخدام-بانک-نمونه', writtenAt: '2026-12-12T18:41:48.003', shortDescriptionRaw: 'شرایط', collectionId: 1 }] };

const ROUTES: Routes = [
  [/salary-specialty\?/, { body: JSON.stringify(SPECIALTIES) }],
  [/salary-seniority\?/, { body: JSON.stringify(SENIORITIES) }],
  [/wp\/v2\/salary-report\?/, { body: JSON.stringify(REPORTS) }],
  [/salary-report\/data-science-ai-expert-salary\//, { body: report('تهران'), contentType: 'text/html' }],
  [/salary-report\/data-science-ai-manager-salary\//, { body: report('سراسر کشور', false), contentType: 'text/html' }],
  [/CareerGuide\/GetList\?/, J({ items: CAREERS })],
  [/CareerGuide\/GetDetails\?pageRoute=python/, J(CAREER)],
  [/GovernmentalRecruitment\/GetPaginatedContents/, J(NEWS)],
  [/GovernmentalRecruitment\/Content/, J({ content: { title: 'استخدام بانک نمونه ۱۴۰۵', description: '<p>مهلت ثبت‌نام</p>', writtenAt: '2026-12-12T18:41:48.003Z', pageRoute: 'استخدام-بانک-نمونه', company: [{ titleFa: 'بانک نمونه' }], jobPosts: [] } })],
  [/JobPost\/List$/, { body: fixture('jobvision-search.json') }],
  [/GetAllSearchFilters/, { body: fixture('jobvision-filters.json') }],
  [/GetListOfMultiLevelLocationWrapper/, { body: fixture('jobvision-locations.json') }],
  [/GetActiveJobPostCountDetail/, J({ countOfActiveJobPosts: 67586 })],
  [/position\/search-by-slug/, { body: fixture('irantalent/search.json') }],
  [/public-area\/home-page/, { body: JSON.stringify({ lookups_with_positions: { job_categories: [{ title_farsi: 'فروش', position_count: '475' }, { title_farsi: 'مالی', position_count: '900' }], seniorities: [{ title_farsi: 'کارشناس', position_count: '1157' }] }, provinces_with_positions: [{ title_farsi: 'تهران', subscriber: '1821' }], company_with_positions: [{ company_legal_name_fa: 'نمونه پرداز', positions_count: 49 }] }) }],
  [/job_search_meta/, { body: fixture('jobinja-meta.json') }],
];
function make(routes: Routes = ROUTES) {
  const { fetchImpl, calls } = fakeFetch(routes);
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  return { market: new MarketService({ http, jobs: new JobsService({ http, store: new Store(':memory:') }) }), calls };
}

test('a salary report gives percentiles per year in tomans, with who the figures are about', () => {
  const r = parseSalaryReport(report('تهران'));
  assert.equal(r.place, 'تهران');
  assert.deepEqual(r.years.map((y) => [y.year, y.kind]), [[1405, 'requested'], [1404, 'received']]);
  assert.deepEqual(r.years[0]!.percentiles, { p10: 28_000_000, p25: 37_000_000, p50: 50_500_000, p75: 71_000_000, p90: 85_000_000 });
  assert.deepEqual(r.byCity, [{ place: 'تهران', median: { 1404: 35_000_000, 1405: 50_000_000 } }, { place: 'شهرهای بزرگ', median: { 1404: 25_000_000, 1405: 37_000_000 } }]);
  assert.throws(() => parseSalaryReport('<html></html>'), /ساختار/);
});

test('salary insights bring the survey, the career guide and advertised pay, each under its own name', async () => {
  const { market } = make();
  const r = await market.salary('علوم داده');
  assert.equal(r.survey.found, true);
  assert.deepEqual(r.survey.found && r.survey.reports.map((x) => x.seniority), ['کارشناس', 'مدیر']);
  assert.equal(r.careerGuide.found, false);
  assert.ok(r.advertised.sampled >= r.advertised.withSalary && r.advertised.withSalary >= 3);
  assert.ok(r.caveats.some((c) => c.includes('درخواستی')));
});

test('the survey can be limited to one seniority', async () => {
  const { market, calls } = make();
  const r = await market.salary('data science ai', 'مدیر');
  assert.deepEqual(r.survey.found && r.survey.reports.map((x) => x.place), ['سراسر کشور']);
  assert.ok(!calls.some((c) => c.url.includes('expert-salary')));
});

test('an unclear occupation gives choices, not a guess', async () => {
  const { market } = make();
  const r = await market.salary('برنامه نویسی');
  assert.equal(r.survey.found, false);
  assert.deepEqual(!r.survey.found && r.survey.candidates, ['برنامه‌نویسی Python و Django', 'برنامه‌نویسی Java']);
  const none = await market.salary('غواص');
  assert.equal(!none.survey.found && none.survey.candidates.length, 3, 'all occupations when nothing matches');
});

test('when one source fails the others still answer, and the failure is named', async () => {
  const { market } = make([[/CareerGuide/, { status: 403, body: 'no' }], ...ROUTES]);
  const r = await market.salary('علوم داده');
  assert.equal(r.survey.found, true);
  assert.match(r.errors.join(' '), /403/);
});

test('the career guide gives duties, skills, satisfaction, demand change and the salary histogram', async () => {
  const { market } = make();
  const r = await market.career('پایتون');
  assert.ok(r.found);
  assert.equal(r.title, 'برنامه نویس پایتون');
  assert.equal(r.url, 'https://jobvision.ir/career-guide/python');
  assert.equal(r.description, 'کد می‌نویسد.');
  assert.deepEqual(r.skills, ['پایتون']);
  assert.deepEqual(r.demand[1], { place: 'تهران', adsYearAgo: 50, adsNow: 40, changePercent: -20 });
  assert.deepEqual(r.salary.histogram[0], { fromToman: 15_000_000, toToman: 24_000_000, percent: 60 });
  assert.equal(r.salary.participants, 444);
  assert.ok(!JSON.stringify(r).includes('medianSalaryRange'));
});

test('without a name the career guide lists every occupation', async () => {
  const { market } = make();
  const r = await market.career();
  assert.equal(!r.found && r.careers.length, 3);
});

test('public-sector news is listed by page and opened by its id', async () => {
  const { market, calls } = make();
  const list = await market.governmentNews({ keyword: 'بانک', page: 2 });
  assert.deepEqual(calls.at(-1)?.body, { pageNumber: 2, pageSize: 10, contentTypes: [1, 2], keyword: 'بانک' });
  assert.equal(list.total, 616);
  assert.equal(list.items[0]!.writtenAt, '2026-12-12T18:41:48.003+03:30');
  assert.equal(list.items[0]!.url, `https://jobvision.ir/government-jobs/news/${encodeURIComponent('استخدام-بانک-نمونه')}`);
  const one = await market.governmentItem(list.items[0]!.id);
  assert.equal(one.text, 'مهلت ثبت‌نام');
  assert.deepEqual(one.organisations, ['بانک نمونه']);
});

test('the market overview keeps each site apart and sorts by count', async () => {
  const { market } = make();
  const r = await market.overview();
  assert.equal(r.jobvision?.totalAds, 67586);
  assert.deepEqual(r.irantalent?.categories[0], { name: 'مالی', ads: 900 });
  assert.ok((r.jobinja?.categories.length ?? 0) > 5);
  assert.ok((r.jobinja?.skills.length ?? 0) > 5);
  assert.deepEqual(r.errors, []);
});

test('the daily report names every site in Persian', async () => {
  const { formatDigest } = await import('../src/digest.ts');
  const job = { title: 'تحلیلگر', company: 'نمونه', city: null, isRemote: false, salary: null, url: 'https://x/1' };
  const text = formatDigest({ at: '2026-12-15T08:00:00Z', searches: 1, warnings: [], errors: [{ site: 'irantalent', message: 'HTTP 500' }], newJobs: [{ job, score: 70, reasons: [], alsoOn: [{ site: 'jobinja', url: 'https://x/2' }] }] } as never);
  assert.match(text, /ایران‌تلنت: HTTP 500/);
  assert.match(text, /همچنین در جابینجا/);
});
