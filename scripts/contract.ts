/**
 * Contract check: do the sites still answer in the shape the parsers expect?
 * Public pages and endpoints only, no account, about 45 spaced requests. Exits 1 when something drifted.
 * Run: npm run contract   (not part of npm test, because it needs the network)
 */
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { JobsService } from '../src/service.ts';
import { TajrobewikiClient } from '../src/companies/tajrobewiki.ts';
import { CompanyDirectory } from '../src/companies/directory.ts';
import { MarketService } from '../src/market/service.ts';
import type { CanonicalJob, Site } from '../src/types.ts';

const http = new HttpClient();
const jobs = new JobsService({ http, store: new Store(':memory:') });
const reviews = new TajrobewikiClient({ http });
const market = new MarketService({ http, jobs });
const companies = new CompanyDirectory(http);
const results: Array<{ check: string; ok: boolean; detail: string }> = [];

async function check(name: string, fn: () => Promise<string>): Promise<void> {
  try {
    results.push({ check: name, ok: true, detail: await fn() });
  } catch (e) {
    results.push({ check: name, ok: false, detail: e instanceof Error ? e.message : String(e) });
  }
}

function expect(cond: unknown, what: string): asserts cond {
  if (!cond) throw new Error(`expected ${what}`);
}

const share = (xs: CanonicalJob[], f: (j: CanonicalJob) => unknown) => xs.filter((j) => f(j) != null && f(j) !== '').length / Math.max(1, xs.length);

for (const site of ['jobvision', 'jobinja', 'irantalent'] as Site[]) {
  let first: CanonicalJob | undefined;
  await check(`${site}: search`, async () => {
    const r = await jobs.searchJobs({ keyword: 'برنامه نویس' }, [site]);
    expect(!r.errors.length, `no error, got ${JSON.stringify(r.errors)}`);
    const list = r.jobs.map((g) => g.job);
    expect(list.length >= 10, `at least 10 jobs, got ${list.length}`);
    expect(share(list, (j) => j.title) === 1 && share(list, (j) => j.url) === 1, 'every job to have a title and a link');
    expect(share(list, (j) => j.company) >= 0.9, 'a company name on 90% of jobs');
    expect(share(list, (j) => j.province ?? j.city) >= 0.8, 'a place on 80% of jobs');
    expect(share(list, (j) => j.postedAt) >= 0.8, 'a posting date on 80% of jobs');
    first = list[0];
    return `${list.length} jobs, total ${r.sites[0]?.total}`;
  });
  await check(`${site}: job page`, async () => {
    expect(first, 'a job from the search');
    const d = await jobs.getJob(site, first.siteJobId);
    expect((d.descriptionText ?? '').length >= 100, `a description of 100+ characters, got ${(d.descriptionText ?? '').length}`);
    expect(d.title, 'a title');
    return `${first.siteJobId}: ${(d.descriptionText ?? '').length} chars, ${d.skills.length} skills`;
  });
  await check(`${site}: filter options`, async () => {
    const o = (await jobs.filterOptions([site]))[site] ?? {};
    const sizes = Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v.length]));
    expect((o.city?.length ?? 0) >= 20, `20+ places, got ${JSON.stringify(sizes)}`);
    expect((o.category?.length ?? 0) >= 10 && (o.industry?.length ?? 0) >= 10, `10+ categories and industries, got ${JSON.stringify(sizes)}`);
    return JSON.stringify(sizes);
  });
  // A site that stops knowing a filter ignores it silently, so the total has to move.
  await check(`${site}: category and military filters narrow the search`, async () => {
    const total = async (q: object) => (await jobs.searchJobs(q, [site])).sites[0]?.total ?? null;
    const all = await total({});
    const dev = await total({ categories: ['برنامه‌نویسی'] });
    expect(all && dev && dev < all / 2, `a category to narrow ${all}, got ${dev}`);
    if (site === 'irantalent') return `${all} -> ${dev}`;
    const military = await total({ militaryService: true });
    expect(military && military < all / 2, `military placement to narrow ${all}, got ${military}`);
    return `${all} -> ${dev} (category), ${military} (military)`;
  });
  await check(`${site}: similar jobs`, async () => {
    expect(first, 'a job from the search');
    const r = await jobs.similarJobs(site, first.siteJobId);
    expect(r.jobs.length >= 1 && share(r.jobs, (j) => j.title) === 1, `similar jobs with titles, got ${r.jobs.length}`);
    return `${r.jobs.length} jobs`;
  });
  if (site === 'jobvision') {
    await check('jobvision: employer criteria', async () => {
      expect(first, 'a job from the search');
      const c = await jobs.getMatchCriteria('jobvision', first.siteJobId);
      expect(Array.isArray(c), 'a list');
      return `${c.length} criteria`;
    });
  }
}

await check('tajrobewiki: company list (sitemap)', async () => {
  const n = (await reviews.slugs()).length;
  expect(n >= 500, `500+ companies, got ${n}`);
  return `${n} companies`;
});
await check('tajrobewiki: company page', async () => {
  const r = await reviews.getReviews('اسنپ', { limit: 20 });
  expect(r.found, 'اسنپ to be found');
  expect(r.rating.count > 0 && r.rating.average != null, `a rating, got ${JSON.stringify(r.rating)}`);
  expect(Object.keys(r.rating.criteria ?? {}).length === 6, 'six rating criteria');
  expect(r.experiences.length >= 10, `10+ experiences, got ${r.experiences.length}`);
  expect(r.experiences.every((e) => e.url.startsWith('https://tajrobewiki.com/experiences/')), 'a link on every experience');
  const withText = r.experiences.filter((e) => e.text.length > 0).length;
  expect(withText / r.experiences.length >= 0.9, `text on 90% of experiences, got ${withText}/${r.experiences.length}`);
  return `rating ${r.rating.average} (${r.rating.count}), ${r.totals.all} experiences, ${withText}/${r.experiences.length} with text`;
});

await check('salary survey and career guide', async () => {
  const r = await market.salary('علوم داده', 'کارشناس');
  expect(!r.errors.length, `no error, got ${r.errors.join(' / ')}`);
  expect(r.survey.found && r.survey.reports.length === 1, 'one survey report');
  const p = r.survey.reports[0]!.years[0]!.percentiles;
  expect(p.p10! < p.p50! && p.p50! < p.p90! && p.p50! > 10_000_000, `rising percentiles in tomans, got ${JSON.stringify(p)}`);
  const c = await market.career('حسابدار');
  expect(c.found && c.duties.length > 0 && c.salary.histogram.length > 0, 'duties and a salary histogram for حسابدار');
  return `p50 ${p.p50}, ${c.salary.participants} reported salaries`;
});
await check('company profile', async () => {
  const r = await companies.profile('اسنپ', { limit: 2 });
  expect(!r.errors.length, `no error, got ${r.errors.join(' / ')}`);
  expect(r.jobvision?.found && r.jobvision.rating.overall && r.jobvision.interviews, 'a Jobvision rating and interviews');
  expect(r.irantalent?.found && r.irantalent.rating.overall && r.irantalent.reviews.length, 'an IranTalent rating and reviews');
  return `${r.jobvision.rating.overall} / ${r.irantalent.rating.overall} (${r.irantalent.rating.count})`;
});
await check('market overview and public-sector news', async () => {
  const m = await market.overview();
  expect(!m.errors.length, `no error, got ${m.errors.join(' / ')}`);
  expect(m.jobvision?.totalAds && m.jobinja?.skills.length && m.irantalent?.categories.length, 'counts from all three sites');
  const n = await market.governmentNews({});
  expect(n.items.length && n.items[0]!.writtenAt, 'news with dates');
  expect((await market.governmentItem(n.items[0]!.id)).text.length > 100, 'the text of one item');
  return `${m.jobvision.totalAds} ads, ${n.total} news items`;
});

for (const r of results) console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.check}  ${r.detail}`);
const failed = results.filter((r) => !r.ok).length;
console.log(failed ? `\n${failed} of ${results.length} checks failed: a site may have changed.` : `\nall ${results.length} checks passed`);
process.exitCode = failed ? 1 : 0;
