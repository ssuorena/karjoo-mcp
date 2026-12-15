/**
 * Makes the pictures in README.md: node --experimental-strip-types scripts/readme-images.ts
 * The fit report and the resumes come from the real renderers. The person, the company and the ad are invented.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { assessFit } from '../src/fit/assess.ts';
import { renderFitReport } from '../src/fit/report.ts';
import { renderResumeHtml, type RenderInput } from '../src/resume/render.ts';
import type { AccountProfile } from '../src/account/types.ts';
import type { FitRequirementInput } from '../src/fit/types.ts';
import type { CanonicalJob, MatchCriterion } from '../src/types.ts';

const out = (f: string) => fileURLToPath(new URL(`../docs/images/${f}`, import.meta.url));
const font = (w: string) => readFileSync(new URL(`../assets/fonts/Vazirmatn-${w}.ttf`, import.meta.url)).toString('base64');
const NOW = new Date('2026-12-14T00:00:00Z');

const JOB: CanonicalJob = {
  site: 'jobvision', siteJobId: '0', url: 'https://example.com/sample-ad', title: 'توسعه‌دهنده‌ی ارشد فرانت‌اند', company: 'شرکت نمونه (ساختگی)', companyEn: null,
  city: 'تهران', province: 'تهران', isRemote: true, isInternship: false, workType: 'تمام وقت', seniority: null, minExperienceYears: 4, salary: null,
  skills: ['React', 'TypeScript', 'Next.js', 'GraphQL', 'Docker'].map((name) => ({ name, level: null })), categories: [], benefits: [],
  descriptionText: 'حداقل 4 سال سابقه‌ی توسعه‌ی فرانت‌اند. تجربه‌ی نوشتن تست خودکار. آشنایی با طراحی سیستم طراحی (Design System). تجربه در فروشگاه آنلاین مزیت است. روحیه‌ی کار تیمی.',
  postedAt: null, expiresAt: null, requirements: { 'تحصیلات': ['کارشناسی کامپیوتر'], 'زبان': ['انگلیسی متوسط'] }, dedupeKey: 'sample',
};
const CRITERIA: MatchCriterion[] = [
  { name: 'نرم‌افزار و مهارت', weight: 50, expected: JOB.skills.map((s) => s.name) },
  { name: 'سابقه در گروه شغلی', weight: 30, expected: ['4 سال'] },
];
const PROFILE: AccountProfile = {
  site: 'jobvision', fullName: 'سارا نمونه', headline: null, about: null, city: 'تهران', totalExperienceYears: 5,
  skills: ['React', 'TypeScript', 'Next.js', 'Jest', 'Figma', 'CSS'].map((name) => ({ name, level: null })),
  experiences: [
    { ref: 'jobvision:exp:0', company: 'فروشگاه آنلاین الف', role: 'توسعه‌دهنده‌ی فرانت‌اند', start: '1402/04', end: null, current: true, description: null },
    { ref: 'jobvision:exp:1', company: 'استودیوی ب', role: 'توسعه‌دهنده‌ی وب', start: '1400/07', end: '1402/03', current: false, description: null },
  ],
  educations: [{ ref: 'jobvision:edu:0', field: 'مهندسی کامپیوتر', institute: 'دانشگاه نمونه', level: 'کارشناسی', start: 1396, end: 1400, ongoing: false }],
  languages: [{ name: 'انگلیسی', level: 'خوب' }], completion: { percent: 100, gaps: [] },
};
const skill = (ref: string) => [{ type: 'skill' as const, ref }];
const exp = (...i: number[]) => i.map((n) => ({ type: 'experience' as const, ref: `jobvision:exp:${n}` }));
const REQS: FitRequirementInput[] = [
  { quote: 'React', label: 'React', category: 'skill', importance: 'must', status: 'met', evidence: skill('React') },
  { quote: 'TypeScript', label: 'TypeScript', category: 'skill', importance: 'must', status: 'met', evidence: skill('TypeScript') },
  { quote: 'Next.js', label: 'Next.js', category: 'skill', importance: 'must', status: 'met', evidence: skill('Next.js') },
  { quote: 'تجربه‌ی نوشتن تست خودکار', label: 'تست خودکار', category: 'skill', importance: 'must', status: 'partial', evidence: skill('Jest') },
  { quote: 'GraphQL', label: 'GraphQL', category: 'skill', importance: 'must', status: 'missing' },
  { quote: 'Docker', label: 'Docker', category: 'skill', importance: 'nice', status: 'missing' },
  { quote: 'حداقل 4 سال سابقه‌ی توسعه‌ی فرانت‌اند', label: '۴ سال سابقه', category: 'experience', importance: 'must', status: 'met', minYears: 4, evidence: exp(0, 1) },
  { quote: 'کارشناسی کامپیوتر', label: 'کارشناسی کامپیوتر', category: 'education', importance: 'must', status: 'met', evidence: [{ type: 'education', ref: 'jobvision:edu:0' }] },
  { quote: 'انگلیسی متوسط', label: 'انگلیسی', category: 'language', importance: 'must', status: 'met', evidence: [{ type: 'language', ref: 'انگلیسی' }] },
  { quote: 'تجربه در فروشگاه آنلاین مزیت است', label: 'فروشگاه آنلاین', category: 'domain', importance: 'nice', status: 'met', evidence: exp(0) },
  { quote: 'روحیه‌ی کار تیمی', label: 'کار تیمی', category: 'soft', importance: 'nice', status: 'unknown' },
];

const RESUME_FA: RenderInput = {
  language: 'fa', contact: { name: 'سارا نمونه', email: 'sara@example.com', phone: '0912 000 0000', linkedin: null, city: 'تهران' },
  headline: 'توسعه‌دهنده‌ی فرانت‌اند، React و TypeScript',
  summary: 'پنج سال تجربه در ساخت رابط کاربری فروشگاه آنلاین و سایت‌های سازمانی، با تمرکز بر سرعت صفحه و دسترس‌پذیری.',
  skills: ['React', 'TypeScript', 'Next.js', 'Jest', 'CSS', 'Figma'],
  experiences: [
    { ref: 'a', company: 'فروشگاه آنلاین الف', role: 'توسعه‌دهنده‌ی فرانت‌اند', start: '1402/04', end: null, current: true, bullets: ['بازنویسی صفحه‌ی محصول با Next.js', 'ساخت کتابخانه‌ی اجزای مشترک برای سه تیم', 'نوشتن تست خودکار برای مسیر خرید'], source: { company: '', role: '' } },
    { ref: 'b', company: 'استودیوی ب', role: 'توسعه‌دهنده‌ی وب', start: '1400/07', end: '1402/03', current: false, bullets: ['پیاده‌سازی سایت شرکتی برای مشتریان', 'تبدیل طرح‌های Figma به صفحه‌های واکنش‌گرا'], source: { company: '', role: '' } },
  ],
  educations: [{ ref: 'c', field: 'مهندسی کامپیوتر', institute: 'دانشگاه نمونه', level: 'کارشناسی', start: 1396, end: 1400, ongoing: false }],
  languages: [{ name: 'انگلیسی', level: 'خوب' }],
};
const RESUME_EN: RenderInput = {
  language: 'en', contact: { ...RESUME_FA.contact, name: 'Sara Sample', city: 'Tehran' }, headline: 'Front-end developer, React and TypeScript',
  summary: 'Five years building interfaces for online shops and company sites, with a focus on page speed and accessibility.', skills: RESUME_FA.skills,
  experiences: [
    { ...RESUME_FA.experiences[0]!, company: 'Online Shop A', role: 'Front-end developer', bullets: ['Rebuilt the product page with Next.js', 'Built a shared component library for three teams', 'Wrote automated tests for the checkout flow'] },
    { ...RESUME_FA.experiences[1]!, company: 'Studio B', role: 'Web developer', bullets: ['Built company sites for clients', 'Turned Figma designs into responsive pages'] },
  ],
  educations: [{ ...RESUME_FA.educations[0]!, field: 'Computer Engineering', institute: 'Sample University', level: 'BSc' }],
  languages: [{ name: 'English', level: 'Good' }],
};

/** The banner: a page of newspaper job classifieds, with one ad circled in blue ballpoint. */
const ADS: Array<[string, string]> = [
  ['حسابدار', 'آشنا با نرم‌افزار مالی، تمام‌وقت، ونک'], ['برنامه‌نویس پایتون', 'دورکاری، دو سال سابقه، بیمه از روز اول'], ['طراح رابط کاربری', 'مسلط به Figma، همراه نمونه‌کار'],
  ['کارشناس فروش', 'پورسانت و حقوق ثابت، اصفهان'], ['مترجم انگلیسی', 'متون فنی، پروژه‌ای'], ['تحلیلگر داده', 'SQL و اکسل پیشرفته، ساعت کار شناور'],
  ['پشتیبان مشتری', 'شیفت عصر، آموزش حین کار'], ['مهندس عمران', 'کارگاه شیراز، همراه اسکان'], ['کارآموز بازاریابی', 'سه ماه، امکان استخدام'],
  ['مدیر محصول', 'چهار سال سابقه، نرم‌افزار'], ['تولید محتوا', 'نگارش روان، نیمه‌وقت'], ['انباردار', 'شهرک صنعتی، سرویس رفت و برگشت'],
  ['مدرس زبان', 'عصرها، آموزشگاه، مشهد'], ['کارشناس شبکه', 'مدرک معتبر، تبریز'], ['گرافیست', 'بسته‌بندی و چاپ، تمام‌وقت'], ['منشی دفتر', 'آشنا با امور اداری، کرج'],
];
const cells = Array.from({ length: 48 }, (_, i) => {
  const [t, d] = ADS[(i * 5 + Math.floor(i / 8) * 15) % ADS.length]!;
  return `<div class="ad${[6, 17, 32, 47].includes(i) ? ' rev' : ''}"><b>${t}</b><span>${d}</span></div>`;
}).join('');
const BANNER = `<!doctype html><meta charset="utf-8"><style>
@font-face{font-family:V;src:url(data:font/ttf;base64,${font('Regular')});font-weight:400}
@font-face{font-family:V;src:url(data:font/ttf;base64,${font('Bold')});font-weight:700}
*{box-sizing:border-box;margin:0}body{width:1280px;height:440px;overflow:hidden;background:#e4e8e6;color:#1c2624;font-family:V;position:relative}
/* 8 columns of 160, rows of 80 starting 20 above the edge: the picked ad covers exactly 4 columns and 4 rows. */
.sheet{position:absolute;left:0;top:-20px;width:1280px;display:grid;grid-template-columns:repeat(8,160px);grid-auto-rows:80px;direction:rtl}
.ad{border:solid #9aa5a1;border-width:0 0 1px 1px;padding:7px 11px 0;font-size:12.5px;line-height:1.5;color:#5d6966;overflow:hidden}
.ad b{display:block;font-size:15px;color:#3d4845}.ad.rev{background:#3d4845;color:#d5dbd8}.ad.rev b{color:#fff}
.pick{position:absolute;left:320px;top:60px;width:640px;height:320px;background:#fbfcfb;border:2px solid #1c2624;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
.fa{font-size:124px;font-weight:700;line-height:1.12;direction:rtl}.en{font-size:34px;font-weight:700;margin-top:2px}
.tag{font-size:23px;margin-top:12px;color:#3d4845}
svg{position:absolute;inset:0}
</style><div class="sheet">${cells}</div>
<div class="pick"><div class="fa">کارجو</div><div class="en">karjoo-mcp</div><div class="tag">Job hunting in Iran, from your AI assistant</div></div>
<svg viewBox="0 0 1280 440" fill="none" stroke="#1f45b8" stroke-linecap="round" stroke-linejoin="round">
<path stroke-width="5.5" d="M842 33 C 640 16, 420 22, 334 48 C 262 72, 270 160, 274 232 C 278 330, 286 388, 380 402 C 560 424, 800 418, 914 400 C 1012 384, 1004 290, 1004 212 C 1004 110, 1006 56, 900 40 C 800 24, 660 22, 560 34"/></svg>`;

const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const shot = async (html: string, file: string, width: number, height: number, clip?: { x: number; y: number; width: number; height: number }) => {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2, colorScheme: 'light' });
    await page.setContent(html, { waitUntil: 'load' });
    await page.evaluate(() => (globalThis as unknown as { document: { fonts: { ready: Promise<unknown> } } }).document.fonts.ready);
    await page.screenshot({ path: out(file), ...(clip ? { clip } : {}) });
    await page.close();
  };
  const fit = assessFit(JOB, CRITERIA, [PROFILE], null, REQS, NOW);
  fit.summary = 'مهارت‌های اصلی و سابقه‌ی لازم را دارید. GraphQL تنها نیازمندی ضروری است که در رزومه دیده نمی‌شود.';
  console.log('fit', fit.score, fit.flags);
  await shot(BANNER, 'banner.png', 1280, 440);
  await shot(renderFitReport(fit), 'fit-report.png', 900, 905);
  const sheet = (h: string) => h.replace('</head>', '<style>html{background:#fff}body{padding:44px 48px!important}</style></head>');
  await shot(sheet(renderResumeHtml(RESUME_FA)), 'resume-fa.png', 794, 720);
  await shot(sheet(renderResumeHtml(RESUME_EN)), 'resume-en.png', 794, 720);
} finally {
  await browser.close();
}
