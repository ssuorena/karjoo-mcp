import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixture, fixtureJson } from './helpers.ts';
import {
  mapJvProfile, mapJvApplications, mapJvNotifications, mapJvSavedSearches, mapJvCvViews,
  parseJbProfile, parseJbApplications, mapJbNotifications,
} from '../src/account/mappers.ts';

const jv = (name: string) => fixtureJson(`account/jv-${name}.json`).data;

test('Jobvision resume becomes one profile with skills, jobs, education, languages and gaps', () => {
  const p = mapJvProfile(jv('mycv'), jv('progress'));
  assert.equal(p.site, 'jobvision');
  assert.equal(p.fullName, 'مریم نمونه');
  assert.equal(p.headline, 'توسعه‌دهنده بک‌اند در شرکت الف');
  assert.equal(p.about, 'برنامه‌نویس پایتون با تمرکز روی API');
  assert.equal(p.city, 'تهران');
  assert.equal(p.totalExperienceYears, 4.5);
  assert.deepEqual(p.skills, [
    { name: 'Python', level: 'پیشرفته' },
    { name: 'Docker', level: 'متوسط' },
    { name: 'Django', level: null },
    { name: 'کار تیمی', level: null },
  ]);
  assert.deepEqual(p.experiences[0], { ref: 'jobvision:exp:0', company: 'شرکت الف', role: 'توسعه‌دهنده بک‌اند', start: '1401/03', end: null, current: true, description: 'طراحی سرویس پرداخت', en: { company: 'A Co', role: 'Backend Developer' } });
  assert.equal(p.experiences[1]!.ref, 'jobvision:exp:1');
  assert.equal(p.experiences[1]!.company, 'B Co');
  assert.equal(p.experiences[1]!.role, 'Junior Developer');
  assert.equal(p.experiences[1]!.end, '1401/02');
  assert.deepEqual(p.educations[0], { ref: 'jobvision:edu:0', field: 'مهندسی کامپیوتر', institute: 'دانشگاه نمونه', level: 'کارشناسی', start: 1394, end: 1398, ongoing: false, en: { field: 'Computer Engineering', institute: null, level: 'Bachelor' } });
  assert.deepEqual(p.languages, [{ name: 'انگلیسی', level: 'متوسط', en: { name: 'English', level: 'Intermediate' } }]);
  assert.equal(p.completion.percent, 95);
  assert.equal(p.completion.percentEnglish, 60);
  assert.deepEqual(p.completion.gaps, ['درباره من', 'دانشگاه نمونه: معدل']);
  assert.deepEqual(p.completion.gapsEnglish, ['توسعه‌دهنده بک‌اند: عنوان شغلی (انگلیسی)']);
  assert.equal(p.lastUpdated, '۲۲ آذر ۱۴۰۵');
});

test('the profile leaves out phone, email, address, LinkedIn and birth date', () => {
  for (const p of [mapJvProfile(jv('mycv'), jv('progress')), parseJbProfile(fixture('account/jb-cv-builder.html'))]) {
    const s = JSON.stringify(p);
    for (const secret of ['0912', '021', 'example.com', 'linkedin', '1995', 'خیابان']) assert.ok(!s.includes(secret), `${p.site} leaked ${secret}`);
  }
});

test('Jobvision applications carry the site status, a normalized status and whether the employer saw them', () => {
  const [a, b] = mapJvApplications(jv('applications-closed').result);
  assert.deepEqual(a, {
    site: 'jobvision', id: '9001', jobId: '501', jobTitle: 'برنامه‌نویس پایتون', company: 'شرکت ج',
    status: 'closed', statusText: 'بسته شده', appliedAt: '1405/07/10', seenByEmployer: true, seenAt: '1405/07/11',
    rejectionReason: null, newMessages: null, jobUrl: 'https://jobvision.ir/jobs/501', detailsUrl: null,
  });
  assert.equal(b!.status, 'rejected');
  assert.equal(b!.seenByEmployer, false);
  assert.equal(b!.rejectionReason, 'عدم تطابق سابقه');
});

test('Jobvision notifications get Tehran time and absolute links', () => {
  const [n1, n2] = mapJvNotifications(jv('notifications').data);
  assert.deepEqual(n1, { site: 'jobvision', id: '7001', title: 'رزومه شما مشاهده شد', text: 'شرکت ج رزومه شما را دید.', link: 'https://jobvision.ir/candidate/applications', read: false, createdAt: '2026-12-13T09:30:00.123+03:30', when: '۲۲ آذر', kind: '3' });
  assert.equal(n2!.link, 'https://jobvision.ir/landing/x');
  assert.equal(n2!.read, true);
});

test('Jobvision saved searches list name, filters and whether alerts are on', () => {
  assert.deepEqual(mapJvSavedSearches(jv('saved-search')), [
    { site: 'jobvision', id: '1749332', name: 'پایتون دورکاری', alertsOn: true, keyword: 'python', filters: { isRemote: true }, createdAt: '2026-11-01T10:00:00+03:30' },
  ]);
});

test('Jobvision resume views list companies, with unnamed ones kept as unnamed', () => {
  const v = mapJvCvViews(jv('cvview'));
  assert.equal(v.viewsLastQuarterFromApplications, 1);
  assert.equal(v.viewsLastYearFromResumeBank, 2);
  assert.deepEqual(v.companies, [
    { company: 'شرکت ج', industry: 'فناوری اطلاعات', viewedAt: '2026-12-01T10:00:00+03:30' },
    { company: null, industry: null, viewedAt: '2026-11-20T10:00:00+03:30' },
  ]);
});

test('Jobinja resume is read from the base64 state in the resume builder page', () => {
  const p = parseJbProfile(fixture('account/jb-cv-builder.html'));
  assert.equal(p.site, 'jobinja');
  assert.equal(p.fullName, 'مریم نمونه');
  assert.equal(p.headline, 'برنامه‌نویس پایتون');
  assert.equal(p.about, null);
  assert.equal(p.city, 'تهران');
  assert.deepEqual(p.skills, [{ name: 'Python', level: null }, { name: 'Django', level: null }]);
  assert.deepEqual(p.experiences[0], { ref: 'jobinja:exp:0', company: 'شرکت الف', role: 'توسعه‌دهنده بک‌اند', start: '1401/03', end: null, current: true, description: 'طراحی API' });
  assert.equal(p.experiences[1]!.end, '1400/12');
  assert.deepEqual(p.educations[0], { ref: 'jobinja:edu:0', field: 'مهندسی کامپیوتر', institute: 'دانشگاه نمونه', level: 'کارشناسی', start: 1394, end: 1398, ongoing: false });
  assert.deepEqual(p.languages, [{ name: 'انگلیسی', level: 'advanced' }]);
  assert.equal(p.completion.percent, 70);
  assert.deepEqual(p.completion.gaps, ['درباره‌ی خود بنویسید', 'حداقل ۱۰ مهارت اضافه کنید']);
});

test('a resume page without the expected state is an error, not an empty profile', () => {
  assert.throws(() => parseJbProfile('<html><body>login</body></html>'), /ساختار/);
});

test('Jobinja applications come from the state in the applied page, with tracking stripped from job links', () => {
  const r = parseJbApplications(fixture('account/jb-applied.html'));
  assert.equal(r.total, 3);
  assert.equal(r.lastPage, 1);
  assert.deepEqual(r.counts, { sent: 1, reviewed: 1, interview_accepted: 1 });
  assert.deepEqual(r.items[0], {
    site: 'jobinja', id: 'SHbqD', jobId: 'a/AbC1', jobTitle: 'برنامه‌نویس پایتون', company: 'شرکت الف',
    status: 'reviewed', statusText: 'بررسی‌شده', appliedAt: '۲۰ آذر ۱۴۰۵', seenByEmployer: true, seenAt: null,
    rejectionReason: null, newMessages: 0, jobUrl: 'https://jobinja.ir/companies/a/jobs/AbC1', detailsUrl: 'https://jobinja.ir/jobs/applied/SHbqD',
  });
  assert.equal(r.items[1]!.status, 'sent');
  assert.equal(r.items[1]!.seenByEmployer, false);
  assert.equal(r.items[1]!.company, 'B Co');
  assert.equal(r.items[1]!.newMessages, 2);
  assert.equal(r.items[2]!.status, 'interview');
  assert.equal(r.items[2]!.jobUrl, null);
});

test('an applied page without the list state is an error, not zero applications', () => {
  assert.throws(() => parseJbApplications('<html><body>نتیجه‌ای نیست</body></html>'), /ساختار/);
});

test('Jobinja notifications', () => {
  const [a, b] = mapJbNotifications(fixtureJson('account/jb-notifications.json'));
  assert.deepEqual(a, { site: 'jobinja', id: '47306666', title: null, text: 'وضعیت درخواست شما برای «برنامه‌نویس پایتون» به «بررسی‌شده» تغییر کرد.', link: 'https://jobinja.ir/jobs/applied/SHbqD', read: false, createdAt: null, when: '۲ ساعت پیش', kind: 'application_status_change' });
  assert.equal(b!.read, true);
});

test('Jobvision status labels map by meaning, as the site words them', () => {
  const row = (id: number, titleFa: string, isSeen = true) => ({ applicationId: id, applicationStatus: { id, titleFa }, jobPost: { id: 1, title: 't', company: { nameFa: 'c' } }, isSeen });
  const got = mapJvApplications([
    row(10, 'در انتظار بررسی', false), row(6, 'ارزیابی اولیه'), row(4, 'ارزیابی نهایی'), row(5, 'رد شده'),
    row(7, 'دعوت به مصاحبه'), row(8, 'استخدام شده'), row(9, 'انصراف داده شده'), row(11, 'بسته شده'), row(12, 'مورد بررسی قرار گرفت'),
  ]).map((a) => a.status);
  assert.deepEqual(got, ['sent', 'reviewed', 'reviewed', 'rejected', 'interview', 'hired', 'canceled', 'closed', 'reviewed']);
});
