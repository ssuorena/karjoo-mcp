import type { HttpClient } from '../http.ts';
import type { Store } from '../store.ts';
import type { CanonicalJob, AccountSite } from '../types.ts';
import { ACCOUNT_SITES } from '../types.ts';
import { mapJobvisionSearchItem, parseJobvisionId } from '../adapters/jobvision.ts';
import { parseJobinjaSearch } from '../adapters/jobinja.ts';
import { JobinjaAccount, JobvisionAccount } from '../auth/clients.ts';
import { LoginManager, type LoginStatus } from '../auth/login.ts';
import { parseCookieInput } from '../auth/import.ts';
import type { SessionVault } from '../auth/vault.ts';
import {
  mapJbNotifications, mapJvApplications, parseJbApplyForm, type JobinjaApplyForm, mapJvCvViews, mapJvNotifications, mapJvProfile, mapJvSavedSearches, parseJbApplications, parseJbProfile,
} from './mappers.ts';
import type { AccountApplication, AccountNotification, AccountProfile, JobAlert, ResumeViews } from './types.ts';
import type { Contact } from '../resume/render.ts';

export interface AccountStatus {
  site: AccountSite;
  connected: boolean;
  connectedAt: string | null;
  login: LoginStatus;
  keyStorage: 'keychain' | 'file';
  tokenValidUntil: string | null;
  loginCookieExpiresAt: string | null;
}

export interface ApplicationsResult {
  site: AccountSite;
  page: number;
  total: number;
  counts: Record<string, number> | null;
  items: AccountApplication[];
  changes: { newIds: string[]; statusChanged: Array<{ id: string; jobTitle: string; from: string; to: string }> };
}

export interface NotificationsResult {
  site: AccountSite;
  total: number | null;
  newSinceLastCheck: number;
  items: Array<AccountNotification & { isNew: boolean }>;
}

export interface SiteDigest {
  site: AccountSite;
  newNotifications: AccountNotification[];
  applicationChanges: ApplicationsResult['changes'];
  error: string | null;
}

const ONLY_JOBVISION = 'این قابلیت فعلاً فقط برای جاب‌ویژن ساخته شده است؛ جابینجا برایش API خوانا ندارد.';

/** Everything that needs the user's own account. Read-only on the sites, except Jobvision bookmarks. */
export class AccountService {
  readonly vault: SessionVault;
  readonly login: LoginManager;
  private readonly store: Store;
  private readonly jv: JobvisionAccount;
  private readonly jb: JobinjaAccount;
  private readonly now: () => Date;

  constructor(deps: { http: HttpClient; store: Store; vault: SessionVault; login?: LoginManager; now?: () => Date }) {
    this.store = deps.store;
    this.vault = deps.vault;
    this.now = deps.now ?? (() => new Date());
    this.login = deps.login ?? new LoginManager({ vault: deps.vault });
    this.jv = new JobvisionAccount({ http: deps.http, vault: deps.vault, now: this.now });
    this.jb = new JobinjaAccount({ http: deps.http, vault: deps.vault });
  }

  async status(): Promise<AccountStatus[]> {
    return ACCOUNT_SITES.map((site) => {
      let s = null;
      try {
        s = this.vault.load(site);
      } catch {
        // Unreadable session: reported as not connected; connect_account replaces it.
      }
      const persistent = (s?.cookies ?? []).filter((c) => c.expires > 0).map((c) => c.expires);
      return {
        site,
        connected: Boolean(s),
        connectedAt: s?.connectedAt ?? null,
        login: this.login.status(site),
        keyStorage: this.vault.keyStorage,
        tokenValidUntil: s?.accessTokenExpiresAt ?? null,
        loginCookieExpiresAt: persistent.length ? new Date(Math.min(...persistent) * 1000).toISOString() : null,
      };
    });
  }

  connect(site: AccountSite): Promise<LoginStatus> {
    return this.login.start(site);
  }

  /**
   * Saves a login cookie the user copied from their own browser, for sign-in methods the login window cannot use
   * (Google refuses browsers opened by a program). Kept only if a test request shows it is logged in.
   */
  async importSession(site: AccountSite, cookieText: string): Promise<{ site: AccountSite; connected: true }> {
    const cookies = parseCookieInput(site, cookieText);
    let previous = null;
    try {
      previous = this.vault.load(site);
    } catch {
      // An unreadable old session is simply replaced.
    }
    this.vault.save({ site, cookies, connectedAt: this.now().toISOString() });
    try {
      if (site === 'jobinja') parseJbApplications(await this.jb.page('/jobs/applied'));
      else await this.jv.verify();
    } catch (e) {
      if (previous) this.vault.save(previous);
      else this.vault.remove(site);
      throw new Error(`با این کوکی وارد حساب نشد، پس ذخیره نشد. مطمئن شوید در همان مرورگر وارد حساب هستید و مقدار کامل کوکی را کپی کرده‌اید. (${(e as Error).message})`);
    }
    return { site, connected: true };
  }

  async disconnect(site: AccountSite): Promise<{ site: AccountSite; removed: boolean }> {
    await this.login.cancel(site);
    return { site, removed: this.vault.remove(site) };
  }

  async profile(site: AccountSite): Promise<AccountProfile> {
    if (site === 'jobvision') {
      const cv = await this.jv.api('GET', 'MyCv/GetMyCv');
      const progress = await this.jv.api('GET', 'Cv/GetCvProgressStage');
      return mapJvProfile(cv, progress);
    }
    return parseJbProfile(await this.jb.page('/app/cv-builder'));
  }

  async applications(site: AccountSite, page = 1, since?: string): Promise<ApplicationsResult> {
    let items: AccountApplication[];
    let total: number;
    let counts: Record<string, number> | null = null;
    if (site === 'jobvision') {
      const c = await this.jv.api<Record<string, number>>('GET', 'Application/GetApplicationCountPerStatus');
      // Status ids are undocumented: 0 holds the open applications and 6 those whose ad has closed (the only ids seen in use).
      const lists = [];
      for (const applicationStatus of [0, 6]) {
        lists.push(await this.jv.api('POST', 'Application/GetListOfApplications', { applicationStatus, pageSize: 20, pageNumber: page, jobFairId: null, sortType: 1 }));
      }
      const seen = new Set<string>();
      items = lists.flatMap((l: any) => mapJvApplications(l?.result ?? [])).filter((a) => !seen.has(a.id) && Boolean(seen.add(a.id)));
      total = Number(c?.applyCount ?? items.length);
      counts = c ?? null;
    } else {
      const r = parseJbApplications(await this.jb.page(`/jobs/applied${page > 1 ? `?page=${page}` : ''}`));
      items = r.items;
      total = r.total;
      counts = r.counts;
    }
    const t = this.store.trackAccountItems(site, 'application', items.map((a) => ({ id: a.id, value: a.status })), this.now().toISOString());
    const byId = new Map(items.map((a) => [a.id, a]));
    return {
      site,
      page,
      total,
      counts,
      items,
      changes: { newIds: since ? items.map((a) => a.id).filter((id) => this.store.accountItemsSince(site, 'application', since).has(id)) : t.newIds, statusChanged: t.changed.map((c) => ({ id: c.id, jobTitle: byId.get(c.id)?.jobTitle ?? '', from: c.from, to: c.to })) },
    };
  }

  /** Reads the first page of notifications. Never marks anything as read on the site. */
  async notifications(site: AccountSite, since?: string): Promise<NotificationsResult> {
    let list: AccountNotification[];
    let total: number | null;
    if (site === 'jobvision') {
      const d = await this.jv.api('POST', 'Notifications/GetListOfNotifications', { page: 1, pageSize: 20, status: 0, readOnly: true });
      list = mapJvNotifications(d?.data ?? []);
      total = d?.recordCount ?? null;
    } else {
      const j = await this.jb.json('/api/v10/notifications/employee');
      list = mapJbNotifications(j);
      total = j?.total ?? null;
    }
    const t = this.store.trackAccountItems(site, 'notification', list.map((n) => ({ id: n.id, value: n.read ? 'read' : 'unread' })), this.now().toISOString());
    const fresh = since ? this.store.accountItemsSince(site, 'notification', since) : new Set(t.newIds);
    const items = list.map((n) => ({ ...n, isNew: fresh.has(n.id) }));
    return { site, total, newSinceLastCheck: items.filter((n) => n.isNew).length, items };
  }

  async bookmarks(action: 'list' | 'save' | 'remove', jobId?: string): Promise<{ action: string; jobs: CanonicalJob[]; done?: boolean }> {
    if (action === 'list') {
      const d = await this.jv.api('GET', 'SavedJobs/GetListOfSavedJobs?pageSize=50&pageNumber=1');
      return { action, jobs: (d?.jobPosts ?? []).map(mapJobvisionSearchItem) };
    }
    if (!jobId) throw new Error('برای نشان‌کردن یا برداشتن نشان، شناسه یا لینک آگهی جاب‌ویژن لازم است.');
    const id = parseJobvisionId(jobId);
    await this.jv.api('POST', `SavedJobs/${action === 'save' ? 'Save' : 'Remove'}?jobPostId=${id}`);
    return { action, jobs: [], done: true };
  }

  async jobAlerts(site: AccountSite): Promise<JobAlert[]> {
    if (site !== 'jobvision') throw new Error(ONLY_JOBVISION);
    return mapJvSavedSearches(await this.jv.api('GET', 'Candidate/SavedSearch/GetList?onlyActiveAnnouncement=false'));
  }

  async recommended(site: AccountSite): Promise<{ site: AccountSite; jobs: Array<CanonicalJob & { siteMatchScore: number | null }> }> {
    if (site === 'jobvision') {
      const rows: any[] = (await this.jv.api('GET', 'JobPost/Recommendation/Page?sortType=1')) ?? [];
      // A score of 0 means "not computed" far more often than "no match" (plan §2.5), so it is dropped.
      return { site, jobs: rows.map((r) => ({ ...mapJobvisionSearchItem(r), siteMatchScore: r?.userJobPostInfo?.matchingScore || null })) };
    }
    const { jobs } = parseJobinjaSearch(await this.jb.page('/recommended'), this.now());
    return { site, jobs: jobs.map((j) => ({ ...j, siteMatchScore: null })) };
  }

  /** Profiles of every connected site; a site that fails is left out. */
  async connectedProfiles(): Promise<AccountProfile[]> {
    const out: AccountProfile[] = [];
    for (const site of this.vault.connectedSites()) {
      try {
        out.push(await this.profile(site));
      } catch {
        // A broken session must not stop the other site.
      }
    }
    return out;
  }

  /**
   * Contact details for a resume, read on the server and never returned through a tool.
   * Jobvision's resume holds phone, email and LinkedIn; Jobinja's only the name.
   */
  async contact(language: 'fa' | 'en'): Promise<{ contact: Contact; source: AccountSite } | null> {
    const sites = this.vault.connectedSites();
    if (sites.includes('jobvision')) {
      const cv: any = await this.jv.api('GET', 'MyCv/GetMyCv');
      const pick = (fa: unknown, en: unknown) => (language === 'en' ? (typeof en === 'string' && en.trim() ? en : fa) : (typeof fa === 'string' && fa.trim() ? fa : en)) as string | null;
      const name = [pick(cv.firstNameFa, cv.firstNameEn), pick(cv.lastNameFa, cv.lastNameEn)].filter(Boolean).join(' ') || null;
      return {
        source: 'jobvision',
        contact: { name, email: cv.email || null, phone: cv.cellphone || null, linkedin: cv.linkedInUrl || null, city: pick(cv.city?.titleFa, cv.city?.titleEn) ?? null },
      };
    }
    if (sites.includes('jobinja')) {
      const p = await this.profile('jobinja');
      return { source: 'jobinja', contact: { name: p.fullName, email: null, phone: null, linkedin: null, city: p.city } };
    }
    return null;
  }

  async jobvisionApplyState(id: string): Promise<{ isApplied: boolean; isExpired: boolean }> {
    const d: any = await this.jv.api('GET', `JobPost/Detail?jobPostId=${parseJobvisionId(id)}`);
    return { isApplied: Boolean(d?.userJobPostInfo?.isApplied), isExpired: Boolean(d?.isExpired) };
  }

  async jobinjaApplyForm(jobId: string): Promise<JobinjaApplyForm | null> {
    const [company, code] = jobId.split('/');
    return parseJbApplyForm(await this.jb.page(`/companies/${company}/jobs/${code}`));
  }

  /** Job ids of every Jobinja application (at most 20 pages). Stops early once `stopAt` is found. */
  async jobinjaAppliedIds(stopAt?: string): Promise<Set<string>> {
    const ids = new Set<string>();
    for (let page = 1; page <= 20; page++) {
      const r = parseJbApplications(await this.jb.page(`/jobs/applied${page > 1 ? `?page=${page}` : ''}`));
      for (const a of r.items) if (a.jobId) ids.add(a.jobId);
      if ((stopAt && ids.has(stopAt)) || page >= r.lastPage) break;
    }
    return ids;
  }

  async jobinjaHasApplied(jobId: string): Promise<boolean> {
    return (await this.jobinjaAppliedIds(jobId)).has(jobId);
  }

  async resumeViews(): Promise<ResumeViews> {
    return mapJvCvViews(await this.jv.api('GET', 'CvView/CvViewReport'));
  }

  /** For the daily run: what changed on each connected account. One site failing does not hide the other. */
  async digest(): Promise<SiteDigest[]> {
    const out: SiteDigest[] = [];
    for (const site of this.vault.connectedSites()) {
      try {
        const n = await this.notifications(site);
        const a = await this.applications(site);
        out.push({ site, newNotifications: n.items.filter((x) => x.isNew), applicationChanges: a.changes, error: null });
      } catch (e) {
        out.push({ site, newNotifications: [], applicationChanges: { newIds: [], statusChanged: [] }, error: (e as Error).message });
      }
    }
    return out;
  }
}
