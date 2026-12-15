import * as cheerio from 'cheerio';
import { notFoundAsExpired } from '../http.ts';
import type { HttpClient } from '../http.ts';
import { cleanText, htmlToText, normKey, parseTomanAmount, toLatinDigits } from '../text.ts';
import { dedupeKey } from '../dedupe.ts';
import { leftOut, matchAny } from '../names.ts';
import type { Benefit, CanonicalJob, FilterOption, Salary, SearchQuery, SearchResult } from '../types.ts';

const SITE = 'https://jobinja.ir';
const PAGE_SIZE = 20;
const META_TTL_MS = 24 * 60 * 60 * 1000;
const JOB_ID = /^([A-Za-z0-9_-]+)\/([A-Za-z0-9_-]+)$/;
const JOB_PATH = /\/companies\/([A-Za-z0-9_-]+)\/jobs\/([A-Za-z0-9_-]+)/;
/** Salary floors the site offers, in tomans (from its search form). */
const SALARY_FLOORS = [10_300_000, 11_000_000, 15_000_000, 20_000_000, 30_000_000, 40_000_000, 50_000_000, 70_000_000, 100_000_000, 150_000_000, 200_000_000, 300_000_000, 400_000_000, 500_000_000];

export interface JobinjaMeta {
  locations: Array<{ id: number; name: string; job_count?: number; cities?: Array<{ id: number; name: string; job_count?: number }> }>;
  job_categories: Array<{ id: number; name: string; job_count?: number }>;
  skills?: Array<{ id: number; name: string; job_count?: number }>;
  company_categories?: Array<{ id: number; name: string; job_count?: number }>;
}

function splitCompany(raw: string): { company: string; companyEn: string | null } {
  const [faPart, enPart] = cleanText(raw).split('|').map((s) => s.trim());
  return { company: faPart || cleanText(raw), companyEn: enPart || null };
}

function splitLocation(raw: string): { province: string | null; city: string | null } {
  const parts = cleanText(raw).split('،').map((s) => s.trim()).filter(Boolean);
  if (!parts.length) return { province: null, city: null };
  return { province: parts[0] ?? null, city: parts[parts.length - 1] ?? null };
}

function jobRef(href: string | undefined): { siteJobId: string; url: string } | null {
  const m = href?.match(JOB_PATH);
  if (!m) return null;
  // Rebuilt from the two ids only: the site's own links carry tracking parameters, one of which encodes the caller's IP.
  return { siteJobId: `${m[1]}/${m[2]}`, url: `${SITE}/companies/${m[1]}/jobs/${m[2]}` };
}

function daysAgoToDate(label: string, now: Date): string | null {
  const text = toLatinDigits(label);
  const day = 24 * 60 * 60 * 1000;
  let days: number | null = null;
  const m = text.match(/(\d+)\s*روز/);
  if (m) days = Number(m[1]);
  else if (/امروز|ساعت|دقیقه|لحظه/.test(text)) days = 0;
  else if (/دیروز/.test(text)) days = 1;
  if (days == null) return null;
  return new Date(now.getTime() - days * day).toISOString().slice(0, 10);
}

function emptyJob(siteJobId: string, url: string, title: string, companyRaw: string): CanonicalJob {
  const { company, companyEn } = splitCompany(companyRaw);
  return {
    site: 'jobinja', siteJobId, url, title, company, companyEn, city: null, province: null, isRemote: null, isInternship: null,
    workType: null, seniority: null, minExperienceYears: null, salary: null, skills: [], categories: [], benefits: [],
    descriptionText: null, postedAt: null, expiresAt: null, requirements: {}, dedupeKey: dedupeKey(company, title),
  };
}

export function parseJobinjaSearch(html: string, now: Date = new Date()): { total: number | null; jobs: CanonicalJob[] } {
  const $ = cheerio.load(html);
  const totalText = toLatinDigits($('.c-jobSearchState__numberOfResultsEcho').first().text()).replace(/[^\d]/g, '');
  const jobs: CanonicalJob[] = [];
  $('li.c-jobListView__item').each((_, el) => {
    const item = $(el);
    const link = item.find('a.c-jobListView__titleLink').first();
    const ref = jobRef(link.attr('href'));
    if (!ref) return;
    const metaItems = item.find('li.c-jobListView__metaItem');
    const job = emptyJob(ref.siteJobId, ref.url, cleanText(link.text()), metaItems.eq(0).text());
    Object.assign(job, splitLocation(metaItems.eq(1).text()));
    const contractItem = metaItems.eq(2);
    const contract = cleanText(contractItem.find('span > span').first().text()).replace(/^قرارداد\s*/, '');
    if (contract) {
      job.workType = contract;
      if (contract.includes('دورکاری')) job.isRemote = true;
    }
    const rest = cleanText(contractItem.text()).replace(/^قرارداد\s*/, '').replace(contract, '');
    if (!rest.includes('وارد شوید')) {
      const amount = parseTomanAmount(rest);
      if (amount) job.salary = { minToman: amount, maxToman: null, text: rest.replace(/^[\s(]+|[\s)]+$/g, '') };
    }
    job.postedAt = daysAgoToDate(item.find('.c-jobListView__passedDays').first().text(), now);
    jobs.push(job);
  });
  return { total: totalText ? Number(totalText) : null, jobs };
}

const NUMBER_WORDS: Array<[RegExp, number]> = [[/هفت|7/, 7], [/شش|6/, 6], [/پنج|5/, 5], [/چهار|4/, 4], [/سه|3/, 3], [/دو|2/, 2], [/یک|1/, 1]];

/** Jobinja's buckets: "کمتر از سه سال", "سه تا شش سال", "بیش از شش سال" (and "مهم نیست"). */
function minExperience(raw: string): number | null {
  const text = toLatinDigits(raw).replace(/‌/g, ' ');
  if (!text || /مهم\s*نیست|بدون/.test(text)) return null;
  if (/کمتر از|زیر/.test(text)) return 0;
  const first = text.split(/تا|-/)[0] ?? text;
  for (const [re, n] of NUMBER_WORDS) {
    if (re.test(first)) return /بیش از|بیشتر از|بالای/.test(text) ? n + 1 : n;
  }
  return null;
}

/** Accepts "<company>/<code>" or a full job URL (with or without the title slug and tracking parameters). */
export function parseJobinjaId(input: string): { company: string; code: string; siteJobId: string } {
  const s = input.trim();
  const m = s.match(JOB_PATH) ?? s.match(JOB_ID);
  if (!m) throw new Error(`شناسه‌ی آگهی جابینجا باید به شکل «شرکت/کد» (مثل sampleco/aB1c) یا لینک آگهی باشد (دریافت شد: ${input.slice(0, 80)})`);
  return { company: m[1]!, code: m[2]!, siteJobId: `${m[1]}/${m[2]}` };
}

function findJobPosting(html: string): any | null {
  for (const m of html.matchAll(/<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const data = JSON.parse(m[1] ?? '');
      const list = Array.isArray(data) ? data : [data];
      const hit = list.find((x) => x && x['@type'] === 'JobPosting');
      if (hit) return hit;
    } catch {
      // A broken block is ignored; the HTML boxes below still give most fields.
    }
  }
  return null;
}

export function parseJobinjaJob(html: string, siteJobIdOrUrl: string): CanonicalJob {
  const id = parseJobinjaId(siteJobIdOrUrl);
  const siteJobId = id.siteJobId;
  const $ = cheerio.load(html);
  const ld = findJobPosting(html);
  const boxes: Record<string, string[]> = {};
  $('li.c-infoBox__item').each((_, el) => {
    const key = cleanText($(el).find('.c-infoBox__itemTitle').text());
    const values = $(el).find('.tags span').toArray().map((s) => cleanText($(s).text())).filter(Boolean);
    if (key && values.length) boxes[key] = values;
  });
  const h1 = cleanText($('h1').first().text()).replace(/^استخدام\s+/, '');
  const title = cleanText(ld?.title ?? '') || h1;
  if (!title) throw new Error(`صفحه‌ی آگهی ${siteJobId} در جابینجا قابل خواندن نبود (شاید آگهی حذف شده یا ساختار صفحه عوض شده است).`);
  const companyRaw = ld?.hiringOrganization?.name ?? $('.c-companyHeader__name').first().text();
  const job = emptyJob(siteJobId, `${SITE}/companies/${id.company}/jobs/${id.code}`, title, companyRaw ?? '');

  const take = (key: string): string[] => {
    const v = boxes[key] ?? [];
    delete boxes[key];
    return v;
  };
  Object.assign(job, splitLocation(take('موقعیت مکانی').join('،')));
  const contract = take('نوع همکاری');
  if (contract.length) {
    job.isRemote = contract.some((c) => c.includes('دورکاری'));
    job.isInternship = contract.some((c) => c.includes('کارآموز'));
    job.workType = contract.find((c) => !c.includes('دورکاری')) ?? contract[0] ?? null;
  }
  if (ld?.jobLocationType === 'TELECOMMUTE') job.isRemote = true;
  // Left in requirements too, so the site's own wording sits next to the parsed number.
  job.minExperienceYears = minExperience((boxes['حداقل سابقه کار'] ?? []).join(' '));
  const salaryText = take('حقوق').join(' ');
  const ldSalary = typeof ld?.baseSalary?.value === 'number' ? ld.baseSalary.value : null;
  const amount = salaryText ? parseTomanAmount(salaryText) : ldSalary;
  if (amount) job.salary = { minToman: amount, maxToman: null, text: salaryText || `${amount} تومان` } satisfies Salary;
  job.categories = take('دسته‌بندی شغلی');
  job.skills = take('مهارت‌های مورد نیاز').map((name) => ({ name }));
  job.requirements = boxes;
  const descHtml = $('.s-jobDesc').first().html() ?? ld?.description ?? '';
  job.descriptionText = descHtml ? htmlToText(descHtml) : null;
  job.postedAt = typeof ld?.datePosted === 'string' ? ld.datePosted : null;
  job.expiresAt = typeof ld?.validThrough === 'string' ? ld.validThrough : null;
  return job;
}

/** The site's own spelling of a province or city; the site filters by either. A shared name (تهران) means the province. */
function findPlace(name: string, meta: JobinjaMeta): string | null {
  const want = normKey(name);
  const all = [...meta.locations, ...meta.locations.flatMap((p) => p.cities ?? [])];
  return all.find((x) => normKey(x.name) === want)?.name ?? null;
}

const BENEFIT_FLAG: Record<Benefit, string> = {
  insurance: 'has_supplementary_insurance', 'flexible-hours': 'has_flexible_hours', loan: 'has_loan', bonus: 'has_bonus', commission: 'has_commission', stock: 'has_esop',
};
const byName = (x: { name: string; job_count?: number }): FilterOption => ({ value: x.name, label: x.name, count: x.job_count ?? null });

const SORT: Record<string, string> = { relevance: 'relevance_desc', newest: 'published_at_desc', salary: 'salary_from_desc' };

export function buildJobinjaSearchUrl(q: SearchQuery, meta: JobinjaMeta): { url: string; warnings: string[]; skip?: string } {
  const warnings: string[] = [];
  const p = new URLSearchParams();
  if (q.keyword?.trim()) p.set('filters[keywords][0]', q.keyword.trim());
  if (q.city?.trim()) {
    const hit = findPlace(q.city, meta);
    if (hit) p.set('filters[locations][0]', hit);
    else warnings.push(`جابینجا «${q.city}» را نمی‌شناسد؛ فیلتر مکان اعمال نشد. اسم فارسی استان یا شهر را بدهید.`);
  }
  if (q.remote) p.set('filters[remote]', '1');
  if (q.internship) p.set('filters[internship]', '1');
  if (q.workType === 'full-time') p.set('filters[job_types][0]', 'is_fulltime');
  else if (q.workType === 'part-time') p.set('filters[job_types][0]', 'is_parttime');
  else if (q.workType) warnings.push(`جابینجا فیلتر نوع همکاری «${q.workType}» را ندارد؛ این فیلتر اعمال نشد.`);
  if (q.experienceYears != null) {
    // The candidate's bucket and the one below it: a 4-year candidate also fits jobs asking for under 3 years.
    const buckets = ['under_two', '3_6', '7_plus'];
    const own = q.experienceYears >= 7 ? 2 : q.experienceYears >= 3 ? 1 : 0;
    for (const b of buckets.slice(Math.max(0, own - 1), own + 1)) p.append('filters[w_e][]', b);
  }
  if (q.minSalaryMillionToman != null && q.minSalaryMillionToman > 0) {
    const want = q.minSalaryMillionToman * 1_000_000;
    const floor = [...SALARY_FLOORS].reverse().find((f) => f <= want);
    if (floor) p.set('filters[sal_min][0]', `${floor}:`);
    else warnings.push('کمترین کف حقوق در فیلتر جابینجا ۱۰٫۳ میلیون تومان است؛ فیلتر حقوق اعمال نشد.');
  }
  if (q.postedWithinDays != null) warnings.push('جابینجا فیلتر «زمان انتشار» ندارد؛ با sort=newest جدیدترین‌ها را بگیرید.');
  let skip: string | undefined;
  const out = (why: string) => void (skip ??= leftOut('جابینجا', why));
  for (const [names, list, key, what] of [
    [q.categories, meta.job_categories, 'job_categories', 'دسته‌ی شغلی'],
    [q.industries, meta.company_categories ?? [], 'company_categories', 'صنعت'],
  ] as const) {
    if (!names?.length) continue;
    const hits = matchAny(names, list.map(byName));
    if (!hits.length) out(`${what} «${names.join('، ')}» را ندارد. مقادیر مجاز را با list_filter_options ببینید.`);
    hits.forEach((h, i) => p.set(`filters[${key}][${i}]`, h.value));
    if (hits.length) warnings.push(`${what} در جابینجا: ${hits.map((h) => h.label).join(' | ')}`);
  }
  for (const b of q.benefits ?? []) p.set(`filters[${BENEFIT_FLAG[b]}]`, '1');
  if (q.militaryService) p.set('filters[has_military_placement]', '1');
  if (q.disabilityFriendly) p.set('filters[has_disability_support]', '1');
  if (q.seniority) out('فیلتر سطح ارشدیت ندارد؛ experienceYears را امتحان کنید.');
  if (q.publicSector) out('فیلتر استخدام دولتی ندارد.');
  p.set('sort_by', SORT[q.sort ?? 'relevance'] ?? 'relevance_desc');
  const page = Math.max(1, Math.floor(q.page ?? 1));
  if (page > 1) p.set('page', String(page));
  return { url: `${SITE}/jobs?${p.toString()}`, warnings, ...(skip ? { skip } : {}) };
}

export class JobinjaAdapter {
  readonly site = 'jobinja' as const;
  private readonly http: HttpClient;
  private metaCache: { at: number; data: JobinjaMeta } | null = null;

  constructor(http: HttpClient) {
    this.http = http;
  }

  async meta(): Promise<JobinjaMeta> {
    if (this.metaCache && Date.now() - this.metaCache.at < META_TTL_MS) return this.metaCache.data;
    const res = await this.http.getJson<{ data: JobinjaMeta }>(`${SITE}/api/v10/job_search_meta`, {
      headers: { 'x-requested-with': 'XMLHttpRequest', referer: `${SITE}/jobs` },
    });
    if (!res?.data?.locations) throw new Error('جابینجا فهرست فیلترها را برنگرداند.');
    this.metaCache = { at: Date.now(), data: res.data };
    return res.data;
  }

  async search(q: SearchQuery): Promise<SearchResult> {
    const meta = await this.meta();
    const { url, warnings, skip } = buildJobinjaSearchUrl(q, meta);
    if (skip) return { site: 'jobinja', total: null, page: Math.max(1, Math.floor(q.page ?? 1)), pageSize: PAGE_SIZE, jobs: [], warnings: [skip] };
    const html = await this.http.getText(url, { headers: { accept: 'text/html', referer: `${SITE}/jobs` } });
    const parsed = parseJobinjaSearch(html);
    const { total, jobs } = parsed;
    if (!parsed.jobs.length && !/c-jobSearchState|c-jobListView|فرصت/.test(html)) {
      throw new Error('صفحه‌ی جست‌وجوی جابینجا ساختار مورد انتظار را نداشت (شاید سایت تغییر کرده یا درخواست را نپذیرفته است).');
    }
    return { site: 'jobinja', total, page: Math.max(1, Math.floor(q.page ?? 1)), pageSize: PAGE_SIZE, jobs, warnings };
  }

  private async page(siteJobIdOrUrl: string): Promise<{ html: string; siteJobId: string }> {
    const id = parseJobinjaId(siteJobIdOrUrl);
    const html = await notFoundAsExpired(this.http.getText(`${SITE}/companies/${id.company}/jobs/${id.code}`, { headers: { accept: 'text/html', referer: `${SITE}/jobs` }, cacheTtlMs: 10 * 60 * 1000 }), `جابینجا ${id.siteJobId}`);
    return { html, siteJobId: id.siteJobId };
  }

  async getJob(siteJobIdOrUrl: string): Promise<CanonicalJob> {
    const { html, siteJobId } = await this.page(siteJobIdOrUrl);
    return parseJobinjaJob(html, siteJobId);
  }

  /** The similar ads listed at the bottom of the ad's own page. */
  async similar(siteJobIdOrUrl: string): Promise<CanonicalJob[]> {
    const { html, siteJobId } = await this.page(siteJobIdOrUrl);
    return parseJobinjaSearch(html).jobs.filter((j) => j.siteJobId !== siteJobId);
  }

  async filterOptions(): Promise<Record<string, FilterOption[]>> {
    const meta = await this.meta();
    return {
      city: meta.locations.map((p) => ({ value: p.name, label: `${p.name} (استان)`, count: p.job_count ?? null })),
      category: meta.job_categories.map(byName),
      industry: (meta.company_categories ?? []).map(byName),
      benefits: (Object.keys(BENEFIT_FLAG) as Benefit[]).map((b) => ({ value: b, label: b })),
      workType: [{ value: 'full-time', label: 'تمام‌وقت' }, { value: 'part-time', label: 'پاره‌وقت' }],
      minSalaryMillionToman: SALARY_FLOORS.map((f) => ({ value: String(f / 1_000_000), label: `از ${f / 1_000_000} میلیون تومان` })),
      sort: ['relevance', 'newest', 'salary'].map((s) => ({ value: s, label: s })),
    };
  }
}
