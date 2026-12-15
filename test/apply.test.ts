import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture, fixtureJson } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { JobsService } from '../src/service.ts';
import { AccountService } from '../src/account/service.ts';
import { SessionVault, type KeyProvider } from '../src/auth/vault.ts';
import { ApplicationService } from '../src/apply/service.ts';
import type { FetchLike } from '../src/types.ts';
import type { TailoredResume } from '../src/resume/types.ts';

const NOW = new Date('2026-12-14T10:00:00Z');

function setup(opts: { jvApplied?: boolean; jbAppliedIncludesTarget?: () => boolean; localOnly?: boolean } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'apply-'));
  let k: string | null = null;
  const kp: KeyProvider = { kind: 'keychain', get: () => k, set: (v) => { k = v; } };
  const vault = new SessionVault({ dir, keyProvider: kp });
  vault.save({ site: 'jobvision', cookies: [{ name: 'idsrv_v2', value: 'I', domain: 'account.jobvision.ir', path: '/', expires: 0 }], accessToken: 'T', accessTokenExpiresAt: '2026-12-15T10:00:00Z', connectedAt: 'x' });
  vault.save({ site: 'jobinja', cookies: [{ name: 'remember_x', value: 'R', domain: 'jobinja.ir', path: '/', expires: 0 }], connectedAt: 'x' });
  const detail = fixtureJson('jobvision-detail.json');
  detail.data.userJobPostInfo = { isApplied: Boolean(opts.jvApplied), isCanceledApply: false };
  const applied = fixture('account/jb-applied.html');
  const calls: string[] = [];
  const fetchImpl: FetchLike = async (url) => {
    calls.push(url);
    const json = (t: string) => new Response(t, { status: 200, headers: { 'content-type': 'application/json' } });
    const html = (t: string) => new Response(t, { status: 200, headers: { 'content-type': 'text/html' } });
    if (url.includes('JobPost/Detail')) return json(JSON.stringify(detail));
    if (url.includes('MyCv/GetMyCv')) return json(fixture('account/jv-mycv.json'));
    if (url.includes('GetCvProgressStage')) return json(fixture('account/jv-progress.json'));
    if (url.includes('jobinja.ir/app/cv-builder')) return html(fixture('account/jb-cv-builder.html'));
    if (url.includes('jobinja.ir/companies/sampleco/jobs/aB1c')) return html(fixture('account/jb-job-loggedin.html'));
    if (url.includes('jobinja.ir/jobs/applied')) return html(opts.jbAppliedIncludesTarget?.() ? applied.replace(/companies\/a\/jobs\/AbC1/g, 'companies/sampleco/jobs/aB1c') : applied);
    return new Response('nf', { status: 404 });
  };
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  const store = new Store(':memory:');
  const accounts = new AccountService({ http, store, vault, now: () => NOW });
  const opened: string[] = [];
  const pdfs: string[] = [];
  const resumesDir = join(dir, 'resumes');
  const apps = new ApplicationService({
    jobs: new JobsService({ http, store }), accounts, store, resumesDir, now: () => NOW, localOnly: opts.localOnly,
    opener: async (u) => { opened.push(u); },
    pdf: async (html, out) => { pdfs.push(html); writeFileSync(out, '%PDF-1.4 fake'); return { path: out, pages: 1 }; },
  });
  return { apps, opened, pdfs, resumesDir, store, calls };
}

const RESUME: TailoredResume = {
  language: 'fa', headline: 'برنامه‌نویس پایتون', skills: ['Python', 'Django'],
  experiences: [{ ref: 'jobvision:exp:0', bullets: ['طراحی سرویس پرداخت'] }], educations: [{ ref: 'jobvision:edu:0' }],
};

test('a tailored resume becomes a PDF with contact details filled in by the server, not returned to the model', async () => {
  const { apps, pdfs } = setup();
  const r = await apps.generateResume(RESUME, { site: 'jobinja', jobId: 'sampleco/aB1c' });
  assert.ok(existsSync(r.path));
  assert.match(r.path, /jobinja-sampleco-aB1c-fa-/);
  assert.match(pdfs[0]!, /test@example\.com/);
  assert.match(pdfs[0]!, /مریم نمونه/);
  assert.ok(!JSON.stringify(r).includes('example.com') && !JSON.stringify(r).includes('0912'));
  assert.deepEqual(r.contactFilledFrom, 'jobvision');
  assert.equal(r.flags.length, 0);
  assert.equal(r.preview.experiences[0]!.company, 'شرکت الف');
});

test('an English resume gets the English name', async () => {
  const { apps, pdfs } = setup();
  await apps.generateResume({ ...RESUME, language: 'en', headline: 'Python Developer' });
  assert.match(pdfs[0]!, /Maryam Sample/);
});

test('a resume with an entry that is not in the profile is not made', async () => {
  const { apps, pdfs } = setup();
  await assert.rejects(() => apps.generateResume({ ...RESUME, experiences: [{ ref: 'jobvision:exp:42' }] }), /jobvision:exp:42/);
  assert.equal(pdfs.length, 0);
});

test('preparing a Jobinja application stores a draft and warns about what the site will refuse', async () => {
  const { apps } = setup();
  const pdf = await apps.generateResume(RESUME, { site: 'jobinja', jobId: 'sampleco/aB1c' });
  const d = await apps.prepare('jobinja', 'https://jobinja.ir/companies/sampleco/jobs/aB1c/slug?_ref=1', { resumePath: pdf.path, coverLetter: 'سلام' });
  assert.equal(d.status, 'draft');
  assert.equal(d.url, 'https://jobinja.ir/companies/sampleco/jobs/aB1c');
  assert.ok(d.warnings.some((w) => /موبایل/.test(w)));
  assert.ok(d.warnings.some((w) => /۳۰|30/.test(w) && /۴۰|40/.test(w)));
  assert.equal(d.resumePath, pdf.path);
  assert.equal((await apps.list()).length, 1);
});

test('a resume file from outside the resumes folder is refused', async () => {
  const { apps } = setup();
  await assert.rejects(() => apps.prepare('jobinja', 'sampleco/aB1c', { resumePath: '/etc/passwd' }), /پوشه/);
});

test('an ad already applied to is refused', async () => {
  const { apps } = setup({ jvApplied: true });
  await assert.rejects(() => apps.prepare('jobvision', '1000001', {}), /قبلاً/);
  const { apps: b } = setup({ jbAppliedIncludesTarget: () => true });
  await assert.rejects(() => b.prepare('jobinja', 'sampleco/aB1c', {}), /قبلاً/);
});

test('on Jobvision a PDF cannot be attached, and the draft says the profile is what gets sent', async () => {
  const { apps, resumesDir } = setup();
  const pdf = await apps.generateResume(RESUME);
  assert.ok(pdf.path.startsWith(resumesDir));
  const d = await apps.prepare('jobvision', '1000001', { resumePath: pdf.path });
  assert.ok(d.warnings.some((w) => /پروفایل/.test(w) && /PDF/.test(w)));
});

test('asking to send opens the ad in the browser and sends nothing itself; the draft is marked sent only when the site shows it', async () => {
  let appliedNow = false;
  const { apps, opened } = setup({ jbAppliedIncludesTarget: () => appliedNow });
  const d = await apps.prepare('jobinja', 'sampleco/aB1c', {});
  const r = await apps.requestSend(d.id);
  assert.deepEqual(opened, ['https://jobinja.ir/companies/sampleco/jobs/aB1c']);
  assert.equal(r.status, 'opened');
  assert.equal((await apps.list())[0]!.status, 'opened');
  appliedNow = true;
  assert.equal((await apps.list())[0]!.status, 'sent');
  await assert.rejects(() => apps.requestSend(d.id), /فرستاده/);
});

test('a draft can be discarded and an unknown one is reported', async () => {
  const { apps } = setup();
  const d = await apps.prepare('jobvision', '1000001', {});
  assert.equal((await apps.discard(d.id)).status, 'discarded');
  assert.deepEqual(await apps.list(), []);
  await assert.rejects(() => apps.requestSend('nope'), /پیدا نشد/);
});

test('checking the queue reads the Jobinja applications once, however many drafts are open', async () => {
  const { apps, calls } = setup();
  const a = await apps.prepare('jobinja', 'sampleco/aB1c', {});
  await apps.requestSend(a.id);
  // A second opened Jobinja draft, stored directly so the test does not need a second job page.
  const b = { ...(await apps.list())[0]!, id: 'second', jobId: 'other/Xy12', url: 'https://jobinja.ir/companies/other/jobs/Xy12' };
  (apps as any).save(b);
  calls.length = 0;
  await apps.list();
  assert.equal(calls.filter((u) => u.includes('/jobs/applied')).length, 1);
});

test('a fit assessment is checked against the real ad and resume, saved as an HTML report, and opened only when asked', async () => {
  const { apps, opened, resumesDir } = setup();
  const reqs = [
    { quote: 'Python', label: 'Python', category: 'skill' as const, importance: 'must' as const, status: 'met' as const, evidence: [{ type: 'skill' as const, ref: 'Python' }] },
    { quote: 'Redis', label: 'Redis', category: 'skill' as const, importance: 'must' as const, status: 'met' as const, evidence: [{ type: 'skill' as const, ref: 'Redis' }] },
    { quote: 'Kubernetes', label: 'Kubernetes', category: 'skill' as const, importance: 'must' as const, status: 'missing' as const },
  ];
  const r = await apps.assessFit('jobvision', '1000001', reqs, { open: false });
  assert.deepEqual(r.result.requirements.map((x) => x.status), ['met', 'unknown', 'unknown']);
  assert.ok(r.result.flags.some((f) => f.kind === 'quote_not_found'));
  assert.ok(existsSync(r.reportPath));
  assert.ok(r.reportPath.startsWith(join(resumesDir, '..', 'reports')) || r.reportPath.includes(`${join('reports', 'fit-jobvision-1000001-')}`));
  assert.deepEqual(opened, []);
  await apps.assessFit('jobvision', 'https://jobvision.ir/jobs/1000001', reqs, { open: true });
  assert.equal(opened.length, 1);
  assert.match(opened[0]!, /fit-jobvision-1000001-.*\.html$/);
});

test('a summary passed with the assessment is kept in the result and the report', async () => {
  const { apps } = setup();
  const r = await apps.assessFit('jobvision', '1000001', [
    { quote: 'Python', label: 'Python', category: 'skill', importance: 'must', status: 'met', evidence: [{ type: 'skill', ref: 'Python' }] },
  ], { summary: 'خلاصه‌ی کوتاه' });
  assert.equal(r.result.summary, 'خلاصه‌ی کوتاه');
  assert.match((await import('node:fs')).readFileSync(r.reportPath, 'utf8'), /خلاصه‌ی کوتاه/);
});

test('in local-only mode the fit uses only the local profile, never the connected accounts', async () => {
  const { apps, calls } = setup({ localOnly: true });
  await assert.rejects(
    apps.assessFit('jobvision', '1000001', [{ quote: 'Python', label: 'Python', category: 'skill', importance: 'must', status: 'met', evidence: [{ type: 'skill', ref: 'Python' }] }]),
    /save_local_profile/,
  );
  assert.equal(calls.filter((u) => /MyCv|cv-builder/.test(u)).length, 0, 'no resume was read from the sites');
});
