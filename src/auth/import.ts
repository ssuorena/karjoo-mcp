import type { AccountSite } from '../types.ts';
import type { StoredCookie } from './vault.ts';

/** Laravel derives the remember cookie's name from the app, not the user, so a pasted value alone can be named. */
const JOBINJA_REMEMBER = 'remember_82e5d2c56bdd0811318f0cf078b78bfc';

const RULES: Record<AccountSite, { keep: (name: string) => boolean; domain: string; hint: string }> = {
  jobinja: {
    keep: (n) => n.startsWith('remember_'),
    domain: 'jobinja.ir',
    hint: 'کوکی‌ای که اسمش با remember_ شروع می‌شود (در Chrome: DevTools ← Application ← Cookies ← https://jobinja.ir).',
  },
  jobvision: {
    keep: (n) => n.startsWith('idsrv'),
    domain: 'account.jobvision.ir',
    hint: 'کوکی‌های idsrv و idsrv_v2 از https://account.jobvision.ir (در Chrome: DevTools ← Application ← Cookies).',
  },
};

/**
 * Reads the login cookie the user copied from their own browser. Accepts "name=value", a whole Cookie header,
 * or rows copied from the DevTools cookie table (tab-separated: name, value, domain, path, expires…).
 */
export function parseCookieInput(site: AccountSite, text: string): StoredCookie[] {
  const rule = RULES[site];
  const found = new Map<string, StoredCookie>();
  const bare = text.trim();
  if (site === 'jobinja' && bare && !bare.startsWith('remember_') && !/[\t;\s]/.test(bare)) {
    return [{ name: JOBINJA_REMEMBER, value: bare, domain: rule.domain, path: '/', expires: 0 }];
  }
  for (const line of text.split(/\r?\n/)) {
    const cols = line.split('\t');
    if (cols.length >= 2 && !cols[0]!.includes('=')) {
      const name = cols[0]!.trim();
      const exp = cols[4] ? Date.parse(cols[4].trim()) : NaN;
      if (rule.keep(name) && cols[1]!.trim()) found.set(name, { name, value: cols[1]!.trim(), domain: rule.domain, path: '/', expires: Number.isNaN(exp) ? 0 : exp / 1000 });
      continue;
    }
    for (const part of line.split(';')) {
      const i = part.indexOf('=');
      if (i <= 0) continue;
      const name = part.slice(0, i).trim();
      const value = part.slice(i + 1).trim();
      if (rule.keep(name) && value) found.set(name, { name, value, domain: rule.domain, path: '/', expires: 0 });
    }
  }
  if (!found.size) throw new Error(`کوکی ورود پیدا نشد. این را کپی کنید: ${rule.hint}`);
  return [...found.values()];
}
