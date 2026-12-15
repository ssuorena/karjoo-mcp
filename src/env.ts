import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

type Env = Record<string, string | undefined>;

/** A setting such as KARJOO_DATA_DIR. Up to 0.6 the package was called iran-jobs-mcp, so IRAN_JOBS_* still works. */
export function setting(name: 'DATA_DIR' | 'KEY_STORAGE' | 'USER_AGENT', env: Env = process.env): string | undefined {
  return env[`KARJOO_${name}`] ?? env[`IRAN_JOBS_${name}`];
}

/** Where the profile, logins and drafts live. A folder made under the old name stays in use, so nobody loses their data. */
export function dataDir(env: Env = process.env, home: string = homedir()): string {
  const chosen = setting('DATA_DIR', env);
  if (chosen) return chosen;
  const current = join(home, '.karjoo-mcp');
  const old = join(home, '.iran-jobs-mcp');
  return !existsSync(current) && existsSync(old) ? old : current;
}
