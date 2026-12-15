/** What Jobvision and IranTalent show publicly about a company: rating, open ads, interview reports, employee reviews. */
import { IRANTALENT, IRANTALENT_API, IRANTALENT_HEADERS } from '../adapters/irantalent.ts';
import { JOBVISION_API, JOBVISION_HEADERS, unwrapJobvision, type Envelope } from '../adapters/jobvision.ts';
import type { HttpClient } from '../http.ts';
import { companyWords, containsRun } from '../names.ts';
import { cleanText, normKey } from '../text.ts';

const CACHE = 60 * 60 * 1000;

export interface NotFound { found: false; candidates: Array<{ name: string; pick: string }>; message: string }
interface Rating { overall: number | null; outOf: 5; count: number | null; criteria: Record<string, number> }
export interface JobvisionCompany {
  found: true;
  name: string;
  nameEn: string | null;
  url: string;
  openAds: number | null;
  rating: Rating & { rank: number | null };
  interviews: {
    count: number; score: number | null; difficulty: string | null; duration: string | null; stages: Array<{ name: string; count: number }>;
    latest: Array<{ jobTitle: string; when: string | null; score: number | null; comment: string | null; stages: string[]; difficulty: string | null; duration: string | null }>;
    questions: Array<{ jobTitle: string; question: string; answer: string | null; when: string | null }>;
  } | null;
}
export interface IrantalentCompany {
  found: true;
  name: string;
  nameEn: string | null;
  url: string;
  openAds: number | null;
  rating: Rating;
  /** How many of the ratings also have a text. */
  textReviews: number;
  reviews: Array<{ date: string | null; jobTitle: string | null; formerEmployee: boolean; rating: number | null; recommends: boolean | null; pros: string | null; cons: string | null; criteria: Record<string, number> }>;
}
export interface CompanyProfile {
  query: string;
  jobvision: JobvisionCompany | NotFound | null;
  irantalent: IrantalentCompany | NotFound | null;
  errors: string[];
  caveats: string[];
}

const num = (v: unknown): number | null => {
  const n = Number(v);
  return v != null && Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};
/** Free text, or null when it holds no letters (people type "." to pass a required field). */
const prose = (v: unknown): string | null => (typeof v === 'string' && /\p{L}/u.test(v) ? cleanText(v) : null);
const scores = (raw: any, keys: Record<string, string>): Record<string, number> =>
  Object.fromEntries(Object.entries(keys).map(([k, f]) => [k, num(raw?.[f])]).filter((e): e is [string, number] => e[1] != null));

const JV_CRITERIA = {
  culture: 'scoreOfCultureAndValues', career: 'scoreOfCareerOpportunities', salaryBenefits: 'scoreOfCompensationAndBenefits',
  management: 'scoreOfSeniorManagement', workLifeBalance: 'scoreOfWorkLifeBalance', learning: 'scoreOfProgressAndLearning',
};
const IT_CRITERIA = {
  culture: 'culture_and_value_rate', career: 'career_opportunity_rate', salaryBenefits: 'salary_and_benefit_rate',
  management: 'senior_management_rate', workLifeBalance: 'work_life_balance_rate', learning: 'learning_opportunity_rate',
};

interface Named { id: string; names: string[]; raw: any }

/** Exactly one company with this whole name is taken; anything looser is a choice for the user. */
function choose(query: string, list: Named[]): { hit: Named | null; near: Named[] } {
  const plain = query.replace(/\([^)]*\)/g, ' ');
  const keys = new Set([normKey(query), normKey(plain)].filter(Boolean));
  const exact = list.filter((c) => c.names.some((n) => keys.has(normKey(n))));
  if (exact.length === 1) return { hit: exact[0]!, near: [] };
  if (exact.length) return { hit: null, near: exact };
  const q = companyWords(plain);
  return { hit: null, near: list.filter((c) => c.names.some((n) => containsRun(companyWords(n), q) || containsRun(q, companyWords(n)))).slice(0, 8) };
}

const notFound = (site: string, near: Named[]): NotFound => ({
  found: false,
  candidates: near.map((c) => ({ name: c.names[0]!, pick: `${site}:${c.id}` })),
  message: near.length ? 'نام دقیقاً یکی نبود. از کاربر بپرسید کدام است و pick را به‌جای نام بفرستید.' : 'شرکتی با این نام پیدا نشد.',
});

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

export class CompanyDirectory {
  private readonly http: HttpClient;
  constructor(http: HttpClient) {
    this.http = http;
  }

  private async jv(path: string, body?: unknown): Promise<any> {
    const url = `${JOBVISION_API}${path}`;
    const env = body ? await this.http.postJson<Envelope<any>>(url, body, { headers: JOBVISION_HEADERS }) : await this.http.getJson<Envelope<any>>(url, { headers: JOBVISION_HEADERS, cacheTtlMs: CACHE });
    return unwrapJobvision(env, 'اطلاعات شرکت');
  }
  private it<T = any>(path: string): Promise<T> {
    return this.http.getJson<T>(`${IRANTALENT_API}${path}`, { headers: IRANTALENT_HEADERS, cacheTtlMs: CACHE });
  }

  async profile(query: string, opts: { page?: number; limit?: number } = {}): Promise<CompanyProfile> {
    const q = query.trim();
    const page = opts.page ?? 1;
    const limit = opts.limit ?? 5;
    const out: CompanyProfile = {
      query: q, jobvision: null, irantalent: null, errors: [],
      caveats: [
        'امتیازها و نظرها را کاربران هر سایت نوشته‌اند و نظر شخصی‌اند؛ امتیاز را همیشه با تعدادش بگویید.',
        'امتیاز دو سایت از آدم‌های متفاوت است و میانگین گرفتن از آن‌ها درست نیست.',
      ],
    };
    const jvId = q.match(/^jobvision:(\d+)$/)?.[1] ?? q.match(/jobvision\.ir\/companies\/(\d+)/i)?.[1];
    const itId = q.match(new RegExp(`^irantalent:(${UUID})$`, 'i'))?.[1] ?? q.match(new RegExp(`irantalent\\.com/(?:[a-z]+/)?company/[^/]+/(${UUID})`, 'i'))?.[1];
    const attempt = async (site: string, fn: () => Promise<void>) => {
      try {
        await fn();
      } catch (e) {
        out.errors.push(`${site}: ${(e as Error).message}`);
      }
    };

    let englishName: string | null = null;
    if (!itId) {
      await attempt('جاب‌ویژن', async () => {
        let raw: any;
        if (jvId) raw = await this.jv(`/Company/GetFilteredCompanySummaryCard?companyId=${jvId}`);
        else {
          const filterParameters = { onlyHasActiveJobPosts: false, listOfCityIds: [], listOfCompanyBenefits: [], listOfCompanyScores: [], listOfCompanySizes: [], listOfIndustryIds: [] };
          const d = await this.jv('/Company/GetListOfFilteredCompaniesSummaries', { keyword: q, filterParameters, pageSize: 20, pageNumber: 1, orderBy: 0 });
          const list: Named[] = (d.companies ?? []).map((c: any) => ({ id: String(c.companyId), names: [c.title?.titleFa, c.title?.titleEn].filter(Boolean), raw: c }));
          const { hit, near } = choose(q, list);
          if (!hit) {
            out.jobvision = notFound('jobvision', near);
            return;
          }
          raw = hit.raw;
        }
        englishName = raw.title?.titleEn || null;
        out.jobvision = await this.jobvisionCompany(raw, page, limit);
      });
    }
    if (!jvId) {
      await attempt('ایران‌تلنت', async () => {
        if (itId) {
          const b = await this.it(`/candidate/brand/${itId}`);
          const chart = await this.it(`/candidate/brand/${itId}/review-score-chart?rate_type=overall_rate`);
          out.irantalent = await this.irantalentCompany({ uuid: itId, rate: chart.total_average, review_count: chart.total_count, position_count: null, brand_data: b }, page, limit);
          return;
        }
        const search = async (name: string): Promise<Named[]> =>
          ((await this.it(`/candidate/brand?sort=-position_count&page=1&search=${encodeURIComponent(name)}`)).data ?? []).map((c: any) => ({ id: c.uuid, names: [c.brand_data?.name_fa, c.brand_data?.name_en].filter(Boolean), raw: c }));
        let found = choose(q, await search(q));
        // The site stores some Persian names with unusual spacing, which its search cannot see through; the English name finds them.
        if (!found.hit && englishName) {
          const byEnglish = choose(englishName, await search(englishName));
          if (byEnglish.hit) found = byEnglish;
        }
        out.irantalent = found.hit ? await this.irantalentCompany(found.hit.raw, page, limit) : notFound('irantalent', found.near);
      });
    }
    return out;
  }

  private async jobvisionCompany(raw: any, page: number, limit: number): Promise<JobvisionCompany> {
    const id = raw.companyId;
    const s = raw.companyScore;
    const info = await this.jv(`/InterviewFeedback/GetCompanyInterviewFeedbackGeneralInfo?companyId=${id}`);
    let interviews: JobvisionCompany['interviews'] = null;
    if (info.countOfFeedback > 0) {
      const ask = { companyId: id, page, pageSize: limit, sortBy: 1 };
      const latest = await this.jv('/InterviewFeedback/GetListOfCompanyInterviewFeedback', ask);
      const questions = info.countOfQuestions > 0 ? await this.jv('/InterviewFeedback/GetCompanyInterviewQuestions', { ...ask, sortBy: 2 }) : { data: [] };
      interviews = {
        count: info.countOfFeedback,
        score: num(info.score?.value),
        difficulty: num(info.difficulty?.value) ? cleanText(info.difficulty.title) : null,
        duration: prose(info.duration),
        stages: (info.mostFrequentEvaluations ?? []).map((e: any) => ({ name: cleanText(e.title ?? ''), count: e.count })),
        latest: (latest.data ?? []).map((f: any) => ({
          jobTitle: cleanText(f.jobPostTitle ?? ''), when: prose(f.participationTimeStr), score: num(f.score), comment: prose(f.scoreReason), stages: f.evaluationTypes ?? [], difficulty: prose(f.difficultyLevelTitle), duration: prose(f.duration),
        })),
        questions: (questions.data ?? []).map((x: any) => ({ jobTitle: cleanText(x.jobPostTitle ?? ''), question: cleanText(x.question ?? ''), answer: prose(x.answer), when: prose(x.participationTimeStr) })),
      };
    }
    return {
      found: true,
      name: cleanText(raw.title?.titleFa ?? raw.title?.titleEn ?? ''),
      nameEn: raw.title?.titleEn ? cleanText(raw.title.titleEn) : null,
      url: `https://jobvision.ir/companies/${id}`,
      openAds: raw.countOfJobPost ?? null,
      // Jobvision does not say how many people rated.
      rating: { overall: num(s?.totalScore), outOf: 5, count: null, criteria: scores(s, JV_CRITERIA), rank: s?.rank ?? null },
      interviews,
    };
  }

  private async irantalentCompany(raw: any, page: number, limit: number): Promise<IrantalentCompany> {
    const r = await this.it(`/candidate/brand/${raw.uuid}/reviews?sort=-created_at&page=${page}`);
    const b = raw.brand_data ?? {};
    return {
      found: true,
      name: cleanText(b.name_fa ?? b.name_en ?? ''),
      nameEn: b.name_en ? cleanText(b.name_en) : null,
      url: `${IRANTALENT}/company/${encodeURIComponent(b.slug || 'company')}/${raw.uuid}`,
      openAds: raw.position_count == null ? null : Number(raw.position_count),
      rating: { overall: num(raw.rate), outOf: 5, count: Number(raw.review_count) || 0, criteria: {} },
      textReviews: r.total ?? 0,
      reviews: (r.data ?? []).slice(0, limit).map((x: any) => ({
        date: typeof x.created_at === 'string' ? x.created_at.slice(0, 10) : null,
        jobTitle: prose(x.reviewer?.job_title_farsi) ?? prose(x.reviewer?.job_title),
        formerEmployee: x.reviewer?.former_employee === '1',
        rating: num(x.overall_rate),
        recommends: x.recommend == null ? null : String(x.recommend) === '1',
        pros: prose(x.about),
        cons: prose(x.challenge),
        criteria: scores(x, IT_CRITERIA),
      })),
    };
  }
}
