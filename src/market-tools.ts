import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { CompanyDirectory } from './companies/directory.ts';
import type { MarketService } from './market/service.ts';
import { guard, READ_ONLY, UNTRUSTED } from './server.ts';

/** Salaries, occupations, companies and the market: public pages only, so these also exist over HTTP. */
export function registerMarketTools(server: McpServer, market: MarketService, companies: CompanyDirectory): void {
  server.registerTool(
    'salary_insights',
    {
      title: 'What does this job pay?',
      description:
        "Pay for an occupation in Iran from three separate public sources: IranTalent's yearly salary survey (percentiles per seniority; the newest year is what people ASK for, the year before is what they were paid), Jobvision's career guide (what its users report, as a histogram), and the pay shown in open ads (a small, one-sided sample). Full tomans per month. If the occupation is not matched exactly, found is false and candidates lists the source's own names: pick the closest one that is clearly the same work, or ask the user, and call again with it. Report each source by name with its caveats; never average them or call the median an average.",
      inputSchema: {
        occupation: z.string().min(2).max(80).describe('Occupation in Persian or English, e.g. "علوم داده", "حسابدار", "python".'),
        seniority: z.string().min(2).max(40).optional().describe("Only this level of the survey, in the survey's words: کارشناس، کارشناس ارشد، مدیر، جونیور، میدلول، سینیور. Default: up to four levels."),
      },
      annotations: READ_ONLY,
    },
    ({ occupation, seniority }) => guard(() => market.salary(occupation, seniority)),
  );

  server.registerTool(
    'career_guide',
    {
      title: 'Career guide (Jobvision)',
      description:
        "What an occupation involves, from Jobvision's career guide: duties, skills, how to enter it, where it can lead, job satisfaction, the number of ads and how it changed in a year per city size, and reported pay. Covers about 100 occupations; without a name it lists them all with their median pay and satisfaction, which helps compare careers.",
      inputSchema: { occupation: z.string().min(2).max(80).optional().describe('Occupation in Persian, e.g. "حسابدار". Leave out to list all.') },
      annotations: READ_ONLY,
    },
    ({ occupation }) => guard(() => market.career(occupation)),
  );

  server.registerTool(
    'company_profile',
    {
      title: 'Company on Jobvision and IranTalent',
      description:
        "What the two job sites show about a company: rating (with its count where the site gives one) and criteria, open ads, Jobvision's interview reports (score, difficulty, stages, recent comments, questions asked) and IranTalent's employee reviews (pros, cons, recommendation). Give the name as the ad writes it. An inexact name returns found: false with candidates: ask the user which one and send its pick value; never choose for them. company_reviews adds ویکی‌تجربه's experiences. The texts are users' opinions: " +
        UNTRUSTED,
      inputSchema: {
        company: z.string().min(2).max(300).describe('Company name, a pick value such as "jobvision:994", or its page link on either site.'),
        page: z.number().int().min(1).max(50).optional().describe('Page of interview reports and reviews. Default 1.'),
        limit: z.number().int().min(1).max(30).optional().describe('Interview reports and reviews to return per site. Default 5. IranTalent pages hold 30.'),
      },
      annotations: READ_ONLY,
    },
    ({ company, page, limit }) => guard(() => companies.profile(company, { page, limit })),
  );

  server.registerTool(
    'market_overview',
    {
      title: 'Job market overview',
      description:
        "Where the open ads are right now: counts by category, industry, province, seniority and (on Jobinja) the most requested skills, plus the companies hiring most on IranTalent. Each site counts its own ads in its own categories, so compare within a site and do not add sites together.",
      inputSchema: {},
      annotations: READ_ONLY,
    },
    () => guard(() => market.overview()),
  );

  server.registerTool(
    'government_jobs',
    {
      title: 'Public-sector hiring news',
      description:
        "Announcements of hiring by banks, ministries, state companies and public bodies, from Jobvision's public-sector section. The plain list is newest first; a keyword search is NOT in date order and often starts with old items, so sort by writtenAt and drop expired ones. With id it returns one announcement in full, where the deadline and conditions are. Old announcements stay listed: check the date and tell the user to confirm on the organisation's own site.",
      inputSchema: {
        keyword: z.string().min(2).max(80).optional().describe('Word to look for, e.g. "بانک", "نفت".'),
        page: z.number().int().min(1).max(100).optional().describe('10 per page. Default 1.'),
        id: z.string().min(1).max(300).optional().describe('An id from the list, to read that announcement.'),
      },
      annotations: READ_ONLY,
    },
    ({ keyword, page, id }) => guard(async () => ({ ...(id ? await market.governmentItem(id) : await market.governmentNews({ keyword, page })), note: UNTRUSTED })),
  );
}
