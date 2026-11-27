import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import type { Request, Response } from 'express';
import { config, DATA_DIR } from './config.js';
import { currentBase } from './util.js';

const MIME: Record<string, string> = {
  '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.m4v': 'video/mp4', '.webm': 'video/webm', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.webp': 'image/webp', '.srt': 'application/x-subrip', '.vtt': 'text/vtt', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4',
  '.wav': 'audio/wav', '.aac': 'audio/aac', '.cube': 'text/plain', '.json': 'application/json',
};
export const mimeFor = (key: string) => MIME[path.extname(key).toLowerCase()] ?? 'application/octet-stream';

export interface StatInfo { size: number; contentType: string }
export interface Storage {
  kind: 'local' | 'supabase';
  putFile(key: string, localPath: string, move?: boolean): Promise<void>;
  putBuffer(key: string, data: Buffer): Promise<void>;
  stat(key: string): Promise<StatInfo | null>;
  /** Stream bytes [start, end] inclusive; omit for whole object. */
  stream(key: string, range?: { start: number; end: number }): Promise<Readable>;
  delete(key: string): Promise<void>;
  /** Make the object available on local disk (cached download for remote storage). */
  localPath(key: string): Promise<string>;
}

class LocalStorage implements Storage {
  kind = 'local' as const;
  dir = path.join(DATA_DIR, 'files');
  constructor() { fs.mkdirSync(this.dir, { recursive: true }); }
  private p(key: string) {
    const full = path.resolve(this.dir, key);
    if (!full.startsWith(this.dir + path.sep)) throw new Error('bad key');
    return full;
  }
  async putFile(key: string, localPath: string, move = false) {
    const dest = this.p(key);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    if (move) {
      try { await fsp.rename(localPath, dest); return; } catch { /* cross-device */ }
      await fsp.copyFile(localPath, dest); await fsp.unlink(localPath).catch(() => {});
    } else await fsp.copyFile(localPath, dest);
  }
  async putBuffer(key: string, data: Buffer) {
    const dest = this.p(key);
    await fsp.mkdir(path.dirname(dest), { recursive: true });
    await fsp.writeFile(dest, data);
  }
  async stat(key: string) {
    try { const s = await fsp.stat(this.p(key)); return { size: s.size, contentType: mimeFor(key) }; } catch { return null; }
  }
  async stream(key: string, range?: { start: number; end: number }) { return fs.createReadStream(this.p(key), range); }
  async delete(key: string) { await fsp.unlink(this.p(key)).catch(() => {}); }
  async localPath(key: string) { return this.p(key); }
}

class SupabaseStorage implements Storage {
  kind = 'supabase' as const;
  cache = path.join(DATA_DIR, 'cache');
  constructor() { fs.mkdirSync(this.cache, { recursive: true }); }
  private url(key: string) { return `${config.supabaseUrl}/storage/v1/object/${config.supabaseBucket}/${key.split('/').map(encodeURIComponent).join('/')}`; }
  private h(extra: Record<string, string> = {}) { return { Authorization: `Bearer ${config.supabaseKey}`, apikey: config.supabaseKey, ...extra }; }
  async ensureBucket() {
    const r = await fetch(`${config.supabaseUrl}/storage/v1/bucket`, {
      method: 'POST', headers: this.h({ 'content-type': 'application/json' }),
      body: JSON.stringify({ id: config.supabaseBucket, name: config.supabaseBucket, public: false }),
    });
    if (!r.ok && r.status !== 409 && !(await r.text()).includes('already exists')) console.warn('[storage] bucket create failed', r.status);
  }
  async putFile(key: string, localPath: string, move = false) {
    const st = await fsp.stat(localPath);
    const body = Readable.toWeb(fs.createReadStream(localPath)) as any;
    const r = await fetch(this.url(key), {
      method: 'POST', body, duplex: 'half',
      headers: this.h({ 'content-type': mimeFor(key), 'content-length': String(st.size), 'x-upsert': 'true' }),
    } as any);
    if (!r.ok) throw new Error(`Supabase upload failed (${r.status}): ${(await r.text()).slice(0, 200)}`);
    if (move) await fsp.unlink(localPath).catch(() => {});
  }
  async putBuffer(key: string, data: Buffer) {
    const r = await fetch(this.url(key), { method: 'POST', body: data as any, headers: this.h({ 'content-type': mimeFor(key), 'x-upsert': 'true' }) });
    if (!r.ok) throw new Error(`Supabase upload failed (${r.status})`);
  }
  async stat(key: string) {
    const r = await fetch(this.url(key), { method: 'HEAD', headers: this.h() });
    if (!r.ok) return null;
    return { size: Number(r.headers.get('content-length') ?? 0), contentType: mimeFor(key) };
  }
  async stream(key: string, range?: { start: number; end: number }) {
    const r = await fetch(this.url(key), { headers: this.h(range ? { Range: `bytes=${range.start}-${range.end}` } : {}) });
    if (!r.ok || !r.body) throw new Error(`Supabase read failed (${r.status})`);
    return Readable.fromWeb(r.body as any);
  }
  async delete(key: string) { await fetch(this.url(key), { method: 'DELETE', headers: this.h() }).catch(() => {}); }
  async localPath(key: string) {
    const f = path.join(this.cache, crypto.createHash('sha1').update(key).digest('hex') + path.extname(key));
    if (fs.existsSync(f)) return f;
    const s = await this.stream(key);
    const tmp = f + '.part';
    await pipeline(s, fs.createWriteStream(tmp));
    await fsp.rename(tmp, f);
    return f;
  }
}

export const storage: Storage = config.supabaseUrl && config.supabaseKey ? new SupabaseStorage() : new LocalStorage();
export async function initStorage() {
  if (storage instanceof SupabaseStorage) await storage.ensureBucket();
}

// ---- signed URLs ----
const sign = (key: string, exp: number) => crypto.createHmac('sha256', config.jwtSecret).update(`${key}\n${exp}`).digest('hex');

export function signedPath(key: string, ttlSec = 86400): string {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `/files/${key.split('/').map(encodeURIComponent).join('/')}?sig=${sign(key, exp)}&exp=${exp}`;
}
/** Absolute URL based on the current request's origin (falls back to a root-relative path). */
export function fileUrl(key: string, ttlSec = 86400): string { return currentBase() + signedPath(key, ttlSec); }
export function fileUrlOrNull(key: string | null | undefined): string | null { return key ? fileUrl(key) : null; }

export async function serveFile(req: Request, res: Response) {
  const key = decodeURIComponent((req.params as any).splat ? [].concat((req.params as any).splat).join('/') : '');
  const sig = String(req.query.sig ?? ''); const exp = Number(req.query.exp ?? 0);
  const ok = sig.length === 64 && exp > Date.now() / 1000 && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(sign(key, exp)));
  if (!ok) { res.status(403).json({ error: { code: 'bad_signature', message: 'File link is invalid or expired' } }); return; }
  const st = await storage.stat(key);
  if (!st) { res.status(404).json({ error: { code: 'not_found', message: 'File not found' } }); return; }
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Content-Type', st.contentType);
  res.setHeader('Cache-Control', 'private, max-age=3600');
  if (req.query.download) res.setHeader('Content-Disposition', `attachment; filename="${path.basename(key)}"`);
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? ''));
  let start = 0; let end = st.size - 1; let status = 200;
  if (m && (m[1] || m[2])) {
    if (m[1] === '') { start = Math.max(0, st.size - Number(m[2])); }
    else { start = Number(m[1]); if (m[2]) end = Math.min(end, Number(m[2])); }
    if (start > end || start >= st.size) { res.status(416).setHeader('Content-Range', `bytes */${st.size}`).end(); return; }
    status = 206;
    res.setHeader('Content-Range', `bytes ${start}-${end}/${st.size}`);
  }
  res.status(status).setHeader('Content-Length', String(end - start + 1));
  if (req.method === 'HEAD') { res.end(); return; }
  const stream = await storage.stream(key, status === 206 || storage.kind === 'supabase' ? { start, end } : undefined);
  stream.on('error', () => res.destroy());
  res.on('close', () => stream.destroy());
  stream.pipe(res);
}
