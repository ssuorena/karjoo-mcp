import { HttpClient } from './http.ts';
import { Store } from './store.ts';
import { JobvisionAdapter, jobvisionCityTitle, jobvisionProvinceOf } from './adapters/jobvision.ts';
import { JobinjaAdapter, type JobinjaMeta } from './adapters/jobinja.ts';
import { IrantalentAdapter } from './adapters/irantalent.ts';
import { groupDuplicates, type JobGroup } from './dedupe.ts';
import { scoreJob, turnsBySite } from './rank.ts';
import { SITES } from './types.ts';
import type { CanonicalJob, FilterOption, MatchCriterion, Profile, ScoredJob, SearchQuery, SearchResult, Site } from './types.ts';

export interface SiteSummary {
  site: Site;
  total: number | null;
  returned: number;
  page: number;
  pageSize: number;
}

export interface UnifiedSearch {
  sites: SiteSummary[];
  jobs: JobGroup[];
  warnings: string[];
  errors: Array<{ site: Site; message: string }>;
}

export interface RankedJob extends ScoredJob {
  /** "full": scored on the job page. "listing": scored on the search result only, so skills are a rough guess. */
  detailLevel: 'full' | 'listing';
  alsoOn: JobGroup['alsoOn'];
}

export interface RankRequest {
  query?: SearchQuery;
  sites?: Site[];
  jobs?: Array<{ site: Site; id: string }>;
  /** How many of the best listings to open for an exact score. */
  fetchDetails?: number;
  now?: Date;
}

export const SITE_FA: Record<Site, string> = { jobvision: 'جاب‌ویژن', jobinja: 'جابینجا', irantalent: 'ایران‌تلنت' };

const MAX_DETAILS = 10;
const isAscii = (s: string) => /^[\x20-\x7e]+$/.test(s);

export class JobsService {
  readonly store: Store;
  private readonly jobvision: JobvisionAdapter;
  private readonly jobinja: JobinjaAdapter;
  private readonly irantalent: IrantalentAdapter;

  constructor(deps: { http?: HttpClient; store?: Store } = {}) {
    const http = deps.http ?? new HttpClient();
    this.store = deps.store ?? new Store();
    this.jobvision = new JobvisionAdapter(http);
    this.jobinja = new JobinjaAdapter(http);
    this.irantalent = new IrantalentAdapter(http);
  }

  async searchJobs(query: SearchQuery, sites: readonly Site[] = SITES): Promise<UnifiedSearch> {
    const out: UnifiedSearch = { sites: [], jobs: [], warnings: [], errors: [] };
    const all: CanonicalJob[] = [];
    for (const site of SITES.filter((s) => sites.includes(s))) {
      try {
        const res = await this.searchSite(site, query);
        out.sites.push({ site, total: res.total, returned: res.jobs.length, page: res.page, pageSize: res.pageSize });
        out.warnings.push(...res.warnings);
        all.push(...res.jobs);
      } catch (err) {
        out.errors.push({ site, message: (err as Error).message });
      }
    }
    out.jobs = groupDuplicates(all);
    return out;
  }

  private async searchSite(site: Site, query: SearchQuery): Promise<SearchResult> {
    if (site === 'jobvision') return this.jobvision.search(query);
    if (site === 'jobinja') return this.jobinja.search(await this.forJobinja(query));
    return this.irantalent.search(query, async (city) => {
      try {
        return jobvisionProvinceOf(city, (await this.jobvision.refData()).locations);
      } catch {
        return null;
      }
    });
  }

  /** Jobinja only knows Persian place names; a slug such as "tehran" is translated through Jobvision's list. */
  private async forJobinja(query: SearchQuery): Promise<SearchQuery> {
    if (!query.city || !isAscii(query.city)) return query;
    try {
      const title = jobvisionCityTitle(query.city, (await this.jobvision.refData()).locations);
      return title ? { ...query, city: title } : query;
    } catch {
      return query;
    }
  }

  getJob(site: Site, id: string): Promise<CanonicalJob> {
    return this[site].getJob(id);
  }

  /** Ads like this one. Jobvision and Jobinja have their own list; for IranTalent it is the newest ads in the same categories and province. */
  async similarJobs(site: Site, id: string): Promise<{ basis: string; jobs: CanonicalJob[] }> {
    const basis = site === 'irantalent' ? 'تازه‌ترین آگهی‌های همان دسته‌ی شغلی و استان در ایران‌تلنت' : `پیشنهاد خود ${SITE_FA[site]}`;
    return { basis, jobs: await this[site].similar(id) };
  }

  async getMatchCriteria(site: Site, id: string): Promise<MatchCriterion[]> {
    if (site !== 'jobvision') throw new Error('معیارهای وزن‌دار کارفرما فقط در جاب‌ویژن وجود دارد؛ جابینجا و ایران‌تلنت چنین داده‌ای نمی‌دهند.');
    return this.jobvision.getMatchCriteria(id);
  }

  async filterOptions(sites: readonly Site[] = SITES): Promise<Partial<Record<Site, Record<string, FilterOption[]>>>> {
    const out: Partial<Record<Site, Record<string, FilterOption[]>>> = {};
    if (sites.includes('jobvision')) out.jobvision = await this.jobvision.filterOptions();
    if (sites.includes('jobinja')) out.jobinja = await this.jobinja.filterOptions();
    if (sites.includes('irantalent')) out.irantalent = await this.irantalent.filterOptions();
    return out;
  }

  /** Jobinja's filter lists, which carry the number of open ads for each entry. */
  jobinjaMeta(): Promise<JobinjaMeta> {
    return this.jobinja.meta();
  }

  private requireProfile(): Profile {
    const profile = this.store.getProfile();
    if (!profile) throw new Error('پروفایل محلی هنوز ذخیره نشده است. اول با save_local_profile مهارت‌ها، نقش‌های هدف و ترجیحات کاربر را ذخیره کنید.');
    return profile;
  }

  async rankJobs(req: RankRequest): Promise<{ ranked: RankedJob[]; warnings: string[]; errors: UnifiedSearch['errors'] }> {
    const profile = this.requireProfile();
    const now = req.now ?? new Date();
    const warnings: string[] = [];
    const errors: UnifiedSearch['errors'] = [];
    let ranked: RankedJob[] = [];

    if (req.jobs?.length) {
      for (const ref of req.jobs.slice(0, MAX_DETAILS)) {
        try {
          ranked.push(await this.scoreInDetail(ref.site, ref.id, profile, now, []));
        } catch (err) {
          errors.push({ site: ref.site, message: `${ref.id}: ${(err as Error).message}` });
        }
      }
      if (req.jobs.length > MAX_DETAILS) warnings.push(`فقط ${MAX_DETAILS} آگهی اول بررسی شد.`);
    } else if (req.query) {
      const found = await this.searchJobs(req.query, req.sites);
      warnings.push(...found.warnings);
      errors.push(...found.errors);
      ranked = found.jobs.map((g) => ({ ...scoreJob(g.job, profile, { now }), detailLevel: 'listing' as const, alsoOn: g.alsoOn }));
      ranked.sort(byScore);
      const limit = Math.min(MAX_DETAILS, Math.max(0, req.fetchDetails ?? 5));
      const open = turnsBySite(ranked.filter((r) => !r.rejectedBecause)).slice(0, limit);
      for (const item of open) {
        try {
          Object.assign(item, await this.scoreInDetail(item.job.site, item.job.siteJobId, profile, now, item.alsoOn, item.job));
        } catch (err) {
          errors.push({ site: item.job.site, message: `${item.job.siteJobId}: ${(err as Error).message}` });
        }
      }
    } else {
      throw new Error('برای رتبه‌بندی یا query بدهید یا فهرست jobs.');
    }
    ranked.sort(byScore);
    return { ranked, warnings, errors };
  }

  private async scoreInDetail(site: Site, id: string, profile: Profile, now: Date, alsoOn: JobGroup['alsoOn'], listing?: CanonicalJob): Promise<RankedJob> {
    const job = await this.getJob(site, id);
    // Jobvision's job page leaves out the required years that its search result carries.
    if (listing) job.minExperienceYears ??= listing.minExperienceYears;
    let criteria: MatchCriterion[] | undefined;
    if (site === 'jobvision' && !job.skills.length) {
      criteria = await this.jobvision.getMatchCriteria(id).catch(() => undefined);
    }
    return { ...scoreJob(job, profile, { now, criteria }), detailLevel: 'full', alsoOn };
  }

  /** Runs every saved search, remembers what it saw and returns only the jobs that are new. */
  async daily(now: Date = new Date()): Promise<{ at: string; searches: number; newJobs: RankedJob[]; warnings: string[]; errors: UnifiedSearch['errors'] }> {
    const searches = this.store.listSearches();
    if (!searches.length) throw new Error('هیچ جست‌وجوی ذخیره‌شده‌ای نیست. اول با ابزار saved_searches (action: save) دست‌کم یک جست‌وجو ذخیره کنید.');
    const at = now.toISOString();
    const profile = this.store.getProfile();
    const warnings: string[] = [];
    const errors: UnifiedSearch['errors'] = [];
    const fresh = new Map<string, JobGroup>();
    const unseenSites = this.store.lastRunAt() ? SITES.filter((s) => !this.store.hasJobsFrom(s)) : [];
    for (const s of searches) {
      const found = await this.searchJobs({ ...s.query, sort: s.query.sort ?? 'newest' });
      warnings.push(...found.warnings.map((w) => `${s.name}: ${w}`));
      errors.push(...found.errors.map((e) => ({ site: e.site, message: `${s.name}: ${e.message}` })));
      const newOnes = new Set(this.store.recordJobs(found.jobs.map((g) => g.job), at).map((j) => `${j.site}:${j.siteJobId}`));
      for (const g of found.jobs) {
        const key = `${g.job.site}:${g.job.siteJobId}`;
        if (newOnes.has(key)) fresh.set(key, g);
      }
    }
    for (const s of unseenSites) {
      const n = [...fresh.values()].filter((g) => g.job.site === s).length;
      if (n) warnings.push(`${SITE_FA[s]} اولین بار است که بررسی می‌شود؛ ${n} آگهی‌اش این بار «تازه» حساب شده است.`);
    }
    this.store.recordRun(at, fresh.size);
    const newJobs: RankedJob[] = [...fresh.values()].map((g) => {
      const scored: ScoredJob = profile
        ? scoreJob(g.job, profile, { now })
        : { job: g.job, score: 0, reasons: ['پروفایل محلی ذخیره نشده؛ امتیازی حساب نشد'], matchedSkills: [], missingSkills: [], rejectedBecause: null };
      return { ...scored, detailLevel: 'listing', alsoOn: g.alsoOn };
    });
    newJobs.sort(byScore);
    return { at, searches: searches.length, newJobs, warnings, errors };
  }

  newJobsSince(sinceIso?: string): { since: string | null; jobs: CanonicalJob[] } {
    const since = sinceIso ?? this.store.lastRunAt();
    if (!since) return { since: null, jobs: [] };
    return { since, jobs: this.store.newJobsSince(since) };
  }
}

function byScore(a: ScoredJob, b: ScoredJob): number {
  return Number(a.rejectedBecause != null) - Number(b.rejectedBecause != null) || b.score - a.score;
}
