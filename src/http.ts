import { setting } from './env.ts';
import type { FetchLike } from './types.ts';

export class HttpError extends Error {
  readonly status: number;
  readonly url: string;
  constructor(status: number, url: string, message: string) {
    super(message);
    this.name = 'HttpError';
    this.status = status;
    this.url = url;
  }
}

export interface HttpOptions {
  fetchImpl?: FetchLike;
  /** Minimum gap between two requests to the same host. */
  minIntervalMs?: number;
  timeoutMs?: number;
  retryDelayMs?: number;
  userAgent?: string;
}

export const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export interface RawResponse {
  status: number;
  headers: Headers;
  text: string;
}

interface CacheEntry {
  at: number;
  text: string;
}

/** One polite client for all sites: serial per host, spaced out, with a small GET cache. */
export class HttpClient {
  private readonly fetchImpl: FetchLike;
  private readonly minIntervalMs: number;
  private readonly timeoutMs: number;
  private readonly retryDelayMs: number;
  private readonly userAgent: string;
  private readonly queues = new Map<string, Promise<unknown>>();
  private readonly lastAt = new Map<string, number>();
  private readonly cache = new Map<string, CacheEntry>();

  constructor(opts: HttpOptions = {}) {
    this.fetchImpl = opts.fetchImpl ?? ((url, init) => fetch(url, init));
    this.minIntervalMs = opts.minIntervalMs ?? 1200;
    this.timeoutMs = opts.timeoutMs ?? 20_000;
    this.retryDelayMs = opts.retryDelayMs ?? (opts.minIntervalMs === 0 ? 0 : 2500);
    this.userAgent = opts.userAgent ?? setting('USER_AGENT') ?? DEFAULT_USER_AGENT;
  }

  async getText(url: string, opts: { headers?: Record<string, string>; cacheTtlMs?: number } = {}): Promise<string> {
    const ttl = opts.cacheTtlMs ?? 0;
    const hit = this.cache.get(url);
    if (ttl > 0 && hit && Date.now() - hit.at < ttl) return hit.text;
    const text = await this.request(url, { method: 'GET', headers: opts.headers });
    if (ttl > 0) this.cache.set(url, { at: Date.now(), text });
    return text;
  }

  async getJson<T = unknown>(url: string, opts: { headers?: Record<string, string>; cacheTtlMs?: number } = {}): Promise<T> {
    return parseJson<T>(await this.getText(url, { ...opts, headers: { accept: 'application/json, text/plain, */*', ...opts.headers } }), url);
  }

  async postJson<T = unknown>(url: string, body: unknown, opts: { headers?: Record<string, string> } = {}): Promise<T> {
    const text = await this.request(url, {
      method: 'POST',
      headers: { accept: 'application/json, text/plain, */*', 'content-type': 'application/json', ...opts.headers },
      body: JSON.stringify(body),
    });
    return parseJson<T>(text, url);
  }

  /**
   * For logged-in calls: same spacing as everything else, but no cache, no redirect following and no
   * error on 3xx/4xx, so the caller can tell "session expired" from "empty list". Retries once on 5xx or network failure.
   */
  raw(url: string, init: { method?: string; headers?: Record<string, string>; body?: string } = {}): Promise<RawResponse> {
    return this.enqueue(new URL(url).host, async () => {
      for (let attempt = 0; ; attempt++) {
        const host = new URL(url).host;
        const wait = (this.lastAt.get(host) ?? 0) + this.minIntervalMs - Date.now();
        if (wait > 0) await sleep(wait);
        this.lastAt.set(host, Date.now());
        try {
          const res = await this.fetchImpl(url, {
            method: init.method ?? 'GET',
            headers: { 'user-agent': this.userAgent, 'accept-language': 'fa-IR,fa;q=0.9,en;q=0.8', ...init.headers },
            body: init.body,
            redirect: 'manual',
            signal: AbortSignal.timeout(this.timeoutMs),
          });
          if (res.status >= 500 && attempt === 0) {
            await sleep(this.retryDelayMs);
            continue;
          }
          return { status: res.status, headers: res.headers, text: await res.text() };
        } catch (err) {
          if (attempt === 0) {
            await sleep(this.retryDelayMs);
            continue;
          }
          // The URL is left out on purpose: logged-in URLs can carry state that should not end up in a message.
          throw new HttpError(0, '', `Could not reach ${host}: ${(err as Error).message}`);
        }
      }
    });
  }

  private enqueue<T>(host: string, job: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(host) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(job);
    this.queues.set(host, run);
    return run;
  }

  private request(url: string, init: { method: string; headers?: Record<string, string>; body?: string }): Promise<string> {
    const host = new URL(url).host;
    return this.enqueue(host, () => this.send(host, url, init));
  }

  private async send(host: string, url: string, init: { method: string; headers?: Record<string, string>; body?: string }): Promise<string> {
    for (let attempt = 0; ; attempt++) {
      const wait = (this.lastAt.get(host) ?? 0) + this.minIntervalMs - Date.now();
      if (wait > 0) await sleep(wait);
      this.lastAt.set(host, Date.now());
      let res: Response;
      try {
        res = await this.fetchImpl(url, {
          method: init.method,
          headers: { 'user-agent': this.userAgent, 'accept-language': 'fa-IR,fa;q=0.9,en;q=0.8', ...init.headers },
          body: init.body,
          signal: AbortSignal.timeout(this.timeoutMs),
        });
      } catch (err) {
        if (attempt === 0) {
          await sleep(this.retryDelayMs);
          continue;
        }
        throw new HttpError(0, url, `Could not reach ${host}: ${(err as Error).message}`);
      }
      if (res.ok) return res.text();
      if ((res.status === 429 || res.status >= 500) && attempt === 0) {
        await sleep(this.retryDelayMs);
        continue;
      }
      if (res.status === 404) throw new HttpError(404, url, `${host}: این آدرس پیدا نشد (HTTP 404).`);
      const hint =
        res.status === 403 || res.status === 429
          ? ' The site refused this client; wait before trying again and do not retry in a loop.'
          : '';
      throw new HttpError(res.status, url, `${host} answered HTTP ${res.status}.${hint}`);
    }
  }
}

function parseJson<T>(text: string, url: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new HttpError(200, url, `${new URL(url).host} did not return JSON (got ${text.slice(0, 40).replace(/\s+/g, ' ')}…)`);
  }
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

/** Turns a 404 on a job page into "this ad is gone", which is what it means there (and only there). */
export async function notFoundAsExpired<T>(p: Promise<T>, label: string): Promise<T> {
  try {
    return await p;
  } catch (e) {
    if (e instanceof HttpError && e.status === 404) throw new Error(`آگهی ${label} پیدا نشد؛ شاید حذف یا منقضی شده است.`);
    throw e;
  }
}
