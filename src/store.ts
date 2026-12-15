import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CanonicalJob, Profile, SearchQuery } from './types.ts';
import { dataDir } from './env.ts';

export function defaultDbPath(): string {
  return join(dataDir(), 'data.db');
}

/** Local state: jobs already seen, the user's profile, saved searches. Nothing here leaves the machine. */
export class Store {
  private readonly db: DatabaseSync;

  constructor(path: string = defaultDbPath()) {
    if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    this.db = new DatabaseSync(path);
    // The profile, drafts and job history are personal: owner-only, also for a file made by an older version.
    if (path !== ':memory:') chmodSync(path, 0o600);
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS jobs (
        site TEXT NOT NULL, site_job_id TEXT NOT NULL, dedupe_key TEXT NOT NULL,
        first_seen TEXT NOT NULL, last_seen TEXT NOT NULL, json TEXT NOT NULL,
        PRIMARY KEY (site, site_job_id)
      );
      CREATE INDEX IF NOT EXISTS jobs_first_seen ON jobs (first_seen);
      CREATE TABLE IF NOT EXISTS profile (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL, updated_at TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS searches (name TEXT PRIMARY KEY, json TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS runs (at TEXT NOT NULL, new_jobs INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS drafts (
        id TEXT PRIMARY KEY, site TEXT NOT NULL, job_id TEXT NOT NULL, json TEXT NOT NULL, status TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS account_items (
        site TEXT NOT NULL, kind TEXT NOT NULL, id TEXT NOT NULL, value TEXT NOT NULL, first_seen TEXT NOT NULL, updated_at TEXT NOT NULL,
        PRIMARY KEY (site, kind, id)
      );
    `);
  }

  /** Stores the jobs and returns the ones seen for the first time. */
  recordJobs(jobs: CanonicalJob[], nowIso: string = new Date().toISOString()): CanonicalJob[] {
    const exists = this.db.prepare('SELECT 1 FROM jobs WHERE site = ? AND site_job_id = ?');
    const insert = this.db.prepare('INSERT INTO jobs (site, site_job_id, dedupe_key, first_seen, last_seen, json) VALUES (?, ?, ?, ?, ?, ?)');
    const touch = this.db.prepare('UPDATE jobs SET last_seen = ?, json = ? WHERE site = ? AND site_job_id = ?');
    const fresh: CanonicalJob[] = [];
    this.db.exec('BEGIN');
    try {
      for (const job of jobs) {
        const json = JSON.stringify(job);
        if (exists.get(job.site, job.siteJobId)) touch.run(nowIso, json, job.site, job.siteJobId);
        else {
          insert.run(job.site, job.siteJobId, job.dedupeKey, nowIso, nowIso, json);
          fresh.push(job);
        }
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return fresh;
  }

  hasJobsFrom(site: string): boolean {
    return this.db.prepare('SELECT 1 AS x FROM jobs WHERE site = ? LIMIT 1').get(site) !== undefined;
  }

  /** Jobs first seen at or after the given time. Inclusive, so the time of a run returns what that run found. */
  newJobsSince(sinceIso: string, limit = 200): CanonicalJob[] {
    const rows = this.db.prepare('SELECT json FROM jobs WHERE first_seen >= ? ORDER BY first_seen DESC, rowid ASC LIMIT ?').all(sinceIso, limit);
    return rows.map((r) => JSON.parse(String(r.json)) as CanonicalJob);
  }

  saveProfile(profile: Profile, nowIso: string = new Date().toISOString()): void {
    this.db.prepare('INSERT INTO profile (id, json, updated_at) VALUES (1, ?, ?) ON CONFLICT (id) DO UPDATE SET json = excluded.json, updated_at = excluded.updated_at').run(JSON.stringify(profile), nowIso);
  }

  getProfile(): Profile | null {
    const row = this.db.prepare('SELECT json FROM profile WHERE id = 1').get();
    return row ? (JSON.parse(String(row.json)) as Profile) : null;
  }

  saveSearch(name: string, query: SearchQuery): void {
    this.db.prepare('INSERT INTO searches (name, json) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET json = excluded.json').run(name, JSON.stringify(query));
  }

  listSearches(): Array<{ name: string; query: SearchQuery }> {
    return this.db.prepare('SELECT name, json FROM searches ORDER BY name').all().map((r) => ({ name: String(r.name), query: JSON.parse(String(r.json)) as SearchQuery }));
  }

  deleteSearch(name: string): boolean {
    return Number(this.db.prepare('DELETE FROM searches WHERE name = ?').run(name).changes) > 0;
  }

  recordRun(atIso: string, newJobs: number): void {
    this.db.prepare('INSERT INTO runs (at, new_jobs) VALUES (?, ?)').run(atIso, newJobs);
  }

  lastRunAt(): string | null {
    const row = this.db.prepare('SELECT max(at) AS at FROM runs').get();
    return row?.at ? String(row.at) : null;
  }

  /**
   * Remembers account items (notifications, applications) and reports which are new and whose value changed
   * since the previous call. Only ids and short values are kept, never message text.
   */
  trackAccountItems(site: string, kind: string, items: Array<{ id: string; value: string }>, nowIso: string = new Date().toISOString()): { newIds: string[]; changed: Array<{ id: string; from: string; to: string }> } {
    const get = this.db.prepare('SELECT value FROM account_items WHERE site = ? AND kind = ? AND id = ?');
    const insert = this.db.prepare('INSERT INTO account_items (site, kind, id, value, first_seen, updated_at) VALUES (?, ?, ?, ?, ?, ?)');
    const update = this.db.prepare('UPDATE account_items SET value = ?, updated_at = ? WHERE site = ? AND kind = ? AND id = ?');
    const newIds: string[] = [];
    const changed: Array<{ id: string; from: string; to: string }> = [];
    this.db.exec('BEGIN');
    try {
      for (const it of items) {
        const row = get.get(site, kind, it.id);
        if (!row) {
          insert.run(site, kind, it.id, it.value, nowIso, nowIso);
          newIds.push(it.id);
        } else if (String(row.value) !== it.value) {
          update.run(it.value, nowIso, site, kind, it.id);
          changed.push({ id: it.id, from: String(row.value), to: it.value });
        }
      }
      this.db.exec('COMMIT');
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
    return { newIds, changed };
  }

  /** Ids of tracked items first seen at or after a time. */
  accountItemsSince(site: string, kind: string, sinceIso: string): Set<string> {
    const rows = this.db.prepare('SELECT id FROM account_items WHERE site = ? AND kind = ? AND first_seen >= ?').all(site, kind, sinceIso);
    return new Set(rows.map((r) => String(r.id)));
  }

  saveDraft(d: { id: string; site: string; jobId: string; status: string; createdAt: string }, json: unknown, nowIso: string): void {
    this.db
      .prepare('INSERT INTO drafts (id, site, job_id, json, status, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO UPDATE SET json = excluded.json, status = excluded.status, updated_at = excluded.updated_at')
      .run(d.id, d.site, d.jobId, JSON.stringify(json), d.status, d.createdAt, nowIso);
  }

  getDraft<T>(id: string): T | null {
    const row = this.db.prepare('SELECT json FROM drafts WHERE id = ?').get(id);
    return row ? (JSON.parse(String(row.json)) as T) : null;
  }

  listDrafts<T>(statuses: string[]): T[] {
    const marks = statuses.map(() => '?').join(', ');
    return this.db.prepare(`SELECT json FROM drafts WHERE status IN (${marks}) ORDER BY created_at`).all(...statuses).map((r) => JSON.parse(String(r.json)) as T);
  }

  close(): void {
    this.db.close();
  }
}
