import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderFitReport } from '../src/fit/report.ts';
import type { FitResult } from '../src/fit/types.ts';

const RESULT: FitResult = {
  job: { site: 'jobvision', id: '1', title: 'سرپرست <b>توسعه</b>', company: 'شرکت نمونه', url: 'https://jobvision.ir/jobs/1' },
  score: 45, rawScore: 52, cap: { value: 65, reason: '۲ نیازمندی ضروری در رزومه دیده نمی‌شود' },
  meaning: 'این عدد پوشش نیازمندی‌های آگهی با رزومه‌ی شماست، نه شانس استخدام یا رتبه‌ی شما بین متقاضیان.',
  dimensions: [
    { key: 'skill', label: 'مهارت‌ها', weight: 69.1, weightSource: 'employer', score: 55.9, counts: { met: 2, partial: 1, missing: 1, unknown: 0 } },
    { key: 'experience', label: 'سابقه و ارشدیت', weight: 30.9, weightSource: 'employer', score: 0, counts: { met: 0, partial: 0, missing: 1, unknown: 0 } },
  ],
  requirements: [
    { quote: 'Python', label: 'Python', category: 'skill', importance: 'must', status: 'met', scored: true, evidence: [{ type: 'skill', ref: 'Python', text: 'Python' }] },
    { quote: 'Docker', label: 'Docker', category: 'skill', importance: 'must', status: 'missing', scored: true, evidence: [] },
    { quote: '<script>alert(1)</script> حداقل 7 سال', label: '۷ سال', category: 'experience', importance: 'must', status: 'missing', statusGiven: 'met', scored: true, evidence: [], minYears: 7, years: 3.3 },
    { quote: 'پایان خدمت', label: 'نظام وظیفه', category: 'condition', importance: 'must', status: 'unknown', scored: false, evidence: [] },
  ],
  gaps: ['Docker', '۷ سال'], strengths: ['Python'],
  questions: [{ label: 'نظام وظیفه', quote: 'پایان خدمت', kind: 'condition', ask: 'خودتان بررسی کنید.' }],
  flags: [{ kind: 'years_from_dates', label: '۷ سال', message: 'از روی تاریخ‌ها 3.3 سال حساب شد (لازم: 7).' }],
  employerWeights: { used: 68, total: 68, unscoredCriteria: [] },
};

test('the report is a self-contained RTL page with no scripts and escaped ad text', () => {
  const html = renderFitReport(RESULT);
  assert.match(html, /<html lang="fa" dir="rtl">/);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /<b>توسعه<\/b>/);
  assert.doesNotMatch(html, /https?:\/\/(?!jobvision\.ir\/jobs\/1)[^"' ]+\.(js|css)/);
});

test('the report shows the score, the cap, the meaning and every requirement in a table', () => {
  const html = renderFitReport(RESULT);
  assert.match(html, />۴۵</);
  assert.match(html, /۶۵/);
  assert.ok(html.includes(RESULT.meaning));
  assert.equal((html.match(/<tr class="req/g) ?? []).length, 4);
  for (const w of ['دارید', 'ندارید', 'نامعلوم']) assert.ok(html.includes(w), w);
  assert.match(html, /۳٫۳/);
});

test('statuses are never shown by colour alone: each block has a word in its tooltip and the bar has an accessible name', () => {
  const html = renderFitReport(RESULT);
  const segs = html.match(/<div class="seg [a-z]+"[^>]*>/g) ?? [];
  assert.ok(segs.length >= 3);
  for (const sg of segs) assert.match(sg, /title="(دارید|تا حدی|ندارید|نامعلوم): /);
  assert.match(html, /role="img" aria-label="[^"]+"/);
});

test('a long evidence list folds away, dates use Persian digits, and the table scrolls on a narrow screen', () => {
  const many = { ...RESULT, requirements: [{ ...RESULT.requirements[2]!, evidence: Array.from({ length: 6 }, (_, i) => ({ type: 'experience' as const, ref: `jobvision:exp:${i}`, text: `نقش ${i}، شرکت (1402/06 تا اکنون)` })) }] };
  const html = renderFitReport(many);
  assert.match(html, /<details><summary>۶ سابقه<\/summary>/);
  assert.match(html, /۱۴۰۲\/۰۶/);
  assert.match(html, /<div class="scroll"><table>/);
});

test('the model\'s short summary is shown under the score, escaped, and partial must-haves become interview preparation', () => {
  const withPartial: FitResult = {
    ...RESULT,
    summary: 'رزومه‌ی شما در Python قوی است <img src=x>',
    requirements: [...RESULT.requirements, { quote: 'FastAPI', label: 'FastAPI', category: 'skill', importance: 'must', status: 'partial', scored: true, evidence: [{ type: 'skill', ref: 'Django', text: 'Django' }], note: 'Django دارید' }],
  };
  const html = renderFitReport(withPartial);
  assert.match(html, /رزومه‌ی شما در Python قوی است &lt;img/);
  assert.match(html, /برای مصاحبه آماده شوید/);
  assert.match(html, /<li><strong>(?:(?!<\/li>).)*FastAPI(?:(?!<\/li>).)*<\/strong>: (?:(?!<\/li>).)*Django(?:(?!<\/li>).)* دارید/);
  assert.doesNotMatch(renderFitReport(RESULT), /برای مصاحبه آماده شوید/);
});

test('every status count is printed in the legend, so a block too narrow for its number still has one', () => {
  const one = { ...RESULT.requirements[0]! };
  const html = renderFitReport({ ...RESULT, requirements: [...Array.from({ length: 12 }, () => one), { ...one, status: 'partial' as const }] });
  assert.match(html, /<\/i>دارید ۱۲<\/span>/);
  assert.match(html, /<\/i>تا حدی ۱<\/span>/);
});

test('the two lists next to each other start at the same height', () => {
  assert.match(renderFitReport(RESULT), /\.two section\+section\{margin-top:0\}/);
});
