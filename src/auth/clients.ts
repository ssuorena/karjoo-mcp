import { randomBytes } from 'node:crypto';
import type { HttpClient } from '../http.ts';
import type { AccountSite } from '../types.ts';
import type { SessionVault, SiteSession, StoredCookie } from './vault.ts';

const SITE_FA: Record<AccountSite, string> = { jobvision: 'جاب‌ویژن', jobinja: 'جابینجا' };

export class NotConnectedError extends Error {
  constructor(site: AccountSite) {
    super(`به حساب ${SITE_FA[site]} وصل نیستید. اول connect_account را با site="${site}" اجرا کنید؛ یک پنجره‌ی مرورگر باز می‌شود و خودتان وارد می‌شوید.`);
    this.name = 'NotConnectedError';
  }
}

export class SessionExpiredError extends Error {
  constructor(site: AccountSite) {
    super(`سشن ${SITE_FA[site]} منقضی شده است. connect_account را با site="${site}" دوباره اجرا کنید. ابزارهای جست‌وجو بدون حساب همچنان کار می‌کنند.`);
    this.name = 'SessionExpiredError';
  }
}

function cookieHeader(cookies: StoredCookie[], keep: (c: StoredCookie) => boolean): string {
  return cookies.filter(keep).map((c) => `${c.name}=${c.value}`).join('; ');
}

/** Folds Set-Cookie updates for the cookies we keep back into the session. */
function mergeSetCookies(session: SiteSession, headers: Headers, domain: string, keep: (name: string) => boolean): void {
  for (const line of headers.getSetCookie?.() ?? []) {
    const [pair, ...attrs] = line.split(';');
    const eq = pair!.indexOf('=');
    const name = pair!.slice(0, eq).trim();
    if (!keep(name)) continue;
    const value = pair!.slice(eq + 1).trim();
    let expires = -1;
    for (const a of attrs) {
      const [k, v] = a.split('=').map((x) => x.trim());
      if (/^max-age$/i.test(k!)) expires = Math.floor(Date.now() / 1000) + Number(v);
      else if (/^expires$/i.test(k!) && expires === -1) expires = Math.floor(Date.parse(v!) / 1000);
    }
    const existing = session.cookies.find((c) => c.name === name);
    if (existing) Object.assign(existing, { value, expires });
    else session.cookies.push({ name, value, domain, path: '/', expires });
  }
}

const JV_API = 'https://candidateapi.jobvision.ir/api/v1';
const JV_AUTHORIZE = 'https://account.jobvision.ir/connect/authorize';
const JV_SCOPE = 'openid profile JobVisionApi roles offline_access IdentityServerApi';
/** Only IdentityServer's own cookies go to the login host; analytics cookies stay behind. */
export const isJobvisionLoginCookie = (name: string): boolean => name.startsWith('idsrv');
const RENEW_MARGIN_MS = 10 * 60 * 1000;

interface Envelope<T> {
  isSuccess?: boolean;
  message?: string;
  data: T;
}

/** Logged-in Jobvision: a 24-hour Bearer token, renewed without the user through the saved IdentityServer cookie. */
export class JobvisionAccount {
  private readonly http: HttpClient;
  private readonly vault: SessionVault;
  private readonly now: () => Date;

  constructor(deps: { http: HttpClient; vault: SessionVault; now?: () => Date }) {
    this.http = deps.http;
    this.vault = deps.vault;
    this.now = deps.now ?? (() => new Date());
  }

  private session(): SiteSession {
    const s = this.vault.load('jobvision');
    if (!s) throw new NotConnectedError('jobvision');
    return s;
  }

  private async renew(session: SiteSession): Promise<string> {
    const u = new URL(JV_AUTHORIZE);
    const rnd = () => randomBytes(16).toString('hex');
    for (const [k, v] of Object.entries({
      client_id: 'JobVisionAngularClient',
      redirect_uri: 'https://jobvision.ir/silent-renew.html',
      response_type: 'id_token token',
      scope: JV_SCOPE,
      nonce: rnd(),
      state: rnd(),
      prompt: 'none',
    })) u.searchParams.set(k, v);
    const cookie = cookieHeader(session.cookies, (c) => isJobvisionLoginCookie(c.name));
    if (!cookie) throw new SessionExpiredError('jobvision');
    const res = await this.http.raw(u.toString(), { headers: { cookie } });
    const location = res.headers.get('location') ?? '';
    const fragment = new URLSearchParams(location.split('#')[1] ?? '');
    const token = fragment.get('access_token');
    if (res.status < 300 || res.status >= 400 || !token) throw new SessionExpiredError('jobvision');
    const seconds = Number(fragment.get('expires_in') ?? 3600);
    session.accessToken = token;
    session.accessTokenExpiresAt = new Date(this.now().getTime() + seconds * 1000).toISOString();
    mergeSetCookies(session, res.headers, 'account.jobvision.ir', isJobvisionLoginCookie);
    this.vault.save(session);
    return token;
  }

  /** Mints a fresh token from the saved cookie; used to check an imported session before keeping it. */
  async verify(): Promise<void> {
    await this.token(true);
  }

  private async token(force = false): Promise<string> {
    const s = this.session();
    const exp = s.accessTokenExpiresAt ? Date.parse(s.accessTokenExpiresAt) : 0;
    if (!force && s.accessToken && exp - this.now().getTime() > RENEW_MARGIN_MS) return s.accessToken;
    return this.renew(s);
  }

  /** Calls the candidate API as the user and returns the envelope's data. */
  async api<T = any>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await this.token(attempt > 0);
      const res = await this.http.raw(`${JV_API}/${path}`, {
        method,
        headers: { authorization: `Bearer ${token}`, accept: 'application/json', ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      });
      if (res.status === 401) continue;
      let env: Envelope<T>;
      try {
        env = JSON.parse(res.text);
      } catch {
        throw new Error(`جاب‌ویژن برای ${path.split('?')[0]} پاسخ JSON نداد (HTTP ${res.status}).`);
      }
      if (env.isSuccess === false || res.status >= 400) throw new Error(`جاب‌ویژن برای ${path.split('?')[0]} خطا داد: ${env.message ?? `HTTP ${res.status}`}`);
      return env.data;
    }
    throw new SessionExpiredError('jobvision');
  }
}

const JB = 'https://jobinja.ir';

/** Logged-in Jobinja: the long-lived Laravel "remember" cookie on every request to jobinja.ir. */
export class JobinjaAccount {
  private readonly http: HttpClient;
  private readonly vault: SessionVault;

  constructor(deps: { http: HttpClient; vault: SessionVault }) {
    this.http = deps.http;
    this.vault = deps.vault;
  }

  private async get(path: string, headers: Record<string, string>): Promise<string> {
    const s = this.vault.load('jobinja');
    if (!s) throw new NotConnectedError('jobinja');
    const cookie = cookieHeader(s.cookies, () => true);
    const res = await this.http.raw(`${JB}${path}`, { headers: { cookie, ...headers } });
    if (res.status === 401 || res.status === 419 || (res.status >= 300 && res.status < 400)) throw new SessionExpiredError('jobinja');
    if (res.status >= 400) throw new Error(`جابینجا برای ${path.split('?')[0]} جواب HTTP ${res.status} داد.`);
    return res.text;
  }

  page(path: string): Promise<string> {
    return this.get(path, { accept: 'text/html' });
  }

  async json<T = any>(path: string): Promise<T> {
    const text = await this.get(path, { accept: 'application/json', 'x-requested-with': 'XMLHttpRequest' });
    try {
      return JSON.parse(text) as T;
    } catch {
      throw new Error(`جابینجا برای ${path.split('?')[0]} پاسخ JSON نداد.`);
    }
  }
}
