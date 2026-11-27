import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import pg from 'pg';
import { config, DATA_DIR } from './config.js';

type Params = unknown[];
export interface Db {
  kind: 'sqlite' | 'pg';
  query<T = any>(sql: string, params?: Params): Promise<T[]>;
  all<T = any>(sql: string, params?: Params): Promise<T[]>;
  get<T = any>(sql: string, params?: Params): Promise<T | undefined>;
  run(sql: string, params?: Params): Promise<{ changes: number }>;
}

const norm = (p: Params = []) => p.map((v) => (v === undefined ? null : typeof v === 'boolean' ? (v ? 1 : 0) : v));

function makeSqlite(): Db {
  const file = path.join(DATA_DIR, 'chaincut.db');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const d = new DatabaseSync(file);
  d.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA busy_timeout=5000;');
  const api: Db = {
    kind: 'sqlite',
    async query(sql, params) { return d.prepare(sql).all(...(norm(params) as any[])) as any[]; },
    async all(sql, params) { return api.query(sql, params); },
    async get(sql, params) { return (d.prepare(sql).get(...(norm(params) as any[])) as any) ?? undefined; },
    async run(sql, params) { const r = d.prepare(sql).run(...(norm(params) as any[])); return { changes: Number(r.changes) }; },
  };
  return api;
}

function makePg(): Db {
  pg.types.setTypeParser(20, (v) => Number(v)); // bigint -> number
  const local = /localhost|127\.0\.0\.1/.test(config.databaseUrl);
  const pool = new pg.Pool({ connectionString: config.databaseUrl, ssl: local ? undefined : { rejectUnauthorized: false } });
  const toPg = (sql: string) => { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); };
  const api: Db = {
    kind: 'pg',
    async query(sql, params) { return (await pool.query(toPg(sql), norm(params))).rows; },
    async all(sql, params) { return api.query(sql, params); },
    async get(sql, params) { return (await api.query(sql, params))[0]; },
    async run(sql, params) { const r = await pool.query(toPg(sql), norm(params)); return { changes: r.rowCount ?? 0 }; },
  };
  return api;
}

export const db: Db = config.databaseUrl ? makePg() : makeSqlite();

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, wallet TEXT UNIQUE NOT NULL, email TEXT, email_verified INTEGER NOT NULL DEFAULT 0, name TEXT NOT NULL DEFAULT '', handle TEXT UNIQUE, city TEXT, bio TEXT, plan TEXT NOT NULL DEFAULT 'per_video', plan_renews_at TEXT, welcome_granted INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS auth_nonces(address TEXT NOT NULL, nonce TEXT NOT NULL, message TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS email_codes(email TEXT NOT NULL, code TEXT NOT NULL, expires_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL, description TEXT, status TEXT NOT NULL DEFAULT 'draft', extras TEXT NOT NULL DEFAULT '{}', input_sec DOUBLE PRECISION NOT NULL DEFAULT 0, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS clips(id TEXT PRIMARY KEY, project_id TEXT NOT NULL, kind TEXT NOT NULL, storage_key TEXT NOT NULL, name TEXT NOT NULL, duration_sec DOUBLE PRECISION NOT NULL DEFAULT 0, width INTEGER, height INTEGER, position INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY, project_id TEXT NOT NULL, kind TEXT NOT NULL, storage_key TEXT NOT NULL, name TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY, project_id TEXT, user_id TEXT, kind TEXT NOT NULL, version_n INTEGER, stage TEXT NOT NULL DEFAULT 'queued', progress DOUBLE PRECISION NOT NULL DEFAULT 0, stage_progress TEXT NOT NULL DEFAULT '[0,0,0]', error TEXT, input TEXT NOT NULL DEFAULT '{}', payment_tx TEXT, created_at TEXT NOT NULL, finished_at TEXT);
CREATE TABLE IF NOT EXISTS versions(id TEXT PRIMARY KEY, project_id TEXT NOT NULL, n INTEGER NOT NULL, video_key TEXT NOT NULL, preview_key TEXT NOT NULL, thumb_key TEXT NOT NULL, srt_key TEXT, vtt_key TEXT, edl TEXT NOT NULL, transcript TEXT NOT NULL, duration_sec DOUBLE PRECISION NOT NULL, changes_summary TEXT, created_at TEXT NOT NULL, UNIQUE(project_id, n));
CREATE TABLE IF NOT EXISTS shares(id TEXT PRIMARY KEY, project_id TEXT UNIQUE NOT NULL, slug TEXT UNIQUE NOT NULL, price_micro BIGINT NOT NULL DEFAULT 0, status TEXT NOT NULL, version_n INTEGER NOT NULL, round INTEGER NOT NULL DEFAULT 1, note TEXT, creator_note TEXT, client_name TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS comments(id TEXT PRIMARY KEY, share_id TEXT NOT NULL, version_n INTEGER NOT NULL, t_sec DOUBLE PRECISION, text TEXT NOT NULL, resolved INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS payments(id TEXT PRIMARY KEY, kind TEXT NOT NULL, user_id TEXT, share_id TEXT, amount_micro BIGINT NOT NULL DEFAULT 0, asset TEXT NOT NULL DEFAULT 'USDC', payer TEXT, pay_to TEXT, tx TEXT UNIQUE NOT NULL, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY, share_id TEXT, creator_id TEXT NOT NULL, rating INTEGER NOT NULL, text TEXT NOT NULL DEFAULT '', payer_name TEXT, payer_address TEXT NOT NULL, project_name TEXT NOT NULL, tx TEXT UNIQUE NOT NULL, seeded INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS briefs(id TEXT PRIMARY KEY, creator_id TEXT NOT NULL, name TEXT NOT NULL, email TEXT NOT NULL, what TEXT NOT NULL, budget TEXT, created_at TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT);
CREATE INDEX IF NOT EXISTS idx_projects_user ON projects(user_id);
CREATE INDEX IF NOT EXISTS idx_clips_project ON clips(project_id);
CREATE INDEX IF NOT EXISTS idx_jobs_project ON jobs(project_id);
CREATE INDEX IF NOT EXISTS idx_comments_share ON comments(share_id);
CREATE INDEX IF NOT EXISTS idx_reviews_creator ON reviews(creator_id);
`;

export async function migrate() {
  for (const stmt of SCHEMA.split(';').map((s) => s.trim()).filter(Boolean)) await db.run(stmt);
}
