import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dedupeKey, groupDuplicates } from '../src/dedupe.ts';
import type { CanonicalJob } from '../src/types.ts';

function job(site: CanonicalJob['site'], company: string, title: string): CanonicalJob {
  return {
    site, siteJobId: `${site}-${title}`, url: `https://${site}.ir/x`, title, company, companyEn: null, city: null, province: null,
    isRemote: null, isInternship: null, workType: null, seniority: null, minExperienceYears: null, salary: null, skills: [],
    categories: [], benefits: [], descriptionText: null, postedAt: null, expiresAt: null, requirements: {}, dedupeKey: dedupeKey(company, title),
  };
}

test('the same ad gets the same key on both sites despite "استخدام", brackets and the Latin company suffix', () => {
  assert.equal(
    dedupeKey('آزمون نمونه | Sampleco', 'استخدام متخصص ارشد Python (ساخت دوره-دورکاری)'),
    dedupeKey('آزمون نمونه', 'متخصص ارشد Python'),
  );
});

test('different titles at one company stay separate', () => {
  assert.notEqual(dedupeKey('نمونه‌الف', 'Python Developer'), dedupeKey('نمونه‌الف', 'Frontend Developer'));
});

test('groupDuplicates keeps the first copy and lists the other site under it', () => {
  const a = job('jobvision', 'آزمون نمونه', 'متخصص ارشد Python');
  const b = job('jobinja', 'آزمون نمونه | Sampleco', 'متخصص ارشد Python (دورکاری)');
  const c = job('jobinja', 'نمونه‌الف', 'Python Developer');
  const groups = groupDuplicates([a, b, c]);
  assert.equal(groups.length, 2);
  assert.equal(groups[0]?.job, a);
  assert.deepEqual(groups[0]?.alsoOn, [{ site: 'jobinja', url: b.url, siteJobId: b.siteJobId }]);
  assert.deepEqual(groups[1]?.alsoOn, []);
});

test('two ads with the same title on one site are both kept', () => {
  const groups = groupDuplicates([job('jobinja', 'نمونه‌الف', 'Python Developer'), job('jobinja', 'نمونه‌الف', 'Python Developer')]);
  assert.equal(groups.length, 2);
});
