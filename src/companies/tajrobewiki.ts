/**
 * ویکی‌تجربه (tajrobewiki.com): anonymous work and interview experiences at Iranian companies.
 * Only public pages are read: the sitemap and /companies/{slug}. robots.txt disallows /api/ and /search,
 * so neither is used. llms.txt welcomes answer engines that cite the page, so every item carries its link.
 */
import { HttpClient, HttpError } from '../http.ts';
import { companyWords, containsRun } from '../names.ts';
import { normKey, toLatinDigits } from '../text.ts';

export const TAJROBEWIKI = 'https://tajrobewiki.com';
const DAY = 24 * 60 * 60 * 1000;

export type ReviewType = 'all' | 'work' | 'interview';
export type ReviewSort = 'helpful' | 'newest';
export type Criterion = 'culture' | 'management' | 'salaryBenefits' | 'workLifeBalance' | 'careerGrowth' | 'recommendToOthers';

export interface Experience {
  type: 'work' | 'interview';
  title: string;
  jobTitle: string | null;
  url: string;
  /** Publication day; null when the site marks the date unknown (imported reviews). */
  published: string | null;
  work?: { status: 'former' | 'current' | string; from: string | null; to: string | null };
  interview?: { when: string | null; result: string | null; difficulty: string | null };
  pros: string[];
  cons: string[];
  ratings: Partial<Record<Criterion, number>> | null;
  helpful: number;
  text: string;
}

export interface CompanyReviews {
  source: 'ویکی‌تجربه';
  company: { name: string; slug: string; url: string; industry: string | null; city: string | null; size: string | null; website: string | null };
  rating: {
    average: number | null;
    count: number;
    criteria: Partial<Record<Criterion, number>> | null;
    distribution: Record<'5' | '4' | '3' | '2' | '1', number> | null;
    recommendPercent: number | null;
  };
  totals: { all: number; work: number; interview: number };
  page: number;
  pages: number;
  experiences: Experience[];
  caveats: string[];
}

export type ReviewsResult =
  | ({ found: true } & CompanyReviews)
  | { found: false; query: string; candidates: Array<{ name: string; slug: string; url: string }>; message: string };

export const companyUrl = (slug: string) => `${TAJROBEWIKI}/companies/${encodeURIComponent(slug)}`;
const experienceUrl = (slug: string) => `${TAJROBEWIKI}/experiences/${encodeURIComponent(slug)}`;
const slugName = (slug: string) => slug.replace(/-/g, ' ');

/** A company link on the site, as its slug; anything else gives null. */
export function slugFromInput(input: string): string | null {
  const m = /tajrobewiki\.com\/companies\/([^/?#\s]+)/i.exec(input.trim());
  if (!m) return null;
  try {
    return decodeURIComponent(m[1]!);
  } catch {
    return m[1]!;
  }
}

/**
 * Name to slug. Only an exact match (after folding spaces, ZWNJ, hyphens and letter forms) is taken;
 * anything looser comes back as candidates for the user to choose, because the wrong company's reviews are worse than none.
 * A part in parentheses («پارس تجارت (گروه مدلل)») only ever gives candidates.
 */
export function matchCompany(query: string, slugs: string[]): { exact: string | null; candidates: string[] } {
  const keyed = slugs.map((s) => ({ s, k: normKey(s), w: companyWords(s) }));
  const plain = query.replace(/\([^)]*\)/g, ' ');
  // Only the whole name, or the name without its bracketed part, may match exactly.
  const whole = [normKey(query), normKey(plain)].filter((k, i, all) => k.length >= 2 && all.indexOf(k) === i);
  const candidates: string[] = [];
  const add = (s: string) => {
    if (!candidates.includes(s)) candidates.push(s);
  };
  for (const p of whole) {
    const hits = keyed.filter((x) => x.k === p);
    if (hits.length === 1) return { exact: hits[0]!.s, candidates: [] };
    hits.forEach((h) => add(h.s)); // two companies with the same name: the user chooses
  }
  const queries = [companyWords(plain), ...[...query.matchAll(/\(([^)]*)\)/g)].map((m) => companyWords(m[1]!))].filter((q) => q.length);
  for (const q of queries) {
    for (const x of keyed) {
      if (!x.w.length) continue;
      // The site's name contains the query's words (کاریزما -> گروه خدمات بازار سرمایه کاریزما).
      if (containsRun(x.w, q) && q.join('').length >= 3) add(x.s);
      // The query contains the site's name: several words, or one word that starts or ends the query (اسنپ مارکت -> اسنپ).
      else if (containsRun(q, x.w) && x.k.length >= 4 && (x.w.length > 1 || q[0] === x.w[0] || q[q.length - 1] === x.w[0])) add(x.s);
    }
  }
  return { exact: null, candidates: candidates.slice(0, 8) };
}

/** Next.js keeps the page data in self.__next_f.push([1,"..."]) calls; each string is JSON-escaped on its own. */
function flightData(html: string): string {
  let out = '';
  for (const m of html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)) {
    try {
      out += JSON.parse(m[1]!) as string;
    } catch {
      /* a chunk we cannot read adds nothing */
    }
  }
  return out;
}

/** The JSON value that starts right after `"key":`, found by bracket matching. */
function valueAfter(raw: string, key: string, from = 0): unknown {
  const m = new RegExp(`"${key}":\\s*`, 'g');
  m.lastIndex = from;
  const hit = m.exec(raw);
  if (!hit) return undefined;
  const start = hit.index + hit[0].length;
  const open = raw[start];
  if (open !== '[' && open !== '{') return undefined;
  let depth = 0;
  let inString = false;
  for (let i = start; i < raw.length; i++) {
    const c = raw[i];
    if (inString) {
      if (c === '\\') i++;
      else if (c === '"') inString = false;
    } else if (c === '"') inString = true;
    else if (c === '[' || c === '{') depth++;
    else if (c === ']' || c === '}') {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(raw.slice(start, i + 1));
        } catch {
          return undefined;
        }
      }
    }
  }
  return undefined;
}

/**
 * Long texts are stored apart as rows `id:T<byte length in hex>,<text>` and referenced as "$id".
 * Rows can follow each other with no line break, so they are read in order by their byte lengths.
 */
function textRows(raw: string): Map<string, string> {
  const rows = new Map<string, string>();
  const head = /([0-9a-f]+):T([0-9a-f]+),/y;
  const anyRow = /(?:^|\n)([0-9a-f]+):T[0-9a-f]+,/g;
  let at = 0;
  while (at < raw.length) {
    head.lastIndex = at;
    let m = head.exec(raw);
    if (!m) {
      anyRow.lastIndex = at;
      const next = anyRow.exec(raw);
      if (!next) break;
      at = next.index + (raw[next.index] === '\n' ? 1 : 0);
      continue;
    }
    const start = at + m[0].length;
    const text = Buffer.from(raw.slice(start, start + parseInt(m[2]!, 16)), 'utf8').subarray(0, parseInt(m[2]!, 16)).toString('utf8');
    rows.set(m[1]!, text);
    at = start + text.length;
    if (raw[at] === '\n') at++;
  }
  return rows;
}

function resolveText(rows: Map<string, string>, value: unknown): string {
  if (typeof value !== 'string') return '';
  const ref = /^\$([0-9a-f]+)$/.exec(value);
  return ref ? (rows.get(ref[1]!) ?? '') : value;
}

const MAX_TEXT = 1500;

/** Reviews are someone else's text: drop control and direction-override characters, keep line breaks. */
function clean(s: string): string {
  return s
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f‪-‮⁦-⁩]/g, '')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/** A very long review is cut; its link has the rest. */
const shorten = (t: string) => (t.length > MAX_TEXT ? `${t.slice(0, MAX_TEXT).trimEnd()}… (ادامه در لینک)` : t);
const ym = (y: unknown, m: unknown) => (typeof y === 'number' ? `${y}/${String(typeof m === 'number' ? m : 1).padStart(2, '0')}` : null);
const CRITERIA: Criterion[] = ['culture', 'management', 'salaryBenefits', 'workLifeBalance', 'careerGrowth', 'recommendToOthers'];
const fa = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[+d]!);

function pickRatings(r: unknown): Partial<Record<Criterion, number>> | null {
  if (!r || typeof r !== 'object') return null;
  const out: Partial<Record<Criterion, number>> = {};
  for (const k of CRITERIA) {
    const v = (r as Record<string, unknown>)[k];
    if (typeof v === 'number') out[k] = v;
  }
  return Object.keys(out).length ? out : null;
}

function mapExperience(rows: Map<string, string>, e: Record<string, any>): Experience {
  const w = e.workDetails as Record<string, any> | null;
  const iv = e.interviewDetails as Record<string, any> | null;
  const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map(clean).filter(Boolean) : []);
  const out: Experience = {
    type: e.type === 'interview' ? 'interview' : 'work',
    title: clean(String(e.title ?? '')),
    jobTitle: e.jobTitle ? clean(String(e.jobTitle)) : null,
    url: experienceUrl(String(e.slug ?? '')),
    published: !e.dateUnknown && typeof e.publishedAt === 'string' ? e.publishedAt.slice(0, 10) : null,
    pros: strings(w?.pros),
    cons: strings(w?.cons),
    ratings: pickRatings(e.rating),
    helpful: typeof e.helpfulCount === 'number' ? e.helpfulCount : 0,
    text: shorten(clean(resolveText(rows, e.body))),
  };
  if (w) out.work = { status: String(w.employmentStatus ?? 'unknown'), from: ym(w.startYear, w.startMonth), to: ym(w.endYear, w.endMonth) };
  if (iv) out.interview = { when: ym(iv.interviewYear, iv.interviewMonth), result: iv.interviewResult ?? null, difficulty: iv.interviewDifficulty ?? null };
  return out;
}

function jsonLd(html: string, type: string): Record<string, any> | null {
  for (const m of html.matchAll(/<script[^>]*application\/ld\+json[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const d = JSON.parse(m[1]!);
      if (d?.['@type'] === type) return d;
    } catch {
      /* not ours */
    }
  }
  return null;
}

export function parseCompanyPage(html: string, slug: string): CompanyReviews {
  const raw = flightData(html);
  const rows = textRows(raw);
  const panelAt = raw.indexOf('"experiences":');
  const experiences = (valueAfter(raw, 'experiences') as Array<Record<string, any>> | undefined) ?? [];
  const num = (key: string) => {
    const m = new RegExp(`"${key}":(\\d+)`).exec(raw.slice(Math.max(0, panelAt)));
    return m ? Number(m[1]) : 0;
  };
  const company = (valueAfter(raw, 'company') as Record<string, any> | undefined) ?? {};
  const agg = jsonLd(html, 'EmployerAggregateRating');

  const criteria: Partial<Record<Criterion, number>> = {};
  for (const k of CRITERIA) {
    const m = new RegExp(`"${k}",\\s*\\{"label":\\s*"[^"]*",\\s*"value":\\s*([0-9.]+)`).exec(raw);
    if (m) criteria[k] = Math.round(Number(m[1]) * 100) / 100;
  }
  const dist = valueAfter(raw, 'dist') as number[] | undefined;
  const pct = /([۰-۹0-9]+)٪ از کاربران/.exec(html.replace(/<[^>]+>/g, ' '));
  const perPage = num('perPage') || 20;
  const type = /"expType":"(\w+)"/.exec(raw)?.[1] ?? 'all';
  const totals = { all: num('total'), work: num('totalWork'), interview: num('totalInterview') };
  const listed = type === 'work' ? totals.work : type === 'interview' ? totals.interview : totals.all;

  const r: CompanyReviews = {
    source: 'ویکی‌تجربه',
    company: {
      name: clean(String(company.name ?? slugName(slug))),
      slug,
      url: companyUrl(slug),
      industry: company.industry ?? null,
      city: company.city ?? null,
      size: company.sizeLabel ?? null,
      website: company.websiteUrl ?? null,
    },
    rating: {
      average: typeof agg?.ratingValue === 'number' && agg.ratingCount > 0 ? agg.ratingValue : null,
      count: typeof agg?.ratingCount === 'number' ? agg.ratingCount : 0,
      criteria: Object.keys(criteria).length ? criteria : null,
      distribution: Array.isArray(dist) && dist.length === 5 ? { '5': dist[0]!, '4': dist[1]!, '3': dist[2]!, '2': dist[3]!, '1': dist[4]! } : null,
      recommendPercent: pct ? Number(toLatinDigits(pct[1]!)) : null,
    },
    totals,
    page: num('page') || 1,
    pages: Math.max(1, Math.ceil(listed / perPage)),
    experiences: experiences.map((e) => mapExperience(rows, e)),
    caveats: [],
  };
  r.caveats = caveats(r, experiences.length === 0 && listed > 0);
  return r;
}

function caveats(r: CompanyReviews, unreadable: boolean): string[] {
  const out = ['متن‌ها را کاربران ناشناس نوشته‌اند؛ نظر شخصی‌اند و سایت آن‌ها را تأیید نمی‌کند. طبق توضیح سایت برای ابزارهای هوش مصنوعی (llms.txt)، بخشی از داده‌ها از جای دیگر وارد شده است.'];
  if (r.rating.count === 0) out.push('برای این شرکت امتیازی ثبت نشده؛ فقط متن تجربه‌ها هست.');
  else if (r.rating.count < 10) out.push(`میانگین فقط از ${fa(r.rating.count)} امتیاز است؛ با این تعداد کم، عدد قابل اتکا نیست.`);
  if (r.rating.count && r.totals.interview) out.push('امتیاز فقط از تجربه‌های کاری می‌آید؛ تجربه‌های مصاحبه امتیاز ندارند.');
  const work = r.experiences.filter((e) => e.work);
  if (work.length >= 3 && work.every((e) => e.work!.status === 'former')) out.push('همه‌ی تجربه‌های کاری این صفحه از کارمندان سابق است.');
  if (r.experiences.some((e) => e.published === null)) out.push('تاریخ بعضی تجربه‌ها معلوم نیست و ممکن است قدیمی باشند.');
  if (unreadable) out.push('تجربه‌های این صفحه خوانده نشد؛ احتمالاً ساختار سایت عوض شده است. فقط امتیاز کلی برگشت.');
  return out;
}

export class TajrobewikiClient {
  private readonly http: HttpClient;
  constructor(opts: { http: HttpClient }) {
    this.http = opts.http;
  }

  /** Every company slug, from the company sitemaps the sitemap index lists. Cached for a day. */
  async slugs(): Promise<string[]> {
    const index = await this.http.getText(`${TAJROBEWIKI}/sitemap.xml`, { cacheTtlMs: DAY });
    const maps = [...index.matchAll(/<loc>([^<]*sitemap-companies[^<]*)<\/loc>/g)].map((m) => m[1]!.trim());
    const out: string[] = [];
    for (const url of maps) {
      if (!url.startsWith(`${TAJROBEWIKI}/`)) continue;
      const xml = await this.http.getText(url, { cacheTtlMs: DAY });
      for (const m of xml.matchAll(/<loc>[^<]*\/companies\/([^<?#/]+)<\/loc>/g)) {
        try {
          out.push(decodeURIComponent(m[1]!));
        } catch {
          /* skip a malformed link */
        }
      }
    }
    return out;
  }

  async getReviews(query: string, opts: { type?: ReviewType; sort?: ReviewSort; page?: number; limit?: number } = {}): Promise<ReviewsResult> {
    let slug = slugFromInput(query);
    if (!slug) {
      const m = matchCompany(query, await this.slugs());
      if (!m.exact) {
        return {
          found: false,
          query,
          candidates: m.candidates.map((s) => ({ name: slugName(s), slug: s, url: companyUrl(s) })),
          message: m.candidates.length
            ? 'نام دقیقاً با شرکتی در ویکی‌تجربه یکی نیست. اگر یکی از این‌هاست، همان را بدهید.'
            : 'این شرکت در ویکی‌تجربه نیست یا با نام دیگری ثبت شده است.',
        };
      }
      slug = m.exact;
    }
    const params = new URLSearchParams({ expType: opts.type ?? 'all', expSort: opts.sort ?? 'helpful', expPage: String(Math.max(1, opts.page ?? 1)) });
    let html: string;
    try {
      html = await this.http.getText(`${companyUrl(slug)}?${params}`, { cacheTtlMs: 60 * 60 * 1000 });
    } catch (err) {
      if (err instanceof HttpError && err.status === 404) throw new Error(`صفحه‌ی «${slugName(slug)}» در ویکی‌تجربه پیدا نشد.`);
      throw err;
    }
    const r = parseCompanyPage(html, slug);
    const shown = r.experiences.slice(0, Math.max(1, Math.min(20, opts.limit ?? 20)));
    return { found: true, ...r, experiences: shown, ...(shown.length < r.experiences.length ? { moreOnThisPage: r.experiences.length - shown.length } : {}) };
  }
}
