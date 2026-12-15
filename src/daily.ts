import type { JobsService } from './service.ts';
import type { AccountService, SiteDigest } from './account/service.ts';
import { formatAccountDigest, formatDigest } from './digest.ts';

type JobsDaily = Awaited<ReturnType<JobsService['daily']>>;

export interface DailyRun {
  jobs: JobsDaily | null;
  /** Why the job part did not run (no saved search yet). */
  jobsSkipped: string | null;
  accounts: SiteDigest[];
  markdown: string;
  failed: boolean;
}

/** The scheduled run: new jobs from saved searches, then what changed on connected accounts. Either part can run alone. */
export async function runDaily(jobs: JobsService, accounts: AccountService): Promise<DailyRun> {
  let res: JobsDaily | null = null;
  let jobsSkipped: string | null = null;
  if (jobs.store.listSearches().length) res = await jobs.daily();
  else jobsSkipped = 'هیچ جست‌وجوی ذخیره‌شده‌ای نیست، پس بخش آگهی‌ها اجرا نشد. با ابزار saved_searches (action: save) یک جست‌وجو ذخیره کنید.';
  const acc = await accounts.digest();
  const parts = [res ? formatDigest(res) : `${jobsSkipped}\n`];
  if (acc.length) parts.push(formatAccountDigest(acc));
  return { jobs: res, jobsSkipped, accounts: acc, markdown: parts.join('\n'), failed: Boolean(res?.errors.length) || acc.some((a) => a.error) };
}
