import { notFoundAsExpired } from '../http.ts';
import type { HttpClient } from '../http.ts';
import { cleanText, htmlToText, normKey, tehranTime } from '../text.ts';
import { dedupeKey } from '../dedupe.ts';
import { leftOut, matchAny, matchOptions } from '../names.ts';
import type { Benefit, CanonicalJob, FilterOption, MatchCriterion, Salary, SearchQuery, SearchResult, Seniority } from '../types.ts';

export const JOBVISION_API = 'https://candidateapi.jobvision.ir/api/v1';
const API = JOBVISION_API;
const SITE = 'https://jobvision.ir';
const PAGE_SIZE = 30;
const REF_TTL_MS = 24 * 60 * 60 * 1000;
export const JOBVISION_HEADERS = { origin: SITE, referer: `${SITE}/` };
const HEADERS = JOBVISION_HEADERS;

interface Titled {
  id?: number;
  title?: string | null;
  titleFa?: string | null;
  titleEn?: string | null;
  urlParameter?: string | null;
  urlTitle?: string | null;
}

interface LocationNode extends Titled {
  children?: LocationNode[];
  regionGroups?: LocationNode[];
}

export interface JobvisionRefData {
  filters: {
    workTypes: Titled[];
    workExperienceRequirements: Titled[];
    salaryRanges: Array<Titled & { min: number; max: number }>;
    timeRanges: Titled[];
    seniorityLevels: Titled[];
    jobCategories: Titled[];
    industries: Titled[];
    jobBenefits: Titled[];
  };
  locations: LocationNode[];
}

export interface Envelope<T> {
  isSuccess?: boolean;
  message?: string | null;
  data: T | null;
}

const fa = (t: Titled | null | undefined): string | null => {
  const v = t?.titleFa ?? t?.title ?? null;
  return v ? cleanText(v) : null;
};
const en = (t: Titled | null | undefined): string | null => (t?.titleEn ? cleanText(t.titleEn) : null);


function mapSalary(s: any): Salary | null {
  if (!s || (s.min == null && s.max == null)) return null;
  const toToman = (n: unknown) => (typeof n === 'number' && n > 0 ? n * 1_000_000 : null);
  return { minToman: toToman(s.min), maxToman: toToman(s.max), text: cleanText(s.titleFa ?? s.title ?? '') };
}

function mapCommon(raw: any, company: string, companyEn: string | null, flags: any): CanonicalJob {
  const city = fa(raw.location?.city);
  const title = cleanText(raw.title ?? '');
  return {
    site: 'jobvision',
    siteJobId: String(raw.id),
    url: `${SITE}/jobs/${raw.id}`,
    title,
    company,
    companyEn,
    city,
    province: fa(raw.location?.province),
    isRemote: typeof flags.isRemote === 'boolean' ? flags.isRemote : null,
    isInternship: typeof flags.isInternship === 'boolean' ? flags.isInternship : null,
    workType: fa(raw.workType),
    seniority: fa(raw.seniorityLevel),
    minExperienceYears: typeof flags.requiredRelatedExperienceYears === 'number' ? flags.requiredRelatedExperienceYears : null,
    salary: mapSalary(raw.salary),
    skills: [],
    categories: (raw.jobCategories ?? []).map(fa).filter(Boolean) as string[],
    benefits: (raw.benefits ?? []).map(fa).filter(Boolean) as string[],
    descriptionText: null,
    postedAt: tehranTime(raw.activationTime?.date ?? raw.firstActivationTime?.date),
    expiresAt: tehranTime(raw.expireTime?.date),
    requirements: {},
    dedupeKey: dedupeKey(company, title),
  };
}

export function mapJobvisionSearchItem(item: any): CanonicalJob {
  const c = item.company ?? {};
  return mapCommon(item, cleanText(c.nameFa ?? c.nameEn ?? ''), c.nameEn ? cleanText(c.nameEn) : null, item.properties ?? {});
}

export function mapJobvisionDetail(d: any): CanonicalJob {
  const c = d.company ?? {};
  const job = mapCommon(d, cleanText(c.name?.titleFa ?? c.brand?.titleFa ?? ''), c.name?.titleEn ? cleanText(c.name.titleEn) : null, d);
  job.descriptionText = d.description ? htmlToText(d.description) : null;
  const skills = (d.softwareRequirements ?? []).map((r: any) => ({ name: en(r.software) ?? fa(r.software) ?? '', level: en(r.skill) ?? fa(r.skill) }));
  for (const s of d.skills ?? []) skills.push({ name: typeof s === 'string' ? s : (fa(s) ?? ''), level: null });
  job.skills = skills.filter((s: { name: string }) => s.name);
  const req: Record<string, string[]> = {};
  const add = (key: string, values: Array<string | null | undefined>) => {
    const clean = values.filter((v): v is string => Boolean(v));
    if (clean.length) req[key] = clean;
  };
  add('تحصیلات', (d.academicRequirements ?? []).map((a: any) => [fa(a.degreeLevel), fa(a.academicField)].filter(Boolean).join(' ')));
  add('زبان', (d.languageRequirements ?? []).map((l: any) => [fa(l.language), fa(l.skill)].filter(Boolean).join(' ')));
  add('جنسیت', [fa(d.gender)]);
  add('روزهای کاری', [d.workDays ? cleanText(d.workDays) : null]);
  add('سفر کاری', [d.businessTrip ? cleanText(String(d.businessTrip)) : null]);
  add('صنعت', [fa(d.industry)]);
  if (d.shouldDoneMilitaryService === true) add('نظام وظیفه', ['پایان خدمت یا معافیت لازم است']);
  if (d.requiredAgeMin || d.requiredAgeMax) add('سن', [`${d.requiredAgeMin ?? '?'} تا ${d.requiredAgeMax ?? '?'}`]);
  job.requirements = req;
  return job;
}

const CRITERIA: Record<string, string> = {
  matchConfigureSoftware: 'نرم‌افزار و مهارت',
  scoreOfWorkExperienceInJobCategory: 'سابقه در گروه شغلی',
  scoreOfWorkExperienceInIndustry: 'سابقه در صنعت',
  scoreOfSeniorityLevel: 'سطح ارشدیت',
  scoreOfUniversityDegree: 'مدرک تحصیلی',
  scoreOfLanguage: 'زبان',
  scoreOfLocality: 'محل سکونت',
  scoreOfAge: 'سن',
  scoreOfMilitary: 'نظام وظیفه',
};

function expectedList(v: unknown): string[] {
  if (v == null) return [];
  if (Array.isArray(v)) return v.flatMap(expectedList);
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    if (typeof o.softwareName === 'string') return [o.softwareDegree ? `${o.softwareName} (${String(o.softwareDegree)})` : o.softwareName];
    return [Object.values(o).filter((x) => typeof x === 'string' || typeof x === 'number').join(' ')];
  }
  return [cleanText(String(v))];
}

export function mapJobvisionMatchConfig(data: any): MatchCriterion[] {
  const out: MatchCriterion[] = [];
  for (const [key, value] of Object.entries(data ?? {})) {
    if (!value || typeof value !== 'object') continue;
    const v = value as { weight?: unknown; expectedValue?: unknown; expectedValueEn?: unknown };
    const weight = Number(v.weight);
    if (!Number.isFinite(weight) || weight <= 0) continue;
    const useEn = key === 'matchConfigureSoftware' && v.expectedValueEn != null;
    out.push({ name: CRITERIA[key] ?? key, weight, expected: expectedList(useEn ? v.expectedValueEn : v.expectedValue) });
  }
  return out.sort((a, b) => b.weight - a.weight);
}

function findLocationSlug(city: string, locations: LocationNode[]): string | null {
  const want = normKey(city);
  let provinceFallback: string | null = null;
  for (const province of locations) {
    const children = province.children ?? [];
    for (const c of children) {
      if (!c.urlParameter) continue;
      const isAll = c.urlParameter.startsWith('all-cities-of');
      if (!isAll && (normKey(c.title ?? '') === want || normKey(c.urlParameter) === want)) return c.urlParameter;
      if (isAll && normKey(c.urlParameter) === want) return c.urlParameter;
      for (const g of c.regionGroups ?? []) if (g.urlParameter && normKey(g.urlParameter) === want) return g.urlParameter;
    }
    if (normKey(province.title ?? '') === want) {
      provinceFallback ??= children.find((c) => c.urlParameter?.startsWith('all-cities-of'))?.urlParameter ?? null;
    }
  }
  return provinceFallback;
}

/** Persian name for a city given as a slug or name; null when unknown. */
export function jobvisionCityTitle(city: string, locations: LocationNode[]): string | null {
  const slug = findLocationSlug(city, locations);
  if (!slug) return null;
  for (const province of locations) {
    for (const c of province.children ?? []) {
      if (c.urlParameter === slug) return slug.startsWith('all-cities-of') ? cleanText(province.title ?? '') : cleanText(c.title ?? '');
    }
  }
  return null;
}

/** The province a city is in, for sites that filter by province only; null when unknown. */
export function jobvisionProvinceOf(city: string, locations: LocationNode[]): string | null {
  const want = normKey(city);
  const hit = locations.find((p) => (p.children ?? []).some((c) => normKey(c.title ?? '') === want || normKey(c.urlParameter ?? '') === want));
  return hit?.title ? cleanText(hit.title) : null;
}

/** The site's own titles for our levels and benefits; ids are looked up live by these. */
const SENIORITY_EN: Record<Seniority, string[]> = {
  intern: ['Internship'], junior: ['Worker', 'Employee'], specialist: ['Specialist'], senior: ['Senior Specialist'], manager: ['Manager'],
  executive: ['Deputy / Senior Manager', 'CEO / Business Head'],
};
const BENEFIT_FA: Record<Benefit, string> = {
  insurance: 'بیمه درمان تکمیلی', 'flexible-hours': 'ساعت کاری منعطف', loan: 'وام', bonus: 'پاداش', commission: 'پورسانت', stock: 'سهام تشویقی',
};
const idsByTitle = (list: Titled[], titles: string[]): number[] => {
  const want = new Set(titles.map(normKey));
  return list.filter((x) => want.has(normKey(x.titleEn ?? '')) || want.has(normKey(x.titleFa ?? ''))).map((x) => x.id!);
};
const asOption = (t: Titled): FilterOption => ({ value: t.urlTitle ?? String(t.id), label: fa(t) ?? '', labelEn: en(t) });

/** Jobvision's buckets in order: none, under 2, 2-5, 5-8, 8-12, 12+. */
const EXPERIENCE_BUCKETS = [-1, 1, 2, 3, 4, 5];

function experienceBuckets(years: number): number[] {
  if (years <= 0) return [-1];
  const own = years < 2 ? 1 : years < 5 ? 2 : years < 8 ? 3 : years <= 12 ? 4 : 5;
  // The candidate's bucket and the one below it: a 4-year candidate also fits jobs asking for under 2 years.
  const i = EXPERIENCE_BUCKETS.indexOf(own);
  // "No experience required" (-1) fits everyone, so it is always included.
  return [-1, ...EXPERIENCE_BUCKETS.slice(Math.max(1, i - 1), i + 1)];
}

/** Accepts a numeric id or a job URL such as https://jobvision.ir/jobs/1000001/... */
export function parseJobvisionId(input: string): string {
  const s = input.trim();
  const m = s.match(/jobvision\.ir\/jobs\/(\d+)/) ?? s.match(/^(\d{1,10})$/);
  if (!m) throw new Error(`شناسه‌ی آگهی جاب‌ویژن باید عدد (مثل 1000001) یا لینک آگهی باشد (دریافت شد: ${input.slice(0, 80)})`);
  return m[1]!;
}

const SORT: Record<string, number> = { newest: 0, relevance: 1, salary: 2 };

/** Builds the JobPost/List body. Only keys that were verified to change the result are used. */
export function buildJobvisionSearchBody(q: SearchQuery, ref: JobvisionRefData): { body: Record<string, unknown>; warnings: string[]; skip?: string } {
  const warnings: string[] = [];
  const body: Record<string, unknown> = {
    pageSize: PAGE_SIZE,
    requestedPage: Math.max(1, Math.floor(q.page ?? 1)),
    sortBy: SORT[q.sort ?? 'relevance'] ?? 1,
    searchId: null,
  };
  if (q.keyword?.trim()) body.keyword = q.keyword.trim();
  if (q.city?.trim()) {
    const slug = findLocationSlug(q.city, ref.locations);
    if (slug) body.locationWrapper = slug;
    else warnings.push(`جاب‌ویژن شهر «${q.city}» را نمی‌شناسد؛ این فیلتر اعمال نشد. مقادیر مجاز را با list_filter_options ببینید.`);
  }
  if (q.remote) body.isRemote = true;
  if (q.internship) body.isInternship = true;
  if (q.workType) {
    const known = ref.filters.workTypes.some((w) => w.urlParameter === q.workType);
    if (known) body.workTypes = [q.workType];
    else warnings.push(`جاب‌ویژن نوع همکاری «${q.workType}» را ندارد؛ این فیلتر اعمال نشد.`);
  }
  if (q.experienceYears != null) {
    const ids = experienceBuckets(q.experienceYears).filter((id) => ref.filters.workExperienceRequirements.some((w) => w.id === id));
    if (ids.length) body.workExperiences = ids;
    else warnings.push('بازه‌ی سابقه‌ی کاری در جاب‌ویژن پیدا نشد؛ این فیلتر اعمال نشد.');
  }
  if (q.minSalaryMillionToman != null && q.minSalaryMillionToman > 0) {
    const ids = ref.filters.salaryRanges.filter((r) => r.max > q.minSalaryMillionToman!).map((r) => r.id!);
    if (ids.length) body.salaryRanges = ids;
    else warnings.push('بازه‌ی حقوقی متناظر در جاب‌ویژن پیدا نشد؛ این فیلتر اعمال نشد.');
  }
  if (q.postedWithinDays != null) {
    const d = q.postedWithinDays;
    const id = d <= 3 ? 1 : d <= 7 ? 2 : d <= 15 ? 3 : d <= 30 ? 4 : null;
    if (id && ref.filters.timeRanges.some((t) => t.id === id)) body.searchTimeRange = id;
    else warnings.push('جاب‌ویژن فقط بازه‌های ۳، ۷، ۱۵ و ۳۰ روز را دارد؛ فیلتر زمان اعمال نشد.');
  }
  const out = (why: string) => ({ body, warnings, skip: leftOut('جاب‌ویژن', why) });
  if (q.categories?.length) {
    const options = ref.filters.jobCategories.map(asOption);
    let hits = matchAny(q.categories, options);
    if (!hits.length) return out(`دسته‌ی شغلی «${q.categories.join('، ')}» را ندارد. مقادیر مجاز را با list_filter_options ببینید.`);
    if (hits.length > 1) {
      // The site takes one category. A name that points to a single one wins over a name that only resembles several.
      const sure = [...new Set(q.categories.map((c) => matchOptions(c, options)).filter((m) => m.length === 1).map((m) => m[0]!))];
      if (sure.length !== 1) return out(`فقط یک دسته‌ی شغلی می‌پذیرد و این‌ها به نام شما می‌خورند: ${hits.slice(0, 8).map((h) => h.label).join(' | ')}. یکی را کامل بنویسید.`);
      hits = sure;
    }
    body.jobCategoryUrlTitle = hits[0]!.value;
    warnings.push(`دسته‌ی شغلی در جاب‌ویژن: ${hits[0]!.label}`);
  }
  if (q.industries?.length) {
    const hits = matchAny(q.industries, ref.filters.industries.map((t) => ({ ...asOption(t), value: String(t.id) })));
    if (!hits.length) return out(`صنعت «${q.industries.join('، ')}» را ندارد. مقادیر مجاز را با list_filter_options ببینید.`);
    body.industries = hits.map((h) => Number(h.value));
    warnings.push(`صنعت در جاب‌ویژن: ${hits.map((h) => h.label).join(' | ')}`);
  }
  if (q.seniority) {
    const ids = idsByTitle(ref.filters.seniorityLevels, SENIORITY_EN[q.seniority]);
    if (!ids.length) return out('سطح ارشدیت متناظر پیدا نشد.');
    body.seniorityLevels = ids;
  }
  if (q.benefits?.length) {
    const ids = idsByTitle(ref.filters.jobBenefits, q.benefits.map((b) => BENEFIT_FA[b]));
    if (ids.length < q.benefits.length) return out('یکی از مزایای خواسته‌شده در فهرست این سایت پیدا نشد.');
    body.jobBenefits = ids;
    if (ids.length > 1) warnings.push('جاب‌ویژن آگهی‌هایی را می‌آورد که دست‌کم یکی از این مزایا را دارند، نه لزوماً همه را.');
  }
  if (q.militaryService) body.militaryServiceBenefit = true;
  if (q.disabilityFriendly) body.suitableForDisabled = true;
  if (q.publicSector) body.isGovernmentalJobs = true;
  return { body, warnings };
}

export function unwrapJobvision<T>(env: Envelope<T>, what: string): T {
  if (!env || env.isSuccess === false) throw new Error(`جاب‌ویژن برای ${what} خطا داد: ${env?.message ?? 'پاسخ خالی'}`);
  if (env.data == null) throw new Error(`جاب‌ویژن برای ${what} داده‌ای برنگرداند (شاید آگهی وجود ندارد یا معیاری برایش تعریف نشده است).`);
  return env.data;
}

const unwrap = unwrapJobvision;

export class JobvisionAdapter {
  readonly site = 'jobvision' as const;
  private readonly http: HttpClient;
  private ref: { at: number; data: JobvisionRefData } | null = null;

  constructor(http: HttpClient) {
    this.http = http;
  }

  async refData(): Promise<JobvisionRefData> {
    if (this.ref && Date.now() - this.ref.at < REF_TTL_MS) return this.ref.data;
    const filters = unwrap(await this.http.getJson<Envelope<JobvisionRefData['filters']>>(`${API}/JobPost/GetAllSearchFilters`, { headers: HEADERS }), 'فهرست فیلترها');
    const locations = unwrap(await this.http.getJson<Envelope<LocationNode[]>>(`${API}/Basedata/GetListOfMultiLevelLocationWrapper`, { headers: HEADERS }), 'فهرست شهرها');
    this.ref = { at: Date.now(), data: { filters, locations } };
    return this.ref.data;
  }

  async search(q: SearchQuery): Promise<SearchResult> {
    const { body, warnings, skip } = buildJobvisionSearchBody(q, await this.refData());
    if (skip) return { site: 'jobvision', total: null, page: body.requestedPage as number, pageSize: PAGE_SIZE, jobs: [], warnings: [skip] };
    const data = unwrap(await this.http.postJson<Envelope<any>>(`${API}/JobPost/List`, body, { headers: HEADERS }), 'جست‌وجو');
    return {
      site: 'jobvision',
      total: typeof data.jobPostCount === 'number' ? data.jobPostCount : null,
      page: body.requestedPage as number,
      pageSize: PAGE_SIZE,
      jobs: (data.jobPosts ?? []).map(mapJobvisionSearchItem),
      warnings,
    };
  }

  async getJob(siteJobIdOrUrl: string): Promise<CanonicalJob> {
    const id = parseJobvisionId(siteJobIdOrUrl);
    const env = await notFoundAsExpired(this.http.getJson<Envelope<any>>(`${API}/JobPost/Detail?jobPostId=${id}`, { headers: HEADERS, cacheTtlMs: 10 * 60 * 1000 }), `جاب‌ویژن ${id}`);
    return mapJobvisionDetail(unwrap(env, `آگهی ${id}`));
  }

  async getMatchCriteria(siteJobIdOrUrl: string): Promise<MatchCriterion[]> {
    const id = parseJobvisionId(siteJobIdOrUrl);
    const env = await this.http.getJson<Envelope<any>>(`${API}/JobPost/GetMatchConfiguration?jobPostId=${id}`, { headers: HEADERS, cacheTtlMs: 10 * 60 * 1000 });
    return mapJobvisionMatchConfig(unwrap(env, `معیارهای آگهی ${id}`));
  }

  /** The ads the site itself shows as similar to this one. */
  async similar(siteJobIdOrUrl: string): Promise<CanonicalJob[]> {
    const id = parseJobvisionId(siteJobIdOrUrl);
    const list = unwrap(await this.http.getJson<Envelope<any[]>>(`${API}/JobPost/Recommendation/Similar?jobPostId=${id}`, { headers: HEADERS, cacheTtlMs: 10 * 60 * 1000 }), `آگهی‌های مشابه ${id}`);
    return list.map(mapJobvisionSearchItem).filter((j) => j.siteJobId !== id);
  }

  async filterOptions(): Promise<Record<string, FilterOption[]>> {
    const { filters, locations } = await this.refData();
    const cities: FilterOption[] = [];
    for (const p of locations) {
      for (const c of p.children ?? []) {
        if (c.urlParameter) cities.push({ value: c.urlParameter, label: cleanText(c.title ?? ''), labelEn: null });
      }
    }
    const opt = (t: Titled, value: string): FilterOption => ({ value, label: fa(t) ?? '', labelEn: en(t) });
    return {
      city: cities,
      category: filters.jobCategories.map(asOption),
      industry: filters.industries.map((t) => ({ ...asOption(t), value: fa(t) ?? String(t.id) })),
      seniority: (Object.keys(SENIORITY_EN) as Seniority[]).map((s) => ({ value: s, label: filters.seniorityLevels.filter((l) => idsByTitle([l], SENIORITY_EN[s]).length).map(fa).join(' / ') })),
      benefits: (Object.keys(BENEFIT_FA) as Benefit[]).map((b) => ({ value: b, label: BENEFIT_FA[b] })),
      workType: filters.workTypes.map((w) => opt(w, w.urlParameter ?? '')),
      salaryRangeMillionToman: filters.salaryRanges.map((r) => ({ value: `${r.min}-${r.max}`, label: fa(r) ?? '', labelEn: en(r) })),
      postedWithinDays: [3, 7, 15, 30].map((d) => ({ value: String(d), label: `${d} روز اخیر` })),
      sort: ['relevance', 'newest', 'salary'].map((s) => ({ value: s, label: s })),
    };
  }
}
