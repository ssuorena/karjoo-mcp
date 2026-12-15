import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve, sep } from 'node:path';
import { spawn } from 'node:child_process';
import type { JobsService } from '../service.ts';
import type { AccountService } from '../account/service.ts';
import type { Store } from '../store.ts';
import type { AccountSite, Site } from '../types.ts';
import { parseJobvisionId } from '../adapters/jobvision.ts';
import { parseJobinjaId } from '../adapters/jobinja.ts';
import { parseIrantalentId } from '../adapters/irantalent.ts';
import { checkHonesty } from '../resume/honesty.ts';
import { htmlToPdf, renderResumeHtml } from '../resume/render.ts';
import { assessFit } from '../fit/assess.ts';
import { renderFitReport } from '../fit/report.ts';
import type { FitRequirementInput, FitResult } from '../fit/types.ts';
import type { HonestyFlag, ResolvedEducation, ResolvedExperience, TailoredResume } from '../resume/types.ts';

export type DraftStatus = 'draft' | 'opened' | 'sent' | 'discarded';

export interface Draft {
  id: string;
  site: AccountSite;
  jobId: string;
  jobTitle: string;
  company: string;
  /** Rebuilt from site and id; never taken from the model or the ad. */
  url: string;
  resumePath: string | null;
  coverLetter: string | null;
  warnings: string[];
  status: DraftStatus;
  createdAt: string;
  openedAt: string | null;
  sentAt: string | null;
}

export type Opener = (url: string) => Promise<void>;
export type PdfWriter = (html: string, outPath: string) => Promise<{ path: string; pages: number }>;

/** Opens a URL in the user's default browser, where they are already signed in. */
export const defaultOpener: Opener = (url) =>
  new Promise((ok, fail) => {
    const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : ['xdg-open', [url]];
    const p = spawn(cmd as string, args as string[], { stdio: 'ignore', detached: true });
    p.on('error', fail);
    p.on('spawn', () => {
      p.unref();
      ok();
    });
  });

function jobUrl(site: AccountSite, id: string): string {
  return site === 'jobvision' ? `https://jobvision.ir/jobs/${id}` : `https://jobinja.ir/companies/${id}`.replace(/\/([^/]+)$/, '/jobs/$1');
}

const fa = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!);

/**
 * Tailored resumes and the send queue. This service never submits an application: requestSend opens the ad in the
 * user's own browser, and the user presses the site's own button. A draft becomes "sent" only when the site shows it.
 */
export class ApplicationService {
  private readonly jobs: JobsService;
  private readonly accounts: AccountService;
  private readonly store: Store;
  private readonly resumesDir: string;
  private readonly now: () => Date;
  private readonly opener: Opener;
  private readonly pdf: PdfWriter;
  private readonly localOnly: boolean;

  /** localOnly: the fit reads only the local profile, never the connected accounts (for the HTTP server). */
  constructor(deps: { jobs: JobsService; accounts: AccountService; store: Store; resumesDir: string; now?: () => Date; opener?: Opener; pdf?: PdfWriter; localOnly?: boolean }) {
    this.jobs = deps.jobs;
    this.accounts = deps.accounts;
    this.store = deps.store;
    this.resumesDir = deps.resumesDir;
    this.now = deps.now ?? (() => new Date());
    this.opener = deps.opener ?? defaultOpener;
    this.pdf = deps.pdf ?? htmlToPdf;
    this.localOnly = deps.localOnly ?? false;
  }

  async generateResume(
    resume: TailoredResume,
    forJob?: { site: Site; jobId: string },
  ): Promise<{ path: string; pages: number; flags: HonestyFlag[]; contactFilledFrom: AccountSite | null; preview: { headline: string; skills: string[]; experiences: ResolvedExperience[]; educations: ResolvedEducation[] } }> {
    const sources = await this.accounts.connectedProfiles();
    if (!sources.length) throw new Error('برای ساخت رزومه دست‌کم یک حساب باید وصل باشد تا سوابق از رزومه‌ی واقعی شما خوانده شود (connect_account).');
    const h = checkHonesty(resume, sources, this.store.getProfile());
    if (h.blocking.length) throw new Error(`رزومه ساخته نشد:\n- ${h.blocking.join('\n- ')}`);
    const c = await this.accounts.contact(resume.language);
    const html = renderResumeHtml({
      language: resume.language,
      contact: c?.contact ?? { name: null, email: null, phone: null, linkedin: null, city: null },
      headline: resume.headline,
      summary: resume.summary,
      skills: resume.skills,
      experiences: h.resolved.experiences,
      educations: h.resolved.educations,
      languages: resume.languages,
    });
    mkdirSync(this.resumesDir, { recursive: true, mode: 0o700 });
    const stamp = this.now().toISOString().replace(/[-:]/g, '').slice(0, 15);
    const tag = forJob ? `${forJob.site}-${forJob.jobId.replace(/[^A-Za-z0-9]+/g, '-')}` : 'general';
    const out = await this.pdf(html, join(this.resumesDir, `${tag}-${resume.language}-${stamp}.pdf`));
    return {
      path: out.path,
      pages: out.pages,
      flags: h.flags,
      contactFilledFrom: c?.source ?? null,
      preview: { headline: resume.headline, skills: resume.skills, experiences: h.resolved.experiences, educations: h.resolved.educations },
    };
  }

  private checkResumePath(p: string): string {
    const full = resolve(p);
    if (!existsSync(full)) throw new Error('فایل رزومه پیدا نشد؛ اول با generate_resume_pdf بسازیدش.');
    mkdirSync(this.resumesDir, { recursive: true, mode: 0o700 });
    const dir = realpathSync(this.resumesDir);
    if (!realpathSync(full).startsWith(dir + sep)) throw new Error('فایل رزومه باید از پوشه‌ی رزومه‌های همین برنامه باشد (ساخته‌شده با generate_resume_pdf).');
    return full;
  }

  /**
   * Checks a fit assessment the model wrote against the ad (as the site serves it now) and the user's real resume,
   * scores it, and saves a Persian HTML report next to the resumes. Opens it in the browser only when asked.
   */
  async assessFit(site: Site, job: string, requirements: FitRequirementInput[], opts: { open?: boolean; summary?: string } = {}): Promise<{ result: FitResult; reportPath: string; opened: boolean }> {
    const jobId = site === 'jobvision' ? parseJobvisionId(job) : site === 'irantalent' ? parseIrantalentId(job) : parseJobinjaId(job).siteJobId;
    const profiles = this.localOnly ? [] : await this.accounts.connectedProfiles();
    const local = this.store.getProfile();
    if (!profiles.length && !local) throw new Error(this.localOnly ? 'برای سنجش تناسب، اول پروفایل محلی را با save_local_profile بسازید.' : 'برای سنجش تناسب، یک حساب را وصل کنید (connect_account) یا پروفایل محلی را با save_local_profile بسازید.');
    const ad = await this.jobs.getJob(site, jobId);
    let criteria: Awaited<ReturnType<JobsService['getMatchCriteria']>> = [];
    if (site === 'jobvision') criteria = await this.jobs.getMatchCriteria(site, jobId).catch(() => []);
    const result = assessFit(ad, criteria, profiles, local, requirements, this.now());
    if (opts.summary?.trim()) result.summary = opts.summary.trim();
    const dir = join(dirname(this.resumesDir), 'reports');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const stamp = this.now().toISOString().replace(/[-:]/g, '').replace(/\..*$/, '');
    const reportPath = join(dir, `fit-${site}-${jobId.replace(/[^A-Za-z0-9_-]/g, '_')}-${stamp}.html`);
    writeFileSync(reportPath, renderFitReport(result), { mode: 0o600 });
    if (opts.open) await this.opener(reportPath);
    return { result, reportPath, opened: Boolean(opts.open) };
  }

  async prepare(site: AccountSite, job: string, opts: { resumePath?: string; coverLetter?: string }): Promise<Draft> {
    const jobId = site === 'jobvision' ? parseJobvisionId(job) : parseJobinjaId(job).siteJobId;
    if (!this.accounts.vault.connectedSites().includes(site)) throw new Error(`اول حساب ${site} را با connect_account وصل کنید.`);
    const resumePath = opts.resumePath ? this.checkResumePath(opts.resumePath) : null;
    const warnings: string[] = [];
    if (site === 'jobvision') {
      const st = await this.accounts.jobvisionApplyState(jobId);
      if (st.isApplied) throw new Error('قبلاً برای این آگهی درخواست فرستاده‌اید.');
      if (st.isExpired) throw new Error('این آگهی منقضی شده است.');
      if (resumePath) warnings.push('جاب‌ویژن فایل PDF جدا نمی‌گیرد؛ کارفرما همان پروفایل جاب‌ویژن شما را می‌بیند. این PDF فقط برای استفاده‌ی خودتان است.');
    } else {
      if (await this.accounts.jobinjaHasApplied(jobId)) throw new Error('قبلاً برای این آگهی درخواست فرستاده‌اید.');
      const f = await this.accounts.jobinjaApplyForm(jobId);
      if (!f) warnings.push('فرم ارسال جابینجا خوانده نشد؛ ممکن است آگهی بسته شده باشد یا سایت تغییر کرده باشد.');
      else {
        if (f.needsPhoneVerification) warnings.push('جابینجا قبل از ارسال، تأیید شماره موبایل می‌خواهد.');
        if (f.cvScore != null && f.minimumScore != null && f.cvScore < f.minimumScore)
          warnings.push(`امتیاز رزومه‌ی جابینجای شما ${fa(f.cvScore)} است و برای ارسال با پروفایل دست‌کم ${fa(f.minimumScore)} لازم است؛ با فایل PDF هنوز می‌شود فرستاد.`);
        if (f.isOutdated) warnings.push('جابینجا رزومه‌ی شما را قدیمی می‌داند؛ بهتر است قبل از ارسال به‌روزش کنید.');
      }
      if (resumePath) warnings.push('در فرم جابینجا گزینه‌ی ارسال با فایل را انتخاب کنید و همین PDF را پیوست کنید.');
    }
    const ad = await this.jobs.getJob(site, jobId);
    const existing = this.store.listDrafts<Draft>(['draft', 'opened']).find((d) => d.site === site && d.jobId === jobId);
    const nowIso = this.now().toISOString();
    const draft: Draft = {
      id: existing?.id ?? randomBytes(4).toString('hex'),
      site,
      jobId,
      jobTitle: ad.title,
      company: ad.company,
      url: jobUrl(site, jobId),
      resumePath,
      coverLetter: opts.coverLetter?.trim() || null,
      warnings,
      status: 'draft',
      createdAt: existing?.createdAt ?? nowIso,
      openedAt: null,
      sentAt: null,
    };
    this.save(draft);
    return draft;
  }

  private save(d: Draft): void {
    this.store.saveDraft(d, d, this.now().toISOString());
  }

  private get(id: string): Draft {
    const d = this.store.getDraft<Draft>(id);
    if (!d) throw new Error(`پیش‌نویس ${id} پیدا نشد.`);
    return d;
  }

  private async appliedOnSite(d: Draft): Promise<boolean> {
    return d.site === 'jobvision' ? (await this.accounts.jobvisionApplyState(d.jobId)).isApplied : this.accounts.jobinjaHasApplied(d.jobId);
  }

  /** Drafts waiting, opened or sent. Opened ones are checked against the site first and marked sent when found there. */
  async list(): Promise<Draft[]> {
    const opened = this.store.listDrafts<Draft>(['opened']);
    let jobinja: Set<string> | null = null;
    for (const d of opened) {
      try {
        let applied: boolean;
        if (d.site === 'jobinja') {
          jobinja ??= await this.accounts.jobinjaAppliedIds();
          applied = jobinja.has(d.jobId);
        } else applied = (await this.accounts.jobvisionApplyState(d.jobId)).isApplied;
        if (applied) this.save({ ...d, status: 'sent', sentAt: this.now().toISOString() });
      } catch {
        // Checked again next time.
      }
    }
    return this.store.listDrafts<Draft>(['draft', 'opened', 'sent']);
  }

  async discard(id: string): Promise<Draft> {
    const d = { ...this.get(id), status: 'discarded' as const };
    this.save(d);
    return d;
  }

  /**
   * Opens the ad in the user's browser so they can send it with the site's own button. Sends nothing itself.
   */
  async requestSend(id: string): Promise<{ status: DraftStatus; url: string; resumePath: string | null; coverLetter: string | null; steps: string[] }> {
    const d = this.get(id);
    if (d.status === 'sent') throw new Error('این درخواست قبلاً فرستاده شده است.');
    if (d.status === 'discarded') throw new Error('این پیش‌نویس کنار گذاشته شده است.');
    if (await this.appliedOnSite(d)) {
      this.save({ ...d, status: 'sent', sentAt: this.now().toISOString() });
      throw new Error('این درخواست قبلاً فرستاده شده است (روی سایت ثبت است).');
    }
    await this.opener(d.url);
    const opened = { ...d, status: 'opened' as const, openedAt: this.now().toISOString() };
    this.save(opened);
    const steps = [
      'صفحه‌ی آگهی در مرورگر شما باز شد. اگر وارد حساب نیستید، اول وارد شوید.',
      d.site === 'jobinja' && d.resumePath ? `در فرم ارسال، «ارسال با فایل» را انتخاب کنید و این فایل را پیوست کنید: ${d.resumePath}` : null,
      d.coverLetter ? 'متن نامه‌ی همراه را از همین پاسخ کپی کنید و در فرم بگذارید.' : null,
      'خودتان دکمه‌ی «ارسال رزومه» سایت را بزنید. این برنامه چیزی نمی‌فرستد.',
      'بعد از ارسال، list_send_queue وضعیت را از روی سایت بررسی می‌کند.',
    ].filter((s): s is string => Boolean(s));
    return { status: 'opened', url: d.url, resumePath: d.resumePath, coverLetter: d.coverLetter, steps };
  }
}
