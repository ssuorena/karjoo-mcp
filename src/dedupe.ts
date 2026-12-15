import { normKey } from './text.ts';
import type { CanonicalJob, Site } from './types.ts';

/** Same ad on two sites should give the same key: company (Persian part) + title without brackets and "استخدام". */
export function dedupeKey(company: string, title: string): string {
  const companyPart = company.split('|')[0] ?? company;
  const titlePart = title.replace(/[(（][^)）]*[)）]/g, ' ').replace(/^\s*استخدام\s+/, '');
  return `${normKey(companyPart)}|${normKey(titlePart)}`;
}

export interface JobGroup {
  job: CanonicalJob;
  alsoOn: Array<{ site: Site; url: string; siteJobId: string }>;
}

export function groupDuplicates(jobs: CanonicalJob[]): JobGroup[] {
  const byKey = new Map<string, JobGroup>();
  const out: JobGroup[] = [];
  for (const job of jobs) {
    const existing = byKey.get(job.dedupeKey);
    // Only a copy on the other site is a duplicate; one company can have two openings with one title.
    if (existing && existing.job.site !== job.site && !existing.alsoOn.some((a) => a.site === job.site)) {
      existing.alsoOn.push({ site: job.site, url: job.url, siteJobId: job.siteJobId });
      continue;
    }
    const group: JobGroup = { job, alsoOn: [] };
    if (!existing) byKey.set(job.dedupeKey, group);
    out.push(group);
  }
  return out;
}
