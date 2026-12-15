import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assessFit, experienceYears } from '../src/fit/assess.ts';
import type { AccountProfile } from '../src/account/types.ts';
import type { CanonicalJob, MatchCriterion } from '../src/types.ts';
import type { FitRequirementInput } from '../src/fit/types.ts';

const NOW = new Date('2026-12-14T00:00:00Z'); // 1405/09/23

const JOB: CanonicalJob = {
  site: 'jobvision', siteJobId: '1', url: 'https://jobvision.ir/jobs/1', title: 'سرپرست توسعه نرم افزار', company: 'شرکت نمونه', companyEn: null,
  city: 'تهران', province: 'تهران', isRemote: false, isInternship: false, workType: 'تمام وقت', seniority: null, minExperienceYears: null, salary: null,
  skills: [{ name: 'Python', level: 'Intermediate' }, { name: 'FastAPI', level: 'Intermediate' }, { name: 'Docker', level: 'Intermediate' }],
  categories: [], benefits: [],
  descriptionText: 'شرایط ضروری:\n- حداقل 7 سال تجربه حرفه‌ای در توسعه نرم‌افزار.\n- حداقل 2 سال سابقه رهبری فنی تیم.\n- تجربه عملی کار با مدل‌های زبانی بزرگ (LLM).\nسایر:\n- آشنایی با React یا Vue.js و TypeScript.\nویژگی‌ها:\n- مسئولیت‌پذیری و تعهد به کیفیت خروجی.',
  postedAt: null, expiresAt: null, requirements: { 'تحصیلات': ['کارشناسی کامپیوتر / فناوری اطلاعات'], 'نظام وظیفه': ['پایان خدمت یا معافیت لازم است'] }, dedupeKey: 'x',
};
const CRITERIA: MatchCriterion[] = [
  { name: 'نرم‌افزار و مهارت', weight: 47, expected: ['Python (Intermediate)', 'FastAPI (Intermediate)', 'Docker (Intermediate)'] },
  { name: 'سابقه در گروه شغلی', weight: 21, expected: ['7 سال سابقه کار در گروه شغلی مشابه'] },
];
const PROFILE: AccountProfile = {
  site: 'jobvision', fullName: 'x', headline: null, about: null, city: 'تهران', totalExperienceYears: 4.5,
  skills: [{ name: 'Python', level: null }, { name: 'Django', level: null }, { name: 'TypeScript', level: null }],
  experiences: [
    { ref: 'jobvision:exp:0', company: 'الف', role: 'سرپرست تیم داده', start: '1405/05', end: null, current: true, description: null },
    { ref: 'jobvision:exp:1', company: 'الف', role: 'کارشناس ارشد', start: '1403/09', end: null, current: true, description: null },
    { ref: 'jobvision:exp:2', company: 'ب', role: 'برنامه‌نویس', start: '1402/06', end: '1403/09', current: false, description: 'بک‌اند با Python' },
  ],
  educations: [{ ref: 'jobvision:edu:0', field: 'مهندسی مکانیک', institute: 'دانشگاه تهران', level: 'کارشناسی', start: 1393, end: 1397, ongoing: false }],
  languages: [{ name: 'انگلیسی', level: 'بالاتر از متوسط' }],
  completion: { percent: 100, gaps: [] },
};
const req = (r: Partial<FitRequirementInput> & Pick<FitRequirementInput, 'quote' | 'label' | 'category' | 'status'>): FitRequirementInput => ({ importance: 'must', ...r });

test('years are the union of overlapping periods, not their sum', () => {
  // exp:1 (1403/09 -> now, about 2 years) contains exp:0; exp:2 runs 1402/06 -> 1403/09 (about 1.25 years).
  const y = experienceYears(PROFILE.experiences, ['jobvision:exp:0', 'jobvision:exp:1', 'jobvision:exp:2'], NOW);
  assert.ok(y > 3.1 && y < 3.6, String(y));
  assert.ok(experienceYears(PROFILE.experiences, ['jobvision:exp:0'], NOW) < 0.5);
});

test('a quote that is not in the ad is not scored and is flagged', () => {
  const r = assessFit(JOB, CRITERIA, [PROFILE], null, [req({ quote: 'تسلط به Kubernetes', label: 'Kubernetes', category: 'skill', status: 'missing' })], NOW);
  assert.equal(r.requirements[0]!.status, 'unknown');
  assert.equal(r.requirements[0]!.scored, false);
  assert.ok(r.flags.some((f) => f.kind === 'quote_not_found'));
});

test('"met" without evidence from the profile becomes unknown; evidence that exists is kept', () => {
  const r = assessFit(JOB, CRITERIA, [PROFILE], null, [
    req({ quote: 'Docker', label: 'Docker', category: 'skill', status: 'met' }),
    req({ quote: 'FastAPI', label: 'FastAPI', category: 'skill', status: 'met', evidence: [{ type: 'skill', ref: 'FastAPI' }] }),
    req({ quote: 'Python', label: 'Python', category: 'skill', status: 'met', evidence: [{ type: 'skill', ref: 'python' }] }),
  ], NOW);
  assert.deepEqual(r.requirements.map((x) => x.status), ['unknown', 'unknown', 'met']);
  assert.equal(r.flags.filter((f) => f.kind === 'unsupported_claim').length, 2);
});

test('years requirements are decided by the server from the dated entries', () => {
  const r = assessFit(JOB, CRITERIA, [PROFILE], null, [
    req({ quote: 'حداقل 7 سال تجربه حرفه‌ای در توسعه نرم‌افزار', label: '۷ سال توسعه', category: 'experience', status: 'met', minYears: 7, evidence: [{ type: 'experience', ref: 'jobvision:exp:1' }, { type: 'experience', ref: 'jobvision:exp:2' }] }),
    req({ quote: 'حداقل 2 سال سابقه رهبری فنی تیم', label: 'رهبری', category: 'leadership', status: 'met', minYears: 2, evidence: [{ type: 'experience', ref: 'jobvision:exp:0' }] }),
  ], NOW);
  assert.equal(r.requirements[0]!.status, 'missing');
  assert.ok(r.requirements[0]!.years! > 3 && r.requirements[0]!.years! < 3.6);
  assert.equal(r.requirements[1]!.status, 'missing');
});

test('personal conditions and soft traits are never judged; they become questions', () => {
  const r = assessFit(JOB, CRITERIA, [PROFILE], null, [
    req({ quote: 'پایان خدمت یا معافیت لازم است', label: 'نظام وظیفه', category: 'condition', status: 'met' }),
    req({ quote: 'مسئولیت‌پذیری و تعهد به کیفیت خروجی', label: 'مسئولیت‌پذیری', category: 'soft', status: 'met' }),
  ], NOW);
  assert.deepEqual(r.requirements.map((x) => [x.status, x.scored]), [['unknown', false], ['unknown', false]]);
  assert.equal(r.questions.length, 2);
});

test('employer weights are used where given, the rest is filled with defaults and normalised; must-have gaps cap the score', () => {
  const all = [
    req({ quote: 'Python', label: 'Python', category: 'skill', status: 'met', evidence: [{ type: 'skill', ref: 'Python' }] }),
    req({ quote: 'FastAPI', label: 'FastAPI', category: 'skill', status: 'partial', evidence: [{ type: 'skill', ref: 'Django' }], note: 'Django دارید' }),
    req({ quote: 'Docker', label: 'Docker', category: 'skill', status: 'missing' }),
    req({ quote: 'آشنایی با React یا Vue.js و TypeScript', label: 'TypeScript', category: 'skill', importance: 'nice', status: 'met', evidence: [{ type: 'skill', ref: 'TypeScript' }] }),
    req({ quote: 'حداقل 7 سال تجربه حرفه‌ای در توسعه نرم‌افزار', label: '۷ سال', category: 'experience', status: 'met', minYears: 7, evidence: [{ type: 'experience', ref: 'jobvision:exp:2' }] }),
    req({ quote: 'کارشناسی کامپیوتر / فناوری اطلاعات', label: 'کارشناسی کامپیوتر', category: 'education', status: 'partial', evidence: [{ type: 'education', ref: 'jobvision:edu:0' }] }),
  ];
  const r = assessFit(JOB, CRITERIA, [PROFILE], null, all, NOW);
  const skill = r.dimensions.find((d) => d.key === 'skill')!;
  assert.equal(skill.weightSource, 'employer');
  assert.equal(r.dimensions.find((d) => d.key === 'experience')!.weightSource, 'employer');
  assert.equal(r.dimensions.find((d) => d.key === 'education')!.weightSource, 'default');
  assert.ok(Math.abs(r.dimensions.reduce((s, d) => s + d.weight, 0) - 100) < 0.01);
  // skill: must 1 + 0.5 + 0, nice 0.4*1 over 3.4 -> about 56
  assert.ok(skill.score! > 52 && skill.score! < 60, String(skill.score));
  assert.ok(r.cap != null && r.score <= r.cap.value);
  assert.equal(r.gaps.length, 2); // Docker, 7 years
  assert.ok(r.score >= 0 && r.score <= 100);
  assert.match(r.meaning, /پوشش/);
  assert.match(r.cap!.reason, /^۲ /);
});

test('the cap follows the share of must-haves missing, so a stronger resume with the same number of gaps keeps a higher score', () => {
  const skill = (q: string, status: 'met' | 'missing') =>
    req({ quote: q, label: q, category: 'skill', status, ...(status === 'met' ? { evidence: [{ type: 'skill' as const, ref: 'Python' }] } : {}) });
  const few = assessFit(JOB, [], [PROFILE], null, [skill('Python', 'met'), skill('Docker', 'missing')], NOW);
  const many = assessFit(JOB, [], [PROFILE], null, [skill('Python', 'met'), skill('سرپرست', 'met'), skill('توسعه', 'met'), skill('نرم افزار', 'met'), skill('Docker', 'missing')], NOW);
  assert.ok(many.cap!.value > few.cap!.value);
  assert.ok(many.score > few.score);
  assert.match(many.cap!.reason, /۱ از ۵/);
  const none = assessFit(JOB, [], [PROFILE], null, [skill('Python', 'met')], NOW);
  assert.equal(none.cap, null);
});

test('dates can only lower the status the model gave, never raise it', () => {
  const r = assessFit(JOB, CRITERIA, [PROFILE], null, [
    req({ quote: 'حداقل 2 سال سابقه رهبری فنی تیم', label: 'رهبری', category: 'leadership', status: 'missing', minYears: 2, evidence: [{ type: 'experience', ref: 'jobvision:exp:1' }, { type: 'experience', ref: 'jobvision:exp:2' }] }),
  ], NOW);
  assert.equal(r.requirements[0]!.status, 'missing');
  assert.ok(r.requirements[0]!.years! > 3);
});

test('sending unknown instead of missing does not raise the score', () => {
  const base = [
    req({ quote: 'Python', label: 'Python', category: 'skill', status: 'met', evidence: [{ type: 'skill', ref: 'Python' }] }),
    req({ quote: 'FastAPI', label: 'FastAPI', category: 'skill', status: 'missing' }),
    req({ quote: 'Docker', label: 'Docker', category: 'skill', status: 'missing' }),
  ];
  const honest = assessFit(JOB, CRITERIA, [PROFILE], null, base, NOW);
  const hedged = assessFit(JOB, CRITERIA, [PROFILE], null, base.map((x) => (x.status === 'missing' ? { ...x, status: 'unknown' as const } : x)), NOW);
  assert.equal(hedged.dimensions[0]!.score, honest.dimensions[0]!.score);
  assert.ok(hedged.score <= honest.rawScore);
  assert.equal(hedged.questions.length, 2);
});
