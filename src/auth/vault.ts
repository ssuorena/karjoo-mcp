import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { ACCOUNT_SITES, type AccountSite } from '../types.ts';

export interface StoredCookie {
  name: string;
  value: string;
  domain: string;
  path: string;
  /** Unix seconds; -1 for a browser-session cookie. */
  expires: number;
}

/** Everything needed to act as the logged-in user on one site. Never printed, never returned by a tool. */
export interface SiteSession {
  site: AccountSite;
  cookies: StoredCookie[];
  accessToken?: string;
  accessTokenExpiresAt?: string;
  connectedAt: string;
  lastUsedAt?: string;
}

export interface KeyProvider {
  kind: 'keychain' | 'file';
  get(): string | null;
  set(key: string): void;
}

/** The package's first name. Changing it would orphan the key of everyone already logged in. */
const SERVICE = 'iran-jobs-mcp';
const ACCOUNT = 'session-encryption-key';

/** The OS keychain (macOS Keychain, Windows Credential Manager, Secret Service on Linux), if the optional module loads. */
export function keychainKeyProvider(): KeyProvider | null {
  try {
    const require = createRequire(import.meta.url);
    const { Entry } = require('@napi-rs/keyring') as typeof import('@napi-rs/keyring');
    const entry = new Entry(SERVICE, ACCOUNT);
    entry.getPassword(); // throws here if there is no usable keychain
    return { kind: 'keychain', get: () => entry.getPassword() ?? null, set: (k) => entry.setPassword(k) };
  } catch {
    return null;
  }
}

function fileKeyProvider(dir: string): KeyProvider {
  const file = join(dir, 'session.key');
  return {
    kind: 'file',
    get: () => (existsSync(file) ? readFileSync(file, 'utf8').trim() : null),
    set: (k) => {
      writeFileSync(file, k, { mode: 0o600 });
      chmodSync(file, 0o600);
    },
  };
}

const KEYCHAIN_GONE =
  'کلید رمزنگاری سشن‌ها در Keychain سیستم است ولی این اجرا به Keychain دسترسی ندارد (مثلاً از cron). برنامه را از یک launchd agent یا از ترمینال خودتان اجرا کنید، یا با KARJOO_KEY_STORAGE=file دوباره وصل شوید.';

/** Used when the key was made in the keychain but this process cannot reach it: fail clearly, never fall back to a new key. */
function unreachableKeychain(): KeyProvider {
  const fail = (): never => {
    throw new Error(KEYCHAIN_GONE);
  };
  return { kind: 'keychain', get: fail, set: fail };
}

const RECONNECT = 'سشن ذخیره‌شده خوانا نیست (شاید کلید عوض شده یا فایل خراب است). با connect_account دوباره وصل شوید.';

/** Sessions encrypted with AES-256-GCM; the key lives in the OS keychain, or in a 0600 file when there is none. */
export class SessionVault {
  readonly keyStorage: 'keychain' | 'file';
  private readonly dir: string;
  private readonly keys: KeyProvider;

  constructor(opts: { dir: string; keyProvider?: KeyProvider | 'auto' | 'file'; keychain?: () => KeyProvider | null }) {
    this.dir = opts.dir;
    mkdirSync(join(this.dir, 'sessions'), { recursive: true, mode: 0o700 });
    const p = opts.keyProvider ?? 'auto';
    this.keys = p === 'file' ? fileKeyProvider(this.dir) : p === 'auto' ? this.pick(opts.keychain ?? keychainKeyProvider) : p;
    this.keyStorage = this.keys.kind;
  }

  /** Where the key lives is decided once, when it is first made, and recorded so later runs never silently switch. */
  private pick(keychain: () => KeyProvider | null): KeyProvider {
    const marker = join(this.dir, 'key-storage');
    const recorded = existsSync(marker) ? readFileSync(marker, 'utf8').trim() : null;
    if (recorded === 'file' || (!recorded && existsSync(join(this.dir, 'session.key')))) return fileKeyProvider(this.dir);
    const kc = keychain();
    if (recorded === 'keychain') return kc ?? unreachableKeychain();
    return kc ?? fileKeyProvider(this.dir);
  }

  private key(create: boolean): Buffer | null {
    let k = this.keys.get();
    if (!k && create) {
      k = randomBytes(32).toString('base64');
      this.keys.set(k);
    }
    const marker = join(this.dir, 'key-storage');
    if (k && create && !existsSync(marker)) writeFileSync(marker, this.keys.kind, { mode: 0o600 });
    return k ? Buffer.from(k, 'base64') : null;
  }

  private file(site: AccountSite): string {
    return join(this.dir, 'sessions', `${site}.enc`);
  }

  save(session: SiteSession): void {
    const key = this.key(true)!;
    const iv = randomBytes(12);
    const c = createCipheriv('aes-256-gcm', key, iv);
    c.setAAD(Buffer.from(session.site));
    const data = Buffer.concat([c.update(JSON.stringify(session), 'utf8'), c.final()]);
    const box = { v: 1, iv: iv.toString('base64'), tag: c.getAuthTag().toString('base64'), data: data.toString('base64') };
    const file = this.file(session.site);
    writeFileSync(file, JSON.stringify(box), { mode: 0o600 });
    chmodSync(file, 0o600);
  }

  load(site: AccountSite): SiteSession | null {
    const file = this.file(site);
    if (!existsSync(file)) return null;
    const key = this.key(false);
    if (!key) throw new Error(RECONNECT);
    try {
      const box = JSON.parse(readFileSync(file, 'utf8'));
      const d = createDecipheriv('aes-256-gcm', key, Buffer.from(box.iv, 'base64'));
      d.setAAD(Buffer.from(site));
      d.setAuthTag(Buffer.from(box.tag, 'base64'));
      const plain = Buffer.concat([d.update(Buffer.from(box.data, 'base64')), d.final()]).toString('utf8');
      return JSON.parse(plain) as SiteSession;
    } catch {
      throw new Error(RECONNECT);
    }
  }

  remove(site: AccountSite): boolean {
    const file = this.file(site);
    if (!existsSync(file)) return false;
    rmSync(file);
    return true;
  }

  connectedSites(): AccountSite[] {
    const present = new Set(readdirSync(join(this.dir, 'sessions')).map((f) => f.replace(/\.enc$/, '')));
    return ACCOUNT_SITES.filter((s) => present.has(s));
  }
}
