import { normKey, tokens } from './text.ts';
import type { CanonicalJob, MatchCriterion, Profile, ScoredJob } from './types.ts';

export interface RankOptions {
  now?: Date;
  /** Employer criteria for this job (Jobvision), when already fetched. */
  criteria?: MatchCriterion[];
}

/** Canonical skill -> other spellings, including the Persian ones people write in resumes. */
const SKILL_SPELLINGS: Record<string, string[]> = {
  python: ['پایتون', 'پيتون'], django: ['جنگو'], flask: ['فلسک'], fastapi: ['فست ای پی ای'],
  javascript: ['js', 'java script', 'جاوا اسکریپت', 'جاوااسکریپت'], typescript: ['ts', 'تایپ اسکریپت', 'تایپ‌اسکریپت'],
  java: ['جاوا'], csharp: ['c#', 'سی شارپ'], cpp: ['c++', 'سی پلاس پلاس'], go: ['golang', 'گولنگ'], php: ['پی اچ پی'],
  laravel: ['لاراول'], react: ['react.js', 'reactjs', 'ری اکت', 'ری‌اکت'], vue: ['vue.js', 'vuejs'], angular: ['انگولار'],
  nodejs: ['node.js', 'node', 'نود جی اس', 'نودجی اس'], nextjs: ['next.js', 'نکست'], html: ['اچ تی ام ال'], css: ['سی اس اس'],
  postgresql: ['postgres', 'پستگرس'], mysql: ['مای اس کیو ال'], sqlserver: ['sql server', 'mssql', 'اس کیو ال سرور'], sql: ['اس کیو ال'],
  mongodb: ['mongo', 'مونگو'], redis: ['ردیس'], docker: ['داکر'], kubernetes: ['k8s', 'کوبرنتیز'], git: ['گیت'], linux: ['لینوکس'],
  rest: ['rest api', 'restful api', 'restapi', 'رست ای پی ای'], graphql: ['گراف کیو ال'], kafka: ['کافکا'], rabbitmq: ['ربیت ام کیو'],
  machinelearning: ['ml', 'machine learning', 'یادگیری ماشین'], deeplearning: ['deep learning', 'یادگیری عمیق'], ai: ['artificial intelligence', 'هوش مصنوعی'],
  pytorch: ['پایتورچ'], tensorflow: ['تنسورفلو'], pandas: ['پانداس'], numpy: ['نامپای'], nlp: ['پردازش زبان طبیعی'],
  powerbi: ['power bi', 'پاور بی آی'], tableau: ['تبلو'], excel: ['اکسل'], word: ['ms word', 'مایکروسافت ورد'], photoshop: ['فتوشاپ'], illustrator: ['ایلاستریتور'],
  figma: ['فیگما'], seo: ['سئو'], wordpress: ['وردپرس'], android: ['اندروید'], kotlin: ['کاتلین'], swift: ['سوئیفت'], flutter: ['فلاتر'],
};

const CANON = new Map<string, string>();
const SPELLINGS = new Map<string, string[]>();
for (const [canon, others] of Object.entries(SKILL_SPELLINGS)) {
  const key = normKey(canon);
  CANON.set(key, key);
  for (const o of others) CANON.set(normKey(o), key);
  SPELLINGS.set(key, [canon, ...others]);
}

/** Multi-word spellings, longest first, so "جاوا اسکریپت" is read as one skill before "جاوا" can match. */
const MULTI: Array<[string[], string]> = [];
for (const [canon, others] of Object.entries(SKILL_SPELLINGS)) {
  for (const o of [canon, ...others]) {
    const t = tokens(o);
    if (t.length > 1) MULTI.push([t, normKey(canon)]);
  }
}
MULTI.sort((a, b) => b[0].length - a[0].length);

/** Text tokens with every known skill spelling replaced by its canonical key. */
function canonTokens(words: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < words.length; ) {
    const hit = MULTI.find(([t]) => t.every((w, k) => words[i + k] === w));
    if (hit) {
      out.push(hit[1]);
      i += hit[0].length;
      continue;
    }
    const k = CANON.get(normKey(words[i]!));
    out.push(k ?? words[i]!);
    i++;
  }
  return out;
}

/** The words of a text, with known skill spellings (پایتون, Python) brought to one form. */
export const canonicalWords = (s: string): string[] => canonTokens(tokens(s));

export function skillKey(name: string): string {
  const k = normKey(name);
  return CANON.get(k) ?? k;
}

/** Every spelling worth looking for in free text for this skill. */
function spellingsOf(name: string): string[] {
  return [name, ...(SPELLINGS.get(skillKey(name)) ?? [])];
}

/** Persian role words mapped to the English words job titles use, so roles match across languages. */
const ROLE_WORDS: Array<[string, string]> = [
  ['برنامه نویس', 'developer'], ['توسعه دهنده', 'developer'], ['مهندس نرم افزار', 'software engineer'], ['دانشمند داده', 'data scientist'],
  ['تحلیلگر داده', 'data analyst'], ['کارشناس داده', 'data analyst'], ['مهندس داده', 'data engineer'], ['طراح رابط کاربری', 'ui designer'],
  ['طراح تجربه کاربری', 'ux designer'], ['مدیر محصول', 'product manager'], ['بک اند', 'backend'], ['بک‌اند', 'backend'], ['فرانت اند', 'frontend'],
  ['فول استک', 'fullstack'], ['ارشد', 'senior'], ['جونیور', 'junior'], ['تست نرم افزار', 'qa'], ['دواپس', 'devops'],
];

function roleWords(s: string): string[] {
  let text = ` ${tokens(s).join(' ')} `;
  for (const [fa, en] of ROLE_WORDS) text = text.split(` ${tokens(fa).join(' ')} `).join(` ${en} `);
  return tokens(text)
    .map((w) => {
      const key = skillKey(w);
      return SPELLINGS.has(key) ? key : w;
    })
    .flatMap((w) => (w === 'fullstack' ? ['full', 'stack', 'fullstack'] : w === 'backend' ? ['backend', 'back', 'end'] : [w]));
}

const STOP = new Set(['و', 'در', 'با', 'به', 'از', 'برای', 'the', 'and', 'of', 'for', 'a', 'an', 'in', 'استخدام', 'کارشناس', 'متخصص']);

/** True when every word of `phrase` appears, in order and adjacent, in `hay`. */
function containsPhrase(hay: string[], phrase: string): boolean {
  const words = tokens(phrase);
  if (!words.length) return false;
  for (let i = 0; i + words.length <= hay.length; i++) {
    if (words.every((w, k) => hay[i + k] === w)) return true;
  }
  return false;
}

function recencyScore(postedAt: string | null, now: Date): { score: number; days: number | null } {
  if (!postedAt) return { score: 0.5, days: null };
  const t = Date.parse(postedAt);
  if (Number.isNaN(t)) return { score: 0.5, days: null };
  const days = Math.max(0, Math.floor((now.getTime() - t) / 86_400_000));
  const score = days <= 3 ? 1 : days <= 7 ? 0.8 : days <= 14 ? 0.6 : days <= 30 ? 0.3 : 0.1;
  return { score, days };
}

function hardFilter(job: CanonicalJob, profile: Profile): string | null {
  const prefs = profile.preferences;
  if (prefs.remoteOnly && job.isRemote === false) return 'فقط دورکاری می‌خواهید و این آگهی حضوری است';
  if (prefs.cities.length && job.city && !(job.isRemote === true && prefs.remoteOk !== false)) {
    const wanted = new Set(prefs.cities.map(normKey));
    if (!wanted.has(normKey(job.city)) && !(job.province && wanted.has(normKey(job.province)))) {
      return `محل کار ${job.city} است و در شهرهای مورد نظر شما نیست`;
    }
  }
  const minSalary = prefs.minSalaryMillionToman;
  if (minSalary && job.salary?.maxToman != null && job.salary.maxToman < minSalary * 1_000_000) {
    return `سقف حقوق آگهی (${job.salary.text}) کمتر از حداقل شماست`;
  }
  if (job.minExperienceYears != null && profile.totalExperienceYears != null && job.minExperienceYears > profile.totalExperienceYears + 2) {
    return `سابقه‌ی لازم ${job.minExperienceYears} سال است و سابقه‌ی شما ${profile.totalExperienceYears} سال`;
  }
  return null;
}

/** Weights of the four parts of the score; they add up to 100. */
const W = { skills: 55, role: 25, recency: 10, fit: 10 };

export function scoreJob(job: CanonicalJob, profile: Profile, opts: RankOptions = {}): ScoredJob {
  const now = opts.now ?? new Date();
  const rejectedBecause = hardFilter(job, profile);
  const mine = new Map(profile.skills.map((s) => [skillKey(s.name), s.name]));
  const reasons: string[] = [];

  let asked = job.skills.map((s) => s.name);
  if (!asked.length && opts.criteria) {
    asked = opts.criteria.filter((c) => c.name.includes('نرم‌افزار') || c.name.includes('مهارت')).flatMap((c) => c.expected.map((e) => e.replace(/\s*\([^)]*\)\s*$/, '')));
  }
  let matchedSkills: string[];
  let missingSkills: string[];
  let skillPart: number;
  if (asked.length) {
    matchedSkills = asked.filter((a) => mine.has(skillKey(a)));
    missingSkills = asked.filter((a) => !mine.has(skillKey(a)));
    skillPart = matchedSkills.length / asked.length;
    reasons.push(`${matchedSkills.length} از ${asked.length} مهارت خواسته‌شده را دارید${matchedSkills.length ? `: ${matchedSkills.join('، ')}` : ''}`);
    if (missingSkills.length) reasons.push(`ندارید: ${missingSkills.join('، ')}`);
  } else {
    const raw = tokens(`${job.title} ${job.descriptionText ?? ''}`);
    const canon = canonTokens(raw);
    matchedSkills = profile.skills
      .map((s) => s.name)
      .filter((name) => (SPELLINGS.has(skillKey(name)) ? canon.includes(skillKey(name)) : containsPhrase(raw, name)));
    missingSkills = [];
    // A guess from text is worth less than a checked list: title-only is capped at 0.4, description text at 0.7,
    // so opening an ad the candidate half-covers never lowers its score below the guess.
    skillPart = job.descriptionText ? Math.min(1, matchedSkills.length / 3) * 0.7 : Math.min(1, matchedSkills.length / 2) * 0.4;
    reasons.push(
      job.descriptionText
        ? `آگهی فهرست مهارت ندارد؛ در متن آگهی ${matchedSkills.length} مهارت شما پیدا شد${matchedSkills.length ? `: ${matchedSkills.join('، ')}` : ''}`
        : `فقط عنوان آگهی در دست است${matchedSkills.length ? ` و در عنوان این مهارت‌های شما آمده: ${matchedSkills.join('، ')}` : ''}؛ برای امتیاز دقیق جزئیات آگهی را بگیرید`,
    );
  }

  const titleWords = new Set(roleWords(job.title));
  let rolePart = 0;
  let bestRole: string | null = null;
  for (const role of [...profile.targetRoles, ...(profile.title ? [profile.title] : [])]) {
    const words = [...new Set(roleWords(role))].filter((w) => !STOP.has(w));
    if (!words.length) continue;
    const hit = words.filter((w) => titleWords.has(w)).length / words.length;
    if (hit > rolePart) {
      rolePart = hit;
      bestRole = role;
    }
  }
  if (bestRole && rolePart >= 0.5) reasons.push(`عنوان آگهی به نقش هدف «${bestRole}» نزدیک است`);

  const recency = recencyScore(job.postedAt, now);
  if (recency.days != null) reasons.push(recency.days === 0 ? 'امروز منتشر شده' : `${recency.days} روز پیش منتشر شده`);

  const prefs = profile.preferences;
  let fitPart = 0.5;
  if (job.isRemote === true && (prefs.remoteOk || prefs.remoteOnly)) {
    fitPart = 1;
    reasons.push('دورکاری است');
  } else if (job.city && prefs.cities.some((c) => normKey(c) === normKey(job.city!))) {
    fitPart = 1;
    reasons.push(`در ${job.city} است`);
  }
  if (job.salary) reasons.push(`حقوق: ${job.salary.text}`);

  const raw = W.skills * skillPart + W.role * rolePart + W.recency * recency.score + W.fit * fitPart;
  if (rejectedBecause) reasons.unshift(`رد شد: ${rejectedBecause}`);
  return { job, score: rejectedBecause ? 0 : Math.round(raw), reasons, matchedSkills, missingSkills, rejectedBecause };
}

export function rankJobs(jobs: CanonicalJob[], profile: Profile, opts: RankOptions = {}): ScoredJob[] {
  return jobs
    .map((job) => scoreJob(job, profile, opts))
    .sort((a, b) => Number(a.rejectedBecause != null) - Number(b.rejectedBecause != null) || b.score - a.score);
}

/** Same order by score, but equal scores take turns by site: otherwise the first site fills every slot that opens an ad in full. */
export function turnsBySite<T extends { score: number; job: CanonicalJob }>(ranked: T[]): T[] {
  const seen = new Map<string, number>();
  return ranked
    .map((item) => {
      const key = `${item.score}:${item.job.site}`;
      const turn = seen.get(key) ?? 0;
      seen.set(key, turn + 1);
      return { item, turn };
    })
    .sort((a, b) => b.item.score - a.item.score || a.turn - b.turn)
    .map((x) => x.item);
}
