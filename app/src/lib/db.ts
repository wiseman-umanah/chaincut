// Local SQLite: kv (api url, cached Me/config, flags), projects cache (instant / offline lists) and the new-project draft.
import * as SQLite from 'expo-sqlite';
import type { ProjectSummary } from '../api/types';

let dbp: Promise<SQLite.SQLiteDatabase> | null = null;

export function db(): Promise<SQLite.SQLiteDatabase> {
  if (!dbp) {
    dbp = (async () => {
      const d = await SQLite.openDatabaseAsync('chaincut.db');
      await d.execAsync(`
        PRAGMA journal_mode = WAL;
        CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY NOT NULL, value TEXT);
        CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY NOT NULL, json TEXT NOT NULL, updated_at TEXT);
        CREATE TABLE IF NOT EXISTS draft (id INTEGER PRIMARY KEY CHECK (id = 1), json TEXT NOT NULL, updated_at TEXT);
      `);
      return d;
    })();
  }
  return dbp;
}

export async function kvGet<T = string>(key: string): Promise<T | null> {
  try {
    const row = await (await db()).getFirstAsync<{ value: string }>('SELECT value FROM kv WHERE key = ?', key);
    return row ? (JSON.parse(row.value) as T) : null;
  } catch { return null; }
}
export async function kvSet(key: string, value: unknown) {
  try { await (await db()).runAsync('INSERT OR REPLACE INTO kv (key, value) VALUES (?, ?)', key, JSON.stringify(value)); } catch { /* cache only */ }
}
export async function kvDel(key: string) {
  try { await (await db()).runAsync('DELETE FROM kv WHERE key = ?', key); } catch { /* ignore */ }
}

export async function cacheProjects(list: ProjectSummary[]) {
  try {
    const d = await db();
    await d.withTransactionAsync(async () => {
      await d.runAsync('DELETE FROM projects');
      for (const p of list) await d.runAsync('INSERT OR REPLACE INTO projects (id, json, updated_at) VALUES (?, ?, ?)', p.id, JSON.stringify(p), p.updatedAt);
    });
  } catch { /* ignore */ }
}
export async function readCachedProjects(): Promise<ProjectSummary[]> {
  try {
    const rows = await (await db()).getAllAsync<{ json: string }>('SELECT json FROM projects ORDER BY updated_at DESC');
    return rows.map((r) => JSON.parse(r.json));
  } catch { return []; }
}

// ---- new-project draft (survives restarts until uploaded) ----
export interface LocalFile { name: string; uri: string; mime?: string }
export interface DraftClip { key: string; uri: string; name: string; kind: 'video' | 'photo'; durationSec: number; remoteId?: string; thumb?: string }
export interface LocalExtras {
  audio?: { mood: 'Uplifting' | 'Calm' | 'Cinematic' | 'Punchy' | 'None'; sfx: boolean; files: LocalFile[] };
  look?: { strength: number; lut: LocalFile | null; shot: LocalFile | null };
  effects?: { on: { zoom: boolean; push: boolean; shake: boolean; dissolve: boolean; grain: boolean }; density: 'Low' | 'Medium' | 'High' };
  stickers?: { auto: boolean; tags: string[]; uploads: (LocalFile & { kind: 'image' | 'video' })[] };
  note?: { text: string };
}
export interface Draft {
  name: string; description: string; clips: DraftClip[]; extras: LocalExtras;
  projectId?: string;        // set once created on the server (resume after a failed upload)
  uploadedAssets?: string[]; // asset keys already uploaded
}
export const emptyDraft = (): Draft => ({ name: '', description: '', clips: [], extras: {} });

export async function readDraft(): Promise<Draft | null> {
  try {
    const row = await (await db()).getFirstAsync<{ json: string }>('SELECT json FROM draft WHERE id = 1');
    return row ? (JSON.parse(row.json) as Draft) : null;
  } catch { return null; }
}
export async function saveDraft(d: Draft) {
  try { await (await db()).runAsync('INSERT OR REPLACE INTO draft (id, json, updated_at) VALUES (1, ?, ?)', JSON.stringify(d), new Date().toISOString()); } catch { /* ignore */ }
}
export async function clearDraft() {
  try { await (await db()).runAsync('DELETE FROM draft WHERE id = 1'); } catch { /* ignore */ }
}
