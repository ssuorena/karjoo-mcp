import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { HttpClient } from '../src/http.ts';
import { SessionVault, type KeyProvider, type SiteSession } from '../src/auth/vault.ts';
import { JobvisionAccount, JobinjaAccount, SessionExpiredError, NotConnectedError } from '../src/auth/clients.ts';
import type { FetchLike } from '../src/types.ts';

const NOW = new Date('2026-12-13T10:00:00Z');
function vault(): SessionVault {
  let k: string | null = null;
  const kp: KeyProvider = { kind: 'keychain', get: () => k, set: (v) => { k = v; } };
  return new SessionVault({ dir: mkdtempSync(join(tmpdir(), 'acct-')), keyProvider: kp });
}
function jv(expiresAt: string, token = 'OLD-TOKEN'): SiteSession {
  return {
    site: 'jobvision',
    cookies: [
      { name: 'idsrv_v2', value: 'IDSRV', domain: 'account.jobvision.ir', path: '/', expires: 1900000000 },
      { name: '_ga', value: 'GA', domain: '.jobvision.ir', path: '/', expires: 1900000000 },
    ],
    accessToken: token,
    accessTokenExpiresAt: expiresAt,
    connectedAt: '2026-12-12T10:00:00Z',
  };
}
type Call = { url: string; headers: Record<string, string>; redirect?: string };
function fake(handler: (url: string, call: Call) => Response) {
  const calls: Call[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    const call = { url: String(url), headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])), redirect: init?.redirect };
    calls.push(call);
    return handler(String(url), call);
  };
  return { http: new HttpClient({ fetchImpl, minIntervalMs: 0 }), calls };
}
const ok = (data: unknown) => new Response(JSON.stringify({ isSuccess: true, statusCode: 0, message: 'ok', data }), { status: 200, headers: { 'content-type': 'application/json' } });
const renewed = (token: string) => new Response('', { status: 302, headers: { location: `https://jobvision.ir/silent-renew.html#id_token=x&access_token=${token}&token_type=Bearer&expires_in=86400&scope=openid` } });

test('a fresh Jobvision token is used as is, sent only to the API host', async () => {
  const v = vault();
  v.save(jv('2026-12-13T20:00:00Z'));
  const { http, calls } = fake(() => ok({ faCv: 100 }));
  const acct = new JobvisionAccount({ http, vault: v, now: () => NOW });
  assert.deepEqual(await acct.api('GET', 'Cv/CompletionPercentage'), { faCv: 100 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0]!.headers.authorization, 'Bearer OLD-TOKEN');
  assert.equal(calls[0]!.headers.cookie, undefined);
});

test('a token about to expire is renewed silently with the saved login cookie, and the new one is saved', async () => {
  const v = vault();
  v.save(jv('2026-12-13T10:05:00Z'));
  const { http, calls } = fake((url) => (url.includes('connect/authorize') ? renewed('NEW-TOKEN') : ok({ faCv: 1 })));
  const acct = new JobvisionAccount({ http, vault: v, now: () => NOW });
  await acct.api('GET', 'Cv/CompletionPercentage');
  const renew = calls[0]!;
  const u = new URL(renew.url);
  assert.equal(u.host, 'account.jobvision.ir');
  assert.equal(u.searchParams.get('prompt'), 'none');
  assert.equal(u.searchParams.get('client_id'), 'JobVisionAngularClient');
  assert.equal(renew.redirect, 'manual');
  assert.equal(renew.headers.cookie, 'idsrv_v2=IDSRV');
  assert.equal(renew.headers.authorization, undefined);
  assert.equal(calls[1]!.headers.authorization, 'Bearer NEW-TOKEN');
  const saved = v.load('jobvision')!;
  assert.equal(saved.accessToken, 'NEW-TOKEN');
  assert.equal(saved.accessTokenExpiresAt, '2026-12-14T10:00:00.000Z');
});

test('when the site asks for a login again, the error says to reconnect and leaks nothing', async () => {
  const v = vault();
  v.save(jv('2026-12-13T09:00:00Z'));
  const { http } = fake(() => new Response('', { status: 302, headers: { location: 'https://jobvision.ir/silent-renew.html#error=login_required&state=s' } }));
  const acct = new JobvisionAccount({ http, vault: v, now: () => NOW });
  await assert.rejects(() => acct.api('GET', 'x'), (e: Error) => e instanceof SessionExpiredError && e.message.includes('connect_account') && !e.message.includes('IDSRV'));
});

test('a 401 from the API triggers one renewal and one retry, then gives up', async () => {
  const v = vault();
  v.save(jv('2026-12-13T20:00:00Z'));
  let apiCalls = 0;
  const { http } = fake((url) => {
    if (url.includes('connect/authorize')) return renewed('NEW-TOKEN');
    apiCalls++;
    return new Response('', { status: 401 });
  });
  const acct = new JobvisionAccount({ http, vault: v, now: () => NOW });
  await assert.rejects(() => acct.api('GET', 'x'), SessionExpiredError);
  assert.equal(apiCalls, 2);
});

test('an API answer flagged as failed is an error, not empty data', async () => {
  const v = vault();
  v.save(jv('2026-12-13T20:00:00Z'));
  const { http } = fake(() => new Response(JSON.stringify({ isSuccess: false, message: 'خطای سرور' }), { status: 400 }));
  const acct = new JobvisionAccount({ http, vault: v, now: () => NOW });
  await assert.rejects(() => acct.api('POST', 'x', {}), /خطای سرور/);
});

test('with no saved session the error says how to connect', async () => {
  const { http } = fake(() => ok({}));
  await assert.rejects(() => new JobvisionAccount({ http, vault: vault(), now: () => NOW }).api('GET', 'x'), (e: Error) => e instanceof NotConnectedError && e.message.includes('connect_account'));
});

const jbSession: SiteSession = {
  site: 'jobinja',
  cookies: [{ name: 'remember_abc', value: 'REMEMBER', domain: 'jobinja.ir', path: '/', expires: 1900000000 }],
  connectedAt: '2026-12-12T10:00:00Z',
};

test('Jobinja pages are read with the saved cookie, sent only to jobinja.ir, without following redirects', async () => {
  const v = vault();
  v.save(jbSession);
  const { http, calls } = fake(() => new Response('<html>ok</html>', { status: 200 }));
  const acct = new JobinjaAccount({ http, vault: v });
  assert.equal(await acct.page('/jobs/applied'), '<html>ok</html>');
  assert.equal(calls[0]!.url, 'https://jobinja.ir/jobs/applied');
  assert.equal(calls[0]!.headers.cookie, 'remember_abc=REMEMBER');
  assert.equal(calls[0]!.redirect, 'manual');
});

test('a redirect to the Jobinja login page means the session expired, not an empty list', async () => {
  const v = vault();
  v.save(jbSession);
  const { http } = fake(() => new Response('', { status: 302, headers: { location: 'https://jobinja.ir/login/user' } }));
  await assert.rejects(() => new JobinjaAccount({ http, vault: v }).page('/jobs/applied'), SessionExpiredError);
});

test('Jobinja JSON endpoints are asked for JSON and parsed', async () => {
  const v = vault();
  v.save(jbSession);
  const { http, calls } = fake(() => new Response('{"total":0,"data":[]}', { status: 200, headers: { 'content-type': 'application/json' } }));
  assert.deepEqual(await new JobinjaAccount({ http, vault: v }).json('/api/v10/notifications/employee'), { total: 0, data: [] });
  assert.equal(calls[0]!.headers['x-requested-with'], 'XMLHttpRequest');
});
