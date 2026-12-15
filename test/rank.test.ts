import { test } from 'node:test';
import assert from 'node:assert/strict';
import { scoreJob, rankJobs } from '../src/rank.ts';
import { dedupeKey } from '../src/dedupe.ts';
import type { CanonicalJob, Profile } from '../src/types.ts';

const NOW = new Date('2026-12-13T10:00:00Z');

function job(over: Partial<CanonicalJob> = {}): CanonicalJob {
  const base: CanonicalJob = {
    site: 'jobvision', siteJobId: '1', url: 'https://jobvision.ir/jobs/1', title: 'Python Developer', company: 'نمونه‌الف', companyEn: null,
    city: 'تهران', province: 'تهران', isRemote: false, isInternship: false, workType: 'تمام وقت', seniority: null, minExperienceYears: 2,
    salary: null, skills: [{ name: 'Python' }, { name: 'Django' }, { name: 'Redis' }], categories: [], benefits: [], descriptionText: null,
    postedAt: '2026-12-12T10:00:00Z', expiresAt: null, requirements: {}, dedupeKey: '',
  };
  const j = { ...base, ...over };
  j.dedupeKey = dedupeKey(j.company, j.title);
  return j;
}

function profile(over: Partial<Profile> = {}): Profile {
  return {
    targetRoles: ['Python Developer', 'Backend Developer'],
    skills: [{ name: 'Python' }, { name: 'Django' }, { name: 'Postgres' }],
    totalExperienceYears: 4,
    preferences: { cities: ['تهران'], remoteOk: true },
    ...over,
  };
}

test('matched and missing skills are listed against what the job asks for', () => {
  const s = scoreJob(job(), profile(), { now: NOW });
  assert.deepEqual(s.matchedSkills, ['Python', 'Django']);
  assert.deepEqual(s.missingSkills, ['Redis']);
  assert.equal(s.rejectedBecause, null);
  assert.ok(s.reasons.some((r) => r.includes('Redis')));
});

test('a job that covers all asked skills scores higher than one covering a third', () => {
  const full = scoreJob(job({ skills: [{ name: 'Python' }, { name: 'Django' }] }), profile(), { now: NOW });
  const weak = scoreJob(job({ skills: [{ name: 'Python' }, { name: 'Kafka' }, { name: 'Go' }] }), profile(), { now: NOW });
  assert.ok(full.score > weak.score, `${full.score} vs ${weak.score}`);
});

test('common spellings of one skill match (Postgres and PostgreSQL)', () => {
  const s = scoreJob(job({ skills: [{ name: 'PostgreSQL' }] }), profile(), { now: NOW });
  assert.deepEqual(s.matchedSkills, ['PostgreSQL']);
});

test('a job needing far more experience than the candidate has is rejected', () => {
  const s = scoreJob(job({ minExperienceYears: 8 }), profile(), { now: NOW });
  assert.equal(s.score, 0);
  assert.match(s.rejectedBecause ?? '', /سابقه/);
});

test('an unknown salary is not rejected by the minimum-salary preference', () => {
  const s = scoreJob(job({ salary: null }), profile({ preferences: { cities: [], minSalaryMillionToman: 60 } }), { now: NOW });
  assert.equal(s.rejectedBecause, null);
});

test('a salary ceiling below the minimum is rejected', () => {
  const s = scoreJob(job({ salary: { minToman: 30_000_000, maxToman: 40_000_000, text: '30 - 40' } }), profile({ preferences: { cities: [], minSalaryMillionToman: 60 } }), { now: NOW });
  assert.match(s.rejectedBecause ?? '', /حقوق/);
});

test('a salary floor alone ("from 30M") is not enough to reject', () => {
  const s = scoreJob(job({ salary: { minToman: 30_000_000, maxToman: null, text: 'از 30' } }), profile({ preferences: { cities: [], minSalaryMillionToman: 60 } }), { now: NOW });
  assert.equal(s.rejectedBecause, null);
});

test('an on-site job in another city is rejected, a remote one is kept', () => {
  const other = { city: 'شیراز', province: 'فارس' };
  assert.match(scoreJob(job({ ...other, isRemote: false }), profile(), { now: NOW }).rejectedBecause ?? '', /شیراز/);
  assert.equal(scoreJob(job({ ...other, isRemote: true }), profile(), { now: NOW }).rejectedBecause, null);
});

test('when the job lists no skills, they are estimated from its text and the result says so', () => {
  const s = scoreJob(job({ skills: [], descriptionText: 'تسلط بر Python و Django و آشنایی با Docker' }), profile(), { now: NOW });
  assert.deepEqual(s.matchedSkills, ['Python', 'Django']);
  assert.ok(s.reasons.some((r) => r.includes('متن آگهی')));
});

test('employer criteria supply the asked skills when the job itself has none', () => {
  const s = scoreJob(job({ skills: [] }), profile(), {
    now: NOW,
    criteria: [{ name: 'نرم‌افزار و مهارت', weight: 55, expected: ['Python (Intermediate)', 'Redis (Intermediate)'] }],
  });
  assert.deepEqual(s.matchedSkills, ['Python']);
  assert.deepEqual(s.missingSkills, ['Redis']);
});

test('rankJobs sorts best first and puts rejected jobs last', () => {
  const ranked = rankJobs(
    [job({ siteJobId: 'far', minExperienceYears: 9 }), job({ siteJobId: 'weak', title: 'Accountant', skills: [{ name: 'Excel' }] }), job({ siteJobId: 'good' })],
    profile(),
    { now: NOW },
  );
  assert.deepEqual(ranked.map((r) => r.job.siteJobId), ['good', 'weak', 'far']);
});

test('opening an ad the candidate half-covers does not score it below the title-only guess for the same ad', () => {
  const title = 'Python Django Developer';
  const listing = scoreJob(job({ title, skills: [], descriptionText: null }), profile(), { now: NOW });
  const opened = scoreJob(job({ title, skills: [{ name: 'Python' }, { name: 'Django' }, { name: 'Redis' }, { name: 'Git' }] }), profile(), { now: NOW });
  assert.ok(opened.score > listing.score, `${opened.score} vs ${listing.score}`);
});

test('a title-only guess names the skills it found in the title', () => {
  const s = scoreJob(job({ title: 'Python Django Developer', skills: [], descriptionText: null }), profile(), { now: NOW });
  assert.ok(s.reasons.some((r) => r.includes('در عنوان این مهارت‌های شما آمده: Python، Django')), s.reasons.join(' | '));
});

test('skills written in Persian match the English names a job lists', () => {
  const s = scoreJob(job({ skills: [{ name: 'Python' }, { name: 'Django' }, { name: 'JavaScript' }] }), profile({ skills: [{ name: 'پایتون' }, { name: 'جنگو' }, { name: 'جاوا اسکریپت' }] }), { now: NOW });
  assert.deepEqual(s.matchedSkills, ['Python', 'Django', 'JavaScript']);
});

test('a Persian skill is found in English ad text when the ad has no skill list', () => {
  const s = scoreJob(job({ skills: [], descriptionText: 'Experience with Python and Docker' }), profile({ skills: [{ name: 'پایتون' }, { name: 'داکر' }] }), { now: NOW });
  assert.deepEqual(s.matchedSkills, ['پایتون', 'داکر']);
});

test('a Persian target role matches an English job title', () => {
  const s = scoreJob(job({ title: 'Python Developer' }), profile({ targetRoles: ['برنامه‌نویس پایتون'] }), { now: NOW });
  assert.ok(s.reasons.some((r) => r.includes('برنامه‌نویس پایتون')), s.reasons.join(' | '));
});

test('an English target role matches a Persian job title', () => {
  const s = scoreJob(job({ title: 'توسعه‌دهنده پایتون' }), profile({ targetRoles: ['Python Developer'] }), { now: NOW });
  assert.ok(s.reasons.some((r) => r.includes('Python Developer')), s.reasons.join(' | '));
});

test('Java does not match an ad that asks for JavaScript in Persian', () => {
  const s = scoreJob(job({ skills: [], descriptionText: 'تسلط به جاوا اسکریپت و ری اکت' }), profile({ skills: [{ name: 'Java' }] }), { now: NOW });
  assert.deepEqual(s.matchedSkills, []);
});

test('Java still matches the Persian word for Java on its own', () => {
  const s = scoreJob(job({ skills: [], descriptionText: 'تسلط به جاوا و اسپرینگ' }), profile({ skills: [{ name: 'Java' }] }), { now: NOW });
  assert.deepEqual(s.matchedSkills, ['Java']);
});

test('ordinary Persian words are not mistaken for skills', () => {
  const s = scoreJob(job({ skills: [], descriptionText: 'نود درصد کار در این مورد ورد زبان همه است و رست نداریم' }), profile({ skills: [{ name: 'Node.js' }, { name: 'Word' }, { name: 'REST' }] }), { now: NOW });
  assert.deepEqual(s.matchedSkills, []);
});

test('among equal scores every site gets a turn at being opened in full', async () => {
  const { turnsBySite } = await import('../src/rank.ts');
  const r = (site: string, score: number, id: string) => ({ score, job: { site, siteJobId: id } });
  const list = [r('jobvision', 45, 'v1'), r('jobvision', 45, 'v2'), r('jobvision', 45, 'v3'), r('jobinja', 45, 'j1'), r('irantalent', 45, 'i1'), r('jobvision', 40, 'v4'), r('irantalent', 40, 'i2')];
  assert.deepEqual(turnsBySite(list as never).map((x) => x.job.siteJobId), ['v1', 'j1', 'i1', 'v2', 'v3', 'v4', 'i2']);
});
