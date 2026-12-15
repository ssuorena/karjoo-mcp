/**
 * ایران‌تلنت (irantalent.com), read through the public API its own site uses. No account.
 * Behaviour checked on the live API on 2026-12-15: an unknown body key is ignored, an unknown slug is refused (422),
 * places are provinces only, several slugs of one filter mean "any of these", and keyword results come by
 * relevance unless sort_by is sent.
 */
import { notFoundAsExpired } from '../http.ts';
import type { HttpClient } from '../http.ts';
import { cleanText, htmlToText, normKey, tehranTime } from '../text.ts';
import { dedupeKey } from '../dedupe.ts';
import { leftOut, matchAny } from '../names.ts';
import type { CanonicalJob, FilterOption, Salary, SearchQuery, SearchResult, Seniority, WorkType } from '../types.ts';

export const IRANTALENT_API = 'https://api.irantalent.com/api/v1';
export const IRANTALENT = 'https://www.irantalent.com';
export const IRANTALENT_HEADERS = { origin: IRANTALENT, referer: `${IRANTALENT}/` };
const PAGE_SIZE = 30;
const DAY = 24 * 60 * 60 * 1000;
const NAME = 'ایران‌تلنت';

const EMPLOYMENT: Record<WorkType, string> = {
  'full-time': 'Full-Time-employment-type', 'part-time': 'Part-Time-employment-type', 'project-based': 'Freelance-employment-type',
};
/** The site has five levels: "experienced professional" covers both a specialist and a senior. */
const SENIORITY: Record<Seniority, string> = {
  intern: 'student-fresh-graduate', junior: 'junior-professional', specialist: 'junior-professional', senior: 'experienced-professional',
  manager: 'Manager-seniority', executive: 'top-management-director',
};

interface Lookup {
  title?: string | null;
  title_farsi?: string | null;
  slug: string;
  subscriber?: string | number;
}

const text = (v: unknown): string | null => (typeof v === 'string' && cleanText(v) ? cleanText(v) : null);
const faOf = (x: any): string | null => text(x?.title_farsi) ?? text(x?.title);

/** Amounts are in rial; "0" and null both mean "not given". */
function toToman(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n / 10 : null;
}

function mapSalary(raw: any): Salary | null {
  if (raw.is_show_salary !== true) return null;
  const min = toToman(raw.salary_from);
  const max = toToman(raw.salary_to);
  if (min == null && max == null) return null;
  const m = (n: number) => String(n / 1_000_000);
  return { minToman: min, maxToman: max, text: `${min != null && max != null ? `${m(min)} تا ${m(max)}` : min != null ? `از ${m(min)}` : `تا ${m(max!)}`} میلیون تومان` };
}

function mapCommon(raw: any, categories: any[], seniorities: any[]): CanonicalJob {
  const fa = text(raw.title_farsi) ?? text(raw.title) ?? '';
  const en = text(raw.title);
  const company = text(raw.brand_data?.name_fa) ?? text(raw.employer?.name_farsi) ?? text(raw.employer?.name) ?? '';
  const type = EMPLOYMENT_FA[raw.employment_type?.title] ?? faOf(raw.employment_type);
  return {
    site: 'irantalent',
    siteJobId: String(raw.id),
    url: `${IRANTALENT}/job/${encodeURIComponent(raw.slug || 'job')}/${raw.id}`,
    // The English title goes in brackets: ranking reads it, and the duplicate key below leaves it out.
    title: en && normKey(en) !== normKey(fa) ? `${fa} (${en})` : fa,
    company,
    companyEn: text(raw.brand_data?.name_en) ?? text(raw.employer?.name),
    city: text(raw.location_text_farsi) ?? faOf(raw.location),
    province: faOf(raw.location),
    isRemote: raw.work_type ? raw.work_type === 'remote' : null,
    isInternship: null,
    workType: raw.work_type === 'hybrid' ? [type, 'ترکیبی (حضوری و دورکاری)'].filter(Boolean).join('، ') : type,
    seniority: seniorities.map(faOf).filter(Boolean).join('، ') || null,
    minExperienceYears: null,
    salary: mapSalary(raw),
    skills: [],
    categories: categories.map(faOf).filter(Boolean) as string[],
    benefits: [],
    descriptionText: null,
    postedAt: null,
    expiresAt: null,
    requirements: {},
    dedupeKey: dedupeKey(company, fa),
  };
}

/** The job page gives the employment type in English only. */
const EMPLOYMENT_FA: Record<string, string> = { 'Full Time': 'تمام وقت', 'Part Time': 'پاره وقت', Freelance: 'فریلنسر / پروژه‌ای' };

export function mapIrantalentItem(raw: any): CanonicalJob {
  const job = mapCommon(raw, raw.job_category ?? [], raw.seniority ?? []);
  // Lists give Tehran wall-clock time without a zone.
  job.postedAt = typeof raw.lived_at === 'string' ? tehranTime(raw.lived_at.replace(' ', 'T')) : null;
  return job;
}

export function mapIrantalentDetail(raw: any): CanonicalJob {
  const job = mapCommon(raw, raw.job_categories ?? [], raw.seniorities ?? []);
  // Here the Z is true: these really are UTC.
  job.postedAt = text(raw.lived_at);
  job.expiresAt = text(raw.expired_at) ?? text(raw.expires_at);
  const parts = [raw.role_description_farsi || raw.role_description, raw.requirements_description_farsi || raw.requirements_description];
  job.descriptionText = parts.filter(Boolean).map((p) => htmlToText(String(p))).filter(Boolean).join('\n') || null;
  const fields = (raw.study_fields ?? []).map(faOf).filter(Boolean) as string[];
  if (fields.length) job.requirements['رشته‌ی تحصیلی'] = fields;
  if (raw.age_from || raw.age_to) job.requirements['سن'] = [`${raw.age_from ?? '?'} تا ${raw.age_to ?? '?'}`];
  const industry = faOf(raw.employer?.industry);
  if (industry) job.requirements['صنعت'] = [industry];
  return job;
}

/** Accepts a numeric id or a job link such as https://www.irantalent.com/job/data-engineer/12345 */
export function parseIrantalentId(input: string): string {
  const s = input.trim();
  const m = s.match(/^(?:https?:\/\/)?(?:www\.)?irantalent\.com\/(?:[a-z]+\/)?job\/[^/?#]+\/(\d+)/i) ?? s.match(/^(\d{1,10})$/);
  if (!m) throw new Error(`شناسه‌ی آگهی ${NAME} باید عدد یا لینک آگهی باشد (دریافت شد: ${input.slice(0, 80)})`);
  return m[1]!;
}

export class IrantalentAdapter {
  readonly site = 'irantalent' as const;
  private readonly http: HttpClient;

  constructor(http: HttpClient) {
    this.http = http;
  }

  private get<T>(path: string, cacheTtlMs?: number): Promise<T> {
    return this.http.getJson<T>(`${IRANTALENT_API}${path}`, { headers: IRANTALENT_HEADERS, cacheTtlMs });
  }

  private async lookup(path: string): Promise<FilterOption[]> {
    const rows = await this.get<Lookup[]>(path, DAY);
    if (!Array.isArray(rows)) throw new Error(`${NAME} فهرست فیلترها را برنگرداند.`);
    return rows.map((r) => ({ value: r.slug, label: faOf(r) ?? r.slug, labelEn: text(r.title), count: r.subscriber != null ? Number(r.subscriber) : null }));
  }
  private categories = () => this.lookup('/public-area/lookup/42');
  private industries = () => this.lookup('/public-area/lookup/9');
  private seniorities = () => this.lookup('/public-area/lookup/10');
  private provinces = () => this.lookup('/public-area/location/provinces-with-position');

  /** provinceOf: finds the province of a city, because the site only knows provinces. */
  async search(q: SearchQuery, provinceOf: (city: string) => Promise<string | null> = async () => null): Promise<SearchResult> {
    const warnings: string[] = [];
    const page = Math.max(1, Math.floor(q.page ?? 1));
    const body: Record<string, unknown> = { page };
    const result = (total: number | null, jobs: CanonicalJob[]): SearchResult => ({ site: 'irantalent', total, page, pageSize: PAGE_SIZE, jobs, warnings });
    const skip = (why: string) => {
      warnings.push(leftOut(NAME, why));
      return result(null, []);
    };

    if (q.benefits?.length) return skip('فیلتر مزایا ندارد.');
    if (q.militaryService) return skip('فیلتر امریه ندارد.');
    if (q.disabilityFriendly) return skip('فیلتر آگهی‌های مناسب افراد دارای معلولیت ندارد.');
    if (q.publicSector) return skip('فیلتر استخدام دولتی ندارد.');
    if (q.keyword?.trim()) body.keyword = q.keyword.trim();
    let keepCity: string | null = null;
    if (q.city?.trim()) {
      const provinces = await this.provinces();
      const want = normKey(q.city);
      const find = (name: string) => provinces.find((p) => normKey(p.label) === normKey(name) || normKey(p.value) === normKey(name));
      let hit = find(q.city);
      if (!hit) {
        const province = await provinceOf(q.city);
        hit = province ? find(province) : undefined;
        if (hit) {
          keepCity = want;
          warnings.push(`${NAME} فقط بر اساس استان فیلتر می‌کند؛ استان «${hit.label}» جست‌وجو شد و آگهی‌های شهرهای دیگر از این صفحه کنار رفت. «total» مربوط به کل استان است.`);
        }
      }
      if (hit) body.location_slugs = [hit.value];
      else warnings.push(`${NAME} «${q.city}» را نمی‌شناسد یا الان آنجا آگهی ندارد؛ فیلتر مکان اعمال نشد.`);
    }
    if (q.remote) body.work_type = 'remote';
    if (q.internship) return skip('فیلتر کارآموزی ندارد؛ seniority را intern بگذارید.');
    if (q.workType) body.employment_slugs = [EMPLOYMENT[q.workType]];
    for (const [names, key, list, what] of [
      [q.categories, 'category_slugs', this.categories, 'دسته‌ی شغلی'],
      [q.industries, 'industry_slugs', this.industries, 'صنعت'],
    ] as const) {
      if (!names?.length) continue;
      const hits = matchAny(names, await list());
      if (!hits.length) return skip(`${what} «${names.join('، ')}» را ندارد. مقادیر مجاز را با list_filter_options ببینید.`);
      body[key] = hits.map((h) => h.value);
      warnings.push(`${what} در ${NAME}: ${hits.map((h) => h.label).join(' | ')}`);
    }
    if (q.seniority) body.seniority_slugs = [SENIORITY[q.seniority]];
    if (q.experienceYears != null) warnings.push(`${NAME} فیلتر سابقه‌ی کار ندارد؛ این فیلتر اعمال نشد. seniority را امتحان کنید.`);
    if (q.minSalaryMillionToman) warnings.push(`${NAME} فیلتر حقوق ندارد؛ این فیلتر اعمال نشد.`);
    if (q.postedWithinDays != null) warnings.push(`${NAME} فیلتر زمان انتشار ندارد؛ با sort=newest جدیدترین‌ها را بگیرید.`);
    if (q.sort === 'newest') Object.assign(body, { sort_by: 'lived_at', sort_order: 'desc' });
    else if (q.sort === 'salary') warnings.push(`${NAME} مرتب‌سازی بر اساس حقوق ندارد.`);

    const res = await this.http.postJson<{ data?: { total?: unknown; data?: any[] } }>(`${IRANTALENT_API}/employer/position/search-by-slug`, body, { headers: IRANTALENT_HEADERS });
    if (!Array.isArray(res?.data?.data)) throw new Error(`پاسخ جست‌وجوی ${NAME} ساختار مورد انتظار را نداشت.`);
    let jobs = res.data.data.map(mapIrantalentItem);
    if (keepCity) jobs = jobs.filter((j) => j.city != null && normKey(j.city) === keepCity);
    const total = Number(res.data.total);
    return result(Number.isFinite(total) ? total : null, jobs);
  }

  private async raw(idOrUrl: string): Promise<any> {
    const id = parseIrantalentId(idOrUrl);
    return notFoundAsExpired(this.get<any>(`/employer/position/${id}`, 10 * 60 * 1000), `${NAME} ${id}`);
  }

  async getJob(idOrUrl: string): Promise<CanonicalJob> {
    return mapIrantalentDetail(await this.raw(idOrUrl));
  }

  /** Newest ads in the same categories and province: the site's own "similar" list is not in the public API we use. */
  async similar(idOrUrl: string): Promise<CanonicalJob[]> {
    const ad = await this.raw(idOrUrl);
    const cats = (ad.job_categories ?? []).map((c: Lookup) => c.slug).filter(Boolean);
    if (!cats.length) return [];
    const body = { page: 1, category_slugs: cats, ...(ad.location?.slug ? { location_slugs: [ad.location.slug] } : {}), sort_by: 'lived_at', sort_order: 'desc' };
    const res = await this.http.postJson<any>(`${IRANTALENT_API}/employer/position/search-by-slug`, body, { headers: IRANTALENT_HEADERS });
    return (res?.data?.data ?? []).map(mapIrantalentItem).filter((j: CanonicalJob) => j.siteJobId !== String(ad.id));
  }

  async filterOptions(): Promise<Record<string, FilterOption[]>> {
    const [city, category, industry, seniority] = [await this.provinces(), await this.categories(), await this.industries(), await this.seniorities()];
    return {
      city: city.map((c) => ({ ...c, label: `${c.label} (استان)` })),
      category,
      industry,
      seniority: (Object.keys(SENIORITY) as Seniority[]).map((s) => ({ value: s, label: seniority.find((x) => x.value === SENIORITY[s])?.label ?? SENIORITY[s] })),
      workType: [{ value: 'full-time', label: 'تمام وقت' }, { value: 'part-time', label: 'پاره وقت' }, { value: 'project-based', label: 'فریلنسر' }],
      sort: ['relevance', 'newest'].map((s) => ({ value: s, label: s })),
    };
  }
}
