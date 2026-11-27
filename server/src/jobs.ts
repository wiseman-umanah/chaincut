import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import dns from 'node:dns/promises';
import net from 'node:net';
import type { Extras, JobStatus, JobStage } from '../../shared/types.js';
import { config, DATA_DIR } from './config.js';
import { db } from './db.js';
import { storage } from './storage.js';
import { ApiErr, nid, nowIso, parseJson, sleep } from './util.js';
import { ffmpeg, probe } from './media/ff.js';
import { detectSpeech, extractAudio, scribe, sttEnabled, type ClipSpan, type Transcript } from './media/stt.js';
import { applyOps, decide, defaultParams, planRevision, type Edl, type ClientNote } from './media/decide.js';
import { render } from './media/render.js';

export function toJobStatus(r: any): JobStatus {
  return {
    id: r.id, projectId: r.project_id ?? null, kind: r.kind, stage: r.stage as JobStage, progress: Math.round(Number(r.progress)),
    stageProgress: parseJson<[number, number, number]>(r.stage_progress, [0, 0, 0]), versionN: r.version_n ?? null, error: r.error ?? null, paymentTx: r.payment_tx ?? null,
  };
}

export async function enqueue(o: { projectId: string | null; userId: string | null; kind: 'render' | 'revise' | 'api'; input?: unknown; paymentTx?: string | null }): Promise<JobStatus> {
  const id = nid();
  await db.run('INSERT INTO jobs(id, project_id, user_id, kind, stage, progress, stage_progress, input, payment_tx, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
    [id, o.projectId, o.userId, o.kind, 'queued', 0, '[0,0,0]', JSON.stringify(o.input ?? {}), o.paymentTx ?? null, nowIso()]);
  if (o.projectId) await db.run('UPDATE projects SET status = ?, updated_at = ? WHERE id = ?', ['processing', nowIso(), o.projectId]);
  wake?.();
  return toJobStatus(await db.get('SELECT * FROM jobs WHERE id = ?', [id]));
}

let wake: (() => void) | null = null;
export async function startRunner() {
  await db.run("UPDATE jobs SET stage = 'queued', progress = 0, stage_progress = '[0,0,0]' WHERE stage IN ('listening','deciding','cutting')");
  void (async () => {
    for (;;) {
      const j = await db.get("SELECT * FROM jobs WHERE stage = 'queued' ORDER BY created_at LIMIT 1").catch(() => undefined);
      if (!j) { await new Promise<void>((r) => { wake = r; setTimeout(r, 4000); }); continue; }
      await processJob(j);
    }
  })();
}

class Tracker {
  sp: [number, number, number] = [0, 0, 0]; stage: JobStage = 'queued'; last = 0;
  constructor(public id: string) {}
  async set(stage: 'listening' | 'deciding' | 'cutting', pct: number, force = false) {
    const idx = { listening: 0, deciding: 1, cutting: 2 }[stage];
    for (let i = 0; i < idx; i++) this.sp[i] = 100;
    this.sp[idx] = Math.max(0, Math.min(100, Math.round(pct)));
    const changed = stage !== this.stage; this.stage = stage;
    const now = Date.now();
    if (!force && !changed && now - this.last < 400) return;
    this.last = now;
    await db.run('UPDATE jobs SET stage = ?, progress = ?, stage_progress = ? WHERE id = ?', [stage, (this.sp[0] + this.sp[1] + this.sp[2]) / 3, JSON.stringify(this.sp), this.id]);
  }
}

async function processJob(j: any) {
  const t = new Tracker(j.id);
  const workDir = path.join(DATA_DIR, 'work', j.id);
  try {
    await fsp.mkdir(workDir, { recursive: true });
    console.log(`[job ${j.id}] ${j.kind} start (project ${j.project_id})`);
    const versionN = j.kind === 'revise' ? await reviseJob(j, t, workDir) : await renderJob(j, t, workDir);
    await db.run("UPDATE jobs SET stage = 'done', progress = 100, stage_progress = '[100,100,100]', version_n = ?, finished_at = ?, error = NULL WHERE id = ?", [versionN, nowIso(), j.id]);
    console.log(`[job ${j.id}] done -> version ${versionN}`);
  } catch (e) {
    const msg = e instanceof ApiErr ? e.message : (e as Error).message ?? String(e);
    console.error(`[job ${j.id}] failed: ${msg}`);
    await db.run("UPDATE jobs SET stage = 'error', error = ?, finished_at = ? WHERE id = ?", [msg.slice(0, 500), nowIso(), j.id]);
    if (j.project_id) {
      const has = await db.get('SELECT 1 AS x FROM versions WHERE project_id = ?', [j.project_id]);
      await db.run('UPDATE projects SET status = ?, updated_at = ? WHERE id = ?', [has ? 'done' : 'draft', nowIso(), j.project_id]);
    }
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => {});
  }
}

// ---------------------------------------------------------------------------------------------

async function normaliseClip(inp: string, kind: 'video' | 'photo', out: string, hasAudio: boolean, dur: number, onProg: (f: number) => void) {
  const vf = 'scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,setsar=1,format=yuv420p';
  const enc = ['-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '16', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-ac', '2', '-movflags', '+faststart'];
  const cb = { onProgress: (t: number) => onProg(Math.min(1, t / Math.max(0.1, dur))) };
  if (kind === 'photo') {
    await ffmpeg(['-loop', '1', '-framerate', '30', '-t', '3', '-i', inp, '-f', 'lavfi', '-t', '3', '-i', 'anullsrc=r=48000:cl=stereo',
      '-vf', "scale=2160:3840:force_original_aspect_ratio=increase,crop=2160:3840,zoompan=z='1+0.0012*on':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=1080x1920:fps=30,format=yuv420p",
      '-shortest', '-t', '3', ...enc, out], cb);
  } else if (hasAudio) {
    await ffmpeg(['-i', inp, '-vf', vf, '-af', 'aresample=48000,aformat=channel_layouts=stereo', ...enc, out], cb);
  } else {
    await ffmpeg(['-i', inp, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-vf', vf, '-map', '0:v:0', '-map', '1:a:0', '-shortest', ...enc, out], cb);
  }
}

async function assertPublicHost(u: URL) {
  if (!/^https?:$/.test(u.protocol)) throw new Error('Only http(s) URLs are allowed');
  const addrs = net.isIP(u.hostname) ? [{ address: u.hostname }] : await dns.lookup(u.hostname, { all: true });
  for (const a of addrs) {
    const x = a.address.replace(/^::ffff:/i, '').replace(/^\[|\]$/g, ''); // IPv4-mapped IPv6 → IPv4
    if (/^(127\.|10\.|0\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(x) || x === '::1' || /^f[cd]/i.test(x) || /^fe80/i.test(x)) throw new Error('URL points to a private address');
  }
}

async function downloadSources(j: any, projectId: string, workDir: string) {
  const input = parseJson<{ sources: string[] }>(j.input, { sources: [] });
  let pos = 0;
  for (const src of input.sources) {
    // Follow redirects by hand so every hop is checked against private addresses.
    let u = new URL(src); let r!: Response;
    for (let hop = 0; ; hop++) {
      await assertPublicHost(u);
      r = await fetch(u, { redirect: 'manual', signal: AbortSignal.timeout(120_000) });
      const loc = r.headers.get('location');
      if (r.status >= 300 && r.status < 400 && loc) {
        if (hop >= 5) throw new Error('Too many redirects');
        u = new URL(loc, u); continue;
      }
      break;
    }
    if (!r.ok || !r.body) throw new Error(`Could not download ${u.host}${u.pathname} (HTTP ${r.status})`);
    const MAX = 500 * 1024 * 1024;
    const len = Number(r.headers.get('content-length') ?? 0);
    if (len > MAX) throw new Error('Source file is larger than 500 MB');
    const ct = r.headers.get('content-type') ?? '';
    const ext = path.extname(u.pathname).toLowerCase() || (ct.includes('image') ? '.jpg' : '.mp4');
    const tmp = path.join(workDir, `dl_${pos}${ext}`);
    let seen = 0;
    await pipeline(Readable.fromWeb(r.body as any), async function* (src: AsyncIterable<Buffer>) {
      for await (const chunk of src) { seen += chunk.length; if (seen > MAX) throw new Error('Source file is larger than 500 MB'); yield chunk; }
    }, fs.createWriteStream(tmp));
    const pr = await probe(tmp);
    if (!pr.hasVideo) throw new Error(`${u.pathname} is not a video or image`);
    const isPhoto = ct.startsWith('image/') || /\.(jpe?g|png|webp|heic)$/.test(ext);
    const id = nid();
    const key = `projects/${projectId}/clips/${id}${ext}`;
    await storage.putFile(key, tmp, true);
    await db.run('INSERT INTO clips(id, project_id, kind, storage_key, name, duration_sec, width, height, position) VALUES(?,?,?,?,?,?,?,?,?)',
      [id, projectId, isPhoto ? 'photo' : 'video', key, path.basename(u.pathname) || `clip ${pos + 1}`, isPhoto ? 3 : pr.duration, pr.width, pr.height, pos++]);
  }
  const tot = await db.get('SELECT COALESCE(SUM(duration_sec),0) AS s FROM clips WHERE project_id = ?', [projectId]);
  if (Number(tot.s) > config.maxInputSec + 1) throw new Error('Footage is longer than 10 minutes');
  await db.run('UPDATE projects SET input_sec = ? WHERE id = ?', [tot.s, projectId]);
}

async function nextVersion(projectId: string): Promise<number> {
  const r = await db.get('SELECT COALESCE(MAX(n),0) AS n FROM versions WHERE project_id = ?', [projectId]);
  return Number(r.n) + 1;
}

async function pickAssets(projectId: string) {
  const rows = await db.all('SELECT * FROM assets WHERE project_id = ? ORDER BY rowid', [projectId]);
  const audio = rows.find((a: any) => a.kind === 'audio'); const lut = rows.find((a: any) => a.kind === 'lut');
  return { audio, lut };
}

async function getMusic(projectId: string, extras: Extras, duration: number, workDir: string, audioAsset: any): Promise<string | null> {
  if (audioAsset) return storage.localPath(audioAsset.storage_key);
  const mood = extras.audio?.mood;
  if (!mood || mood === 'None') return null;
  const cacheKey = `projects/${projectId}/music-${mood.toLowerCase()}.mp3`;
  if (await storage.stat(cacheKey)) return storage.localPath(cacheKey);
  if (!config.elevenKey || !config.elevenMusic) { console.log('[music] ElevenLabs not configured: no music'); return null; }
  try {
    const r = await fetch('https://api.elevenlabs.io/v1/music?output_format=mp3_44100_128', {
      method: 'POST', headers: { 'xi-api-key': config.elevenKey, 'content-type': 'application/json' }, signal: AbortSignal.timeout(180_000),
      body: JSON.stringify({
        prompt: `${mood} instrumental background music for a short vertical social video of someone talking. No vocals, steady and unobtrusive, polished.`,
        music_length_ms: Math.max(10_000, Math.min(180_000, Math.round(duration * 1000) + 3000)), force_instrumental: true,
      }),
    });
    if (!r.ok || !r.body) throw new Error(`ElevenLabs Music ${r.status}: ${(await r.text()).slice(0, 160)}`);
    const out = path.join(workDir, 'music.mp3');
    await pipeline(Readable.fromWeb(r.body as any), fs.createWriteStream(out));
    await storage.putFile(cacheKey, out);
    return out;
  } catch (e) { console.warn('[music] ElevenLabs Music failed, rendering without music:', (e as Error).message.slice(0, 200)); return null; }
}

async function saveVersion(projectId: string, n: number, outDir: string, r: Awaited<ReturnType<typeof render>>, edl: Edl, tr: Transcript, summary: string | null) {
  const base = `projects/${projectId}/v${n}`;
  const keys = { video: `${base}/final.mp4`, preview: `${base}/preview.mp4`, thumb: `${base}/thumb.jpg`, srt: `${base}/captions.srt`, vtt: `${base}/captions.vtt` };
  await storage.putFile(keys.video, r.final); await storage.putFile(keys.preview, r.preview); await storage.putFile(keys.thumb, r.thumb);
  await storage.putFile(keys.srt, r.srt); await storage.putFile(keys.vtt, r.vtt);
  void outDir;
  await db.run('INSERT INTO versions(id, project_id, n, video_key, preview_key, thumb_key, srt_key, vtt_key, edl, transcript, duration_sec, changes_summary, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
    [nid(), projectId, n, keys.video, keys.preview, keys.thumb, keys.srt, keys.vtt, JSON.stringify(edl), JSON.stringify(tr), r.duration, summary, nowIso()]);
  await db.run('UPDATE projects SET status = ?, updated_at = ? WHERE id = ?', ['done', nowIso(), projectId]);
}

async function renderJob(j: any, t: Tracker, workDir: string): Promise<number> {
  const pid: string = j.project_id;
  const proj = await db.get('SELECT * FROM projects WHERE id = ?', [pid]);
  if (!proj) throw new Error('Project no longer exists');
  const input = parseJson<{ captions?: boolean }>(j.input, {});
  await t.set('listening', 0, true);
  if (j.kind === 'api') await downloadSources(j, pid, workDir);
  const clips = await db.all('SELECT * FROM clips WHERE project_id = ? ORDER BY position, rowid', [pid]);
  if (!clips.length) throw new Error('Add at least one clip first');
  const extras = parseJson<Extras>(proj.extras, {});

  // 1. normalise + concat
  const norm: string[] = []; const spans: ClipSpan[] = []; let cursor = 0;
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    const local = await storage.localPath(c.storage_key);
    const pr = await probe(local);
    const out = path.join(workDir, `norm_${i}.mp4`);
    const dur = c.kind === 'photo' ? 3 : pr.duration;
    await normaliseClip(local, c.kind, out, pr.hasAudio, dur, (f) => void t.set('listening', ((i + f) / clips.length) * 55));
    const np = await probe(out);
    spans.push({ kind: c.kind, start: cursor, end: cursor + np.duration, name: c.name });
    cursor += np.duration;
    norm.push(out);
  }
  if (cursor > config.maxInputSec + 2) throw new Error('Footage is longer than 10 minutes');
  const list = path.join(workDir, 'list.txt');
  await fsp.writeFile(list, norm.map((f) => `file '${f.replace(/'/g, "'\\''")}'`).join('\n'));
  const source = path.join(workDir, 'source.mp4');
  // re-encode (not stream copy): copying across clips with differing SPS silently breaks decoding past the boundary
  await ffmpeg(['-f', 'concat', '-safe', '0', '-i', list, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', source], { onProgress: (sec) => void t.set('listening', 55 + Math.min(3, (sec / Math.max(1, cursor)) * 3)) });
  await storage.putFile(`projects/${pid}/source.mp4`, source);
  await db.run('UPDATE projects SET input_sec = ? WHERE id = ?', [cursor, pid]);

  // 2. audio + transcript
  await t.set('listening', 58, true);
  const wav = path.join(workDir, 'audio.wav');
  await extractAudio(source, wav);
  await t.set('listening', 65, true);
  let tr: Transcript = { source: 'silencedetect', duration: cursor, words: [], speech: [], clips: spans };
  let done = false;
  if (sttEnabled() && spans.some((s) => s.kind === 'video')) {
    try {
      const s = await scribe(wav);
      tr = { ...tr, source: 'scribe', language: s.language, words: s.words };
      done = true;
    } catch (e) { console.warn('[stt] ElevenLabs Scribe failed, falling back to silence detection:', (e as Error).message.slice(0, 200)); }
  }
  if (!done) tr.speech = await detectSpeech(wav, cursor);
  await t.set('listening', 100, true);

  // 3. decide
  await t.set('deciding', 10, true);
  const d = await decide(tr, extras, cursor, { captions: input.captions !== false });
  await t.set('deciding', 100, true);
  console.log(`[job ${j.id}] ${tr.source}, ${d.edl.segments.length} segments, llm=${d.usedLlm}: ${d.summary}`);

  // 4. cut
  await t.set('cutting', 0, true);
  const { audio, lut } = await pickAssets(pid);
  const dur = d.edl.segments.reduce((a, s) => a + s.end - s.start, 0);
  const musicPath = await getMusic(pid, extras, dur, workDir, audio);
  const outDir = path.join(workDir, 'out');
  const r = await render({
    sourcePath: source, edl: d.edl, extras, outDir, captions: input.captions !== false, musicPath, lutPath: lut ? await storage.localPath(lut.storage_key) : null,
    onProgress: (p) => void t.set('cutting', p),
  });
  const n = await nextVersion(pid);
  await saveVersion(pid, n, outDir, r, d.edl, tr, null);
  return n;
}

async function reviseJob(j: any, t: Tracker, workDir: string): Promise<number> {
  const pid: string = j.project_id;
  const input = parseJson<{ instructions?: string; comments?: (ClientNote & { id: string })[] }>(j.input, {});
  const proj = await db.get('SELECT * FROM projects WHERE id = ?', [pid]);
  const base = await db.get('SELECT * FROM versions WHERE project_id = ? ORDER BY n DESC LIMIT 1', [pid]);
  if (!proj || !base) throw new Error('Nothing to revise yet. Render the project first.');
  const extras = parseJson<Extras>(proj.extras, {});
  await t.set('listening', 100, true);
  await t.set('deciding', 5, true);
  const edl = parseJson<Edl>(base.edl, null as any);
  const tr = parseJson<Transcript>(base.transcript, null as any);
  edl.params = { ...defaultParams(extras), ...edl.params };
  const ops = await planRevision(edl, tr, input.instructions ?? '', (input.comments ?? []).map((c) => ({ t: c.t, text: c.text })));
  const next = applyOps(edl, ops);
  // keep project extras in sync so the UI shows the new caption / music settings
  const ex2: Extras = { ...extras, captions: { position: next.params.captionPosition, size: next.params.captionSize }, music: { volume: next.params.musicVolume } };
  await db.run('UPDATE projects SET extras = ? WHERE id = ?', [JSON.stringify(ex2), pid]);
  await t.set('deciding', 100, true);

  await t.set('cutting', 0, true);
  const source = await storage.localPath(`projects/${pid}/source.mp4`);
  const { audio, lut } = await pickAssets(pid);
  const dur = next.segments.reduce((a, s) => a + s.end - s.start, 0);
  const musicPath = await getMusic(pid, ex2, dur, workDir, audio);
  const jobInput = parseJson<{ captions?: boolean }>(j.input, {});
  const r = await render({
    sourcePath: source, edl: next, extras: ex2, outDir: path.join(workDir, 'out'), captions: jobInput.captions !== false, musicPath,
    lutPath: lut ? await storage.localPath(lut.storage_key) : null, onProgress: (p) => void t.set('cutting', p),
  });
  const n = await nextVersion(pid);
  const summary = ops.summary ? ops.summary.charAt(0).toUpperCase() + ops.summary.slice(1) : null;
  await saveVersion(pid, n, path.join(workDir, 'out'), r, next, tr, summary);
  const ids = (input.comments ?? []).map((c) => c.id).filter(Boolean);
  for (const id of ids) await db.run('UPDATE comments SET resolved = 1 WHERE id = ?', [id]);
  return n;
}

void sleep;
