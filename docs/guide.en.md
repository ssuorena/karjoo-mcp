# karjoo-mcp: full guide

[Back to the README](../README.md) · [راهنمای فارسی](guide.fa.md)

## Connecting to clients

| Client | Transport | Status |
|---|---|---|
| Claude Code | `stdio` | tested |
| Claude Desktop | `stdio` | not tested |
| Cursor | `stdio` | not tested |
| Antigravity | `stdio` | not tested |
| ChatGPT | HTTP through a tunnel | not tested; the HTTP server itself is tested with a real MCP client |

There is nothing to install separately: `npx -y karjoo-mcp` downloads and runs the package. The first run takes a few seconds longer.

Where the settings file is:

- **Claude Desktop:** `claude_desktop_config.json`, from Settings → Developer → Edit Config. Quit and reopen the app after saving.
- **Cursor:** `~/.cursor/mcp.json` for all projects, or `.cursor/mcp.json` in one project.
- **Antigravity:** `~/.gemini/config/mcp_config.json` for all projects, or `.agents/mcp_config.json` in one project. The app's MCP Servers section has a "Copy Config File Path" button.

The Claude Desktop and Cursor paths come from general documentation and were not checked in this project. If the app shows another path, use that.

### If npx is not found

Desktop apps often do not have your terminal's `PATH`. Give the full path to `npx` (the output of `which npx`) and put Node's folder in `PATH`. With nvm these paths belong to one Node version:

```json
{
  "mcpServers": {
    "karjoo": {
      "command": "/Users/<you>/.nvm/versions/node/v24.21.0/bin/npx",
      "args": ["-y", "karjoo-mcp"],
      "env": { "PATH": "/Users/<you>/.nvm/versions/node/v24.21.0/bin:/usr/bin:/bin" }
    }
  }
}
```

### ChatGPT (HTTP mode)

ChatGPT cannot start a program on your computer; it connects to a web address. So the server has an HTTP mode:

```bash
npx -y karjoo-mcp http
```

- **Local only:** it listens on `127.0.0.1` and cannot be reached from outside unless you start a tunnel.
- **The address is a password:** it contains a random secret (`/mcp/<secret>`), kept in `~/.karjoo-mcp/http-secret`. Anyone who has it can call the tools. If it leaks, start the server with `--new-secret`.
- **Unknown hosts are refused:** a request whose `Host` header is not `localhost` or a host given with `--allow-host` gets a 403. This stops web pages from reaching the server through your browser.
- **No account tools by default:** search, ad details, ranking, the local profile, saved searches, companies, salaries and fit assessment. Fit then uses only the local profile.
- **The local profile is reachable through the address:** the same tools can read and replace your local profile and saved searches.
- **`--with-account-tools`** also turns on the account tools. It is not recommended: through a tunnel, ChatGPT and anyone with the address could see your applications, notifications and resume.

Steps:

1. Start an HTTPS tunnel to `http://127.0.0.1:8787`, for example with cloudflared, and note the host name it prints:

   ```bash
   cloudflared tunnel --url http://127.0.0.1:8787
   ```

2. Start the server with that host name:

   ```bash
   npx -y karjoo-mcp http --allow-host abc.trycloudflare.com
   ```

3. In ChatGPT on the web, open `chatgpt.com/plugins`, press +, then "Add custom MCP server". The server URL is `https://abc.trycloudflare.com/mcp/<secret>`, with "No authentication".
4. ChatGPT asks before running a tool that is not marked read-only. By default those are `save_local_profile`, `saved_searches`, `check_new_jobs` and `assess_fit`, which only store things on your own computer.

Stop the tunnel and the server with `Ctrl+C` when you are done.

## Tools

No account needed:

| Tool | What it does |
|---|---|
| `search_jobs` | One search across all three sites with shared filters |
| `get_job` | The full ad: text, skills, salary, requirements |
| `similar_jobs` | Ads like a given one: the site's own list on Jobvision and Jobinja, the newest ads in the same category and province on IranTalent |
| `get_match_criteria` | The criteria and weights the employer set for screening (Jobvision only) |
| `list_filter_options` | Valid filter values on each site |
| `save_local_profile` | Store your profile on this computer |
| `get_local_profile` | Read the stored profile |
| `rank_jobs` | A 0 to 100 score for each ad, with reasons |
| `saved_searches` | Save, list and delete daily searches |
| `check_new_jobs` | Run the saved searches and return only ads not seen before |
| `new_jobs_since` | Ads first seen since a given time, from the local database |
| `salary_insights` | Pay for an occupation from three separate sources |
| `career_guide` | Duties, skills, satisfaction and demand for about 100 occupations (Jobvision) |
| `company_profile` | Rating, open ads, interview reports and questions (Jobvision) and employee reviews (IranTalent) |
| `company_reviews` | Anonymous work and interview experiences from Tajrobewiki, each with its link |
| `market_overview` | Number of open ads by category, industry, province and skill on each site |
| `government_jobs` | Hiring news from banks, ministries and state companies (Jobvision) |
| `assess_fit` | Measure a resume against an ad and make a visual report |

Account tools, Jobvision and Jobinja only, after `connect_account`:

| Tool | What it does |
|---|---|
| `connect_account` | Opens Chrome so you can log in |
| `account_status` | Which accounts are connected and until when |
| `disconnect_account` | Deletes the stored session from this computer |
| `get_site_profile` | Your resume on the site and the gaps the site reports |
| `list_applications` | Your applications, their status and what changed since last time |
| `list_notifications` | Notifications, with new ones marked; they are not marked as read on the site |
| `bookmark_job` | List, add and remove bookmarks (Jobvision only). The only tool that changes anything on a site |
| `list_job_alerts` | Saved job alerts (Jobvision only, read-only) |
| `get_recommended_jobs` | Ads the site recommends to you |
| `who_viewed_my_resume` | Companies that viewed your resume (Jobvision only) |

Resume and application tools:

| Tool | What it does |
|---|---|
| `generate_resume_pdf` | Turns a tailored resume into a PDF and reports anything doubtful |
| `prepare_application` | Puts a draft in the local queue; sends nothing |
| `list_send_queue` | Drafts and their state; confirms from the site that an application was sent |
| `request_send` | Opens the ad in your browser so you can send it |
| `discard_application` | Removes a draft from the queue |

Prompts: `start_here`, `tailor_resume_for_job`, `write_cover_letter`, `build_profile_interview` (for someone with no resume) and `assess_fit_for_job`.

### Search filters

`keyword`, `city`, `remote`, `internship`, `workType`, `experienceYears`, `minSalaryMillionToman`, `postedWithinDays`, `categories`, `industries`, `seniority`, `benefits`, `militaryService`, `disabilityFriendly`, `publicSector`, `sort` and `page`.

| Filter | Jobvision | Jobinja | IranTalent |
|---|---|---|---|
| `categories` | one only | yes | yes |
| `industries` | yes | yes | yes |
| `seniority` | yes | no | yes |
| `benefits` | any of them | all of them | no |
| `militaryService` | yes | yes | no |
| `disabilityFriendly` | yes | yes | no |
| `publicSector` | yes | no | no |
| `city` | city | city | province only |

A site that lacks one of `categories` to `publicSector` is left out of that search, and `warnings` says why, so unfiltered ads never slip in. For experience, salary and posting date the results still come, and `warnings` names the filter that was not applied.

## Salaries and the market

`salary_insights` shows three figures side by side and does not average them, because they measure different things:

- **IranTalent's salary survey:** percentiles 10 to 90 for each seniority. The newest year is the pay people **ask for**; the year before is what they were paid. Both are net and monthly.
- **Jobvision's career guide:** pay reported by its users, with the number of participants.
- **Open ads:** the median in the first page of Jobvision and IranTalent results. Most ads hide the salary, so the sample is small; with fewer than three ads no figure is given.

If the occupation does not match a source's list, the tool returns that list so the closest one can be chosen.

In `government_jobs` the plain list is newest first, but keyword results are not in date order and can include old items. Check the date, and confirm the conditions on the organisation's own site.

## Companies

`company_profile` looks a name up on Jobvision and IranTalent. If the name is not an exact match it returns candidates for you to choose from. Jobvision does not say how many people rated. On IranTalent there are far fewer text reviews than ratings.

`company_reviews` reads [Tajrobewiki](https://tajrobewiki.com), where anonymous users describe working and interviewing at Iranian companies. It returns the rating with its count, six criteria, the share who recommend the company, and each experience with its link.

- Only public company pages are read. The paths that the site's robots.txt closes are not used, and its `llms.txt` allows use by AI tools with a link to the source.
- The texts are personal opinions of anonymous people, and the site does not verify them.
- The site has about 900 companies. Of 137 companies in a live search, 18 (about 13%) matched exactly; most small companies are not there.

## Fit assessment

Ask "how well do I fit this ad?" or use the `assess_fit_for_job` prompt. It has no quota and works for all three sites.

1. The model reads the ad, the employer's criteria (on Jobvision) and your real resume.
2. It lists every requirement with a quote from the ad, whether it is required, and the evidence in your resume.
3. `assess_fit` checks and scores that, and writes an HTML report to `~/.karjoo-mcp/reports`.

What the server checks itself:

- A quote that is not in the ad does not count.
- "Met" or "partial" without real evidence in your resume becomes "unknown", which scores zero and comes back as a question.
- Years are counted from the dates of the jobs given as evidence. Overlapping jobs count once. Dates can lower a status, never raise it.
- Age, gender, military service, place of living and personal traits are not judged.
- A missing required item caps the score: 85 minus 55 times the share of required items that are missing.

The server can see that the evidence exists, not that it is relevant. That judgement is the model's, which is why the report shows the full table. The number is how much of the ad your resume covers. It is not your chance of being hired, and two runs may differ a little.

## Resumes and sending

1. Ask "tailor my resume to this ad", or use `tailor_resume_for_job`.
2. The model reads the ad and your real resume and writes a tailored version. `generate_resume_pdf` saves it in `~/.karjoo-mcp/resumes`.
3. `prepare_application` makes a draft. It refuses if you already applied or the ad has expired, and warns about what the site will ask for.
4. When you say "send it", `request_send` opens the ad in your default browser and you press the site's button.
5. `list_send_queue` later confirms from the site that it was sent.

Honesty rules the server enforces:

- Every job and degree must refer to a real entry in your resume. Dates always come from there.
- It flags a skill or language you do not list, a changed company or title, and Persian text left in an English resume.
- It cannot check free text: the bullets, the summary and the headline. Read those yourself.
- Your name, phone and email go into the PDF directly from your Jobvision resume and are not returned to the model.

**The sites differ.** On Jobvision the employer sees your Jobvision profile and no file is attached, so the PDF is only for your own use. On Jobinja you attach the PDF. IranTalent is read-only here: take the link and the PDF and apply on the site.

## Connecting an account

Ask "connect my Jobinja account", or run:

```bash
npx -y karjoo-mcp login jobinja
```

- A Chrome window opens and you log in. It closes by itself afterwards, or after 10 minutes.
- Only the login cookie is kept (and Jobvision's access token), encrypted in `~/.karjoo-mcp/sessions`. The key is in the system keychain, or in a file only you can read if there is no keychain.
- The Jobvision token lasts 24 hours and is renewed without you. Its login cookie expires after about 60 days.
- `npx -y karjoo-mcp status` shows the state. `logout jobinja` deletes the session from this computer.

### If you log in with Google

Google does not allow logging in inside a window that a program opened. Bring the login cookie from your own Chrome instead:

1. Log in to jobinja.ir in your normal Chrome.
2. Open DevTools (`Cmd+Option+I`) → Application → Cookies → `https://jobinja.ir` and find the row whose name starts with `remember_`.
3. Copy its value. It is as sensitive as a password: do not paste it into a chat.
4. In a terminal on macOS:

```bash
pbpaste | npx -y karjoo-mcp login jobinja --import
```

The cookie is checked with one request and saved only if it works. Clear the clipboard afterwards with `pbcopy < /dev/null`. For Jobvision, logging in with a phone number and SMS code in the window is easier.

## Daily run without a client

```bash
npx -y karjoo-mcp daily
```

This runs the saved searches and prints new ads as Markdown. If an account is connected it adds new notifications and application changes. Only the first page of each site is read. `--json` prints JSON. If a site fails, the error is in the output and the exit code is 2.

To run it every morning at 8, install the package globally (`npm install -g karjoo-mcp`) and add this with `crontab -e`. Cron does not have your `PATH`, so give Node's folder (`dirname $(which node)`):

```
0 8 * * * PATH=<node folder>:/usr/bin:/bin karjoo-mcp daily >> ~/karjoo-daily.md 2>&1
```

On macOS a program started by cron usually cannot reach the keychain. The ads part still works and the accounts part says what is wrong. Use launchd, or set `KARJOO_KEY_STORAGE=file` in both cron and the client's settings and connect the accounts again. This has not been tested with a real cron job.

## Where your data is

- Everything is in `~/.karjoo-mcp`: the database (`data.db`, readable only by you), sessions, resumes and reports. Change the folder with `KARJOO_DATA_DIR`.
- If you used the package as `iran-jobs-mcp`, `~/.iran-jobs-mcp` stays in use and the `IRAN_JOBS_*` variables still work.
- Jobinja links carry tracking parameters, one of which contains your IP address. The server removes them.

## How it treats the sites

- It contacts `jobvision.ir`, `candidateapi.jobvision.ir`, `jobinja.ir`, IranTalent's API and sites (including `salary.irantalent.com`) and `tajrobewiki.com`.
- Requests to each site go one at a time, about 1.2 seconds apart.
- If a site refuses a request (403 or 429, for example), you get that error. The server does not work around it.
- It sends a browser `User-Agent`, because Jobinja refuses requests without one. Change it with `KARJOO_USER_AGENT`.

## Limits

- `rank_jobs` matches words, not meaning. Treat it as a first filter and read the ad.
- IranTalent gives no skill list and no minimum experience in its data, so its ads usually score a little lower than similar ads elsewhere.
- A person with no resume on any site cannot make a PDF yet. Use `build_profile_interview`, fill in a site's resume builder, then connect the account.
- Editing a resume on the sites is not supported. On Jobvision every edit moves the "last updated" date to today.
- The daily run checks only the first page of applications.
- Jobinja hides salaries in search results without an account; the ad's own page shows them.
- Job alerts, bookmarks and resume views are not available for Jobinja.
- Renewal of the Jobvision token on the second day has not been observed yet.
- Duplicate ads across sites are found by company and title, so some are missed.

## From source

```bash
npm install
```

```bash
npm run build
```

Then use `node <project folder>/dist/cli.js` wherever this guide says `npx -y karjoo-mcp`.

- `npm test` runs offline, with invented samples of the sites' answers.
- `npm run contract` sends about 45 spaced requests to the public pages and exits with 1 if a site has changed.
- `npm run smoke` drives the built server with a real MCP client and takes a few minutes.
