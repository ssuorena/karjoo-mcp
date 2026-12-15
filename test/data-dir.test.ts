import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dataDir, setting } from '../src/env.ts';

const home = () => mkdtempSync(join(tmpdir(), 'kj-home-'));

test('a new user gets a folder under the current name', () => {
  const h = home();
  assert.equal(dataDir({}, h), join(h, '.karjoo-mcp'));
});

test('someone who used the package under its old name keeps their profile and logins', () => {
  const h = home();
  mkdirSync(join(h, '.iran-jobs-mcp'));
  assert.equal(dataDir({}, h), join(h, '.iran-jobs-mcp'));
  mkdirSync(join(h, '.karjoo-mcp'));
  assert.equal(dataDir({}, h), join(h, '.karjoo-mcp'), 'once the new folder exists it is the one in use');
});

test('settings are read under the new name first, then the old one', () => {
  assert.equal(dataDir({ KARJOO_DATA_DIR: '/a', IRAN_JOBS_DATA_DIR: '/b' }, home()), '/a');
  assert.equal(dataDir({ IRAN_JOBS_DATA_DIR: '/b' }, home()), '/b');
  assert.equal(setting('KEY_STORAGE', { IRAN_JOBS_KEY_STORAGE: 'file' }), 'file');
  assert.equal(setting('USER_AGENT', {}), undefined);
});
