/** Jobvision's public career guide and public-sector hiring news. */
import type { HttpClient } from '../http.ts';
import { JOBVISION_API, JOBVISION_HEADERS, unwrapJobvision, type Envelope } from '../adapters/jobvision.ts';
import { matchOptions } from '../names.ts';
import { cleanText, htmlToText, tehranTime } from '../text.ts';

const DAY = 24 * 60 * 60 * 1000;
const round = (n: unknown): number | null => (typeof n === 'number' && n > 0 ? Math.round(n * 100) / 100 : null);

export interface CareerBrief { title: string; medianSalaryToman: number | null; satisfaction: number | null; ads: number | null }
export interface Career {
  found: true;
  title: string;
  url: string;
  description: string | null;
  duties: string[];
  skills: string[];
  steps: string[];
  path: string[];
  canMoveTo: string[];
  satisfaction: { overall: number | null; surveyed: number | null; opinions: Array<{ name: string; score: number }> };
  ads: number | null;
  demand: Array<{ place: string; adsYearAgo: number; adsNow: number; changePercent: number }>;
  salary: { medianToman: number | null; participants: number | null; histogram: Array<{ fromToman: number; toToman: number; percent: number }> };
}
export type CareerResult = Career | { found: false; message: string; careers: CareerBrief[] };

const titles = (xs: any[] | null | undefined): string[] => (xs ?? []).map((x) => cleanText(x?.titleFa ?? x?.title ?? '')).filter(Boolean);

export class JobvisionMarket {
  private readonly http: HttpClient;
  constructor(http: HttpClient) {
    this.http = http;
  }
  private async get(path: string, what: string, cacheTtlMs = DAY): Promise<any> {
    return unwrapJobvision(await this.http.getJson<Envelope<any>>(`${JOBVISION_API}${path}`, { headers: JOBVISION_HEADERS, cacheTtlMs }), what);
  }

  async career(name?: string): Promise<CareerResult> {
    const list: any[] = (await this.get('/CareerGuide/GetList?pageNumber=1&pageSize=100&orderBy=1', 'فهرست مشاغل')).items ?? [];
    const options = list.map((c) => ({ value: String(c.pageRoute), label: cleanText(c.title ?? ''), raw: c }));
    const hits = name?.trim() ? matchOptions(name, options) : [];
    if (hits.length !== 1) {
      return {
        found: false,
        message: !name?.trim() ? 'همه‌ی مشاغل راهنمای شغلی جاب‌ویژن' : hits.length ? 'چند شغل به این نام می‌خورد؛ یکی را با نام کامل بفرستید.' : 'این شغل در راهنمای جاب‌ویژن نیست؛ نزدیک‌ترین را از همین فهرست انتخاب کنید.',
        careers: (hits.length ? hits : options).map((o) => ({ title: o.label, medianSalaryToman: o.raw.medianSalary || null, satisfaction: round(o.raw.totalSatisfactionScore), ads: o.raw.jobPostCount ?? null })),
      };
    }
    const route = hits[0]!.value;
    const d = await this.get(`/CareerGuide/GetDetails?pageRoute=${encodeURIComponent(route)}`, `راهنمای شغل «${hits[0]!.label}»`);
    const b = d.basic ?? {};
    return {
      found: true,
      title: cleanText(b.title ?? hits[0]!.label),
      url: `https://jobvision.ir/career-guide/${encodeURIComponent(route)}`,
      description: b.description ? htmlToText(b.description) : null,
      duties: titles(b.careerGuideDuties),
      skills: titles(b.careerGuideSkills),
      steps: titles(b.careerGuideSteps),
      path: titles(b.careerGuideJourneys),
      canMoveTo: titles(b.careerGuideTransitionPossibilities),
      satisfaction: {
        overall: round(b.totalSatisfactionScore),
        surveyed: d.statistics?.totalSurveyCount ?? null,
        opinions: (d.statistics?.opinionScale ?? []).map((o: any) => ({ name: cleanText(o.opinionTitle ?? ''), score: o.scaleValue })),
      },
      ads: b.jobPostCount ?? null,
      demand: (d.jobGrowth ?? []).filter((g: any) => g.growth).map((g: any) => ({
        place: cleanText(g.citySizeGroup?.titleFa ?? 'کل کشور'), adsYearAgo: g.growth.startPeriodJobPostsCount, adsNow: g.growth.endPeriodJobPostsCount, changePercent: g.growth.jobGrowthPercentage,
      })),
      // The histogram's own min/max/median fields describe single bars, not the occupation, so only the bars are used.
      salary: {
        medianToman: b.medianSalary || null,
        participants: d.salaryHistogram?.numberOfParticipants ?? null,
        histogram: (d.salaryHistogram?.bars ?? []).map((x: any) => ({ fromToman: x.min, toToman: x.max, percent: x.percent })),
      },
    };
  }

  async news(q: { keyword?: string; page?: number }) {
    const body = { pageNumber: q.page ?? 1, pageSize: 10, contentTypes: [1, 2], ...(q.keyword?.trim() ? { keyword: q.keyword.trim() } : {}) };
    const d = unwrapJobvision(await this.http.postJson<Envelope<any>>(`${JOBVISION_API}/GovernmentalRecruitment/GetPaginatedContents`, body, { headers: JOBVISION_HEADERS }), 'خبرهای استخدام دولتی');
    return {
      source: 'جاب‌ویژن، استخدام‌های سراسری و دولتی',
      total: d.recordCount ?? null,
      page: body.pageNumber,
      pages: d.pageCount ?? null,
      items: (d.data ?? []).map((x: any) => ({ id: String(x.pageRoute), title: cleanText(x.title ?? ''), writtenAt: tehranTime(x.writtenAt), url: newsUrl(x.pageRoute) })),
    };
  }

  async newsItem(id: string) {
    const d = (await this.get(`/GovernmentalRecruitment/Content?pageRoute=${encodeURIComponent(id)}`, 'این خبر', 10 * 60 * 1000)).content;
    if (!d) throw new Error('این خبر پیدا نشد؛ id را از همین ابزار بدون id بگیرید.');
    return {
      title: cleanText(d.title ?? ''),
      writtenAt: tehranTime(d.writtenAt),
      url: newsUrl(d.pageRoute ?? id),
      organisations: titles(d.company),
      text: htmlToText(d.description ?? ''),
      jobs: (d.jobPosts ?? []).map((j: any) => ({ id: String(j.id), title: cleanText(j.title ?? '') })),
    };
  }

  async activeAds(): Promise<number | null> {
    return (await this.get('/JobPost/GetActiveJobPostCountDetail', 'تعداد آگهی‌ها', 60 * 60 * 1000)).countOfActiveJobPosts ?? null;
  }
}

const newsUrl = (route: string) => `https://jobvision.ir/government-jobs/news/${encodeURIComponent(route)}`;
