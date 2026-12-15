import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, fixtureJson, fakeFetch } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { IrantalentAdapter, mapIrantalentItem, mapIrantalentDetail, parseIrantalentId } from '../src/adapters/irantalent.ts';

const items = fixtureJson('irantalent/search.json').data.data;
export const IT_ROUTES: Parameters<typeof fakeFetch>[0] = [
  [/position\/search-by-slug/, { body: fixture('irantalent/search.json') }],
  [/employer\/position\/9001$/, { body: fixture('irantalent/detail.json') }],
  [/provinces-with-position/, { body: fixture('irantalent/provinces.json') }],
  [/lookup\/42$/, { body: fixture('irantalent/categories.json') }],
  [/lookup\/9$/, { body: fixture('irantalent/industries.json') }],
  [/lookup\/10$/, { body: fixture('irantalent/seniorities.json') }],
];
function make() {
  const { fetchImpl, calls } = fakeFetch(IT_ROUTES);
  const it = new IrantalentAdapter(new HttpClient({ fetchImpl, minIntervalMs: 0 }));
  const body = () => calls.filter((c) => c.url.includes('search-by-slug')).at(-1)?.body as Record<string, unknown> | undefined;
  return { it, calls, body };
}

test('a listing maps id, link, company, place, and both titles so English roles can match', () => {
  const j = mapIrantalentItem(items[0]);
  assert.equal(j.site, 'irantalent');
  assert.equal(j.siteJobId, '9001');
  assert.equal(j.url, 'https://www.irantalent.com/job/data-engineer/9001');
  assert.equal(j.title, 'مهندس داده (Data Engineer)');
  assert.equal(j.company, 'نمونه پرداز');
  assert.equal(j.companyEn, 'Sample Pardaz');
  assert.equal(j.seniority, 'کارشناس ارشد / متخصص');
  assert.equal(j.workType, 'تمام وقت');
  assert.equal(j.isRemote, false);
  assert.equal(mapIrantalentItem(items[2]).title, 'پژوهشگر دورکار');
});

test('the duplicate key ignores the English title, so the same ad on another site is recognised', async () => {
  const { dedupeKey } = await import('../src/dedupe.ts');
  assert.equal(mapIrantalentItem(items[0]).dedupeKey, dedupeKey('نمونه پرداز', 'مهندس داده'));
});

test('rial salaries become tomans; a missing or "0" ceiling is open, and a hidden salary stays hidden', () => {
  assert.deepEqual(mapIrantalentItem(items[0]).salary, { minToman: 80_000_000, maxToman: 100_000_000, text: '80 تا 100 میلیون تومان' });
  assert.deepEqual(mapIrantalentItem(items[1]).salary, { minToman: 100_000_000, maxToman: null, text: 'از 100 میلیون تومان' });
  assert.equal(mapIrantalentItem(items[2]).salary, null);
  assert.deepEqual(mapIrantalentDetail(fixtureJson('irantalent/detail.json')).salary, { minToman: 80_000_000, maxToman: null, text: 'از 80 میلیون تومان' });
});

test('list times are Tehran time and job-page times are UTC: both name the same moment', () => {
  const a = mapIrantalentItem(items[0]).postedAt!;
  const b = mapIrantalentDetail(fixtureJson('irantalent/detail.json')).postedAt!;
  assert.equal(a, '2026-12-15T09:44:19+03:30');
  assert.equal(Date.parse(a), Date.parse(b));
});

test('the city and the province are kept apart; remote, hybrid and anonymous employers are handled', () => {
  assert.deepEqual([mapIrantalentItem(items[1]).city, mapIrantalentItem(items[1]).province], ['کرج', 'البرز']);
  assert.equal(mapIrantalentItem(items[2]).isRemote, true);
  const hybrid = mapIrantalentItem(items[3]);
  assert.equal(hybrid.isRemote, false);
  assert.match(hybrid.workType ?? '', /ترکیبی/);
  assert.equal(hybrid.company, 'یک شرکت دارویی');
});

test('the job page gives the Persian description, requirements and expiry', () => {
  const j = mapIrantalentDetail(fixtureJson('irantalent/detail.json'));
  assert.match(j.descriptionText ?? '', /ساخت خط داده با Python و Airflow/);
  assert.match(j.descriptionText ?? '', /سه سال سابقه/);
  assert.ok(!j.descriptionText?.includes('<'));
  assert.deepEqual(j.requirements['رشته‌ی تحصیلی'], ['کامپیوتر']);
  assert.deepEqual(j.requirements['سن'], ['25 تا 35']);
  assert.equal(j.expiresAt, '2027-02-13T06:14:19.000000Z');
  assert.deepEqual(j.categories, ['توسعه نرم افزار/ برنامه نویسی، هوش مصنوعی']);
});

test('an id or a job link is accepted, anything else is refused', () => {
  assert.equal(parseIrantalentId('9001'), '9001');
  assert.equal(parseIrantalentId('https://www.irantalent.com/en/job/data-engineer/9001?x=1'), '9001');
  assert.throws(() => parseIrantalentId('data-engineer'), /ایران‌تلنت/);
  assert.throws(() => parseIrantalentId('https://evil.example/job/x/9001'), /ایران‌تلنت/);
});

test('filters become the site slugs; newest uses the sort the site really applies', async () => {
  const { it, body } = make();
  const r = await it.search({ keyword: 'داده', city: 'تهران', remote: true, workType: 'full-time', categories: ['فروش'], industries: ['داروسازی'], seniority: 'manager', sort: 'newest', page: 2 });
  assert.deepEqual(body(), {
    page: 2, keyword: 'داده', location_slugs: ['tehran'], work_type: 'remote', employment_slugs: ['Full-Time-employment-type'],
    category_slugs: ['sales-business-development', 'field-sales'], industry_slugs: ['pharmaceuticals'], seniority_slugs: ['Manager-seniority'],
    sort_by: 'lived_at', sort_order: 'desc',
  });
  assert.equal(r.total, 62);
  assert.equal(r.pageSize, 30);
  assert.ok(r.warnings.some((w) => w.includes('فروش')), 'names the categories it used');
});

test('a city is searched through its province, then kept to that city, and says so', async () => {
  const { it, body } = make();
  const r = await it.search({ city: 'کرج' }, async () => 'البرز');
  assert.deepEqual(body()?.location_slugs, ['alborz']);
  assert.deepEqual(r.jobs.map((j) => j.siteJobId), ['9002']);
  assert.match(r.warnings.join(' '), /البرز/);
});

test('filters the site lacks are named; the ones that would mislead leave the site out without a request', async () => {
  const { it, calls } = make();
  const r = await it.search({ experienceYears: 3, minSalaryMillionToman: 50, postedWithinDays: 7 });
  assert.equal(r.warnings.length, 3);
  for (const q of [{ benefits: ['loan' as const] }, { militaryService: true }, { disabilityFriendly: true }, { publicSector: true }, { categories: ['ناموجود'] }]) {
    const before = calls.filter((c) => c.url.includes('search-by-slug')).length;
    const s = await it.search(q);
    assert.equal(s.jobs.length, 0);
    assert.equal(s.total, null);
    assert.match(s.warnings.join(' '), /کنار گذاشته شد/);
    assert.equal(calls.filter((c) => c.url.includes('search-by-slug')).length, before);
  }
});

test('a missing ad says it is gone', async () => {
  const { it } = make();
  await assert.rejects(() => it.getJob('404'), /پیدا نشد/);
});

test('similar jobs share the category and province and leave out the ad itself', async () => {
  const { it, body } = make();
  const s = await it.similar('9001');
  assert.deepEqual(body()?.category_slugs, ['software-development-programming-artificial-intelligence']);
  assert.deepEqual(body()?.location_slugs, ['tehran']);
  assert.ok(!s.some((j) => j.siteJobId === '9001'));
  assert.equal(s.length, 3);
});

test('کارشناس means the same level here as on Jobvision, not کارشناس ارشد', async () => {
  const { it, calls } = make();
  const slugs: Record<string, unknown> = {};
  for (const s of ['intern', 'junior', 'specialist', 'senior', 'manager', 'executive'] as const) {
    await it.search({ seniority: s });
    slugs[s] = (calls.filter((c) => c.url.includes('search-by-slug')).at(-1)!.body as { seniority_slugs: string[] }).seniority_slugs[0];
  }
  assert.deepEqual(slugs, {
    intern: 'student-fresh-graduate', junior: 'junior-professional', specialist: 'junior-professional', senior: 'experienced-professional', manager: 'Manager-seniority', executive: 'top-management-director',
  });
});
