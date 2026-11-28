import fs from 'node:fs/promises';
import path from 'node:path';
import express, { Router } from 'express';
import multer from 'multer';
import type { Extras } from '../../../shared/types.js';
import { config, DATA_DIR, toMicro } from '../config.js';
import { db } from '../db.js';
import { requireProfile } from '../auth.js';
import { ApiErr, bad, nid, nowIso, parseJson, slug6, str } from '../util.js';
import { storage } from '../storage.js';
import { probe } from '../media/ff.js';
import { enqueue, toJobStatus } from '../jobs.js';
import { assetView, boothFor, clipView, commentView, ownedProject, projectDetail, projectSummaries, shareView } from '../views.js';
import { gate } from '../x402.js';
import { treasury } from '../keys.js';

export const projects = Router();
const renderInFlight = new Set<string>();
projects.use(['/api/projects', '/api/jobs', '/api/comments', '/api/booth'], requireProfile);

const upload = multer({ dest: path.join(DATA_DIR, 'tmp'), limits: { fileSize: 2 * 1024 * 1024 * 1024, files: 1 } });
const cleanup = (f?: Express.Multer.File) => (f ? fs.unlink(f.path).catch(() => {}) : Promise.resolve());
const safeName = (s: string) => s.replace(/[^\w.\- ]+/g, '_').slice(0, 80);

projects.get('/api/projects', async (req, res) => { res.json(await projectSummaries(req.userRow.id)); });

projects.post('/api/projects', async (req, res) => {
  const name = str(req.body?.name, 80);
  if (!name) throw bad('name_required', 'Give the project a name');
  const id = nid(); const now = nowIso();
  await db.run('INSERT INTO projects(id, user_id, name, description, status, extras, input_sec, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)', [id, req.userRow.id, name, str(req.body?.description, 500) || null, 'draft', '{}', 0, now, now]);
  res.status(201).json((await projectSummaries(req.userRow.id, id))[0]);
});

projects.get('/api/projects/:id', async (req, res) => { res.json(await projectDetail(req.userRow.id, req.params.id)); });

projects.patch('/api/projects/:id', async (req, res) => {
  const p = await ownedProject(req.userRow.id, req.params.id);
  const name = req.body?.name !== undefined ? str(req.body.name, 80) : p.name;
  if (!name) throw bad('name_required', 'Give the project a name');
  const description = req.body?.description !== undefined ? str(req.body.description, 500) || null : p.description;
  let extras = parseJson<Extras>(p.extras, {});
  if (req.body?.extras && typeof req.body.extras === 'object') extras = { ...extras, ...(req.body.extras as Extras) };
  await db.run('UPDATE projects SET name = ?, description = ?, extras = ?, updated_at = ? WHERE id = ?', [name, description, JSON.stringify(extras), nowIso(), p.id]);
  res.json((await projectSummaries(req.userRow.id, p.id))[0]);
});

async function ownProjectMw(req: any, _res: any, next: any) { await ownedProject(req.userRow.id, req.params.id); next(); }

/** Shared clip processing for multipart and chunked uploads. Takes ownership of `filePath` (moved or deleted). */
async function ingestClip(pid: string, filePath: string, meta: { originalname: string; mimetype: string; kind?: string; position?: unknown; name?: unknown }) {
  const isPhoto = meta.kind === 'photo' || meta.mimetype.startsWith('image/');
  const pr = await probe(filePath).catch(() => null);
  if (!pr || !pr.hasVideo) throw bad('bad_media', 'That file is not a video or photo we can read');
  const dur = isPhoto ? 3 : pr.duration;
  const tot = await db.get('SELECT COALESCE(SUM(duration_sec),0) AS s, COUNT(*) AS c FROM clips WHERE project_id = ?', [pid]);
  if (Number(tot.s) + dur > config.maxInputSec + 1) throw bad('too_long', 'ChainCut takes up to 10 minutes of footage per project');
  const id = nid();
  const ext = (path.extname(meta.originalname) || (isPhoto ? '.jpg' : '.mp4')).toLowerCase().slice(0, 8);
  const key = `projects/${pid}/clips/${id}${ext}`;
  await storage.putFile(key, filePath, true);
  const position = meta.position !== undefined && meta.position !== '' && Number.isFinite(Number(meta.position)) ? Math.round(Number(meta.position)) : Number(tot.c);
  const name = str(meta.name, 80) || safeName(meta.originalname) || `Clip ${Number(tot.c) + 1}`;
  await db.run('INSERT INTO clips(id, project_id, kind, storage_key, name, duration_sec, width, height, position) VALUES(?,?,?,?,?,?,?,?,?)', [id, pid, isPhoto ? 'photo' : 'video', key, name, dur, pr.width, pr.height, position]);
  await db.run('UPDATE projects SET input_sec = ?, updated_at = ? WHERE id = ?', [Number(tot.s) + dur, nowIso(), pid]);
  return clipView(await db.get('SELECT * FROM clips WHERE id = ?', [id]));
}

projects.post('/api/projects/:id/clips', ownProjectMw, upload.single('file'), async (req, res) => {
  const f = req.file;
  try {
    if (!f) throw bad('file_required', 'Attach a video or photo as "file"');
    res.status(201).json(await ingestClip(String(req.params.id), f.path, { originalname: f.originalname, mimetype: f.mimetype, kind: req.body?.kind, position: req.body?.position, name: req.body?.name }));
  } catch (e) { await cleanup(f); throw e; }
});

// ---- chunked clip upload ----
// Large clips go up in pieces: Cloudflare quick tunnels cap one request at 100 MB, and one long request is
// fragile on mobile networks. Each chunk is written at an explicit offset, so a retried or resumed chunk is safe.
const CHUNK_MAX = 16 * 1024 * 1024;
const MAX_CLIP_BYTES = 2 * 1024 * 1024 * 1024;
const upDir = path.join(DATA_DIR, 'tmp');
const upPath = (uid: string) => path.join(upDir, `up_${uid}.part`);
const upMetaPath = (uid: string) => path.join(upDir, `up_${uid}.json`);
interface UpMeta { pid: string; userId: string; size: number; name: string; mimeType: string; createdAt: string }
async function upMeta(req: any): Promise<UpMeta> {
  const uid = String(req.params.uploadId);
  if (!/^[A-Za-z0-9_-]{6,40}$/.test(uid)) throw new ApiErr(404, 'not_found', 'Upload not found');
  const m = parseJson<UpMeta | null>(await fs.readFile(upMetaPath(uid), 'utf8').catch(() => null), null);
  if (!m || m.pid !== req.params.id || m.userId !== req.userRow.id) throw new ApiErr(404, 'not_found', 'Upload not found');
  return m;
}
const partSize = async (uid: string) => (await fs.stat(upPath(uid)).catch(() => null))?.size ?? 0;

projects.post('/api/projects/:id/uploads', ownProjectMw, async (req, res) => {
  const size = Number(req.body?.size);
  if (!Number.isInteger(size) || size <= 0) throw bad('bad_size', 'size must be the file size in bytes');
  if (size > MAX_CLIP_BYTES) throw bad('too_large', 'That file is larger than 2 GB');
  const uid = nid();
  const meta: UpMeta = { pid: req.params.id, userId: req.userRow.id, size, name: str(req.body?.name, 120) || 'clip.mp4', mimeType: str(req.body?.mimeType, 80) || 'video/mp4', createdAt: nowIso() };
  await fs.mkdir(upDir, { recursive: true });
  await fs.writeFile(upMetaPath(uid), JSON.stringify(meta));
  await fs.writeFile(upPath(uid), '');
  res.status(201).json({ uploadId: uid, chunkSize: 8 * 1024 * 1024, received: 0 });
});

projects.get('/api/projects/:id/uploads/:uploadId', ownProjectMw, async (req, res) => {
  const m = await upMeta(req);
  res.json({ uploadId: req.params.uploadId, size: m.size, received: await partSize(String(req.params.uploadId)) });
});

projects.put('/api/projects/:id/uploads/:uploadId', ownProjectMw, express.raw({ type: () => true, limit: CHUNK_MAX }), async (req, res) => {
  const m = await upMeta(req);
  const uid = String(req.params.uploadId);
  const offset = Number(req.query.offset);
  const body: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
  if (!Number.isInteger(offset) || offset < 0) throw bad('bad_offset', 'offset must be a byte position');
  if (!body.length) throw bad('empty_chunk', 'Chunk body is empty');
  const have = await partSize(uid);
  if (offset + body.length <= have) { res.json({ received: have }); return; } // already stored (a retry): nothing to do
  if (offset !== have) throw new ApiErr(409, 'offset_mismatch', `Expected offset ${have}`);
  if (have + body.length > m.size) throw bad('too_much', 'Chunk goes past the declared file size');
  await fs.appendFile(upPath(uid), body);
  res.json({ received: have + body.length });
});

projects.post('/api/projects/:id/uploads/:uploadId/complete', ownProjectMw, async (req, res) => {
  const m = await upMeta(req);
  const uid = String(req.params.uploadId);
  const have = await partSize(uid);
  if (have !== m.size) throw new ApiErr(409, 'incomplete', `Received ${have} of ${m.size} bytes`);
  try {
    res.status(201).json(await ingestClip(m.pid, upPath(uid), { originalname: m.name, mimetype: m.mimeType, kind: req.body?.kind, position: req.body?.position, name: req.body?.name }));
  } finally {
    await fs.rm(upPath(uid), { force: true }).catch(() => {});
    await fs.rm(upMetaPath(uid), { force: true }).catch(() => {});
  }
});

projects.delete('/api/projects/:id/clips/:clipId', ownProjectMw, async (req, res) => {
  const c = await db.get('SELECT * FROM clips WHERE id = ? AND project_id = ?', [req.params.clipId, req.params.id]);
  if (!c) throw new ApiErr(404, 'not_found', 'Clip not found');
  await db.run('DELETE FROM clips WHERE id = ?', [c.id]);
  await storage.delete(c.storage_key);
  const tot = await db.get('SELECT COALESCE(SUM(duration_sec),0) AS s FROM clips WHERE project_id = ?', [req.params.id]);
  await db.run('UPDATE projects SET input_sec = ?, updated_at = ? WHERE id = ?', [tot.s, nowIso(), req.params.id]);
  res.json({ ok: true });
});

const assetUpload = multer({ dest: path.join(DATA_DIR, 'tmp'), limits: { fileSize: 200 * 1024 * 1024, files: 1 } });
projects.post('/api/projects/:id/assets', ownProjectMw, assetUpload.single('file'), async (req, res) => {
  const f = req.file;
  try {
    if (!f) throw bad('file_required', 'Attach a file as "file"');
    const kind = String(req.body?.kind ?? '');
    if (!['audio', 'lut', 'look_ref', 'sticker'].includes(kind)) throw bad('bad_kind', 'kind must be audio, lut, look_ref or sticker');
    if (kind === 'audio') { const pr = await probe(f.path).catch(() => null); if (!pr?.hasAudio) throw bad('bad_media', 'That file has no audio we can read'); }
    if (kind === 'lut' && !/^\s*(#|TITLE|LUT_|DOMAIN_|\d)/m.test((await fs.readFile(f.path, 'utf8')).slice(0, 4000))) throw bad('bad_lut', 'That does not look like a .cube LUT');
    const id = nid();
    const ext = (path.extname(f.originalname) || (kind === 'lut' ? '.cube' : '')).toLowerCase().slice(0, 8);
    const key = `projects/${req.params.id}/assets/${id}${ext}`;
    await storage.putFile(key, f.path, true);
    await db.run('INSERT INTO assets(id, project_id, kind, storage_key, name) VALUES(?,?,?,?,?)', [id, req.params.id, kind, key, safeName(f.originalname) || kind]);
    res.status(201).json(assetView(await db.get('SELECT * FROM assets WHERE id = ?', [id])));
  } catch (e) { await cleanup(f); throw e; }
});

projects.delete('/api/projects/:id/assets/:assetId', ownProjectMw, async (req, res) => {
  const a = await db.get('SELECT * FROM assets WHERE id = ? AND project_id = ?', [req.params.assetId, req.params.id]);
  if (!a) throw new ApiErr(404, 'not_found', 'Asset not found');
  await db.run('DELETE FROM assets WHERE id = ?', [a.id]);
  await storage.delete(a.storage_key);
  res.json({ ok: true });
});

async function assertIdle(pid: string) {
  const busy = await db.get("SELECT id FROM jobs WHERE project_id = ? AND stage NOT IN ('done','error') LIMIT 1", [pid]);
  if (busy) throw new ApiErr(409, 'busy', 'This project is already being edited');
}

projects.post('/api/projects/:id/render', async (req, res) => {
  const u = req.userRow; const pid = req.params.id;
  await ownedProject(u.id, pid);
  const clips = await db.get('SELECT COUNT(*) AS c, COALESCE(SUM(duration_sec),0) AS s FROM clips WHERE project_id = ?', [pid]);
  if (!Number(clips.c)) throw bad('no_clips', 'Add at least one clip first');
  if (Number(clips.s) > config.maxInputSec + 1) throw bad('too_long', 'Footage is longer than 10 minutes');
  await assertIdle(pid);
  const monthly = u.plan === 'monthly' && u.plan_renews_at && u.plan_renews_at > nowIso();
  let tx: string | null = null;
  const paying = !monthly && !!(req.header('payment-signature') || req.header('x-payment'));
  if (paying) {
    // One paid render per project at a time, so a double tap can't settle two payments.
    if (renderInFlight.has(pid)) throw new ApiErr(409, 'busy', 'This project is already being edited');
    renderInFlight.add(pid);
  }
  try {
    if (!monthly) {
      const g = await gate(req, res, { usd: config.editPriceUsd, payTo: treasury.address, description: 'ChainCut video edit: transcribe, cut, grade and caption' });
      if (!g) return;
      tx = g.settle.transaction;
      await db.run('INSERT INTO payments(id, kind, user_id, amount_micro, asset, payer, pay_to, tx, created_at) VALUES(?,?,?,?,?,?,?,?,?)', [nid(), 'edit', u.id, toMicro(config.editPriceUsd), 'USDC', g.payer, treasury.address, tx, nowIso()]);
    }
    res.status(202).json({ job: await enqueue({ projectId: pid, userId: u.id, kind: 'render', paymentTx: tx }) });
  } finally { if (paying) renderInFlight.delete(pid); }
});

projects.post('/api/projects/:id/revise', async (req, res) => {
  const pid = req.params.id; await ownedProject(req.userRow.id, pid);
  const instructions = str(req.body?.instructions, 3000);
  if (!instructions) throw bad('instructions_required', 'Tell ChainCut what to change');
  if (!(await db.get('SELECT 1 AS x FROM versions WHERE project_id = ?', [pid]))) throw bad('nothing_to_revise', 'Render the project first');
  await assertIdle(pid);
  res.status(202).json({ job: await enqueue({ projectId: pid, userId: req.userRow.id, kind: 'revise', input: { instructions } }) });
});

projects.post('/api/projects/:id/fixes/apply', async (req, res) => {
  const pid = req.params.id; await ownedProject(req.userRow.id, pid);
  const share = await db.get('SELECT * FROM shares WHERE project_id = ?', [pid]);
  const open = share ? await db.all('SELECT * FROM comments WHERE share_id = ? AND resolved = 0 ORDER BY t_sec', [share.id]) : [];
  if (!open.length) throw bad('no_comments', 'There are no open client comments to apply');
  await assertIdle(pid);
  const comments = open.map((c: any) => ({ id: c.id, t: c.t_sec ?? null, text: c.text }));
  res.status(202).json({ job: await enqueue({ projectId: pid, userId: req.userRow.id, kind: 'revise', input: { instructions: share.note ?? '', comments, fixes: true } }) });
});

projects.get('/api/jobs/:id', async (req, res) => {
  const j = await db.get('SELECT * FROM jobs WHERE id = ?', [req.params.id]);
  if (!j || j.user_id !== req.userRow.id) throw new ApiErr(404, 'not_found', 'Job not found');
  res.json(toJobStatus(j));
});

projects.post('/api/projects/:id/share', async (req, res) => {
  const pid = req.params.id; await ownedProject(req.userRow.id, pid);
  const price = Number(req.body?.priceUsd);
  if (!Number.isFinite(price) || price < 0 || price > 100000) throw bad('bad_price', 'priceUsd must be 0 or more');
  const v = await db.get('SELECT MAX(n) AS n FROM versions WHERE project_id = ?', [pid]);
  if (!v?.n) throw bad('no_version', 'Finish an edit before sharing');
  const micro = toMicro(price); const now = nowIso();
  let s = await db.get('SELECT * FROM shares WHERE project_id = ?', [pid]);
  if (s) {
    if (s.status === 'paid') throw new ApiErr(409, 'already_paid', 'This share has already been paid');
    const status = s.status === 'changes' || s.status === 'approved' ? s.status : micro > 0 ? 'reviewing' : 'free';
    await db.run('UPDATE shares SET price_micro = ?, status = ?, updated_at = ? WHERE id = ?', [micro, status, now, s.id]);
  } else {
    let slug = slug6();
    while (await db.get('SELECT 1 AS x FROM shares WHERE slug = ?', [slug])) slug = slug6();
    await db.run('INSERT INTO shares(id, project_id, slug, price_micro, status, version_n, round, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)', [nid(), pid, slug, micro, micro > 0 ? 'reviewing' : 'free', v.n, 1, now, now]);
  }
  res.json(shareView(await db.get('SELECT * FROM shares WHERE project_id = ?', [pid])));
});

projects.post('/api/projects/:id/share/send-version', async (req, res) => {
  const pid = req.params.id; await ownedProject(req.userRow.id, pid);
  const s = await db.get('SELECT * FROM shares WHERE project_id = ?', [pid]);
  if (!s) throw bad('no_share', 'Share the project first');
  if (s.status === 'paid') throw new ApiErr(409, 'already_paid', 'This share has already been paid');
  const v = await db.get('SELECT MAX(n) AS n FROM versions WHERE project_id = ?', [pid]);
  await db.run('UPDATE shares SET version_n = ?, round = round + 1, status = ?, note = NULL, creator_note = ?, updated_at = ? WHERE id = ?', [v.n, Number(s.price_micro) > 0 ? 'reviewing' : 'free', str(req.body?.note, 500) || null, nowIso(), s.id]);
  res.json(shareView(await db.get('SELECT * FROM shares WHERE id = ?', [s.id])));
});

projects.patch('/api/comments/:id', async (req, res) => {
  const c = await db.get('SELECT c.* FROM comments c JOIN shares s ON s.id = c.share_id JOIN projects p ON p.id = s.project_id WHERE c.id = ? AND p.user_id = ?', [req.params.id, req.userRow.id]);
  if (!c) throw new ApiErr(404, 'not_found', 'Comment not found');
  await db.run('UPDATE comments SET resolved = ? WHERE id = ?', [req.body?.resolved ? 1 : 0, c.id]);
  res.json(commentView(await db.get('SELECT * FROM comments WHERE id = ?', [c.id])));
});

projects.get('/api/booth', async (req, res) => { res.json(await boothFor(req.userRow.id)); });
