import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeFetch } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { CompanyDirectory } from '../src/companies/directory.ts';

type Routes = Parameters<typeof fakeFetch>[0];
const J = (data: unknown) => ({ body: JSON.stringify({ isSuccess: true, data }) });
const U1 = '11111111-1111-4111-8111-111111111111';
const jv = (companyId: number, fa: string, en: string, score: object = {}) => ({ companyId, title: { titleFa: fa, titleEn: en }, countOfJobPost: 5, companyScore: { totalScore: 4.0516, scoreOfCompanyReview: 3.68, scoreOfCultureAndValues: 3.98, scoreOfSeniorManagement: null, rank: 79, ...score }, companyUrl: `/companies/${companyId}/x` });
const it = (uuid: string, fa: string, en: string, rate: string, n: string) => ({ uuid, position_count: '5', rate, review_count: n, brand_data: { slug: 'x-co', name_fa: fa, name_en: en, phone_number: '021000' } });
const REVIEW = { id: 1, overall_rate: '3.0', recommend: '1', about: 'تیم خوب', challenge: '.', created_at: '2024-10-06T07:10:29.000000Z', reviewer: { former_employee: '1', job_title: 'Analyst', job_title_farsi: 'تحلیلگر' }, culture_and_value_rate: '3', salary_and_benefit_rate: '1', helpful_count: '2', brand: { phone_number: '021000' } };
const ROUTES: Routes = [
  [/GetListOfFilteredCompaniesSummaries/, J({ totalCount: 2, companies: [jv(412, 'دیجی نمونه', 'DigiSample'), jv(413, 'دیجی نمونه یار', 'digisampleyar')] })],
  [/GetFilteredCompanySummaryCard\?companyId=412/, J(jv(412, 'دیجی نمونه', 'DigiSample'))],
  [/GetCompanyInterviewFeedbackGeneralInfo/, J({ countOfFeedback: 173, countOfQuestions: 1, score: { title: 'عالی', value: 4.78 }, difficulty: { title: 'سخت', value: 4.08 }, duration: '4 روز ', mostFrequentEvaluations: [{ title: 'مصاحبه حضوری', count: 126 }] })],
  [/GetListOfCompanyInterviewFeedback/, J({ recordCount: 173, data: [{ jobPostTitle: 'تحلیلگر', participationTimeStr: 'پاییز 1405', score: 4, scoreReason: 'محترمانه بود.', isPositive: true, evaluationTypes: ['مصاحبه آنلاین'], difficultyLevelTitle: 'آسان', duration: 'کمتر از یک هفته' }] })],
  [/GetCompanyInterviewQuestions/, J({ recordCount: 1, data: [{ jobPostTitle: 'تحلیلگر', question: 'چرا ما؟', answer: ' ', participationTimeStr: 'بهار 1405' }] })],
  [/candidate\/brand\?.*search=DigiSample/i, { body: JSON.stringify({ data: [it(U1, 'دیجی‌‌نمونه', 'DigiSample', '3.674781', '479')] }) }],
  [/candidate\/brand\?/, { body: JSON.stringify({ data: [it('22222222-2222-4222-8222-222222222222', 'آکادمی دیجی نمونه', 'sample academy', '0.000000', '2')] }) }],
  [new RegExp(`brand/${U1}/reviews`), { body: JSON.stringify({ total: 12, data: [REVIEW] }) }],
  [new RegExp(`brand/${U1}/review-score-chart`), { body: JSON.stringify({ total_count: 479, total_average: '3.7' }) }],
  [new RegExp(`brand/${U1}$`), { body: JSON.stringify({ uuid: U1, name_fa: 'دیجی‌‌نمونه', name_en: 'DigiSample', phone_number: '021000' }) }],
];
function make(routes: Routes = ROUTES) {
  const { fetchImpl, calls } = fakeFetch(routes);
  return { dir: new CompanyDirectory(new HttpClient({ fetchImpl, minIntervalMs: 0 })), calls };
}

test('an exact name gives both sites: rating with its count, open ads, interviews and reviews', async () => {
  const { dir } = make();
  const r = await dir.profile('دیجی نمونه');
  assert.ok(r.jobvision?.found && r.irantalent?.found);
  assert.equal(r.jobvision.rating.overall, 4.05);
  assert.equal(r.jobvision.openAds, 5);
  assert.equal(r.jobvision.url, 'https://jobvision.ir/companies/412');
  assert.deepEqual(r.jobvision.rating.criteria, { culture: 3.98 });
  assert.equal(r.jobvision.interviews?.count, 173);
  assert.equal(r.jobvision.interviews?.questions[0]!.question, 'چرا ما؟');
  assert.equal(r.irantalent.rating.overall, 3.67);
  assert.equal(r.irantalent.rating.count, 479);
  assert.equal(r.irantalent.textReviews, 12);
  assert.equal(r.irantalent.reviews[0]!.pros, 'تیم خوب');
  assert.equal(r.irantalent.reviews[0]!.cons, null, 'a lone dot is not a text');
  assert.ok(!JSON.stringify(r).includes('021000'), 'phone numbers are not passed on');
});

test('IranTalent is asked again by the English name when the Persian one finds no exact match', async () => {
  const { dir, calls } = make();
  await dir.profile('دیجی نمونه');
  assert.equal(calls.filter((c) => /candidate\/brand\?/.test(c.url)).length, 2);
});

test('an inexact name returns candidates with a pick value and reads nobody else\'s reviews', async () => {
  const { dir, calls } = make();
  const r = await dir.profile('نمونه یار');
  assert.ok(r.jobvision && !r.jobvision.found);
  assert.deepEqual(r.jobvision.candidates, [{ name: 'دیجی نمونه یار', pick: 'jobvision:413' }]);
  assert.ok(!calls.some((c) => /reviews|InterviewFeedback/.test(c.url)));
});

test('a pick or a company link opens exactly that company on that site', async () => {
  const { dir } = make();
  const a = await dir.profile('jobvision:412');
  assert.ok(a.jobvision?.found && a.irantalent === null);
  const b = await dir.profile(`https://www.irantalent.com/company/x-co/${U1}/reviews`);
  assert.ok(b.irantalent?.found && b.jobvision === null);
  assert.equal(b.irantalent.rating.count, 479);
  assert.equal(b.irantalent.rating.overall, 3.7);
});

test('a zero rating means not rated yet', async () => {
  const none: Routes = [[/GetListOfFilteredCompaniesSummaries/, J({ companies: [jv(1, 'کوچک', 'small', { totalScore: 0, scoreOfCultureAndValues: null, scoreOfCompanyReview: null })] })], [/GetCompanyInterviewFeedbackGeneralInfo/, J({ countOfFeedback: 0, countOfQuestions: 0, score: { title: 'داده کافی وجود ندارد', value: 0 }, difficulty: null })], [/candidate\/brand\?/, { body: JSON.stringify({ data: [it(U1, 'کوچک', 'small', '0.000000', '2')] }) }], ...ROUTES];
  const r = await make(none).dir.profile('کوچک');
  assert.ok(r.jobvision?.found && r.irantalent?.found);
  assert.equal(r.jobvision.rating.overall, null);
  assert.equal(r.jobvision.interviews, null);
  assert.equal(r.irantalent.rating.overall, null);
  assert.equal(r.irantalent.rating.count, 2);
});

test('one site failing does not hide the other', async () => {
  const { dir } = make([[/candidateapi/, { status: 403, body: 'no' }], ...ROUTES]);
  const r = await dir.profile('DigiSample');
  assert.ok(r.irantalent?.found);
  assert.equal(r.jobvision, null);
  assert.match(r.errors.join(' '), /403/);
});
