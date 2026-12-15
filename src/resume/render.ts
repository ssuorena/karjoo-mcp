import { readFileSync } from 'node:fs';
import type { ResolvedEducation, ResolvedExperience } from './types.ts';

export interface Contact {
  name: string | null;
  email: string | null;
  phone: string | null;
  linkedin: string | null;
  city: string | null;
}

export interface RenderInput {
  language: 'fa' | 'en';
  contact: Contact;
  headline: string;
  summary?: string;
  skills: string[];
  experiences: ResolvedExperience[];
  educations: ResolvedEducation[];
  languages?: Array<{ name: string; level?: string | null }>;
}

/** The standard Jalali to Gregorian conversion (Borkowski's arithmetic, as in jalaali-js). */
export function jalaliToGregorian(jy: number, jm: number, jd: number): { y: number; m: number; d: number } {
  jy += 1595;
  let days = -355668 + 365 * jy + Math.floor(jy / 33) * 8 + Math.floor(((jy % 33) + 3) / 4) + jd + (jm < 7 ? (jm - 1) * 31 : (jm - 7) * 30 + 186);
  let gy = 400 * Math.floor(days / 146097);
  days %= 146097;
  if (days > 36524) {
    gy += 100 * Math.floor(--days / 36524);
    days %= 36524;
    if (days >= 365) days++;
  }
  gy += 4 * Math.floor(days / 1461);
  days %= 1461;
  if (days > 365) {
    gy += Math.floor((days - 1) / 365);
    days = (days - 1) % 365;
  }
  let gd = days + 1;
  const leap = (gy % 4 === 0 && gy % 100 !== 0) || gy % 400 === 0;
  const monthDays = [0, 31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  let gm = 0;
  for (gm = 0; gm < 13 && gd > monthDays[gm]!; gm++) gd -= monthDays[gm]!;
  return { y: gy, m: gm, d: gd };
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export const faDigits = (s: string) => s.replace(/\d/g, (d) => '۰۱۲۳۴۵۶۷۸۹'[Number(d)]!);
export const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/**
 * Text for a document in `lang`. A piece mostly in the other script (a Latin company name in a Persian resume) is
 * isolated with that script's direction so it keeps its word order; the line itself keeps the document's direction and
 * alignment. A sentence mostly in the document's language is left alone, even when it starts with a Latin word.
 */
export function isolator(lang: 'fa' | 'en'): (s: string) => string {
  return (s) => {
    const persian = (s.match(/[\u0600-\u06FF]/g) ?? []).length;
    const latin = (s.match(/[A-Za-z]/g) ?? []).length;
    if (lang === 'fa' && latin > persian) return `<bdi dir="ltr">${esc(s)}</bdi>`;
    if (lang === 'en' && persian > latin) return `<bdi dir="rtl">${esc(s)}</bdi>`;
    return esc(s);
  };
}

/** "1401/03" (Jalali year/month) as shown in the resume's language. */
function ymText(v: string | null, lang: 'fa' | 'en'): string {
  if (!v) return '';
  if (lang === 'fa') return faDigits(v);
  const [y, m] = v.split('/').map(Number);
  if (!m) return String(jalaliToGregorian(y!, 7, 1).y);
  const g = jalaliToGregorian(y!, m, 15);
  return `${MONTHS[g.m - 1]} ${g.y}`;
}

function period(start: string | null, end: string | null, current: boolean, lang: 'fa' | 'en'): string {
  const a = ymText(start, lang);
  const b = current ? (lang === 'fa' ? 'اکنون' : 'Present') : ymText(end, lang);
  if (!a && !b) return '';
  return lang === 'fa' ? `${a} تا ${b}` : `${a} – ${b}`;
}

/** Education years are Jalali years; school years start in autumn and end in summer. */
function eduYears(e: ResolvedEducation, lang: 'fa' | 'en'): string {
  const conv = (y: number | null, m: number) => (y == null ? '' : lang === 'fa' ? faDigits(String(y)) : String(jalaliToGregorian(y, m, 1).y));
  const a = conv(e.start, 7);
  const b = e.ongoing ? (lang === 'fa' ? 'اکنون' : 'Present') : conv(e.end, 4);
  if (!a && !b) return '';
  return lang === 'fa' ? `${a} تا ${b}` : `${a} – ${b}`;
}

let fontCss: string | null = null;
export function fonts(): string {
  if (fontCss) return fontCss;
  const face = (file: string, weight: number) => {
    const data = readFileSync(new URL(`../../assets/fonts/${file}`, import.meta.url)).toString('base64');
    return `@font-face{font-family:Vazirmatn;font-weight:${weight};src:url(data:font/ttf;base64,${data}) format("truetype");}`;
  };
  fontCss = face('Vazirmatn-Regular.ttf', 400) + face('Vazirmatn-Bold.ttf', 700);
  return fontCss;
}

const LABELS = {
  fa: { summary: 'درباره‌ی من', experience: 'سوابق کاری', education: 'تحصیلات', skills: 'مهارت‌ها', languages: 'زبان‌ها' },
  en: { summary: 'Summary', experience: 'Experience', education: 'Education', skills: 'Skills', languages: 'Languages' },
};

/** A plain, one-column resume that applicant-tracking systems can read. Black on white, no colours of its own. */
export function renderResumeHtml(r: RenderInput): string {
  const lang = r.language;
  const L = LABELS[lang];
  const iso = isolator(lang);
  const dir = lang === 'fa' ? 'rtl' : 'ltr';
  const contact = [r.contact.email, r.contact.phone && (lang === 'fa' ? faDigits(r.contact.phone) : r.contact.phone), r.contact.city, r.contact.linkedin]
    .filter(Boolean)
    .map((c) => iso(c!))
    .join(' · ');
  const section = (title: string, body: string) => (body ? `<section><h2>${title}</h2>${body}</section>` : '');
  const exps = r.experiences
    .map((e) => `<div class="item"><div class="row"><strong>${iso(e.role)}</strong><span class="when">${esc(period(e.start, e.end, e.current, lang))}</span></div><div class="org">${iso(e.company)}</div>${e.bullets.length ? `<ul>${e.bullets.map((b) => `<li>${iso(b)}</li>`).join('')}</ul>` : ''}</div>`)
    .join('');
  const edus = r.educations
    .map((e) => `<div class="item"><div class="row"><strong>${iso([e.level, e.field].filter(Boolean).join(lang === 'fa' ? ' ' : ', '))}</strong><span class="when">${esc(eduYears(e, lang))}</span></div>${e.institute ? `<div class="org">${iso(e.institute)}</div>` : ''}</div>`)
    .join('');
  const langs = (r.languages ?? []).map((l) => iso(l.level ? `${l.name} (${l.level})` : l.name)).join(lang === 'fa' ? '، ' : ', ');
  return `<!DOCTYPE html>
<html lang="${lang}" dir="${dir}">
<head><meta charset="utf-8"><title>${esc(r.contact.name ?? r.headline)}</title>
<style>
${fonts()}
@page{size:A4;margin:16mm 15mm}
body{font-family:Vazirmatn,Arial,sans-serif;font-size:10.5pt;line-height:1.6;color:#000;margin:0}
h1{font-size:18pt;margin:0}
.headline{font-size:11.5pt;margin:2px 0 4px}
.contact{font-size:9.5pt;margin-bottom:6px}
h2{font-size:11.5pt;margin:12px 0 4px;padding-bottom:2px;border-bottom:1px solid #000;break-after:avoid}
.item{margin-bottom:7px;break-inside:avoid}
.row{display:flex;justify-content:space-between;gap:12px}
.when{white-space:nowrap;font-size:9.5pt}
.org{font-size:10pt}
ul{margin:2px 0 0;padding-inline-start:18px}
p{margin:0}
</style></head>
<body>
<header><h1>${esc(r.contact.name ?? '')}</h1><div class="headline">${iso(r.headline)}</div><div class="contact">${contact}</div></header>
${section(L.summary, r.summary ? `<p>${iso(r.summary)}</p>` : '')}
${section(L.experience, exps)}
${section(L.education, edus)}
${section(L.skills, r.skills.length ? `<p>${r.skills.map(iso).join(lang === 'fa' ? '، ' : ', ')}</p>` : '')}
${section(L.languages, langs ? `<p>${langs}</p>` : '')}
</body></html>`;
}

/** Prints the HTML to PDF with the installed Chrome (headless). Nothing is downloaded. */
export async function htmlToPdf(html: string, outPath: string): Promise<{ path: string; pages: number }> {
  const { chromium } = await import('playwright-core');
  let browser: import('playwright-core').Browser | null = null;
  for (const channel of ['chrome', 'msedge']) {
    try {
      browser = await chromium.launch({ channel, headless: true });
      break;
    } catch {
      // try the next installed browser
    }
  }
  if (!browser) throw new Error('برای ساخت PDF، Google Chrome یا Microsoft Edge باید نصب باشد.');
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load' });
    const buf = await page.pdf({ path: outPath, format: 'A4', printBackground: true, preferCSSPageSize: true });
    const pages = (buf.toString('latin1').match(/\/Type\s*\/Page(?!s)/g) ?? []).length;
    return { path: outPath, pages };
  } finally {
    await browser.close();
  }
}
