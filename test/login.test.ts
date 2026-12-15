import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SessionVault, type KeyProvider } from '../src/auth/vault.ts';
import { LoginManager, type LoginBrowser, type BrowserCookie } from '../src/auth/login.ts';

function vault(): SessionVault {
  let k: string | null = null;
  const kp: KeyProvider = { kind: 'keychain', get: () => k, set: (v) => { k = v; } };
  return new SessionVault({ dir: mkdtempSync(join(tmpdir(), 'login-')), keyProvider: kp });
}
const NOW = new Date('2026-12-13T10:00:00Z');

/** A browser where the user "finishes logging in" after a number of polls. */
function fakeBrowser(opts: { loginAfterPolls: number; cookies: Record<string, BrowserCookie[]>; storage?: Record<string, string>; closeAfterPolls?: number }) {
  let polls = 0;
  let closed = false;
  const opened: string[] = [];
  const browser: LoginBrowser = {
    async cookies(url) {
      polls++;
      if (opts.closeAfterPolls && polls >= opts.closeAfterPolls) closed = true;
      return polls >= opts.loginAfterPolls ? (opts.cookies[new URL(url).host] ?? []) : [];
    },
    async localStorageItem(origin, key) {
      polls++;
      return polls >= opts.loginAfterPolls ? (opts.storage?.[`${origin}|${key}`] ?? null) : null;
    },
    isClosed: () => closed,
    async close() { closed = true; },
  };
  return { launcher: async (url: string) => { opened.push(url); return browser; }, opened, isClosed: () => closed };
}
const until = async (f: () => boolean) => { for (let i = 0; i < 500 && !f(); i++) await new Promise((r) => setTimeout(r, 2)); };
const ck = (name: string, value: string, domain: string, expires = 1900000000): BrowserCookie => ({ name, value, domain, path: '/', expires });

test('connecting returns at once, waits for the user, then saves only what is needed and closes the window', async () => {
  const v = vault();
  const tokenState = JSON.stringify({ authnResult: { access_token: 'TOK' }, access_token_expires_at: Date.parse('2026-12-14T10:00:00Z') });
  const b = fakeBrowser({
    loginAfterPolls: 3,
    cookies: { 'account.jobvision.ir': [ck('idsrv_v2', 'ID', 'account.jobvision.ir'), ck('idsrv.session', 'S', 'account.jobvision.ir', -1), ck('_ga', 'GA', '.jobvision.ir')] },
    storage: { 'https://jobvision.ir|CandidateClient_v2': tokenState },
  });
  const m = new LoginManager({ vault: v, launcher: b.launcher, pollMs: 1, timeoutMs: 5000, now: () => NOW });
  const first = await m.start('jobvision');
  assert.equal(first.state, 'waiting');
  assert.equal(b.opened[0], 'https://jobvision.ir/');
  assert.equal(v.load('jobvision'), null);
  await until(() => m.status('jobvision').state !== 'waiting');
  assert.equal(m.status('jobvision').state, 'connected');
  const s = v.load('jobvision')!;
  assert.deepEqual(s.cookies.map((c) => c.name), ['idsrv_v2', 'idsrv.session']);
  assert.equal(s.accessToken, 'TOK');
  assert.equal(s.accessTokenExpiresAt, '2026-12-14T10:00:00.000Z');
  assert.equal(s.connectedAt, NOW.toISOString());
  assert.equal(b.isClosed(), true);
});

test('for Jobinja only the long-lived remember cookie is kept', async () => {
  const v = vault();
  const b = fakeBrowser({ loginAfterPolls: 2, cookies: { 'jobinja.ir': [ck('remember_ab12', 'R', 'jobinja.ir'), ck('JSESSID', 'J', 'jobinja.ir', -1), ck('XSRF-TOKEN', 'X', 'jobinja.ir')] } });
  const m = new LoginManager({ vault: v, launcher: b.launcher, pollMs: 1, timeoutMs: 5000, now: () => NOW });
  await m.start('jobinja');
  assert.equal(b.opened[0], 'https://jobinja.ir/login/user');
  await until(() => m.status('jobinja').state !== 'waiting');
  assert.deepEqual(v.load('jobinja')!.cookies.map((c) => c.name), ['remember_ab12']);
});

test('closing the window before logging in is reported and nothing is saved', async () => {
  const v = vault();
  const b = fakeBrowser({ loginAfterPolls: 99, closeAfterPolls: 2, cookies: {} });
  const m = new LoginManager({ vault: v, launcher: b.launcher, pollMs: 1, timeoutMs: 5000, now: () => NOW });
  await m.start('jobinja');
  await until(() => m.status('jobinja').state !== 'waiting');
  assert.equal(m.status('jobinja').state, 'failed');
  assert.match(m.status('jobinja').message, /بسته/);
  assert.equal(v.load('jobinja'), null);
});

test('waiting too long gives up, closes the window and says so', async () => {
  const b = fakeBrowser({ loginAfterPolls: 1e9, cookies: {} });
  const m = new LoginManager({ vault: vault(), launcher: b.launcher, pollMs: 1, timeoutMs: 20, now: () => NOW });
  await m.start('jobinja');
  await until(() => m.status('jobinja').state !== 'waiting');
  assert.equal(m.status('jobinja').state, 'failed');
  assert.match(m.status('jobinja').message, /دقیقه|وقت/);
  assert.equal(b.isClosed(), true);
});

test('when no browser can be opened, the message says what to install', async () => {
  const m = new LoginManager({ vault: vault(), launcher: async () => { throw new Error('chrome not found'); }, pollMs: 1, timeoutMs: 50, now: () => NOW });
  const r = await m.start('jobvision');
  assert.equal(r.state, 'failed');
  assert.match(r.message, /Chrome|Edge/);
});

test('asking again while a window is already open does not open a second one', async () => {
  const b = fakeBrowser({ loginAfterPolls: 1e9, cookies: {} });
  const m = new LoginManager({ vault: vault(), launcher: b.launcher, pollMs: 5, timeoutMs: 5000, now: () => NOW });
  await m.start('jobinja');
  const again = await m.start('jobinja');
  assert.equal(again.state, 'waiting');
  assert.equal(b.opened.length, 1);
  await m.cancel('jobinja');
});
