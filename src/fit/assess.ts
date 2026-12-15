import type { AccountProfile } from '../account/types.ts';
import { skillKey } from '../rank.ts';
import { normKey, toLatinDigits } from '../text.ts';
import type { CanonicalJob, MatchCriterion, Profile } from '../types.ts';
import type {
  AssessedRequirement, FitDimension, FitDimensionKey, FitEvidence, FitFlag, FitQuestion, FitRequirementInput, FitResult, FitStatus,
} from './types.ts';

const DIMENSIONS: Record<FitDimensionKey, { label: string; defaultWeight: number }> = {
  skill: { label: 'مهارت‌ها', defaultWeight: 45 },
  experience: { label: 'سابقه و ارشدیت', defaultWeight: 30 },
  education: { label: 'تحصیلات', defaultWeight: 10 },
  language: { label: 'زبان', defaultWeight: 10 },
  domain: { label: 'حوزه و صنعت', defaultWeight: 5 },
};

/** Jobvision criteria names -> dimension; null for personal conditions, which are never scored. */
function criterionDimension(name: string): FitDimensionKey | null {
  if (/مهارت|نرم/.test(name)) return 'skill';
  if (/صنعت/.test(name)) return 'domain';
  if (/سابقه|ارشد/.test(name)) return 'experience';
  if (/تحصیل|مدرک/.test(name)) return 'education';
  if (/زبان/.test(name)) return 'language';
  return null;
}

function dimensionOf(category: FitRequirementInput['category']): FitDimensionKey | null {
  if (category === 'leadership') return 'experience';
  if (category === 'condition' || category === 'soft') return null;
  return category;
}

const faNum = (n: number) => String(n).replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!).replace('.', '٫');

const RANK: Record<FitStatus, number> = { missing: 0, unknown: 0, partial: 1, met: 2 };

const VALUE: Record<FitStatus, number> = { met: 1, partial: 0.5, missing: 0, unknown: 0 };
const IMPORTANCE = { must: 1, nice: 0.4 };

export const FIT_MEANING = 'این عدد پوشش نیازمندی‌های آگهی با رزومه‌ی شماست، نه شانس استخدام یا رتبه‌ی شما بین متقاضیان.';

/** Persian-calendar year and month of a date. */
function jalaliMonthIndex(d: Date): number {
  const parts = new Intl.DateTimeFormat('en-u-ca-persian', { year: 'numeric', month: 'numeric', timeZone: 'Asia/Tehran' }).formatToParts(d);
  const y = Number(toLatinDigits(parts.find((p) => p.type === 'year')!.value));
  const m = Number(toLatinDigits(parts.find((p) => p.type === 'month')!.value));
  return y * 12 + (m - 1);
}

function monthIndex(s: string | null, endOfYear: boolean): number | null {
  if (!s) return null;
  const m = toLatinDigits(s).match(/(\d{4})(?:\D+(\d{1,2}))?/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = m[2] ? Number(m[2]) : endOfYear ? 12 : 1;
  return y * 12 + (mo - 1);
}

/** Years covered by the given entries, overlapping periods counted once. Entries without a start date are skipped. */
export function experienceYears(entries: AccountProfile['experiences'], refs: string[], now = new Date()): number {
  const nowIdx = jalaliMonthIndex(now);
  const spans: Array<[number, number]> = [];
  for (const e of entries) {
    if (!refs.includes(e.ref)) continue;
    const s = monthIndex(e.start, false);
    if (s == null) continue;
    const end = e.current || !e.end ? nowIdx : monthIndex(e.end, true);
    if (end == null || end <= s) continue;
    spans.push([s, Math.min(end, nowIdx)]);
  }
  spans.sort((a, b) => a[0] - b[0]);
  let months = 0;
  let cur: [number, number] | null = null;
  for (const sp of spans) {
    if (cur && sp[0] <= cur[1]) cur[1] = Math.max(cur[1], sp[1]);
    else {
      if (cur) months += cur[1] - cur[0];
      cur = [sp[0], sp[1]];
    }
  }
  if (cur) months += cur[1] - cur[0];
  return Math.round((months / 12) * 10) / 10;
}

function adHaystack(job: CanonicalJob, criteria: MatchCriterion[]): string {
  const parts = [
    job.title, job.descriptionText ?? '', job.seniority ?? '', job.workType ?? '',
    ...job.skills.flatMap((s) => [s.name, s.level ?? '']),
    ...Object.entries(job.requirements).flatMap(([k, v]) => [k, ...v]),
    ...job.categories, ...job.benefits,
    ...criteria.flatMap((c) => [c.name, ...c.expected]),
  ];
  if (job.minExperienceYears != null) parts.push(`${job.minExperienceYears} سال`);
  return normKey(parts.join(' '));
}

interface Lookup {
  skills: Map<string, string>;
  experiences: Map<string, AccountProfile['experiences'][number]>;
  educations: Map<string, AccountProfile['educations'][number]>;
  languages: Map<string, string>;
  allExperiences: AccountProfile['experiences'];
}

function buildLookup(profiles: AccountProfile[], local: Profile | null): Lookup {
  const l: Lookup = { skills: new Map(), experiences: new Map(), educations: new Map(), languages: new Map(), allExperiences: [] };
  for (const p of profiles) {
    for (const s of p.skills) l.skills.set(skillKey(s.name), s.name);
    for (const e of p.experiences) {
      l.experiences.set(e.ref, e);
      l.allExperiences.push(e);
    }
    for (const e of p.educations) l.educations.set(e.ref, e);
    for (const g of p.languages) {
      const text = `${g.name}${g.level ? ` (${g.level})` : ''}`;
      l.languages.set(normKey(g.name), text);
      if (g.en?.name) l.languages.set(normKey(g.en.name), text);
    }
  }
  for (const s of local?.skills ?? []) l.skills.set(skillKey(s.name), s.name);
  return l;
}

function resolveEvidence(ev: FitEvidence, l: Lookup): string | null {
  switch (ev.type) {
    case 'skill':
      return l.skills.get(skillKey(ev.ref)) ?? null;
    case 'experience': {
      const e = l.experiences.get(ev.ref);
      return e ? `${e.role}، ${e.company} (${e.start ?? '?'} تا ${e.current || !e.end ? 'اکنون' : e.end})` : null;
    }
    case 'education': {
      const e = l.educations.get(ev.ref);
      return e ? [e.level, e.field, e.institute].filter(Boolean).join('، ') : null;
    }
    case 'language':
      return l.languages.get(normKey(ev.ref)) ?? null;
  }
}

/** A resume missing must-haves cannot score high however much else it covers: the cap falls with the share missing. */
function capFor(missingMust: number, scoredMust: number): number | null {
  if (!missingMust || !scoredMust) return null;
  return Math.round(85 - 55 * (missingMust / scoredMust));
}

/**
 * Checks and scores a fit assessment the model wrote. The model reads the ad and the resume; the server keeps it honest:
 * every requirement must quote the ad, every "met" must point to something in the resume, years are counted from dates,
 * and personal conditions are never judged.
 */
export function assessFit(
  job: CanonicalJob,
  criteria: MatchCriterion[],
  profiles: AccountProfile[],
  local: Profile | null,
  input: FitRequirementInput[],
  now = new Date(),
): FitResult {
  const hay = adHaystack(job, criteria);
  const lookup = buildLookup(profiles, local);
  const flags: FitFlag[] = [];
  const questions: FitQuestion[] = [];
  const requirements: AssessedRequirement[] = [];

  for (const r of input) {
    const out: AssessedRequirement = {
      quote: r.quote, label: r.label, category: r.category, importance: r.importance, status: r.status, scored: false, evidence: [],
      ...(r.minYears != null ? { minYears: r.minYears } : {}), ...(r.note ? { note: r.note } : {}),
    };
    const setStatus = (s: FitStatus) => {
      if (s !== out.status && out.statusGiven == null) out.statusGiven = r.status;
      out.status = s;
    };
    requirements.push(out);

    const q = normKey(r.quote);
    if (q.length < 2 || !hay.includes(q)) {
      setStatus('unknown');
      flags.push({ kind: 'quote_not_found', label: r.label, message: `«${r.quote}» در متن آگهی پیدا نشد؛ این نیازمندی حساب نشد.` });
      continue;
    }

    if (r.category === 'condition' || r.category === 'soft') {
      setStatus('unknown');
      questions.push({
        label: r.label, quote: r.quote, kind: r.category,
        ask: r.category === 'condition' ? 'این شرط شخصی است و از رزومه داوری نمی‌شود؛ خودتان بررسی کنید.' : 'این ویژگی از رزومه سنجیده نمی‌شود؛ اگر نمونه‌ای دارید در رزومه یا نامه بیاورید.',
      });
      continue;
    }

    for (const ev of r.evidence ?? []) {
      const text = resolveEvidence(ev, lookup);
      if (text) out.evidence.push({ ...ev, text });
      else flags.push({ kind: 'bad_evidence', label: r.label, message: `شاهد «${ev.ref}» (${ev.type}) در رزومه نیست.` });
    }

    if (r.minYears != null && (r.category === 'experience' || r.category === 'leadership')) {
      const refs = out.evidence.filter((e) => e.type === 'experience').map((e) => e.ref);
      if (refs.length) {
        const undated = refs.filter((ref) => monthIndex(lookup.experiences.get(ref)!.start, false) == null);
        if (undated.length) flags.push({ kind: 'undated_entry', label: r.label, message: `این سوابق تاریخ شروع ندارند و در شمارش سال نیامدند: ${undated.join('، ')}` });
        const years = experienceYears(lookup.allExperiences, refs, now);
        out.years = years;
        const fromDates: FitStatus = years >= r.minYears ? 'met' : years >= r.minYears * 0.75 ? 'partial' : 'missing';
        // Dates can only lower what the model said: it may know the roles do not really count.
        const s = r.status === 'unknown' || RANK[fromDates] < RANK[r.status] ? fromDates : r.status;
        if (s !== r.status) flags.push({ kind: 'years_from_dates', label: r.label, message: `از روی تاریخ‌ها ${faNum(years)} سال حساب شد (لازم: ${faNum(r.minYears)}).` });
        setStatus(s);
        out.scored = true;
        continue;
      }
      if (r.status === 'met' || r.status === 'partial') {
        setStatus('unknown');
        flags.push({ kind: 'unsupported_claim', label: r.label, message: 'برای شرط سال‌ها هیچ سابقه‌ی تاریخ‌داری به‌عنوان شاهد نیامد.' });
        questions.push({ label: r.label, quote: r.quote, kind: 'unknown', ask: 'کدام سوابق شما به این نیازمندی مربوط است؟' });
        out.scored = true; // counts as zero: a resume that does not show it does not get credit for it
        continue;
      }
    }

    if ((r.status === 'met' || r.status === 'partial') && !out.evidence.length) {
      setStatus('unknown');
      flags.push({ kind: 'unsupported_claim', label: r.label, message: 'ادعای «دارد» بدون شاهدی از رزومه؛ نامعلوم حساب شد.' });
    }
    if (out.status === 'unknown') {
      questions.push({ label: r.label, quote: r.quote, kind: 'unknown', ask: 'رزومه درباره‌ی این چیزی نمی‌گوید؛ اگر دارید، به رزومه اضافه کنید.' });
      out.scored = true; // counts as zero, but stays out of the gaps and the cap
      continue;
    }
    out.scored = true;
  }

  // Weights: the employer's own criteria where the site gives them, defaults elsewhere, normalised over the dimensions in use.
  const employer = new Map<FitDimensionKey, number>();
  const unscoredCriteria: string[] = [];
  for (const c of criteria) {
    const d = criterionDimension(c.name);
    if (d) employer.set(d, (employer.get(d) ?? 0) + c.weight);
  }
  const dims: FitDimension[] = [];
  for (const key of Object.keys(DIMENSIONS) as FitDimensionKey[]) {
    const reqs = requirements.filter((x) => dimensionOf(x.category) === key);
    if (!reqs.length) continue;
    const counts: Record<FitStatus, number> = { met: 0, partial: 0, missing: 0, unknown: 0 };
    for (const x of reqs) counts[x.status]++;
    const scored = reqs.filter((x) => x.scored);
    const w = scored.reduce((s, x) => s + IMPORTANCE[x.importance], 0);
    const score = w ? Math.round((scored.reduce((s, x) => s + IMPORTANCE[x.importance] * VALUE[x.status], 0) / w) * 1000) / 10 : null;
    dims.push({
      key, label: DIMENSIONS[key].label, weight: employer.get(key) ?? DIMENSIONS[key].defaultWeight,
      weightSource: employer.has(key) ? 'employer' : 'default', score, counts,
    });
  }
  const used = dims.filter((d) => d.score != null);
  const totalW = used.reduce((s, d) => s + d.weight, 0);
  for (const d of dims) d.weight = d.score != null && totalW ? Math.round((d.weight / totalW) * 1000) / 10 : 0;
  const raw = totalW ? used.reduce((s, d) => s + d.weight * d.score!, 0) / 100 : 0;
  const rawScore = Math.round(raw);

  const missingMust = requirements.filter((x) => x.scored && x.importance === 'must' && x.status === 'missing');
  const scoredMust = requirements.filter((x) => x.scored && x.importance === 'must' && x.status !== 'unknown').length;
  const capValue = capFor(missingMust.length, scoredMust);
  const cap = capValue != null ? { value: capValue, reason: `${faNum(missingMust.length)} از ${faNum(scoredMust)} نیازمندی ضروری در رزومه دیده نمی‌شود` } : null;
  const score = cap ? Math.min(rawScore, cap.value) : rawScore;

  let employerWeights: FitResult['employerWeights'] = null;
  if (criteria.length) {
    const usedKeys = new Set(used.map((d) => d.key));
    let usedW = 0;
    for (const c of criteria) {
      const d = criterionDimension(c.name);
      if (d && usedKeys.has(d)) usedW += c.weight;
      else unscoredCriteria.push(c.name);
    }
    employerWeights = { used: usedW, total: criteria.reduce((s, c) => s + c.weight, 0), unscoredCriteria };
  }

  return {
    job: { site: job.site, id: job.siteJobId, title: job.title, company: job.company, url: job.url },
    score, rawScore, cap, meaning: FIT_MEANING, dimensions: dims, requirements,
    gaps: missingMust.map((x) => x.label),
    strengths: requirements.filter((x) => x.scored && x.status === 'met').map((x) => x.label),
    questions, flags, employerWeights,
  };
}
