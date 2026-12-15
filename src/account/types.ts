import type { AccountSite } from '../types.ts';

/** The user's resume on a site, without contact details (phone, email, address, birth date), which tools never need. */
export interface AccountProfile {
  site: AccountSite;
  fullName: string | null;
  headline: string | null;
  about: string | null;
  city: string | null;
  totalExperienceYears: number | null;
  skills: Array<{ name: string; level: string | null }>;
  /** Dates are as the site gives them: Persian-calendar year/month. */
  /** ref: a stable id (site:exp:index) a tailored resume must point to, so no entry can be invented. */
  experiences: Array<{ ref: string; company: string; role: string; start: string | null; end: string | null; current: boolean; description: string | null; en?: { company: string | null; role: string | null } }>;
  educations: Array<{ ref: string; field: string; institute: string | null; level: string | null; start: number | null; end: number | null; ongoing: boolean; en?: { field: string | null; institute: string | null; level: string | null } }>;
  /** en: the English names Jobvision keeps for its English resume; Jobinja has none. */
  languages: Array<{ name: string; level: string | null; en?: { name: string | null; level: string | null } }>;
  /** gaps: what the site says is missing; gapsEnglish: the same for Jobvision's separate English resume. */
  completion: { percent: number | null; percentEnglish?: number | null; gaps: string[]; gapsEnglish?: string[] };
  lastUpdated?: string | null;
}

export type ApplicationStatus = 'sent' | 'reviewed' | 'interview' | 'rejected' | 'hired' | 'canceled' | 'closed' | 'other';

export interface AccountApplication {
  site: AccountSite;
  id: string;
  jobId: string | null;
  jobTitle: string;
  company: string;
  status: ApplicationStatus;
  /** The site's own wording. */
  statusText: string;
  appliedAt: string | null;
  seenByEmployer: boolean | null;
  seenAt: string | null;
  rejectionReason: string | null;
  newMessages: number | null;
  jobUrl: string | null;
  detailsUrl: string | null;
}

export interface AccountNotification {
  site: AccountSite;
  id: string;
  title: string | null;
  text: string;
  link: string | null;
  read: boolean;
  createdAt: string | null;
  /** Relative time as the site words it, e.g. «۲ ساعت پیش». */
  when: string | null;
  kind: string | null;
}

export interface JobAlert {
  site: AccountSite;
  id: string;
  name: string;
  alertsOn: boolean;
  keyword: string | null;
  filters: Record<string, unknown>;
  createdAt: string | null;
}

export interface ResumeViews {
  viewsLastQuarterFromApplications: number | null;
  viewsLastYearFromResumeBank: number | null;
  companies: Array<{ company: string | null; industry: string | null; viewedAt: string | null }>;
}
