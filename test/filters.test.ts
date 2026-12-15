import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixtureJson } from './helpers.ts';
import { buildJobvisionSearchBody, jobvisionProvinceOf, type JobvisionRefData } from '../src/adapters/jobvision.ts';
import { buildJobinjaSearchUrl, type JobinjaMeta } from '../src/adapters/jobinja.ts';

const live = fixtureJson('jobvision-filters.json').data;
const t = (id: number, titleFa: string, titleEn: string, urlTitle?: string) => ({ id, title: titleFa, titleFa, titleEn, urlTitle });
const ref: JobvisionRefData = {
  filters: {
    ...live,
    jobCategories: [t(9, 'فروش و بازاریابی', 'Sales and Marketing', 'sales'), t(203, 'فروش و بازاریابی - ویزیتور', 'Visitor', 'visitor'), t(7, 'توسعه نرم افزار و برنامه نویسی', 'Software Development', 'developer')],
    industries: [t(36, 'حسابرسی', 'Accountancy'), t(37, 'بانکداری', 'Banking')],
    jobBenefits: [t(116, 'وام', 'Loan'), t(117, 'پاداش', 'Bonus'), t(118, 'پورسانت', 'Commision'), t(227, 'بیمه درمان تکمیلی', 'Health insurance\r\n'), t(230, 'ساعت کاری منعطف', 'Flexible working hours\r\n'), t(243, 'سهام تشویقی', 'Employee stock ownership\r\n')],
    seniorityLevels: [t(300, 'کارآموز', 'Internship'), t(246, 'کارگر', 'Worker'), t(96, 'کارمند', 'Employee'), t(97, 'کارشناس', 'Specialist'), t(172, 'کارشناس ارشد', 'Senior Specialist'), t(98, 'مدیر میانی', 'Manager'), t(99, 'معاون / مدیر ارشد', 'Deputy / Senior Manager'), t(100, 'مدیرعامل', 'CEO / Business Head')],
  },
  locations: fixtureJson('jobvision-locations.json').data,
};
const jv = (q: Parameters<typeof buildJobvisionSearchBody>[0]) => buildJobvisionSearchBody(q, ref);

const meta: JobinjaMeta = {
  locations: [{ id: 1, name: 'تهران', cities: [{ id: 11, name: 'تهران' }, { id: 12, name: 'ری' }] }, { id: 2, name: 'خراسان رضوی', cities: [{ id: 21, name: 'مشهد' }, { id: 22, name: 'نیشابور' }] }],
  job_categories: [{ id: 1, name: 'وب،‌ برنامه‌نویسی و نرم‌افزار' }, { id: 2, name: 'فروش و بازاریابی' }],
  company_categories: [{ id: 1, name: 'کامپیوتر، فناوری اطلاعات و اینترنت' }, { id: 2, name: 'مالی و اعتباری' }],
};
const jb = (q: Parameters<typeof buildJobinjaSearchUrl>[0]) => {
  const r = buildJobinjaSearchUrl(q, meta);
  return { ...r, p: new URL(r.url).searchParams };
};

test('jobvision: category, industry, seniority and flags become the keys the site applies', () => {
  const { body, warnings, skip } = jv({ categories: ['برنامه نویسی'], industries: ['حسابرسی', 'بانکداری'], seniority: 'executive', militaryService: true, disabilityFriendly: true, publicSector: true });
  assert.equal(skip, undefined);
  assert.equal(body.jobCategoryUrlTitle, 'developer');
  assert.deepEqual(body.industries, [36, 37]);
  assert.deepEqual(body.seniorityLevels, [99, 100]);
  assert.equal(body.militaryServiceBenefit, true);
  assert.equal(body.suitableForDisabled, true);
  assert.equal(body.isGovernmentalJobs, true);
  assert.ok(warnings.some((w) => w.includes('توسعه نرم افزار')));
});

test('jobvision: it takes one category only, so several matches leave it out and are listed', () => {
  const r = jv({ categories: ['فروش'] });
  assert.match(r.skip ?? '', /ویزیتور/);
  assert.equal(jv({ categories: ['فروش و بازاریابی'] }).body.jobCategoryUrlTitle, 'sales');
  assert.match(jv({ categories: ['نجوم'] }).skip ?? '', /list_filter_options/);
});

test('jobvision: several benefits mean any of them there, and the warning says so', () => {
  const one = jv({ benefits: ['insurance'] });
  assert.deepEqual(one.body.jobBenefits, [227]);
  assert.deepEqual(one.warnings, []);
  const two = jv({ benefits: ['insurance', 'flexible-hours'] });
  assert.deepEqual(two.body.jobBenefits, [227, 230]);
  assert.match(two.warnings.join(' '), /دست‌کم یکی/);
});

test('jobvision: the province of a city is found for sites that only know provinces', () => {
  const p = ref.locations[0]!;
  const city = p.children!.find((c) => c.title && !c.urlParameter?.startsWith('all-cities'))!;
  assert.equal(jobvisionProvinceOf(city.title!, ref.locations), p.title);
  assert.equal(jobvisionProvinceOf('ناکجاآباد', ref.locations), null);
});

test('jobinja: a city is now filtered by the site itself, so the total is the city total', () => {
  const r = jb({ city: 'نیشابور' });
  assert.equal(r.p.get('filters[locations][0]'), 'نیشابور');
  assert.deepEqual(r.warnings, []);
});

test('jobinja: categories, industries and flags use the names of its own form', () => {
  const r = jb({ categories: ['برنامه نویسی', 'فروش'], industries: ['فناوری اطلاعات'], benefits: ['insurance', 'stock', 'flexible-hours', 'loan', 'bonus', 'commission'], militaryService: true, disabilityFriendly: true });
  assert.equal(r.skip, undefined);
  assert.equal(r.p.get('filters[job_categories][0]'), 'وب،‌ برنامه‌نویسی و نرم‌افزار');
  assert.equal(r.p.get('filters[job_categories][1]'), 'فروش و بازاریابی');
  assert.equal(r.p.get('filters[company_categories][0]'), 'کامپیوتر، فناوری اطلاعات و اینترنت');
  for (const f of ['has_supplementary_insurance', 'has_esop', 'has_flexible_hours', 'has_loan', 'has_bonus', 'has_commission', 'has_military_placement', 'has_disability_support']) assert.equal(r.p.get(`filters[${f}]`), '1', f);
});

test('jobinja: what it cannot filter leaves it out instead of returning everything', () => {
  for (const q of [{ seniority: 'senior' as const }, { publicSector: true }, { categories: ['نجوم'] }, { industries: ['نجوم'] }]) assert.ok(jb(q).skip, JSON.stringify(q));
});
