import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HttpClient } from '../src/http.ts';
import { matchCompany, parseCompanyPage, slugFromInput, TajrobewikiClient } from '../src/companies/tajrobewiki.ts';
import { fakeFetch, fixture } from './helpers.ts';

const SLUGS = ['علی-بابا', 'شرکت-نمونه', 'سایت-اینترنتی-دیوار', 'اسنپ', 'اسنپ-فود', 'کافه-بازار', 'گروه-مدلل-نمونه', 'هلدینگ-mhs'];

test('a company name matches its slug across spaces, ZWNJ, hyphens and Arabic letters', () => {
  assert.equal(matchCompany('علی‌بابا', SLUGS).exact, 'علی-بابا');
  assert.equal(matchCompany('علي بابا', SLUGS).exact, 'علی-بابا');
  assert.equal(matchCompany('هلدینگ MHS', SLUGS).exact, 'هلدینگ-mhs');
  assert.equal(matchCompany('اسنپ', SLUGS).exact, 'اسنپ');
});

test('an inexact name is never picked silently: it returns candidates only', () => {
  const r = matchCompany('دیوار', SLUGS);
  assert.equal(r.exact, null);
  assert.deepEqual(r.candidates, ['سایت-اینترنتی-دیوار']);
  const p = matchCompany('پارس تجارت (گروه مدلل)', SLUGS);
  assert.equal(p.exact, null);
  assert.deepEqual(p.candidates, ['گروه-مدلل-نمونه']);
  assert.deepEqual(matchCompany('شرکتی که نیست', SLUGS), { exact: null, candidates: [] });
});

test('a Tajrobewiki company link is read as its slug', () => {
  assert.equal(slugFromInput('https://tajrobewiki.com/companies/%D8%B9%D9%84%DB%8C-%D8%A8%D8%A7%D8%A8%D8%A7?expPage=2#x'), 'علی-بابا');
  assert.equal(slugFromInput('علی بابا'), null);
});

test('a company page gives the rating with its count, criteria, histogram, recommend share and totals', () => {
  const r = parseCompanyPage(fixture('tajrobewiki/company.html'), 'شرکت-نمونه');
  assert.equal(r.company.name, 'شرکت نمونه');
  assert.equal(r.company.website, 'http://example.com');
  assert.equal(r.company.size, '۵۱ تا ۲۰۰ نفر');
  assert.equal(r.company.url, 'https://tajrobewiki.com/companies/%D8%B4%D8%B1%DA%A9%D8%AA-%D9%86%D9%85%D9%88%D9%86%D9%87');
  assert.equal(r.rating.average, 2.4);
  assert.equal(r.rating.count, 5);
  assert.equal(r.rating.criteria!.workLifeBalance, 3);
  assert.deepEqual(r.rating.distribution, { '5': 1, '4': 0, '3': 1, '2': 1, '1': 2 });
  assert.equal(r.rating.recommendPercent, 20);
  assert.deepEqual(r.totals, { all: 23, work: 5, interview: 18 });
});

test('experiences carry their own link, dates, details and the long text stored apart', () => {
  const r = parseCompanyPage(fixture('tajrobewiki/company.html'), 'شرکت-نمونه');
  assert.equal(r.experiences.length, 4);
  const [work, interview, current, second] = r.experiences;
  assert.equal(work!.type, 'work');
  assert.equal(work!.url, 'https://tajrobewiki.com/experiences/%D8%B4%D8%B1%DA%A9%D8%AA-%D9%86%D9%85%D9%88%D9%86%D9%87-%DA%A9%D8%A7%D8%B1-%D8%AE%D9%88%D8%A8');
  assert.deepEqual(work!.work, { status: 'former', from: '1402/03', to: '1403/08' });
  assert.deepEqual(work!.pros, ['تیم خوب']);
  assert.equal(work!.ratings!.workLifeBalance, 4);
  assert.equal(work!.published, '2026-06-27');
  assert.equal(interview!.published, null, 'dateUnknown: the publish time is not the review date');
  assert.deepEqual(interview!.interview, { when: '1405/03', result: 'no_offer', difficulty: 'hard' });
  assert.match(interview!.text, /^فرایند مصاحبه دو مرحله داشت\./);
  assert.match(interview!.text, /دو هفته بعد گفتند\.$/);
  assert.deepEqual(current!.work, { status: 'current', from: '1404/01', to: null });
  assert.equal(second!.text, 'مصاحبه‌ی دوم کوتاه بود.\nسؤال‌ها درباره‌ی پروژه‌های قبلی بود.', 'a long text stored right after another one, with no line break between them');
});

test('reviewer identity is never returned and control or direction-override characters are removed', () => {
  const r = parseCompanyPage(fixture('tajrobewiki/company.html'), 'شرکت-نمونه');
  const text = JSON.stringify(r);
  assert.doesNotMatch(text, /نام واقعی/);
  assert.doesNotMatch(r.experiences[2]!.text, /[\u0007‮]/);
});

test('caveats name a small sample, former-only work reviews and that the rating covers work reviews only', () => {
  const r = parseCompanyPage(fixture('tajrobewiki/company.html'), 'شرکت-نمونه');
  const all = r.caveats.join(' | ');
  assert.match(all, /۵ امتیاز/);
  assert.match(all, /ناشناس/);
  assert.match(all, /تجربه‌های کاری/);
});

function client() {
  const { fetchImpl, calls } = fakeFetch([
    [/sitemap\.xml$/, { body: fixture('tajrobewiki/sitemap.xml'), contentType: 'application/xml' }],
    [/sitemap-companies-1\.xml$/, { body: fixture('tajrobewiki/sitemap-companies-1.xml'), contentType: 'application/xml' }],
    [/sitemap-companies-2\.xml$/, { body: fixture('tajrobewiki/sitemap-companies-2.xml'), contentType: 'application/xml' }],
    [/companies\/%D8%B4%D8%B1%DA%A9%D8%AA-%D9%86%D9%85%D9%88%D9%86%D9%87\?/, { body: fixture('tajrobewiki/company.html'), contentType: 'text/html' }],
  ]);
  return { c: new TajrobewikiClient({ http: new HttpClient({ fetchImpl, minIntervalMs: 0 }) }), calls };
}

test('reviews are read through the sitemap and the company page, with type, sort and page in the link', async () => {
  const { c, calls } = client();
  const r = await c.getReviews('شرکت نمونه', { type: 'interview', sort: 'newest', page: 2 });
  assert.equal(r.found, true);
  if (!r.found) return;
  assert.equal(r.company.name, 'شرکت نمونه');
  const page = calls.find((x) => x.url.includes('/companies/'))!.url;
  assert.match(page, /expType=interview/);
  assert.match(page, /expSort=newest/);
  assert.match(page, /expPage=2/);
  assert.ok(calls.some((x) => x.url.endsWith('sitemap-companies-2.xml')), 'every company sitemap is read');
  assert.ok(!calls.some((x) => /\/api\/|\/search|sitemap-experiences|sitemap-static/.test(x.url)));
});

test('an inexact name returns candidates with links and fetches no company page', async () => {
  const { c, calls } = client();
  const r = await c.getReviews('دیوار');
  assert.equal(r.found, false);
  if (r.found) return;
  assert.deepEqual(r.candidates, [{ name: 'سایت اینترنتی دیوار', slug: 'سایت-اینترنتی-دیوار', url: 'https://tajrobewiki.com/companies/%D8%B3%D8%A7%DB%8C%D8%AA-%D8%A7%DB%8C%D9%86%D8%AA%D8%B1%D9%86%D8%AA%DB%8C-%D8%AF%DB%8C%D9%88%D8%A7%D8%B1' }]);
  assert.ok(!calls.some((x) => x.url.includes('/companies/')));
});

test('a company page that is gone says the company is not on Tajrobewiki', async () => {
  const { c } = client();
  await assert.rejects(() => c.getReviews('علی بابا'), /ویکی‌تجربه/);
});

test('a very long review is cut and points to its link for the rest', () => {
  const html = fixture('tajrobewiki/company.html').replace('تیم خوبی بود ولی حقوق دیر پرداخت می‌شد.', 'الف '.repeat(800));
  const r = parseCompanyPage(html, 'شرکت-نمونه');
  assert.ok(r.experiences[0]!.text.length < 1600);
  assert.match(r.experiences[0]!.text, /ادامه در لینک\)$/);
});

test('a name found only inside parentheses is a candidate, never an exact match', () => {
  const r = matchCompany('شرکت فلان (اسنپ)', SLUGS);
  assert.equal(r.exact, null);
  assert.ok(r.candidates.includes('اسنپ'));
});

test('two companies that fold to the same name both come back as candidates', () => {
  const r = matchCompany('تپسی', [...SLUGS, 'تپسی', 'تپ-سی']);
  assert.equal(r.exact, null);
  assert.deepEqual(r.candidates.slice(0, 2), ['تپسی', 'تپ-سی']);
});

test('candidates come from whole words, not letters inside a word', () => {
  const slugs = ['کیان', 'فیتو', 'اکسون-ویژن', 'جاباما', 'ایمن-بام-آسیا', 'هنری', 'اک-تک', 'گروه-خدمات-بازار-سرمایه-کاریزما', 'هایپراستار', 'اسنپ'];
  assert.deepEqual(matchCompany('شرکت سپیدماکیان', slugs).candidates, []);
  assert.deepEqual(matchCompany('مرکز پژوهش کیفیت و بهره وری پارسیان', slugs).candidates, []);
  assert.deepEqual(matchCompany('آکسو', slugs).candidates, []);
  assert.deepEqual(matchCompany('باما', slugs).candidates, []);
  assert.deepEqual(matchCompany('موسسه فرهنگی هنری شهد', slugs).candidates, [], 'a single word in the middle of a longer name is not enough');
  assert.deepEqual(matchCompany('اک تک تکنولوژی کیش', slugs).candidates, ['اک-تک']);
  assert.deepEqual(matchCompany('کاریزما', slugs).candidates, ['گروه-خدمات-بازار-سرمایه-کاریزما']);
  assert.deepEqual(matchCompany('هایپرمارکتهای ماف پارس - هایپراستار', slugs).candidates, ['هایپراستار']);
  assert.deepEqual(matchCompany('اسنپ مارکت', slugs).candidates, ['اسنپ']);
});

test('a company with experiences but no ratings says so instead of giving an average', () => {
  const html = fixture('tajrobewiki/company.html').replace(/"ratingValue":\s*2\.4,\s*"ratingCount":\s*5/, '"ratingValue":0,"ratingCount":0');
  assert.notEqual(html, fixture('tajrobewiki/company.html'), 'the fixture was changed');
  const r = parseCompanyPage(html, 'شرکت-نمونه');
  assert.equal(r.rating.average, null);
  assert.equal(r.rating.count, 0);
  const all = r.caveats.join(' | ');
  assert.match(all, /امتیازی ثبت نشده/);
  assert.doesNotMatch(all, /۰ امتیاز است/);
});
