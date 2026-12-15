import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fixture } from './helpers.ts';
import { HttpClient } from '../src/http.ts';
import { Store } from '../src/store.ts';
import { JobsService } from '../src/service.ts';
import { AccountService } from '../src/account/service.ts';
import { SessionVault, type KeyProvider } from '../src/auth/vault.ts';
import { runDaily } from '../src/daily.ts';
import type { FetchLike } from '../src/types.ts';

test('with no saved search, the daily run still reports the connected accounts', async () => {
  let k: string | null = null;
  const kp: KeyProvider = { kind: 'keychain', get: () => k, set: (v) => { k = v; } };
  const vault = new SessionVault({ dir: mkdtempSync(join(tmpdir(), 'daily-')), keyProvider: kp });
  vault.save({ site: 'jobinja', cookies: [{ name: 'remember_x', value: 'R', domain: 'jobinja.ir', path: '/', expires: 0 }], connectedAt: 'x' });
  const fetchImpl: FetchLike = async (url) =>
    url.includes('notifications/employee')
      ? new Response(fixture('account/jb-notifications.json'), { status: 200, headers: { 'content-type': 'application/json' } })
      : url.includes('/jobs/applied')
        ? new Response(fixture('account/jb-applied.html'), { status: 200, headers: { 'content-type': 'text/html' } })
        : new Response('nf', { status: 404 });
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  const store = new Store(':memory:');
  const r = await runDaily(new JobsService({ http, store }), new AccountService({ http, store, vault }));
  assert.equal(r.jobs, null);
  assert.match(r.jobsSkipped!, /saved_searches/);
  assert.equal(r.accounts[0]!.newNotifications.length, 2);
  assert.match(r.markdown, /حساب‌های شما/);
  assert.match(r.markdown, /جست‌وجوی ذخیره‌شده/);
  assert.equal(r.failed, false);
});
