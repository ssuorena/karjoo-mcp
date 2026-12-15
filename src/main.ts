import { dirname, join } from 'node:path';
import { TajrobewikiClient } from './companies/tajrobewiki.ts';
import { CompanyDirectory } from './companies/directory.ts';
import { setting } from './env.ts';
import { MarketService } from './market/service.ts';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { JobsService } from './service.ts';
import { createServer, SERVER_NAME, SERVER_VERSION } from './server.ts';
import { loadOrCreateSecret, parseHttpArgs, startHttpServer } from './http-server.ts';
import { runDaily } from './daily.ts';
import { defaultDbPath, Store } from './store.ts';
import { HttpClient } from './http.ts';
import { SessionVault } from './auth/vault.ts';
import { AccountService } from './account/service.ts';
import { ApplicationService } from './apply/service.ts';
import { ACCOUNT_SITES, type AccountSite } from './types.ts';

const HELP = `${SERVER_NAME} ${SERVER_VERSION}
MCP server for Jobvision, Jobinja and IranTalent.

Usage:
  karjoo-mcp                 Start the MCP server on stdio (what an MCP client runs).
  karjoo-mcp daily [--json]  Run the saved searches once and, for connected accounts, report new
                                notifications and application changes. Prints Markdown.
  karjoo-mcp login <site>    Open Chrome to log in to jobvision or jobinja yourself.
  karjoo-mcp login <site> --import
                                Read the login cookie copied from your own browser (for Google
                                sign-in, which the Chrome window cannot do). Pipe it, e.g.
                                pbpaste | karjoo-mcp login jobinja --import
  karjoo-mcp logout <site>   Forget the saved login for a site (on this machine only).
  karjoo-mcp status          Which accounts are connected.
  karjoo-mcp http [options]  Serve MCP over HTTP on 127.0.0.1 for clients that need a URL (ChatGPT,
                                through a tunnel you run). The URL it prints contains a secret: anyone
                                who has the URL can use the tools.
      --port <n>                Default 8787.
      --allow-host <host>       Accept requests for this Host, e.g. your tunnel's host name. Repeatable.
      --with-account-tools      Also offer the tools that read your job-site accounts and open your
                                browser. Off by default: through a tunnel, ChatGPT and whoever has the
                                URL would see your applications, notifications and resume.
      --new-secret              Make a new secret, so the old URL stops working.
  karjoo-mcp --help

Data is kept in ${dirname(defaultDbPath())} (override with KARJOO_DATA_DIR).
`;

function build(opts: { localOnly?: boolean } = {}) {
  const http = new HttpClient();
  const store = new Store();
  const vault = new SessionVault({ dir: dirname(defaultDbPath()), keyProvider: setting('KEY_STORAGE') === 'file' ? 'file' : 'auto' });
  const jobs = new JobsService({ http, store });
  const accounts = new AccountService({ http, store, vault });
  const apps = new ApplicationService({ jobs, accounts, store, resumesDir: join(dirname(defaultDbPath()), 'resumes'), localOnly: opts.localOnly });
  const reviews = new TajrobewikiClient({ http });
  return { jobs, accounts, apps, reviews, market: new MarketService({ http, jobs }), companies: new CompanyDirectory(http) };
}

/** Reads piped input, or a line typed at a prompt that does not echo it. */
async function readSecret(prompt: string): Promise<string> {
  const stdin = process.stdin;
  if (!stdin.isTTY) {
    let data = '';
    for await (const chunk of stdin) data += chunk;
    return data;
  }
  process.stderr.write(prompt);
  return new Promise((resolve) => {
    let data = '';
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    const onData = (ch: string) => {
      for (const c of ch) {
        if (c === '\r' || c === '\n' || c === '\u0004') {
          stdin.setRawMode(false);
          stdin.pause();
          stdin.off('data', onData);
          process.stderr.write('\n');
          resolve(data);
          return;
        }
        if (c === '\u0003') process.exit(130);
        data = c === '\u007f' ? data.slice(0, -1) : data + c;
      }
    };
    stdin.on('data', onData);
    stdin.resume();
  });
}

function parseSite(s: string | undefined): AccountSite {
  if (s && (ACCOUNT_SITES as readonly string[]).includes(s)) return s as AccountSite;
  throw new Error(`سایت را بدهید: ${ACCOUNT_SITES.join(' یا ')}`);
}

export async function main(argv: string[]): Promise<void> {
  const [command, ...rest] = argv;
  if (command === '--help' || command === '-h' || command === 'help') {
    process.stdout.write(HELP);
    return;
  }
  if (command === '--version' || command === '-v') {
    process.stdout.write(`${SERVER_VERSION}\n`);
    return;
  }
  if (command === 'http') {
    const args = parseHttpArgs(rest);
    const publicOnly = !args.withAccountTools;
    const { jobs, accounts, apps, reviews, market, companies } = build({ localOnly: publicOnly });
    const secret = loadOrCreateSecret(dirname(defaultDbPath()), args.newSecret);
    const h = await startHttpServer({
      port: args.port,
      secret,
      allowedHosts: args.allowHosts,
      makeServer: () => createServer(jobs, accounts, apps, reviews, { publicOnly, market, companies }),
    });
    process.stderr.write(
      [
        `${SERVER_NAME} ${SERVER_VERSION} over HTTP`,
        `  Local URL: ${h.url}`,
        `  Through a tunnel: https://<tunnel host>/mcp/<the same secret>, and start with --allow-host <tunnel host>.`,
        `  Keep this URL private: whoever has it can use the tools. --new-secret makes a new one.`,
        publicOnly
          ? '  Tools: search, job details, ranking, companies, salaries and the fit from your local profile. Account tools are off,\n  but whoever has the URL can read and replace your local profile and saved searches.'
          : '  WARNING: account tools are ON. Through a tunnel, the client and anyone with the URL can read your applications, notifications and resume.',
        '  Stop with Ctrl+C.',
        '',
      ].join('\n'),
    );
    const stop = () => void h.close().then(() => process.exit(0));
    process.once('SIGINT', stop);
    process.once('SIGTERM', stop);
    return;
  }
  if (command === 'daily') {
    const { jobs, accounts } = build();
    const r = await runDaily(jobs, accounts);
    if (rest.includes('--json')) process.stdout.write(`${JSON.stringify({ ...(r.jobs ?? {}), jobsSkipped: r.jobsSkipped, accounts: r.accounts }, null, 2)}\n`);
    else process.stdout.write(r.markdown);
    if (r.failed) process.exitCode = 2;
    return;
  }
  if (command === 'login') {
    const site = parseSite(rest[0]);
    const { accounts } = build();
    if (rest.includes('--import')) {
      const text = await readSecret('کوکی را بچسبانید (روی صفحه نمایش داده نمی‌شود) و Enter بزنید: ');
      await accounts.importSession(site, text);
      process.stderr.write('کوکی بررسی شد و رمزنگاری‌شده ذخیره شد. حساب وصل است.\n');
      return;
    }
    const first = await accounts.connect(site);
    process.stderr.write(`${first.message}\n`);
    let st = first;
    while (st.state === 'waiting') {
      await new Promise((r) => setTimeout(r, 1000));
      st = accounts.login.status(site);
    }
    if (st !== first) process.stderr.write(`${st.message}\n`);
    process.exitCode = st.state === 'connected' ? 0 : 1;
    return;
  }
  if (command === 'logout') {
    const site = parseSite(rest[0]);
    const r = await build().accounts.disconnect(site);
    process.stdout.write(r.removed ? 'سشن ذخیره‌شده حذف شد.\n' : 'سشنی برای این سایت ذخیره نشده بود.\n');
    return;
  }
  if (command === 'status') {
    for (const s of await build().accounts.status()) {
      process.stdout.write(`${s.site}: ${s.connected ? `وصل (از ${s.connectedAt}، کوکی ورود تا ${s.loginCookieExpiresAt ?? 'نامعلوم'})` : 'وصل نیست'}\n`);
    }
    return;
  }
  if (command !== undefined) {
    process.stderr.write(`Unknown command "${command}".\n\n${HELP}`);
    process.exitCode = 1;
    return;
  }
  // stdout carries the protocol from here on; anything for a human goes to stderr.
  const { jobs, accounts, apps, reviews, market, companies } = build();
  const server = createServer(jobs, accounts, apps, reviews, { market, companies });
  await server.connect(new StdioServerTransport());
  process.stderr.write(`${SERVER_NAME} ${SERVER_VERSION} ready on stdio\n`);
}
