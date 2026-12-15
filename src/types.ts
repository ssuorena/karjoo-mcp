/** Sites where the user can connect an account. */
export type AccountSite = 'jobvision' | 'jobinja';
export const ACCOUNT_SITES: readonly AccountSite[] = ['jobvision', 'jobinja'];

/** Sites that can be searched. IranTalent is read without an account only. */
export type Site = AccountSite | 'irantalent';
export const SITES: readonly Site[] = ['jobvision', 'jobinja', 'irantalent'];

/** Salary in full tomans (not millions), whatever unit the site used. */
export interface Salary {
  minToman: number | null;
  maxToman: number | null;
  text: string;
}

export interface JobSkill {
  name: string;
  level?: string | null;
}

export interface CanonicalJob {
  site: Site;
  /** Jobvision and IranTalent: numeric id. Jobinja: "<companySlug>/<shortId>". */
  siteJobId: string;
  url: string;
  title: string;
  company: string;
  companyEn: string | null;
  city: string | null;
  province: string | null;
  isRemote: boolean | null;
  isInternship: boolean | null;
  workType: string | null;
  seniority: string | null;
  minExperienceYears: number | null;
  /** null means the site did not show a salary; it does not mean zero. */
  salary: Salary | null;
  skills: JobSkill[];
  categories: string[];
  benefits: string[];
  /** Plain text. null in search results; filled by get_job. */
  descriptionText: string | null;
  /** ISO date or datetime. */
  postedAt: string | null;
  expiresAt: string | null;
  /** Extra site-specific requirements (education, gender, military service, ...). */
  requirements: Record<string, string[]>;
  dedupeKey: string;
}

export type WorkType = 'full-time' | 'part-time' | 'project-based';
export type SortOrder = 'relevance' | 'newest' | 'salary';
export type Seniority = 'intern' | 'junior' | 'specialist' | 'senior' | 'manager' | 'executive';
export type Benefit = 'insurance' | 'flexible-hours' | 'loan' | 'bonus' | 'commission' | 'stock';

export interface SearchQuery {
  keyword?: string;
  /** Persian name ("تهران") or a site slug ("tehran"). */
  city?: string;
  remote?: boolean;
  internship?: boolean;
  workType?: WorkType;
  /** The candidate's years of experience; mapped to each site's own bucket. */
  experienceYears?: number;
  minSalaryMillionToman?: number;
  /** Only jobs posted in the last N days. Jobvision only. */
  postedWithinDays?: number;
  /**
   * The filters below narrow the search so much that unfiltered results would mislead:
   * a site that cannot apply one of them is left out, with a warning.
   * Names are matched against each site's own list; give several names to cover sites that word them differently.
   */
  categories?: string[];
  industries?: string[];
  seniority?: Seniority;
  benefits?: Benefit[];
  /** Military-service placement (امریه). */
  militaryService?: boolean;
  disabilityFriendly?: boolean;
  /** Public-sector ads. Jobvision only. */
  publicSector?: boolean;
  sort?: SortOrder;
  page?: number;
}

export interface SearchResult {
  site: Site;
  total: number | null;
  page: number;
  pageSize: number;
  jobs: CanonicalJob[];
  /** Filters that could not be applied on this site, in plain words. */
  warnings: string[];
}

export interface MatchCriterion {
  name: string;
  /** Employer's weight for this criterion, 0-100. */
  weight: number;
  expected: string[];
}

export interface FilterOption {
  value: string;
  label: string;
  labelEn?: string | null;
  count?: number | null;
}

export interface ProfileSkill {
  name: string;
  level?: string | null;
  years?: number | null;
}

export interface Profile {
  name?: string;
  title?: string;
  about?: string;
  targetRoles: string[];
  skills: ProfileSkill[];
  totalExperienceYears?: number | null;
  preferences: {
    cities: string[];
    remoteOk?: boolean;
    remoteOnly?: boolean;
    minSalaryMillionToman?: number | null;
    workTypes?: WorkType[];
  };
}

export interface ScoredJob {
  job: CanonicalJob;
  /** 0-100. */
  score: number;
  reasons: string[];
  matchedSkills: string[];
  missingSkills: string[];
  /** Set when a hard filter rejected the job; such jobs get score 0. */
  rejectedBecause: string | null;
}

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;
