import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { jalaliToGregorian, renderResumeHtml, htmlToPdf, type RenderInput } from '../src/resume/render.ts';

test('Jalali dates convert to Gregorian for English resumes', () => {
  assert.deepEqual(jalaliToGregorian(1401, 3, 1), { y: 2022, m: 5, d: 22 });
  assert.deepEqual(jalaliToGregorian(1403, 1, 1), { y: 2024, m: 3, d: 20 });
  assert.deepEqual(jalaliToGregorian(1399, 12, 30), { y: 2021, m: 3, d: 20 });
});

const INPUT: RenderInput = {
  language: 'fa',
  contact: { name: 'مریم نمونه', email: 'm@example.com', phone: '09120000000', linkedin: null, city: 'تهران' },
  headline: 'برنامه‌نویس پایتون',
  summary: 'متن <script>alert(1)</script> خلاصه',
  skills: ['Python', 'Django'],
  experiences: [{ ref: 'x', company: 'شرکت الف', role: 'توسعه‌دهنده', start: '1401/03', end: null, current: true, bullets: ['طراحی API'], source: { company: 'شرکت الف', role: 'توسعه‌دهنده' } }],
  educations: [{ ref: 'y', field: 'مهندسی کامپیوتر', institute: 'دانشگاه نمونه', level: 'کارشناسی', start: 1394, end: 1398, ongoing: false }],
  languages: [{ name: 'انگلیسی', level: 'متوسط' }],
};

test('a Persian resume is right-to-left, with the font embedded, contact details and escaped text', () => {
  const html = renderResumeHtml(INPUT);
  assert.match(html, /<html lang="fa" dir="rtl">/);
  assert.match(html, /@font-face/);
  assert.match(html, /m@example\.com/);
  assert.match(html, /۱۴۰۱\/۰۳ تا اکنون/);
  assert.ok(!html.includes('<script>alert'));
  assert.match(html, /&lt;script&gt;/);
});

test('an English resume is left-to-right with Gregorian dates', () => {
  const html = renderResumeHtml({ ...INPUT, language: 'en', headline: 'Python Developer', contact: { ...INPUT.contact, name: 'Maryam Sample' } });
  assert.match(html, /<html lang="en" dir="ltr">/);
  assert.match(html, /June 2022 – Present/);
  assert.match(html, /2015 – 2019/);
});

test('the PDF is written with the installed Chrome', { skip: !existsSync('/Applications/Google Chrome.app') && 'no Chrome' }, async () => {
  const out = join(mkdtempSync(join(tmpdir(), 'pdf-')), 'r.pdf');
  const r = await htmlToPdf(renderResumeHtml(INPUT), out);
  assert.equal(readFileSync(out).subarray(0, 5).toString(), '%PDF-');
  assert.ok(statSync(out).size > 5000);
  assert.equal(r.pages, 1);
});

test('a line mostly in the other script is isolated with that direction; a mixed sentence in the document language is not', () => {
  const html = renderResumeHtml({ ...INPUT, language: 'en', headline: 'Python Developer' });
  assert.match(html, /<li><bdi dir="rtl">طراحی API<\/bdi><\/li>/);
  assert.match(html, /<strong><bdi dir="rtl">توسعه‌دهنده<\/bdi><\/strong>/);
  assert.match(html, /<div class="org"><bdi dir="rtl">شرکت الف<\/bdi><\/div>/);
  assert.ok(!html.includes('dir="auto"'));
  const fa = renderResumeHtml({ ...INPUT, experiences: [{ ...INPUT.experiences[0]!, company: 'Sample Shop', bullets: ['Django REST API برای کاربران طراحی کردم'] }] });
  assert.match(fa, /<div class="org"><bdi dir="ltr">Sample Shop<\/bdi><\/div>/);
  assert.match(fa, /<li>Django REST API برای کاربران طراحی کردم<\/li>/);
});
