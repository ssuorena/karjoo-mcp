import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatDigest } from '../src/digest.ts';
import { dedupeKey } from '../src/dedupe.ts';
import type { RankedJob } from '../src/service.ts';

function ranked(title: string, score: number, rejected: string | null = null): RankedJob {
  return {
    job: {
      site: 'jobvision', siteJobId: '7', url: 'https://jobvision.ir/jobs/7', title, company: 'نمونه‌الف', companyEn: null, city: 'تهران', province: 'تهران',
      isRemote: true, isInternship: null, workType: null, seniority: null, minExperienceYears: null, salary: null, skills: [], categories: [], benefits: [],
      descriptionText: null, postedAt: null, expiresAt: null, requirements: {}, dedupeKey: dedupeKey('نمونه‌الف', title),
    },
    score, reasons: ['دورکاری است'], matchedSkills: ['Python'], missingSkills: [], rejectedBecause: rejected, detailLevel: 'listing', alsoOn: [],
  };
}

test('the digest lists each new job with its score, company and link', () => {
  const text = formatDigest({ at: '2026-12-13T08:00:00.000Z', searches: 1, newJobs: [ranked('Python Developer', 72)], warnings: [], errors: [] });
  assert.match(text, /Python Developer/);
  assert.match(text, /72/);
  assert.match(text, /نمونه‌الف/);
  assert.match(text, /https:\/\/jobvision\.ir\/jobs\/7/);
});

test('jobs rejected by a hard filter are counted, not listed', () => {
  const text = formatDigest({ at: '2026-12-13T08:00:00.000Z', searches: 1, newJobs: [ranked('Python Developer', 72), ranked('Accountant', 0, 'شهر دیگر')], warnings: [], errors: [] });
  assert.ok(!text.includes('Accountant'));
  assert.match(text, /1 آگهی/);
});

test('an empty run says there was nothing new', () => {
  const text = formatDigest({ at: '2026-12-13T08:00:00.000Z', searches: 2, newJobs: [], warnings: [], errors: [] });
  assert.match(text, /آگهی تازه‌ای/);
});

test('a site error is shown so a silent failure is not mistaken for "no new jobs"', () => {
  const text = formatDigest({ at: '2026-12-13T08:00:00.000Z', searches: 1, newJobs: [], warnings: [], errors: [{ site: 'jobinja', message: 'py: jobinja.ir answered HTTP 403.' }] });
  assert.match(text, /jobinja/);
  assert.match(text, /403/);
});

import { formatAccountDigest } from '../src/digest.ts';

test('the account part of the digest lists new notifications and status changes per site', () => {
  const text = formatAccountDigest([
    {
      site: 'jobinja',
      newNotifications: [{ site: 'jobinja', id: '1', title: null, text: 'وضعیت درخواست شما تغییر کرد.', link: 'https://jobinja.ir/jobs/applied/X', read: false, createdAt: null, when: '۲ ساعت پیش', kind: null }],
      applicationChanges: { newIds: [], statusChanged: [{ id: 'X', jobTitle: 'برنامه‌نویس پایتون', from: 'sent', to: 'interview' }] },
      error: null,
    },
    { site: 'jobvision', newNotifications: [], applicationChanges: { newIds: [], statusChanged: [] }, error: 'سشن منقضی شده است.' },
  ]);
  assert.match(text, /جابینجا/);
  assert.match(text, /وضعیت درخواست شما تغییر کرد/);
  assert.match(text, /برنامه‌نویس پایتون.*ارسال‌شده.*مصاحبه/);
  assert.match(text, /جاب‌ویژن.*سشن منقضی/);
});

test('with no connected account the account part is empty', () => {
  assert.equal(formatAccountDigest([]), '');
});
