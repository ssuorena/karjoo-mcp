/**
 * ایران‌سلری (salary.irantalent.com): IranTalent's yearly salary survey, public pages.
 * The newest year is what people ASK for; the year before is what they were paid. Figures are net and monthly.
 */
import * as cheerio from 'cheerio';
import { HttpError } from '../http.ts';
import type { HttpClient } from '../http.ts';
import { matchOptions } from '../names.ts';
import { cleanText, normKey, toLatinDigits } from '../text.ts';

const BASE = 'https://salary.irantalent.com';
const DAY = 24 * 60 * 60 * 1000;
const MAX_REPORTS = 4;

export interface SalaryYear {
  year: number;
  /** requested: what people ask for. received: what they were paid. null: the page does not say. */
  kind: 'requested' | 'received' | null;
  percentiles: Record<string, number>;
}
export interface SalaryReport {
  place: string | null;
  years: SalaryYear[];
  byCity: Array<{ place: string; median: Record<string, number> }>;
}
export type SurveyResult =
  | { found: true; occupation: string; reports: Array<SalaryReport & { seniority: string; url: string }>; otherSeniorities: string[] }
  | { found: false; candidates: string[]; message: string };

interface Term { id: number; name: string; slug: string }
interface ReportRef { slug: string; 'salary-specialty': number[]; 'salary-seniority': number[] }

/** "۵۰٫۵ میلیون تومان" -> 50500000 */
function millions(s: string): number | null {
  const m = toLatinDigits(s).replace(/٫/g, '.').match(/\d+(?:\.\d+)?/);
  return m ? Math.round(Number(m[0]) * 1_000_000) : null;
}

export function parseSalaryReport(html: string): SalaryReport {
  const $ = cheerio.load(html);
  const byYear = new Map<number, Record<string, number>>();
  $('[data-percentile][data-year]').each((_, el) => {
    const value = millions($(el).find('[class*="value"]').first().text());
    const year = Number($(el).attr('data-year'));
    if (value == null || !Number.isFinite(year)) return;
    const row = byYear.get(year) ?? {};
    row[`p${$(el).attr('data-percentile')}`] = value;
    byYear.set(year, row);
  });
  if (!byYear.size) throw new Error('صفحه‌ی گزارش حقوق ایران‌سلری ساختار مورد انتظار را نداشت.');
  const text = $.root().text();
  const years = [...byYear.keys()].sort((a, b) => b - a);
  const byCity: SalaryReport['byCity'] = [];
  $('table').each((_, t) => {
    const head = $(t).find('thead th').toArray().map((h) => toLatinDigits(cleanText($(h).text())));
    if (head[0] !== 'شهر' || byCity.length) return;
    $(t).find('tbody tr').each((_, tr) => {
      const cells = $(tr).find('td').toArray().map((c) => cleanText($(c).text()));
      const median: Record<string, number> = {};
      head.forEach((h, i) => {
        const y = h.match(/میانه\s*(\d{4})/)?.[1];
        const v = y ? millions(cells[i] ?? '') : null;
        if (y && v != null) median[y] = v;
      });
      if (cells[0] && Object.keys(median).length) byCity.push({ place: cells[0], median });
    });
  });
  return {
    place: cleanText(text.match(/شهر:\s*([^·\n]+)/)?.[1] ?? '') || null,
    years: years.map((year, i) => ({
      year,
      kind: i === 0 ? (/مورد انتظار|درخواستی/.test(text) ? 'requested' : null) : /دریافتی/.test(text) ? 'received' : null,
      percentiles: Object.fromEntries(Object.entries(byYear.get(year)!).sort((a, b) => Number(a[0].slice(1)) - Number(b[0].slice(1)))),
    })),
    byCity,
  };
}

export class SalarySurvey {
  private readonly http: HttpClient;
  constructor(http: HttpClient) {
    this.http = http;
  }

  private async all<T>(type: string, fields: string): Promise<T[]> {
    const out: T[] = [];
    for (let page = 1; page <= 10; page++) {
      let rows: T[];
      try {
        rows = await this.http.getJson<T[]>(`${BASE}/wp-json/wp/v2/${type}?per_page=100&page=${page}&_fields=${fields}`, { cacheTtlMs: DAY });
      } catch (e) {
        // The site answers 400 past the last page.
        if (page > 1 && e instanceof HttpError && e.status === 400) break;
        throw e;
      }
      out.push(...rows);
      if (rows.length < 100) break;
    }
    return out;
  }

  async find(occupation: string, seniority?: string): Promise<SurveyResult> {
    const terms = await this.all<Term>('salary-specialty', 'id,name,slug');
    const options = terms.map((t) => ({ value: t.slug, label: cleanText(t.name), labelEn: t.slug.replace(/-/g, ' '), id: t.id }));
    const hits = matchOptions(occupation, options);
    if (hits.length !== 1) {
      return {
        found: false,
        candidates: (hits.length ? hits : options).map((o) => o.label),
        message: hits.length ? 'چند گروه شغلی به این نام می‌خورد؛ یکی را با نام کامل بفرستید.' : 'این شغل در فهرست ایران‌سلری پیدا نشد؛ نزدیک‌ترین گروه را از همین فهرست انتخاب کنید و نام کاملش را بفرستید.',
      };
    }
    const levels = new Map((await this.all<Term>('salary-seniority', 'id,name,slug')).map((t) => [t.id, cleanText(t.name)]));
    const refs = (await this.all<ReportRef>('salary-report', 'slug,salary-specialty,salary-seniority'))
      .filter((r) => r['salary-specialty'].includes(hits[0]!.id))
      .map((r) => ({ slug: r.slug, seniority: r['salary-seniority'].map((i) => levels.get(i)).filter(Boolean).join('، ') || 'نامشخص' }));
    const want = seniority ? normKey(seniority) : null;
    const exact = want ? refs.filter((r) => normKey(r.seniority) === want) : refs;
    const chosen = exact.slice(0, MAX_REPORTS);
    const reports: Array<SalaryReport & { seniority: string; url: string }> = [];
    for (const r of chosen) {
      const url = `${BASE}/salary-report/${r.slug}/`;
      reports.push({ seniority: r.seniority, url, ...parseSalaryReport(await this.http.getText(url, { cacheTtlMs: DAY })) });
    }
    return { found: true, occupation: hits[0]!.label, reports, otherSeniorities: refs.filter((r) => !chosen.includes(r)).map((r) => r.seniority) };
  }
}
