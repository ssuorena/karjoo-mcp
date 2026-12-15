import { test } from 'node:test';
import assert from 'node:assert/strict';
import { HttpClient, HttpError } from '../src/http.ts';
import type { FetchLike } from '../src/types.ts';

function server(statuses: number[], body = '{"ok":true}') {
  const times: number[] = [];
  let i = 0;
  const fetchImpl: FetchLike = async () => {
    times.push(Date.now());
    const status = statuses[Math.min(i++, statuses.length - 1)]!;
    return new Response(body, { status });
  };
  return { fetchImpl, times };
}

test('two requests to one host are spaced by at least the minimum interval', async () => {
  const { fetchImpl, times } = server([200]);
  const http = new HttpClient({ fetchImpl, minIntervalMs: 60, retryDelayMs: 0 });
  await Promise.all([http.getText('https://a.test/1'), http.getText('https://a.test/2')]);
  assert.ok(times[1]! - times[0]! >= 55, `gap was ${times[1]! - times[0]!}ms`);
});

test('a server error is retried once and the second answer is used', async () => {
  const { fetchImpl, times } = server([500, 200]);
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  assert.deepEqual(await http.getJson('https://a.test/x'), { ok: true });
  assert.equal(times.length, 2);
});

test('a second server error is reported, not retried forever', async () => {
  const { fetchImpl, times } = server([500]);
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  await assert.rejects(() => http.getText('https://a.test/x'), (e: unknown) => e instanceof HttpError && e.status === 500);
  assert.equal(times.length, 2);
});

test('a refusal (403) is reported at once with no retry', async () => {
  const { fetchImpl, times } = server([403]);
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  await assert.rejects(() => http.getText('https://a.test/x'), /403.*refused/s);
  assert.equal(times.length, 1);
});

test('a cached GET is not requested again within its lifetime', async () => {
  const { fetchImpl, times } = server([200]);
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  await http.getText('https://a.test/x', { cacheTtlMs: 60_000 });
  await http.getText('https://a.test/x', { cacheTtlMs: 60_000 });
  await http.getText('https://a.test/x');
  assert.equal(times.length, 2);
});

test('an HTML page where JSON was expected is an error that names the host', async () => {
  const { fetchImpl } = server([200], '<html>blocked</html>');
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  await assert.rejects(() => http.getJson('https://a.test/x'), /a\.test did not return JSON/);
});

test('a failed request does not block the next one to the same host', async () => {
  const { fetchImpl } = server([403, 200]);
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  await assert.rejects(() => http.getText('https://a.test/x'));
  assert.equal(await http.getText('https://a.test/y'), '{"ok":true}');
});

test('a 404 from an endpoint is reported as a missing page, without claiming an ad expired', async () => {
  const { fetchImpl } = server([404], 'nf');
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  await assert.rejects(() => http.getText('https://a.test/api/x'), (e: Error) => e.message.includes('404') && !e.message.includes('آگهی'));
});

test('raw requests do not follow redirects and hand back status, headers and body', async () => {
  const seen: RequestInit[] = [];
  const fetchImpl: FetchLike = async (_url, init) => {
    seen.push(init ?? {});
    return new Response('', { status: 302, headers: { location: 'https://a.test/next#secret=1' } });
  };
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  const r = await http.raw('https://a.test/x', { headers: { cookie: 'k=v' } });
  assert.equal(r.status, 302);
  assert.equal(r.headers.get('location'), 'https://a.test/next#secret=1');
  assert.equal(seen[0]?.redirect, 'manual');
});

test('raw requests are never cached', async () => {
  const { fetchImpl, times } = server([200]);
  const http = new HttpClient({ fetchImpl, minIntervalMs: 0 });
  await http.raw('https://a.test/x');
  await http.raw('https://a.test/x');
  assert.equal(times.length, 2);
});
