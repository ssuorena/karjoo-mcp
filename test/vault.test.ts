import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SessionVault, type KeyProvider, type SiteSession } from '../src/auth/vault.ts';

function memKey(initial: string | null = null): KeyProvider {
  let k = initial;
  return { kind: 'keychain', get: () => k, set: (v) => { k = v; } };
}
const SESSION: SiteSession = {
  site: 'jobvision',
  cookies: [{ name: 'idsrv_v2', value: 'COOKIE-SECRET-123', domain: 'account.jobvision.ir', path: '/', expires: 1900000000 }],
  accessToken: 'TOKEN-SECRET-456',
  accessTokenExpiresAt: '2026-12-14T10:00:00.000Z',
  connectedAt: '2026-12-13T10:00:00.000Z',
};

test('a saved session reads back the same', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-'));
  const v = new SessionVault({ dir, keyProvider: memKey() });
  v.save(SESSION);
  assert.deepEqual(v.load('jobvision'), SESSION);
});

test('the file on disk holds no cookie or token in plain text and only the owner can read it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-'));
  const v = new SessionVault({ dir, keyProvider: memKey() });
  v.save(SESSION);
  const file = join(dir, 'sessions', 'jobvision.enc');
  const bytes = readFileSync(file, 'utf8');
  assert.ok(!bytes.includes('COOKIE-SECRET-123') && !bytes.includes('TOKEN-SECRET-456'));
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test('a tampered file is refused with an instruction to reconnect', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-'));
  const v = new SessionVault({ dir, keyProvider: memKey() });
  v.save(SESSION);
  const file = join(dir, 'sessions', 'jobvision.enc');
  const box = JSON.parse(readFileSync(file, 'utf8'));
  box.data = Buffer.from('x'.repeat(40)).toString('base64');
  writeFileSync(file, JSON.stringify(box));
  assert.throws(() => v.load('jobvision'), /connect_account/);
});

test('a session saved under another key cannot be read', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-'));
  new SessionVault({ dir, keyProvider: memKey() }).save(SESSION);
  assert.throws(() => new SessionVault({ dir, keyProvider: memKey() }).load('jobvision'), /connect_account/);
});

test('no session gives null, and removing one deletes its file', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-'));
  const v = new SessionVault({ dir, keyProvider: memKey() });
  assert.equal(v.load('jobinja'), null);
  v.save(SESSION);
  assert.deepEqual(v.connectedSites(), ['jobvision']);
  assert.equal(v.remove('jobvision'), true);
  assert.equal(v.load('jobvision'), null);
  assert.deepEqual(readdirSync(join(dir, 'sessions')), []);
});

test('without a keychain the key goes to a file only the owner can read, and the vault says so', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-'));
  const v = new SessionVault({ dir, keyProvider: 'file' });
  v.save(SESSION);
  assert.equal(v.keyStorage, 'file');
  assert.equal(statSync(join(dir, 'session.key')).mode & 0o777, 0o600);
  assert.deepEqual(new SessionVault({ dir, keyProvider: 'file' }).load('jobvision'), SESSION);
});

test('when the key was made in the keychain and a later run cannot reach it, the error says so instead of asking to reconnect', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-kc-'));
  let k: string | null = null;
  const kc: KeyProvider = { kind: 'keychain', get: () => k, set: (v) => { k = v; } };
  new SessionVault({ dir, keyProvider: 'auto', keychain: () => kc }).save({ site: 'jobinja', cookies: [], connectedAt: 'x' });
  const cron = new SessionVault({ dir, keyProvider: 'auto', keychain: () => null });
  assert.throws(() => cron.load('jobinja'), /Keychain/);
  assert.throws(() => cron.save({ site: 'jobvision', cookies: [], connectedAt: 'x' }), /Keychain/);
  assert.equal(existsSync(join(dir, 'session.key')), false);
});

test('a vault that started with a key file keeps using it even when a keychain appears later', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-f-'));
  new SessionVault({ dir, keyProvider: 'auto', keychain: () => null }).save({ site: 'jobinja', cookies: [], connectedAt: 'x' });
  const kc: KeyProvider = { kind: 'keychain', get: () => null, set: () => { throw new Error('should not be used'); } };
  const later = new SessionVault({ dir, keyProvider: 'auto', keychain: () => kc });
  assert.equal(later.keyStorage, 'file');
  assert.equal(later.load('jobinja')!.connectedAt, 'x');
});

test('saving records where the key lives even when the keychain already held a key', () => {
  const dir = mkdtempSync(join(tmpdir(), 'vault-mk-'));
  const kc: KeyProvider = { kind: 'keychain', get: () => Buffer.alloc(32, 7).toString('base64'), set: () => {} };
  new SessionVault({ dir, keyProvider: 'auto', keychain: () => kc }).save({ site: 'jobinja', cookies: [], connectedAt: 'x' });
  assert.equal(readFileSync(join(dir, 'key-storage'), 'utf8'), 'keychain');
});
