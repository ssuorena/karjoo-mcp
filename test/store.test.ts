import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.ts';
import { dedupeKey } from '../src/dedupe.ts';
import type { CanonicalJob, Profile } from '../src/types.ts';

function job(id: string, title = 'Python Developer'): CanonicalJob {
  return {
    site: 'jobvision', siteJobId: id, url: `https://jobvision.ir/jobs/${id}`, title, company: 'نمونه‌الف', companyEn: null, city: null, province: null,
    isRemote: null, isInternship: null, workType: null, seniority: null, minExperienceYears: null, salary: null, skills: [], categories: [],
    benefits: [], descriptionText: null, postedAt: null, expiresAt: null, requirements: {}, dedupeKey: dedupeKey('نمونه‌الف', title + id),
  };
}

test('recordJobs returns only jobs that were not seen before', () => {
  const store = new Store(':memory:');
  assert.deepEqual(store.recordJobs([job('1'), job('2')], '2026-12-13T08:00:00Z').map((j) => j.siteJobId), ['1', '2']);
  assert.deepEqual(store.recordJobs([job('2'), job('3')], '2026-12-14T08:00:00Z').map((j) => j.siteJobId), ['3']);
});

test('newJobsSince lists jobs first seen after the given time', () => {
  const store = new Store(':memory:');
  store.recordJobs([job('1')], '2026-12-13T08:00:00Z');
  store.recordJobs([job('1'), job('2')], '2026-12-14T08:00:00Z');
  assert.deepEqual(store.newJobsSince('2026-12-13T12:00:00Z').map((j) => j.siteJobId), ['2']);
});

test('seeing a job again keeps its first-seen time', () => {
  const store = new Store(':memory:');
  store.recordJobs([job('1')], '2026-12-13T08:00:00Z');
  store.recordJobs([job('1')], '2026-12-15T08:00:00Z');
  assert.deepEqual(store.newJobsSince('2026-12-14T00:00:00Z'), []);
});

test('the profile round-trips and is null before it is saved', () => {
  const store = new Store(':memory:');
  assert.equal(store.getProfile(), null);
  const p: Profile = { targetRoles: ['Data Scientist'], skills: [{ name: 'Python', years: 5 }], preferences: { cities: ['تهران'] } };
  store.saveProfile(p, '2026-12-13T08:00:00Z');
  assert.deepEqual(store.getProfile(), p);
});

test('saved searches can be added, replaced, listed and removed', () => {
  const store = new Store(':memory:');
  store.saveSearch('py', { keyword: 'python' });
  store.saveSearch('py', { keyword: 'python', remote: true });
  store.saveSearch('ds', { keyword: 'data scientist' });
  assert.deepEqual(store.listSearches(), [{ name: 'ds', query: { keyword: 'data scientist' } }, { name: 'py', query: { keyword: 'python', remote: true } }]);
  assert.equal(store.deleteSearch('py'), true);
  assert.equal(store.deleteSearch('py'), false);
});

test('the time of the last daily run is remembered', () => {
  const store = new Store(':memory:');
  assert.equal(store.lastRunAt(), null);
  store.recordRun('2026-12-13T08:00:00Z', 4);
  store.recordRun('2026-12-14T08:00:00Z', 1);
  assert.equal(store.lastRunAt(), '2026-12-14T08:00:00Z');
});

test('the database file on disk is readable only by its owner', async () => {
  const { mkdtempSync, statSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const p = join(mkdtempSync(join(tmpdir(), 'store-')), 'data.db');
  const s = new Store(p);
  s.saveProfile({ targetRoles: ['x'], skills: [], preferences: { cities: [] } } as never);
  assert.equal(statSync(p).mode & 0o777, 0o600);
});
