import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkHonesty } from '../src/resume/honesty.ts';
import type { AccountProfile } from '../src/account/types.ts';
import type { TailoredResume } from '../src/resume/types.ts';

const SITE: AccountProfile = {
  site: 'jobvision', fullName: 'مریم نمونه', headline: 'توسعه‌دهنده بک‌اند', about: null, city: 'تهران', totalExperienceYears: 4,
  skills: [{ name: 'Python', level: null }, { name: 'Django', level: null }, { name: 'Docker', level: null }],
  experiences: [
    { ref: 'jobvision:exp:0', company: 'شرکت الف', role: 'توسعه‌دهنده بک‌اند', start: '1401/03', end: null, current: true, description: 'طراحی سرویس پرداخت', en: { company: 'A Co', role: 'Backend Developer' } },
    { ref: 'jobvision:exp:1', company: 'B Co', role: 'Junior Developer', start: '1399/01', end: '1401/02', current: false, description: null },
  ],
  educations: [{ ref: 'jobvision:edu:0', field: 'مهندسی کامپیوتر', institute: 'دانشگاه نمونه', level: 'کارشناسی', start: 1394, end: 1398, ongoing: false, en: { field: 'Computer Engineering', institute: null, level: 'Bachelor' } }],
  languages: [{ name: 'انگلیسی', level: 'متوسط', en: { name: 'English', level: 'Intermediate' } }],
  completion: { percent: 100, gaps: [] },
};
const base = (over: Partial<TailoredResume> = {}): TailoredResume => ({
  language: 'fa', headline: 'برنامه‌نویس پایتون', skills: ['Python', 'Django'],
  experiences: [{ ref: 'jobvision:exp:0', bullets: ['طراحی و پیاده‌سازی سرویس پرداخت'] }],
  educations: [{ ref: 'jobvision:edu:0' }], ...over,
});

test('a resume built only from real entries passes, and dates and names come from the source', () => {
  const r = checkHonesty(base(), [SITE]);
  assert.deepEqual(r.blocking, []);
  assert.deepEqual(r.flags, []);
  assert.deepEqual(r.resolved.experiences[0], { ref: 'jobvision:exp:0', company: 'شرکت الف', role: 'توسعه‌دهنده بک‌اند', start: '1401/03', end: null, current: true, bullets: ['طراحی و پیاده‌سازی سرویس پرداخت'], source: { company: 'شرکت الف', role: 'توسعه‌دهنده بک‌اند' } });
  assert.equal(r.resolved.educations[0]!.institute, 'دانشگاه نمونه');
});

test('a job entry that does not exist in any profile blocks the resume', () => {
  const r = checkHonesty(base({ experiences: [{ ref: 'jobvision:exp:9' }] }), [SITE]);
  assert.equal(r.blocking.length, 1);
  assert.match(r.blocking[0]!, /jobvision:exp:9/);
});

test('a skill the user never listed is flagged, while another spelling of a listed one is not', () => {
  const r = checkHonesty(base({ skills: ['پایتون', 'Kubernetes', 'django'] }), [SITE]);
  assert.deepEqual(r.flags.map((f) => f.kind), ['unlisted_skill']);
  assert.match(r.flags[0]!.detail, /Kubernetes/);
});

test('in a Persian resume a changed company or role name is flagged', () => {
  const fa = checkHonesty(base({ experiences: [{ ref: 'jobvision:exp:0', company: 'شرکت ب', role: 'مدیر فنی' }] }), [SITE]);
  assert.deepEqual(fa.flags.map((f) => f.kind).sort(), ['renamed_company', 'renamed_role']);
});

test('an English resume uses the English names stored in the profile, and flags a name that differs from them', () => {
  const ok = checkHonesty(base({ language: 'en', headline: 'Python Developer', skills: ['Python'], experiences: [{ ref: 'jobvision:exp:0', bullets: ['Built it'] }], educations: [{ ref: 'jobvision:edu:0', institute: 'Sample University' }] }), [SITE]);
  assert.equal(ok.resolved.experiences[0]!.company, 'A Co');
  assert.equal(ok.resolved.experiences[0]!.role, 'Backend Developer');
  assert.equal(ok.resolved.educations[0]!.field, 'Computer Engineering');
  assert.equal(ok.resolved.educations[0]!.level, 'Bachelor');
  // The institute has no English name in the profile: the model's translation is shown beside the original.
  assert.deepEqual(ok.flags.map((f) => f.kind), ['translated']);
  assert.match(ok.flags[0]!.detail, /دانشگاه نمونه.*Sample University/);
  const bad = checkHonesty(base({ language: 'en', headline: 'x', experiences: [{ ref: 'jobvision:exp:0', company: 'Google', role: 'CTO' }], educations: [] }), [SITE]);
  assert.deepEqual(bad.flags.map((f) => f.kind).sort(), ['renamed_company', 'renamed_role']);
});

test('a changed degree, field or university in a Persian resume is flagged', () => {
  const r = checkHonesty(base({ educations: [{ ref: 'jobvision:edu:0', level: 'دکتری', institute: 'دانشگاه شریف' }] }), [SITE]);
  assert.deepEqual(r.flags.map((f) => f.kind), ['renamed_education', 'renamed_education']);
});

test('languages are checked against the profile: an unknown one or a raised level is flagged', () => {
  assert.deepEqual(checkHonesty(base({ languages: [{ name: 'انگلیسی', level: 'متوسط' }] }), [SITE]).flags, []);
  assert.deepEqual(checkHonesty(base({ language: 'en', headline: 'x', experiences: [], educations: [], languages: [{ name: 'English', level: 'Intermediate' }] }), [SITE]).flags, []);
  const r = checkHonesty(base({ languages: [{ name: 'انگلیسی', level: 'پیشرفته' }, { name: 'آلمانی', level: 'متوسط' }] }), [SITE]);
  assert.deepEqual(r.flags.map((f) => f.kind).sort(), ['changed_language_level', 'unlisted_language']);
});

test('local profile skills count as listed', () => {
  const r = checkHonesty(base({ skills: ['Kubernetes'] }), [SITE], { targetRoles: [], skills: [{ name: 'Kubernetes' }], preferences: { cities: [] } });
  assert.deepEqual(r.flags, []);
});

test('the same entry twice is flagged', () => {
  const r = checkHonesty(base({ experiences: [{ ref: 'jobvision:exp:0' }, { ref: 'jobvision:exp:0' }] }), [SITE]);
  assert.deepEqual(r.flags.map((f) => f.kind), ['duplicate_entry']);
});

test('Persian text left in an English resume is flagged', () => {
  const r = checkHonesty(base({ language: 'en', headline: 'Backend Developer', experiences: [{ ref: 'jobvision:exp:0', bullets: ['طراحی سرویس پرداخت'] }], educations: [] }), [SITE]);
  assert.deepEqual(r.flags.map((f) => f.kind), ['untranslated']);
  assert.match(r.flags[0]!.detail, /طراحی سرویس پرداخت/);
  const done = checkHonesty(base({ language: 'en', headline: 'Backend Developer', experiences: [{ ref: 'jobvision:exp:0', bullets: ['Built it'] }], educations: [] }), [SITE]);
  assert.deepEqual(done.flags, []);
});
