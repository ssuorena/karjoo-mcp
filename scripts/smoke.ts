// Live check through a real MCP client over stdio. Makes about 40 spaced requests to the job sites.
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const dataDir = process.env.SMOKE_DATA_DIR ?? mkdtempSync(join(tmpdir(), 'karjoo-smoke-'));
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [fileURLToPath(new URL('../dist/cli.js', import.meta.url))],
  env: { ...(process.env as Record<string, string>), KARJOO_DATA_DIR: dataDir },
  stderr: 'inherit',
});
const client = new Client({ name: 'smoke', version: '0' });
await client.connect(transport);

async function call(name: string, args: Record<string, unknown> = {}): Promise<any> {
  const res = (await client.callTool({ name, arguments: args }, undefined, { timeout: 120_000 })) as any;
  const text = res.content?.[0]?.text ?? '';
  if (res.isError) return { __error: text };
  return JSON.parse(text);
}
const line = (label: string, value: unknown) => console.log(`${label.padEnd(34)} ${typeof value === 'string' ? value : JSON.stringify(value)}`);

const tools = (await client.listTools()).tools.map((t) => t.name);
line('tools', tools.length);

const only = process.argv[2];
for (const site of ['jobvision', 'jobinja', 'irantalent'].filter((s) => !only || s === only)) {
  console.log(`\n== ${site} ==`);
  const base = await call('search_jobs', { keyword: 'python', sites: [site] });
  if (base.__error || base.errors?.length) {
    line('baseline FAILED', base.__error ?? base.errors);
    continue;
  }
  const total = (r: any) => (r.__error ? `ERROR ${r.__error}` : r.errors?.length ? `ERROR ${r.errors[0].message}` : `${r.sites[0]?.total} (warnings: ${r.warnings.length})`);
  line('baseline keyword=python', `${total(base)}, returned ${base.jobs.length}`);
  line('first job', base.jobs[0]);
  const variants: Array<[string, Record<string, unknown>]> = [
    ['+ remote', { remote: true }],
    ['+ city=تهران', { city: 'تهران' }],
    ['+ city=isfahan (slug)', { city: 'isfahan' }],
    ['+ workType=part-time', { workType: 'part-time' }],
    ['+ experienceYears=1', { experienceYears: 1 }],
    ['+ minSalaryMillionToman=100', { minSalaryMillionToman: 100 }],
    ['+ internship', { internship: true }],
    ['+ postedWithinDays=3', { postedWithinDays: 3 }],
  ];
  for (const [label, extra] of variants) line(label, total(await call('search_jobs', { keyword: 'python', sites: [site], ...extra })));
  const newest = await call('search_jobs', { keyword: 'python', sites: [site], sort: 'newest' });
  line('sort=newest first dates', newest.__error ?? newest.jobs.slice(0, 4).map((j: any) => j.postedAt));
  const page2 = await call('search_jobs', { keyword: 'python', sites: [site], page: 2 });
  line('page 2 differs from page 1', page2.__error ?? (page2.jobs[0]?.id !== base.jobs[0]?.id && page2.jobs.length > 0));
  const job = await call('get_job', { site, id: base.jobs[0].id });
  line('get_job', job.__error ?? { title: job.title, company: job.company, skills: job.skills?.length, salary: job.salary?.text ?? null, descChars: job.descriptionText?.length, postedAt: job.postedAt, minExp: job.minExperienceYears, req: Object.keys(job.requirements ?? {}) });
  if (site === 'jobvision') {
    const crit = await call('get_match_criteria', { id: base.jobs[0].id });
    line('get_match_criteria', crit.__error ?? crit.criteria.map((c: any) => `${c.name}:${c.weight}`));
  }
}

console.log('\n== profile + ranking ==');
await call('save_local_profile', { profile: { targetRoles: ['Python Developer'], skills: [{ name: 'Python' }, { name: 'Django' }, { name: 'Docker' }, { name: 'PostgreSQL' }], totalExperienceYears: 4, preferences: { cities: ['تهران'], remoteOk: true } } });
const ranked = await call('rank_jobs', { query: { keyword: 'python', remote: true }, fetchDetails: 2, ...(only ? { sites: [only] } : {}) });
line('rank_jobs', ranked.__error ?? { count: ranked.ranked.length, errors: ranked.errors });
for (const r of (ranked.ranked ?? []).slice(0, 3)) line(`  ${r.score} ${r.detailLevel}`, `${r.job.site} | ${r.job.title} | +${(r.matchedSkills ?? []).join(',')} -${(r.missingSkills ?? []).join(',')}`);

console.log('\n== daily ==');
await call('saved_searches', { action: 'save', name: 'py-remote', query: { keyword: 'python', remote: true } });
const d1 = await call('check_new_jobs');
line('check_new_jobs run 1', d1.__error ?? { new: d1.newJobs.length, errors: d1.errors });
const d2 = await call('check_new_jobs');
line('check_new_jobs run 2', d2.__error ?? { new: d2.newJobs.length, errors: d2.errors });
await client.close();
