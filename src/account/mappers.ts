import * as cheerio from 'cheerio';
import { cleanText, tehranTime } from '../text.ts';
import type { AccountApplication, AccountNotification, AccountProfile, ApplicationStatus, JobAlert, ResumeViews } from './types.ts';

const STRUCTURE = (what: string) =>
  `ساختار صفحه‌ی ${what} جابینجا با انتظار جور نبود (شاید سایت تغییر کرده یا سشن منقضی شده است).`;

const txt = (v: unknown): string | null => (typeof v === 'string' && cleanText(v) ? cleanText(v) : null);
const ym = (y: unknown, m: unknown): string | null => (typeof y === 'number' && y > 0 ? (typeof m === 'number' && m > 0 ? `${y}/${String(m).padStart(2, '0')}` : String(y)) : null);

// ---------- Jobvision ----------

export function mapJvProfile(cv: any, progress: any): AccountProfile {
  const gaps: string[] = [];
  const gapsEnglish: string[] = [];
  for (const group of [progress?.basicInfoDefects, progress?.educationDefects, progress?.workExperienceDefects]) {
    for (const section of group ?? []) {
      for (const item of section.items ?? []) {
        if (item.isValid !== false || !item.message) continue;
        const text = section.title ? `${section.title}: ${item.message}` : item.message;
        // Jobvision keeps a Persian and an English resume; fields of the English one end in "En".
        (/En$/.test(item.fieldName ?? '') ? gapsEnglish : gaps).push(text);
      }
    }
  }
  const name = [txt(cv.firstNameFa), txt(cv.lastNameFa)].filter(Boolean).join(' ') || [txt(cv.firstNameEn), txt(cv.lastNameEn)].filter(Boolean).join(' ') || null;
  return {
    site: 'jobvision',
    fullName: name,
    headline: txt(cv.workExperienceTitle?.titleFa) ?? txt(cv.workExperienceTitle?.titleEn),
    about: txt(cv.aboutMeFa) ?? txt(cv.aboutMeEn),
    city: txt(cv.city?.titleFa),
    totalExperienceYears: typeof cv.totalWorkExperience === 'number' ? cv.totalWorkExperience : null,
    skills: [
      ...(cv.software?.listOfSoftwareSkills ?? []).map((s: any) => ({ name: txt(s.titleEn) ?? txt(s.titleFa) ?? '', level: txt(s.skillLevel?.titleFa) })),
      ...(cv.listOfOtherSkills ?? []).map((s: any) => ({ name: txt(s.title) ?? '', level: null })),
    ].filter((s) => s.name),
    experiences: (cv.workExprience?.listOfWorkExpriences ?? []).map((w: any, i: number) => ({
      ref: `jobvision:exp:${i}`,
      company: txt(w.companyFa) ?? txt(w.companyEn) ?? '',
      role: txt(w.roleTitleFa) ?? txt(w.roleTitleEn) ?? '',
      start: ym(w.startYear, w.startMonth),
      end: w.isMyCurrentJob ? null : ym(w.finishYear, w.finishMonth),
      current: Boolean(w.isMyCurrentJob),
      description: txt(w.achievementsDescFa) ?? txt(w.achievementsDescEn),
      en: { company: txt(w.companyEn), role: txt(w.roleTitleEn) },
    })),
    educations: (cv.education?.listOfEducations ?? []).map((e: any, i: number) => ({
      ref: `jobvision:edu:${i}`,
      field: txt(e.academicField?.titleFa) ?? txt(e.academicField?.titleEn) ?? '',
      institute: txt(e.titleFa) ?? txt(e.titleEn),
      level: txt(e.degreeLevel?.titleFa),
      start: e.startYear ?? null,
      end: e.isRemaining ? null : (e.finishYear ?? null),
      ongoing: Boolean(e.isRemaining),
      en: { field: txt(e.academicField?.titleEn), institute: txt(e.titleEn), level: txt(e.degreeLevel?.titleEn) },
    })),
    languages: (cv.language?.listOfLanguages ?? []).map((l: any) => ({
      name: txt(l.titleFa) ?? txt(l.titleEn) ?? '',
      level: txt(l.skillLevel?.titleFa),
      en: { name: txt(l.titleEn), level: txt(l.skillLevel?.titleEn) },
    })),
    completion: {
      percent: progress?.cvProgressPercentage ?? cv.cvCompletionPercentageFa ?? null,
      percentEnglish: progress?.cvEnProgressPercentage ?? cv.cvCompletionPercentageEn ?? null,
      gaps,
      gapsEnglish,
    },
    lastUpdated: txt(cv.lastUpdate),
  };
}

/** Jobvision does not document its status ids, so the site's own wording decides. */
function jvStatus(text: string): ApplicationStatus {
  const t = text.replace(/\u200c/g, ' ');
  if (/استخدام/.test(t)) return 'hired';
  if (/مصاحبه/.test(t)) return 'interview';
  if (/(^|\s)رد(\s|$)/.test(t)) return 'rejected';
  if (/انصراف|لغو/.test(t)) return 'canceled';
  if (/بسته|منقضی/.test(t)) return 'closed';
  // «در انتظار بررسی» is still waiting, so "waiting" wins over "review".
  if (/انتظار|ارسال/.test(t)) return 'sent';
  if (/بررسی|ارزیابی/.test(t)) return 'reviewed';
  return 'other';
}

export function mapJvApplications(rows: any[]): AccountApplication[] {
  return rows.map((r) => {
    const statusText = txt(r.applicationStatus?.titleFa) ?? txt(r.applicationStatus?.title) ?? '';
    const jobId = r.jobPost?.id != null ? String(r.jobPost.id) : null;
    return {
      site: 'jobvision',
      id: String(r.applicationId),
      jobId,
      jobTitle: txt(r.jobPost?.title) ?? '',
      company: txt(r.jobPost?.company?.nameFa) ?? txt(r.jobPost?.company?.nameEn) ?? '',
      status: jvStatus(statusText),
      statusText,
      appliedAt: txt(r.applicationTime),
      seenByEmployer: typeof r.isSeen === 'boolean' ? r.isSeen : null,
      seenAt: txt(r.firstSeenTimeByEmployer),
      rejectionReason: txt(r.rejectionReason),
      newMessages: null,
      jobUrl: jobId ? `https://jobvision.ir/jobs/${jobId}` : null,
      detailsUrl: null,
    };
  });
}

const absJv = (link: unknown): string | null => {
  const l = txt(link);
  if (!l) return null;
  return /^https?:\/\//.test(l) ? l : `https://jobvision.ir${l.startsWith('/') ? '' : '/'}${l}`;
};

export function mapJvNotifications(rows: any[]): AccountNotification[] {
  return rows.map((n) => ({
    site: 'jobvision',
    id: String(n.id),
    title: txt(n.title),
    text: txt(n.description) ?? '',
    link: absJv(n.link),
    read: Boolean(n.isSeen),
    createdAt: tehranTime(n.createdAt),
    when: txt(n.createdAtFaBeauty),
    kind: n.categoryId != null ? String(n.categoryId) : null,
  }));
}

const NOT_FILTERS = new Set(['keyword', 'requestedPage', 'pageSize', 'sortBy', 'searchId', 'lastSeen', 'searchSourceId', 'disablePenalties']);

export function mapJvSavedSearches(rows: any[]): JobAlert[] {
  return (rows ?? []).map((s) => {
    const filters: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(s.searchModel ?? {})) {
      if (NOT_FILTERS.has(k) || v == null || v === false || v === '' || (Array.isArray(v) && !v.length)) continue;
      filters[k] = v;
    }
    return {
      site: 'jobvision',
      id: String(s.id),
      name: txt(s.name) ?? '',
      alertsOn: Boolean(s.announcement),
      keyword: txt(s.searchModel?.keyword),
      filters,
      createdAt: tehranTime(s.createdAt),
    };
  });
}

export function mapJvCvViews(d: any): ResumeViews {
  return {
    viewsLastQuarterFromApplications: d?.totalApplicationCvViewInLastQuarter ?? null,
    viewsLastYearFromResumeBank: d?.totalCvBankCvViewInLastYear ?? null,
    companies: (d?.visitingCompanies ?? []).map((c: any) => ({
      company: txt(c.title),
      industry: txt(c.industries?.[0]?.titleFa),
      viewedAt: tehranTime(c.viewedAt),
    })),
  };
}

// ---------- Jobinja ----------

export function parseJbProfile(html: string): AccountProfile {
  const raw = cheerio.load(html)('cv-maker').attr('init-state');
  if (!raw) throw new Error(STRUCTURE('رزومه‌ساز'));
  let state: any;
  try {
    state = JSON.parse(Buffer.from(raw, 'base64').toString('utf8'));
  } catch {
    throw new Error(STRUCTURE('رزومه‌ساز'));
  }
  const cv = state?.cv;
  if (!cv) throw new Error(STRUCTURE('رزومه‌ساز'));
  const details = cv.score_details?.details ?? {};
  const gaps = Object.values(details as Record<string, any>)
    .filter((d) => typeof d?.score === 'number' && typeof d?.calculated_score === 'number' && d.calculated_score < d.score && d.message)
    .sort((a, b) => (a.priority ?? 0) - (b.priority ?? 0))
    .map((d) => cleanText(d.message));
  return {
    site: 'jobinja',
    fullName: txt(cv.full_name),
    headline: txt(cv.job_title),
    about: txt(cv.about),
    city: txt(cv.current_city?.name) ?? txt(cv.current_province?.name),
    totalExperienceYears: null,
    skills: (cv.skills ?? []).map((s: any) => ({ name: txt(s.name) ?? '', level: null })).filter((s: any) => s.name),
    experiences: (cv.work_experiences ?? []).map((w: any, i: number) => ({
      ref: `jobinja:exp:${i}`,
      company: txt(w.company) ?? '',
      role: txt(w.role) ?? '',
      start: ym(w.start_year, w.start_month),
      end: w.end_year ? ym(w.end_year, w.end_month) : null,
      current: !w.end_year,
      description: txt(w.description),
    })),
    educations: (cv.educations ?? []).map((e: any, i: number) => ({
      ref: `jobinja:edu:${i}`,
      field: txt(e.title) ?? '',
      institute: txt(e.institute),
      level: txt(e.translated_level) ?? txt(e.level),
      start: e.start_year ?? null,
      end: e.end_year ?? null,
      ongoing: !e.end_year,
    })),
    languages: (cv.languages ?? []).map((l: any) => ({ name: txt(l.language?.persian_name) ?? txt(l.language?.english_name) ?? '', level: txt(l.level) })),
    completion: { percent: typeof cv.score === 'number' ? cv.score : null, gaps },
  };
}

const JB_STATUS: Record<string, ApplicationStatus> = {
  pending: 'sent', sent: 'sent', read: 'reviewed', reviewed: 'reviewed', interview_accepted: 'interview',
  hired: 'hired', rejected: 'rejected', not_accepted: 'rejected', canceled: 'canceled', cancelled: 'canceled',
};
const JOB_PATH = /\/companies\/([A-Za-z0-9_-]+)\/jobs\/([A-Za-z0-9_-]+)/;

export function parseJbApplications(html: string): { total: number; lastPage: number; counts: Record<string, number>; items: AccountApplication[] } {
  const raw = cheerio.load(html)('application-list-wrapper').attr('init-state');
  if (!raw) throw new Error(STRUCTURE('درخواست‌های من'));
  let state: any;
  try {
    state = JSON.parse(raw);
  } catch {
    throw new Error(STRUCTURE('درخواست‌های من'));
  }
  const apps = state?.applications;
  if (!apps || !Array.isArray(apps.data)) throw new Error(STRUCTURE('درخواست‌های من'));
  const counts: Record<string, number> = {};
  for (const s of state.statuses ?? []) if (s.key && s.key !== 'all') counts[s.key] = Number(s.numbers ?? 0);
  const items = apps.data.map((a: any): AccountApplication => {
    const status = JB_STATUS[a.machine_status] ?? 'other';
    const m = typeof a.job_link === 'string' ? a.job_link.match(JOB_PATH) : null;
    return {
      site: 'jobinja',
      id: String(a.short_id),
      jobId: m ? `${m[1]}/${m[2]}` : null,
      jobTitle: txt(a.job?.title) ?? '',
      company: txt(a.job?.company?.persian_name) ?? txt(a.job?.company?.english_name) ?? '',
      status,
      statusText: txt(a.status) ?? '',
      appliedAt: txt(a.created_at),
      seenByEmployer: status === 'sent' ? false : status === 'other' ? null : true,
      seenAt: null,
      rejectionReason: null,
      newMessages: typeof a.new_messages?.count === 'number' ? a.new_messages.count : null,
      jobUrl: m ? `https://jobinja.ir/companies/${m[1]}/jobs/${m[2]}` : null,
      detailsUrl: txt(a.details_link),
    };
  });
  return { total: Number(apps.total ?? items.length), lastPage: Number(apps.last_page ?? 1), counts, items };
}

export function mapJbNotifications(json: any): AccountNotification[] {
  return (json?.data ?? []).map((n: any) => ({
    site: 'jobinja',
    id: String(n.id),
    title: null,
    text: txt(n.message) ?? '',
    link: txt(n.link),
    read: Boolean(n.read),
    createdAt: null,
    when: txt(n.how_long_ago),
    kind: txt(n.readable_type),
  }));
}

export interface JobinjaApplyForm {
  needsPhoneVerification: boolean;
  cvScore: number | null;
  minimumScore: number | null;
  isOutdated: boolean;
  isIncomplete: boolean;
}

/** The apply form on a logged-in Jobinja job page: what the site will ask for before it accepts an application. */
export function parseJbApplyForm(html: string): JobinjaApplyForm | null {
  const raw = cheerio.load(html)('oc-apply-form').attr('init-state');
  if (!raw) return null;
  // Plain JSON on the job page (unlike the base64 state of the resume and applications pages); accept both.
  let s: any;
  try {
    s = JSON.parse(raw.trim().startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8'));
  } catch {
    return null;
  }
  const e = s?.employee ?? {};
  return {
    needsPhoneVerification: Boolean(s?.needs_phone_verification),
    cvScore: typeof e.cvScore === 'number' ? e.cvScore : null,
    minimumScore: typeof e.minimum_required_cv_score === 'number' ? e.minimum_required_cv_score : null,
    isOutdated: Boolean(e.is_out_dated),
    isIncomplete: Boolean(e.is_incomplete),
  };
}
