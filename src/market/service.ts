import type { HttpClient } from '../http.ts';
import type { JobsService } from '../service.ts';
import type { CanonicalJob } from '../types.ts';
import { IRANTALENT_API, IRANTALENT_HEADERS } from '../adapters/irantalent.ts';
import { cleanText } from '../text.ts';
import { JobvisionMarket, type CareerResult } from './jobvision.ts';
import { SalarySurvey, type SurveyResult } from './salary.ts';

interface Count { name: string; ads: number }
const top = (xs: Count[], n: number): Count[] => xs.filter((x) => x.name && Number.isFinite(x.ads)).sort((a, b) => b.ads - a.ads).slice(0, n);
const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m]! : (s[m - 1]! + s[m]!) / 2;
};

/** Pay, occupations, market counts and public-sector news. Public pages only, nothing about the user is sent. */
export class MarketService {
  private readonly http: HttpClient;
  private readonly jobs: JobsService;
  private readonly survey: SalarySurvey;
  private readonly jobvision: JobvisionMarket;

  constructor(deps: { http: HttpClient; jobs: JobsService }) {
    this.http = deps.http;
    this.jobs = deps.jobs;
    this.survey = new SalarySurvey(deps.http);
    this.jobvision = new JobvisionMarket(deps.http);
  }

  async salary(occupation: string, seniority?: string) {
    const errors: string[] = [];
    const attempt = async <T>(source: string, fn: () => Promise<T>, fallback: T): Promise<T> => {
      try {
        return await fn();
      } catch (e) {
        errors.push(`${source}: ${(e as Error).message}`);
        return fallback;
      }
    };
    const none: SurveyResult = { found: false, candidates: [], message: 'پاسخی نیامد؛ errors را ببینید.' };
    // Different hosts, so they can run side by side; each host still gets one request at a time.
    const [survey, guide, ads] = await Promise.all([
      attempt('ایران‌سلری', () => this.survey.find(occupation, seniority), none),
      attempt<CareerResult>('راهنمای شغلی جاب‌ویژن', () => this.jobvision.career(occupation), { found: false, message: 'پاسخی نیامد؛ errors را ببینید.', careers: [] }),
      attempt('آگهی‌ها', async () => {
        const r = await this.jobs.searchJobs({ keyword: occupation }, ['jobvision', 'irantalent']);
        errors.push(...r.errors.map((e) => `${e.site}: ${e.message}`));
        return r.jobs.map((g) => g.job);
      }, [] as CanonicalJob[]),
    ]);
    const paid = ads.filter((j) => j.salary);
    return {
      occupation,
      survey: { source: 'ایران‌سلری (نظرسنجی سالانه‌ی ایران‌تلنت)', ...survey },
      careerGuide: guide.found
        ? { found: true as const, source: 'راهنمای شغلی جاب‌ویژن (اظهار کاربران)', title: guide.title, url: guide.url, ...guide.salary }
        : { found: false as const, source: 'راهنمای شغلی جاب‌ویژن', candidates: guide.careers.length > 15 ? [] : guide.careers.map((c) => c.title) },
      advertised: {
        source: 'آگهی‌های باز جاب‌ویژن و ایران‌تلنت (صفحه‌ی اول نتیجه‌ها برای همین عبارت)',
        sampled: ads.length,
        withSalary: paid.length,
        // Below three ads a median says nothing.
        medianFloorToman: paid.length >= 3 ? median(paid.flatMap((j) => j.salary!.minToman ?? [])) : null,
        medianCeilingToman: paid.length >= 3 ? median(paid.flatMap((j) => j.salary!.maxToman ?? [])) : null,
      },
      errors,
      caveats: [
        'این سه عدد سه چیز متفاوت‌اند و نباید میانگینشان گرفته شود: نظرسنجی، اظهار کاربران جاب‌ویژن، و رقم آگهی‌ها.',
        'در ایران‌سلری رقم سال تازه حقوق «درخواستی» است (چیزی که افراد می‌خواهند) و رقم سال قبل حقوق دریافتی؛ هر دو خالص و ماهانه‌اند و p50 میانه است، نه میانگین.',
        'بیشتر آگهی‌ها حقوق را نشان نمی‌دهند، پس نمونه‌ی آگهی‌ها کوچک و یک‌طرفه است.',
      ],
    };
  }

  career(name?: string): Promise<CareerResult> {
    return this.jobvision.career(name);
  }
  governmentNews(q: { keyword?: string; page?: number }) {
    return this.jobvision.news(q);
  }
  governmentItem(id: string) {
    return this.jobvision.newsItem(id);
  }

  async overview() {
    const errors: string[] = [];
    const attempt = async <T>(source: string, fn: () => Promise<T>): Promise<T | null> => {
      try {
        return await fn();
      } catch (e) {
        errors.push(`${source}: ${(e as Error).message}`);
        return null;
      }
    };
    const [jobvision, jobinja, irantalent] = await Promise.all([
      attempt('جاب‌ویژن', async () => ({ totalAds: await this.jobvision.activeAds() })),
      attempt('جابینجا', async () => {
        const m = await this.jobs.jobinjaMeta();
        const count = (x: { name: string; job_count?: number }): Count => ({ name: cleanText(x.name), ads: x.job_count ?? NaN });
        return { categories: top(m.job_categories.map(count), 15), industries: top((m.company_categories ?? []).map(count), 10), provinces: top(m.locations.map(count), 10), skills: top((m.skills ?? []).map(count), 10) };
      }),
      attempt('ایران‌تلنت', async () => {
        const h = await this.http.getJson<any>(`${IRANTALENT_API}/public-area/home-page`, { headers: IRANTALENT_HEADERS, cacheTtlMs: 60 * 60 * 1000 });
        const count = (x: any): Count => ({ name: cleanText(x.title_farsi ?? ''), ads: Number(x.position_count ?? x.subscriber) });
        const l = h.lookups_with_positions ?? {};
        return {
          categories: top((l.job_categories ?? []).map(count), 15),
          industries: top((l.industries ?? []).map(count), 10),
          provinces: top((h.provinces_with_positions ?? []).map(count), 10),
          seniorities: top((l.seniorities ?? []).map(count), 5),
          companies: top((h.company_with_positions ?? []).map((c: any) => ({ name: cleanText(c.company_legal_name_fa ?? c.company_legal_name_en ?? ''), ads: Number(c.positions_count) })), 10),
        };
      }),
    ]);
    return { jobvision, jobinja, irantalent, errors, note: 'هر سایت دسته‌بندی خودش را دارد و یک آگهی می‌تواند در چند سایت یا چند دسته باشد؛ عددها را با هم جمع نکنید.' };
  }
}
