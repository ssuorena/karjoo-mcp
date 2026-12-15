import { SITE_FA as NAMES, type JobsService } from './service.ts';
import type { SiteDigest } from './account/service.ts';

const SITE_FA: Record<string, string> = NAMES;

type DailyResult = Awaited<ReturnType<JobsService['daily']>>;

/** The daily result as short Markdown, for a terminal, a file or a chat message. */
export function formatDigest(res: DailyResult): string {
  const lines: string[] = [`# آگهی‌های تازه (${res.at.slice(0, 10)})`, ''];
  const kept = res.newJobs.filter((j) => !j.rejectedBecause);
  const rejected = res.newJobs.length - kept.length;
  if (res.errors.length) {
    lines.push('**خطا در بعضی جست‌وجوها (نتیجه ناقص است):**');
    for (const e of res.errors) lines.push(`- ${SITE_FA[e.site] ?? e.site}: ${e.message}`);
    lines.push('');
  }
  if (!kept.length) lines.push(`در ${res.searches} جست‌وجوی ذخیره‌شده آگهی تازه‌ای پیدا نشد.`);
  for (const r of kept) {
    const j = r.job;
    const place = [j.city, j.isRemote ? 'دورکاری' : null].filter(Boolean).join('، ');
    lines.push(`## ${j.title} (${r.score}/100)`);
    lines.push(`${j.company}${place ? ` · ${place}` : ''}${j.salary ? ` · ${j.salary.text}` : ''}`);
    if (r.reasons.length) lines.push(r.reasons.map((x) => `- ${x}`).join('\n'));
    lines.push(j.url, ...r.alsoOn.map((a) => `همچنین در ${SITE_FA[a.site] ?? a.site}: ${a.url}`), '');
  }
  if (rejected) lines.push(`${rejected} آگهی تازه‌ی دیگر با شرط‌های شما (شهر، حقوق یا سابقه) نمی‌خواند و فهرست نشد.`);
  if (res.warnings.length) lines.push('', '**هشدارها:**', ...[...new Set(res.warnings)].map((w) => `- ${w}`));
  return lines.join('\n').trimEnd() + '\n';
}

const STATUS_FA: Record<string, string> = {
  sent: 'ارسال‌شده', reviewed: 'بررسی‌شده', interview: 'دعوت به مصاحبه', rejected: 'ردشده', hired: 'استخدام', canceled: 'لغوشده', closed: 'بسته‌شده', other: 'نامشخص',
};

/** What changed on the connected accounts since the previous run, as Markdown. Empty when no account is connected. */
export function formatAccountDigest(sites: SiteDigest[]): string {
  if (!sites.length) return '';
  const lines: string[] = ['# حساب‌های شما', ''];
  for (const s of sites) {
    const name = SITE_FA[s.site] ?? s.site;
    if (s.error) {
      lines.push(`**${name}:** ${s.error}`, '');
      continue;
    }
    const { newNotifications: n, applicationChanges: a } = s;
    if (!n.length && !a.statusChanged.length && !a.newIds.length) {
      lines.push(`**${name}:** تغییری نبود.`, '');
      continue;
    }
    lines.push(`## ${name}`);
    for (const c of a.statusChanged) lines.push(`- درخواست «${c.jobTitle}»: ${STATUS_FA[c.from] ?? c.from} ← ${STATUS_FA[c.to] ?? c.to}`);
    if (a.newIds.length) lines.push(`- ${a.newIds.length} درخواست برای اولین بار دیده شد.`);
    for (const x of n) lines.push(`- اعلان${x.when ? ` (${x.when})` : ''}: ${x.title ? `${x.title}: ` : ''}${x.text}${x.link ? ` ${x.link}` : ''}`);
    lines.push('');
  }
  return lines.join('\n').trimEnd() + '\n';
}
