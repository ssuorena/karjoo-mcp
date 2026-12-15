import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { SessionVault, type KeyProvider } from '../src/auth/vault.ts';
import { AccountService } from '../src/account/service.ts';
import type { FetchLike } from '../src/types.ts';

const NOW = new Date('2026-12-13T10:00:00Z');
type Call = { url: string; method: string; body: any; headers: Record<string, string> };

function setup(opts: { connect?: Array<'jobvision' | 'jobinja'>; jobinjaNotifications?: string; jvSameListForAll?: boolean } = {}) {
  let k: string | null = null;
  const kp: KeyProvider = { kind: 'keychain', get: () => k, set: (v) => { k = v; } };
  const vault = new SessionVault({ dir: mkdtempSync(join(tmpdir(), 'acs-')), keyProvider: kp });
  for (const site of opts.connect ?? []) {
    vault.save(site === 'jobvision'
      ? { site, cookies: [{ name: 'idsrv_v2', value: 'I', domain: 'account.jobvision.ir', path: '/', expires: 1900000000 }], accessToken: 'T', accessTokenExpiresAt: '2026-12-13T20:00:00Z', connectedAt: '2026-12-12T10:00:00Z' }
      : { site, cookies: [{ name: 'remember_x', value: 'R', domain: 'jobinja.ir', path: '/', expires: 1930000000 }], connectedAt: '2026-12-12T11:00:00Z' });
  }
  const calls: Call[] = [];
  const jvList = (body: any) => fixture(opts.jvSameListForAll || body?.applicationStatus === 6 ? 'account/jv-applications-closed.json' : 'account/jv-applications-empty.json');
  const fetchImpl: FetchLike = async (url, init) => {
    const body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    calls.push({ url, method: init?.method ?? 'GET', body, headers: Object.fromEntries(new Headers(init?.headers).entries()) });
    const json = (t: string) => new Response(t, { status: 200, headers: { 'content-type': 'application/json' } });
    const html = (t: string) => new Response(t, { status: 200, headers: { 'content-type': 'text/html' } });
    if (url.includes('MyCv/GetMyCv')) return json(fixture('account/jv-mycv.json'));
    if (url.includes('GetCvProgressStage')) return json(fixture('account/jv-progress.json'));
    if (url.includes('GetApplicationCountPerStatus')) return json(fixture('account/jv-counts.json'));
    if (url.includes('GetListOfApplications')) return json(jvList(body));
    if (url.includes('GetListOfNotifications')) return json(fixture('account/jv-notifications.json'));
    if (url.includes('SavedJobs/GetListOfSavedJobs')) return json(fixture('account/jv-saved-jobs.json'));
    if (url.includes('SavedJobs/Save') || url.includes('SavedJobs/Remove')) return json('{"isSuccess":true,"data":true}');
    if (url.includes('SavedSearch/GetList')) return json(fixture('account/jv-saved-search.json'));
    if (url.includes('Recommendation/Page')) return json(fixture('account/jv-recommended.json'));
    if (url.includes('CvView/CvViewReport')) return json(fixture('account/jv-cvview.json'));
    if (url.includes('jobinja.ir/app/cv-builder')) return html(fixture('account/jb-cv-builder.html'));
    if (url.includes('jobinja.ir/jobs/applied')) return html(fixture('account/jb-applied.html'));
    if (url.includes('jobinja.ir/api/v10/notifications/employee')) return json(opts.jobinjaNotifications ?? fixture('account/jb-notifications.json'));
    if (url.includes('jobinja.ir/recommended')) return html(fixture('jobinja-search.html'));
    return new Response('nf', { status: 404 });
  };
  const store = new Store(':memory:');
  const service = new AccountService({ http: new HttpClient({ fetchImpl, minIntervalMs: 0 }), store, vault, now: () => NOW });
  return { service, calls, vault, store };
}

test('status shows which accounts are connected, without any secret, and makes no request', async () => {
  const { service, calls } = setup({ connect: ['jobvision'] });
  const st = await service.status();
  assert.equal(calls.length, 0);
  assert.deepEqual(st.map((s) => [s.site, s.connected]), [['jobvision', true], ['jobinja', false]]);
  assert.equal(st[0]!.tokenValidUntil, '2026-12-13T20:00:00Z');
  assert.equal(st[0]!.loginCookieExpiresAt, new Date(1900000000 * 1000).toISOString());
  assert.equal(st[0]!.keyStorage, 'keychain');
  assert.ok(!JSON.stringify(st).includes('"T"') && !JSON.stringify(st).includes('idsrv_v2'));
});

test('disconnecting deletes only the local session', async () => {
  const { service, vault, calls } = setup({ connect: ['jobinja'] });
  assert.equal((await service.disconnect('jobinja')).removed, true);
  assert.equal(vault.load('jobinja'), null);
  assert.equal(calls.length, 0);
});

test('profile on each site', async () => {
  const { service } = setup({ connect: ['jobvision', 'jobinja'] });
  assert.equal((await service.profile('jobvision')).fullName, 'مریم نمونه');
  assert.equal((await service.profile('jobinja')).completion.percent, 70);
});

test('Jobvision applications read the open and the closed lists, labelled by each row', async () => {
  const { service, calls } = setup({ connect: ['jobvision'] });
  const r = await service.applications('jobvision');
  const statuses = calls.filter((c) => c.url.includes('GetListOfApplications')).map((c) => c.body.applicationStatus);
  assert.deepEqual(statuses.sort(), [0, 6]);
  assert.equal(r.items.length, 2);
  assert.equal(r.total, 2);
  assert.deepEqual(r.items.map((a) => a.status), ['closed', 'rejected']);
});

test('application status changes are reported against the previous check', async () => {
  const { service, store } = setup({ connect: ['jobinja'] });
  store.trackAccountItems('jobinja', 'application', [{ id: 'SHbqD', value: 'sent' }, { id: 'Zx1', value: 'interview' }], '2026-12-12T10:00:00Z');
  const r = await service.applications('jobinja');
  assert.deepEqual(r.changes.statusChanged, [{ id: 'SHbqD', jobTitle: 'برنامه‌نویس پایتون', from: 'sent', to: 'reviewed' }]);
  assert.deepEqual(r.changes.newIds, ['QwErT']);
  const again = await service.applications('jobinja');
  assert.deepEqual(again.changes.statusChanged, []);
  assert.deepEqual(again.changes.newIds, []);
});

test('notifications are read without marking them read on the site, and new ones are flagged', async () => {
  const { service, calls } = setup({ connect: ['jobvision'] });
  const first = await service.notifications('jobvision');
  const req = calls.find((c) => c.url.includes('GetListOfNotifications'))!;
  assert.equal(req.body.readOnly, true);
  assert.ok(!calls.some((c) => /seen/i.test(c.url)));
  assert.equal(first.newSinceLastCheck, 2);
  assert.deepEqual(first.items.map((n) => n.isNew), [true, true]);
  const second = await service.notifications('jobvision');
  assert.equal(second.newSinceLastCheck, 0);
});

test('bookmarks on Jobvision: list, save and remove go to the matching endpoints', async () => {
  const { service, calls } = setup({ connect: ['jobvision'] });
  const list = await service.bookmarks('list');
  assert.equal(list.jobs[0]!.title, 'Data Engineer');
  await service.bookmarks('save', '1000003');
  await service.bookmarks('remove', 'https://jobvision.ir/jobs/1000003');
  const posts = calls.filter((c) => c.method === 'POST').map((c) => c.url.replace(/^.*\/api\/v1\//, ''));
  assert.deepEqual(posts, ['SavedJobs/Save?jobPostId=1000003', 'SavedJobs/Remove?jobPostId=1000003']);
});

test('job alerts and resume views are Jobvision-only for now, and say so for Jobinja', async () => {
  const { service } = setup({ connect: ['jobvision', 'jobinja'] });
  assert.equal((await service.jobAlerts('jobvision'))[0]!.name, 'پایتون دورکاری');
  await assert.rejects(() => service.jobAlerts('jobinja'), /جاب‌ویژن/);
  assert.equal((await service.resumeViews()).companies.length, 2);
});

test('recommended jobs keep the site score where it is not zero', async () => {
  const { service } = setup({ connect: ['jobvision', 'jobinja'] });
  const jv = await service.recommended('jobvision');
  assert.deepEqual(jv.jobs.map((j) => [j.siteJobId, j.siteMatchScore]), [['601', 87], ['602', null]]);
  const jb = await service.recommended('jobinja');
  assert.ok(jb.jobs.length > 0);
});

test('without a connected account, logged-in tools explain how to connect', async () => {
  const { service } = setup();
  await assert.rejects(() => service.profile('jobinja'), /connect_account/);
});

test('the daily summary includes new notifications and status changes for connected accounts only', async () => {
  const { service } = setup({ connect: ['jobinja'] });
  const d = await service.digest();
  assert.deepEqual(d.map((x) => x.site), ['jobinja']);
  assert.equal(d[0]!.newNotifications.length, 2);
  assert.equal(d[0]!.applicationChanges.newIds.length, 3);
  assert.equal(d[0]!.error, null);
});

test('a Jobvision application that shows up in two status lists is counted once', async () => {
  const { service } = setup({ connect: ['jobvision'], jvSameListForAll: true });
  const r = await service.applications('jobvision');
  assert.deepEqual(r.items.map((a) => a.id), ['9001', '9002']);
});

test('with "since", items first seen after that time stay marked new, so a scheduled run does not hide them', async () => {
  const { service } = setup({ connect: ['jobinja'] });
  await service.notifications('jobinja');
  const later = await service.notifications('jobinja', '2026-12-13T00:00:00Z');
  assert.equal(later.newSinceLastCheck, 2);
  assert.deepEqual(later.items.map((n) => n.isNew), [true, true]);
  const none = await service.notifications('jobinja', '2026-12-14T00:00:00Z');
  assert.equal(none.newSinceLastCheck, 0);
});
