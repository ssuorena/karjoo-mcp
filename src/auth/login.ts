import type { AccountSite } from '../types.ts';
import type { SessionVault, SiteSession, StoredCookie } from './vault.ts';

export interface BrowserCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  expires: number;
}

/** The little the login flow needs from a browser; the real one wraps Playwright, tests use a fake. */
export interface LoginBrowser {
  cookies(url: string): Promise<BrowserCookie[]>;
  localStorageItem(origin: string, key: string): Promise<string | null>;
  isClosed(): boolean;
  close(): Promise<void>;
}

export type Launcher = (startUrl: string) => Promise<LoginBrowser>;

export interface LoginStatus {
  site: AccountSite;
  state: 'idle' | 'waiting' | 'connected' | 'failed';
  message: string;
}

const START: Record<AccountSite, string> = { jobvision: 'https://jobvision.ir/', jobinja: 'https://jobinja.ir/login/user' };
const HOW: Record<AccountSite, string> = {
  jobvision: 'یک پنجره‌ی Chrome با سایت جاب‌ویژن باز شد. روی «ورود» بزنید و با شماره موبایل و کد پیامکی یا با رمز عبور وارد شوید. ورود با گوگل در این پنجره کار نمی‌کند (گوگل مرورگری را که برنامه باز کرده رد می‌کند). بعد از ورود، پنجره خودش بسته می‌شود.',
  jobinja: 'یک پنجره‌ی Chrome با صفحه‌ی ورود جابینجا باز شد. با ایمیل و رمز عبور وارد شوید. ورود با گوگل در این پنجره کار نمی‌کند (گوگل مرورگری را که برنامه باز کرده رد می‌کند)؛ اگر حسابتان را با گوگل ساخته‌اید، اول در همان صفحه از «فراموشی رمز عبور» برای ایمیلتان رمز بسازید. بعد از ورود، پنجره خودش بسته می‌شود.',
};

interface Detected {
  cookies: StoredCookie[];
  accessToken?: string;
  accessTokenExpiresAt?: string;
}

/** Looks for a finished login. Only the cookies proven necessary are kept (see plan §2.6). */
async function detect(site: AccountSite, b: LoginBrowser): Promise<Detected | null> {
  if (site === 'jobinja') {
    const keep = (await b.cookies('https://jobinja.ir/')).filter((c) => c.name.startsWith('remember_'));
    return keep.length ? { cookies: keep.map(toStored) } : null;
  }
  const raw = await b.localStorageItem('https://jobvision.ir', 'CandidateClient_v2');
  if (!raw) return null;
  let token: string | undefined;
  let expMs: number | undefined;
  try {
    const st = JSON.parse(raw);
    token = st?.authnResult?.access_token;
    expMs = typeof st?.access_token_expires_at === 'number' ? st.access_token_expires_at : undefined;
  } catch {
    return null;
  }
  if (!token) return null;
  const keep = (await b.cookies('https://account.jobvision.ir/')).filter((c) => c.name.startsWith('idsrv'));
  if (!keep.some((c) => c.name === 'idsrv_v2')) return null;
  return { cookies: keep.map(toStored), accessToken: token, accessTokenExpiresAt: expMs ? new Date(expMs).toISOString() : undefined };
}

function toStored(c: BrowserCookie): StoredCookie {
  return { name: c.name, value: c.value, domain: c.domain, path: c.path, expires: c.expires };
}

/**
 * Opens a visible browser for the user to log in themselves. Returns at once; the outcome is read with status().
 * No password ever passes through the server.
 */
export class LoginManager {
  private readonly vault: SessionVault;
  private readonly launcher: Launcher;
  private readonly pollMs: number;
  private readonly timeoutMs: number;
  private readonly now: () => Date;
  private readonly states = new Map<AccountSite, LoginStatus>();
  private readonly browsers = new Map<AccountSite, LoginBrowser>();

  constructor(deps: { vault: SessionVault; launcher?: Launcher; pollMs?: number; timeoutMs?: number; now?: () => Date }) {
    this.vault = deps.vault;
    this.launcher = deps.launcher ?? playwrightLauncher;
    this.pollMs = deps.pollMs ?? 1500;
    this.timeoutMs = deps.timeoutMs ?? 10 * 60 * 1000;
    this.now = deps.now ?? (() => new Date());
  }

  status(site: AccountSite): LoginStatus {
    return this.states.get(site) ?? { site, state: 'idle', message: '' };
  }

  async start(site: AccountSite): Promise<LoginStatus> {
    if (this.status(site).state === 'waiting') return this.status(site);
    let browser: LoginBrowser;
    try {
      browser = await this.launcher(START[site]);
    } catch (e) {
      return this.set(site, 'failed', `مرورگر باز نشد: ${(e as Error).message}. این ابزار از Google Chrome یا Microsoft Edge نصب‌شده روی سیستم استفاده می‌کند؛ یکی را نصب کنید و دوباره امتحان کنید.`);
    }
    this.browsers.set(site, browser);
    const st = this.set(site, 'waiting', HOW[site]);
    void this.watch(site, browser);
    return st;
  }

  async cancel(site: AccountSite): Promise<void> {
    const b = this.browsers.get(site);
    this.browsers.delete(site);
    if (b && !b.isClosed()) await b.close().catch(() => undefined);
    if (this.status(site).state === 'waiting') this.set(site, 'failed', 'ورود لغو شد.');
  }

  private set(site: AccountSite, state: LoginStatus['state'], message: string): LoginStatus {
    const s = { site, state, message };
    this.states.set(site, s);
    return s;
  }

  private async watch(site: AccountSite, browser: LoginBrowser): Promise<void> {
    const deadline = Date.now() + this.timeoutMs;
    try {
      while (this.browsers.get(site) === browser) {
        if (browser.isClosed()) {
          this.set(site, 'failed', 'پنجره‌ی مرورگر قبل از کامل شدن ورود بسته شد. اگر خواستید connect_account را دوباره اجرا کنید.');
          return;
        }
        let found: Detected | null = null;
        try {
          found = await detect(site, browser);
        } catch {
          // The page is mid-navigation; try again on the next tick.
        }
        if (found) {
          const session: SiteSession = { site, ...found, connectedAt: this.now().toISOString() };
          this.vault.save(session);
          this.set(site, 'connected', 'ورود انجام شد و سشن روی همین سیستم، رمزنگاری‌شده، ذخیره شد.');
          return;
        }
        if (browser.isClosed()) continue;
        if (Date.now() > deadline) {
          this.set(site, 'failed', `ورود در ${Math.round(this.timeoutMs / 60000) || 1} دقیقه کامل نشد و پنجره بسته شد (وقت تمام شد). connect_account را دوباره اجرا کنید.`);
          return;
        }
        await new Promise((r) => setTimeout(r, this.pollMs));
      }
    } finally {
      if (this.browsers.get(site) === browser) this.browsers.delete(site);
      if (!browser.isClosed()) await browser.close().catch(() => undefined);
    }
  }
}

/** Uses the Chrome or Edge already installed; nothing is downloaded. Playwright is loaded only when a login starts. */
export const playwrightLauncher: Launcher = async (startUrl) => {
  const { chromium } = await import('playwright-core');
  let browser: import('playwright-core').Browser | null = null;
  const errors: string[] = [];
  for (const channel of ['chrome', 'msedge']) {
    try {
      browser = await chromium.launch({ channel, headless: false });
      break;
    } catch (e) {
      errors.push(`${channel}: ${(e as Error).message.split('\n')[0]}`);
    }
  }
  if (!browser) throw new Error(errors.join(' | '));
  const context = await browser.newContext({ viewport: null, locale: 'fa-IR' });
  const page = await context.newPage();
  await page.goto(startUrl).catch(() => undefined);
  let closed = false;
  browser.on('disconnected', () => { closed = true; });
  context.on('close', () => { closed = true; });
  return {
    cookies: async (url) => (await context.cookies(url)).map((c) => ({ name: c.name, value: c.value, domain: c.domain, path: c.path, expires: c.expires })),
    async localStorageItem(origin, key) {
      for (const p of context.pages()) {
        if (p.isClosed() || !p.url().startsWith(origin)) continue;
        return p.evaluate((k) => localStorage.getItem(k), key);
      }
      return null;
    },
    isClosed: () => closed || !browser!.isConnected() || context.pages().length === 0,
    async close() {
      closed = true;
      await browser!.close();
    },
  };
};
