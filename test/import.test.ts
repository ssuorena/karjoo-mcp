import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture } from './helpers.ts';
import { parseCookieInput } from '../src/auth/import.ts';
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { SessionVault, type KeyProvider } from '../src/auth/vault.ts';
import { AccountService } from '../src/account/service.ts';
import type { FetchLike } from '../src/types.ts';

test('a single name=value pair is read', () => {
  assert.deepEqual(parseCookieInput('jobinja', ' remember_web_59ba=abc%7C123 \n').map((c) => [c.name, c.value]), [['remember_web_59ba', 'abc%7C123']]);
});

test('a whole Cookie header keeps only the login cookie', () => {
  const r = parseCookieInput('jobinja', 'XSRF-TOKEN=x; jobinja_session=s; remember_web_59ba=R1; _ga=g');
  assert.deepEqual(r.map((c) => c.name), ['remember_web_59ba']);
  assert.equal(r[0]!.domain, 'jobinja.ir');
});

test('a row copied from the DevTools cookie table is read', () => {
  const r = parseCookieInput('jobinja', 'remember_web_59ba\tR2\tjobinja.ir\t/\t2027-11-20T10:00:00.000Z\t300\t✓\t✓\tLax');
  assert.equal(r[0]!.value, 'R2');
  assert.equal(r[0]!.expires, Date.parse('2027-11-20T10:00:00.000Z') / 1000);
});

test('for Jobvision only the idsrv cookies are kept, for account.jobvision.ir', () => {
  const r = parseCookieInput('jobvision', 'idsrv_v2=A; idsrv.session=B; other=C');
  assert.deepEqual(r.map((c) => [c.name, c.domain]), [['idsrv_v2', 'account.jobvision.ir'], ['idsrv.session', 'account.jobvision.ir']]);
});

test('input without the login cookie is refused with what to copy', () => {
  assert.throws(() => parseCookieInput('jobinja', '_ga=1; XSRF-TOKEN=2'), /remember_/);
  assert.throws(() => parseCookieInput('jobvision', ''), /idsrv/);
});

function setup(appliedStatus: number) {
  let k: string | null = null;
  const kp: KeyProvider = { kind: 'keychain', get: () => k, set: (v) => { k = v; } };
  const vault = new SessionVault({ dir: mkdtempSync(join(tmpdir(), 'imp-')), keyProvider: kp });
  const fetchImpl: FetchLike = async (url) =>
    url.includes('/jobs/applied')
      ? appliedStatus === 200
        ? new Response(fixture('account/jb-applied.html'), { status: 200, headers: { 'content-type': 'text/html' } })
        : new Response('', { status: 302, headers: { location: 'https://jobinja.ir/login/user' } })
      : new Response('nf', { status: 404 });
  const service = new AccountService({ http: new HttpClient({ fetchImpl, minIntervalMs: 0 }), store: new Store(':memory:'), vault, now: () => new Date('2026-12-13T10:00:00Z') });
  return { service, vault };
}

test('an imported cookie is saved only after a test request shows it is logged in', async () => {
  const { service, vault } = setup(200);
  const r = await service.importSession('jobinja', 'remember_web_59ba=R1');
  assert.equal(r.connected, true);
  assert.equal(vault.load('jobinja')!.cookies[0]!.value, 'R1');
});

test('a cookie that does not log in is not kept', async () => {
  const { service, vault } = setup(302);
  await assert.rejects(() => service.importSession('jobinja', 'remember_web_59ba=OLD'), /وارد|منقضی|connect_account/);
  assert.equal(vault.load('jobinja'), null);
});

test('a Jobvision import is checked by minting a token from the cookie', async () => {
  let k: string | null = null;
  const kp: KeyProvider = { kind: 'keychain', get: () => k, set: (v) => { k = v; } };
  const vault = new SessionVault({ dir: mkdtempSync(join(tmpdir(), 'impjv-')), keyProvider: kp });
  const asked: string[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    asked.push(`${url.split('?')[0]} ${new Headers(init?.headers).get('cookie') ?? ''}`);
    return new Response('', { status: 302, headers: { location: 'https://jobvision.ir/silent-renew.html#access_token=NEW&expires_in=86400&token_type=Bearer' } });
  };
  const service = new AccountService({ http: new HttpClient({ fetchImpl, minIntervalMs: 0 }), store: new Store(':memory:'), vault, now: () => new Date('2026-12-13T10:00:00Z') });
  await service.importSession('jobvision', 'idsrv_v2=A; idsrv.session=B');
  assert.match(asked[0]!, /account\.jobvision\.ir\/connect\/authorize idsrv_v2=A; idsrv\.session=B/);
  assert.equal(vault.load('jobvision')!.accessToken, 'NEW');
});

test('for Jobinja the value alone is enough; the cookie name is the same for everyone', () => {
  const r = parseCookieInput('jobinja', 'eyJpdiI6IkFCQyIsInZhbHVlIjoiWFlaIn0%3D\n');
  assert.deepEqual(r.map((c) => [c.name, c.value]), [['remember_82e5d2c56bdd0811318f0cf078b78bfc', 'eyJpdiI6IkFCQyIsInZhbHVlIjoiWFlaIn0%3D']]);
});

test('a value copied URL-decoded (ending in "=") is still taken as the value', () => {
  assert.equal(parseCookieInput('jobinja', 'eyJpdiI6IkFCQyJ9=')[0]!.value, 'eyJpdiI6IkFCQyJ9=');
});
