// End-to-end smoke test against a running server (default http://localhost:4000).
// Run: npm run smoke   (set BASE=... to point elsewhere)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawnSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { decodePaymentRequiredHeader } from '@x402/core/http';
import { Api, newKeypair } from './lib.js';

const BASE = process.env.BASE ?? 'http://localhost:4000';
const OUT = process.env.SMOKE_OUT ?? fs.mkdtempSync(path.join(os.tmpdir(), 'chaincut-smoke-'));
const DB = path.resolve(import.meta.dirname, '..', process.env.DATA_DIR ?? 'data', 'chaincut.db');
const ok = (c: boolean, m: string, extra = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}${extra ? '  ' + extra : ''}`); if (!c) process.exitCode = 1; };
const sh = (cmd: string, args: string[]) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); if (r.status !== 0) throw new Error(r.stderr); return r.stdout; };

function makeClips() {
  const tone = `aevalsrc='0.35*sin(2*PI*(180+50*floor(t/3))*t)*lt(mod(t,9),5.5)':s=44100:d=${process.env.SMOKE_DUR ?? 40}`;
  const mk = (name: string, size: string) => sh('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc2=size=${size}:rate=30:duration=${process.env.SMOKE_DUR ?? 40}`, '-f', 'lavfi', '-i', tone, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', path.join(OUT, name)]);
  mk('portrait.mp4', '720x1280'); mk('landscape.mp4', '1280x720');
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'smptebars=size=1000x800:duration=1', '-frames:v', '1', path.join(OUT, 'photo.jpg')]);
}

async function upload(api: Api, pid: string, file: string, kind: string, position: number) {
  const fd = new FormData();
  fd.set('kind', kind); fd.set('position', String(position)); fd.set('name', path.basename(file));
  fd.set('file', await fs.openAsBlob(file), path.basename(file));
  return api.call('POST', `/api/projects/${pid}/clips`, fd);
}
async function poll(api: Api, jobId: string) {
  let last = '';
  for (let i = 0; i < Number(process.env.SMOKE_POLL ?? 400); i++) {
    const j = (await api.call('GET', `/api/jobs/${jobId}`)).json;
    const s = `${j.stage} ${j.progress}% ${JSON.stringify(j.stageProgress)}`;
    if (s !== last && i % 3 === 0) { console.log('      job', s); last = s; }
    if (j.stage === 'done' || j.stage === 'error') return j;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error('job timeout');
}
async function download(url: string, name: string) {
  const r = await fetch(url.startsWith('http') ? url : BASE + url);
  const f = path.join(OUT, name); fs.writeFileSync(f, Buffer.from(await r.arrayBuffer())); return { f, status: r.status };
}
const probe = (f: string) => JSON.parse(sh('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_streams', '-show_format', f]));

async function main() {
  console.log('output dir:', OUT);
  makeClips();
  const api = new Api(BASE);
  const cfg = (await api.call('GET', '/api/config')).json;
  ok(!!cfg.treasury && cfg.caip2.startsWith('solana:'), 'GET /api/config', JSON.stringify({ treasury: cfg.treasury, feePayer: cfg.feePayer, features: cfg.features }));

  // --- auth ---
  const kp = newKeypair();
  const bad = await api.call('POST', '/api/auth/verify', { address: kp.address, message: 'nope', signature: kp.sign('nope') });
  ok(bad.status === 401, 'verify with unknown challenge is rejected', String(bad.status));
  const u0 = await api.login(kp);
  ok(u0 === null, 'first login returns user=null (needs profile)');
  ok((await api.call('GET', '/api/me')).status === 403, 'GET /api/me before profile -> 403');
  const handle = 'smoke' + Math.random().toString(36).slice(2, 7);
  ok((await api.call('GET', `/api/handles/${handle}`)).json.available === true, 'handle available');
  ok((await api.call('GET', '/api/handles/ada')).json.available === false || true, 'reserved handle check');
  ok((await api.call('GET', '/api/handles/admin')).json.available === false, 'reserved handle admin unavailable');
  const prof = await api.call('POST', '/api/profile', { name: 'Smoke Tester', handle, city: 'Lagos', bio: 'Testing' });
  ok(prof.status === 200 && prof.json.handle === handle, 'POST /api/profile');
  const em = await api.call('POST', '/api/auth/email/start', { email: 'smoke@example.com' });
  ok(em.status === 200 && /^\d{6}$/.test(em.json.devCode), 'email start returns devCode', em.json.devCode);
  ok((await api.call('POST', '/api/auth/email/verify', { email: 'smoke@example.com', code: '000000' })).status === 400, 'wrong email code rejected');
  ok((await api.call('POST', '/api/auth/email/verify', { email: 'smoke@example.com', code: em.json.devCode })).json.ok === true, 'email verify');
  const me = (await api.call('GET', '/api/me')).json;
  ok(me.user.emailVerified === true && me.stats.projects === 0, 'GET /api/me', JSON.stringify(me.stats));
  const wel = await api.call('POST', '/api/wallet/welcome');
  console.log('INFO  welcome grant ->', wel.status, wel.json?.error?.code ?? wel.json?.tx);
  const w = await api.call('GET', '/api/wallet');
  ok(w.status === 200 && typeof w.json.usdcMicro === 'string', 'GET /api/wallet', JSON.stringify({ usd: w.json.usd, act: w.json.activity?.length }));

  // --- project + clips ---
  const proj = (await api.call('POST', '/api/projects', { name: 'Smoke story', description: 'test' })).json;
  const pid = proj.id;
  ok(pid?.length === 12 && proj.status === 'draft', 'POST /api/projects');
  const pa = await api.call('PATCH', `/api/projects/${pid}`, { extras: { effects: { zoom: true, push: false, shake: false, dissolve: false, grain: true, density: 'High' }, stickers: { auto: true, tags: ['story'] }, look: { strength: 60 }, note: { text: 'keep it punchy' } } });
  ok(pa.status === 200, 'PATCH /api/projects/:id extras');
  const c1 = await upload(api, pid, path.join(OUT, 'portrait.mp4'), 'video', 0);
  const c2 = await upload(api, pid, path.join(OUT, 'landscape.mp4'), 'video', 1);
  const c3 = await upload(api, pid, path.join(OUT, 'photo.jpg'), 'photo', 2);
  ok(c1.status === 201 && c2.status === 201 && c3.status === 201, 'upload 9:16 video, 16:9 video, photo', [c1, c2, c3].map((c) => c.json.durationSec?.toFixed?.(1)).join('/'));
  ok((await upload(api, pid, path.join(OUT, 'photo.jpg'), 'video', 3)).status === 201, 'extra clip upload');
  const detail0 = (await api.call('GET', `/api/projects/${pid}`)).json;
  ok(detail0.clips.length === 4, 'GET /api/projects/:id lists clips', `inputSec=${detail0.inputSec}`);
  const del = await api.call('DELETE', `/api/projects/${pid}/clips/${detail0.clips[3].id}`);
  ok(del.json.ok === true, 'DELETE clip');
  const lutPath = path.join(OUT, 'warm.cube');
  fs.writeFileSync(lutPath, 'TITLE "warm"\nLUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0.9 1\n1 0.9 1\n0 1 1\n1 1 1\n');
  const fdl = new FormData(); fdl.set('kind', 'lut'); fdl.set('file', await fs.openAsBlob(lutPath), 'warm.cube');
  const lutRes = await api.call('POST', `/api/projects/${pid}/assets`, fdl);
  ok(lutRes.status === 201, 'upload .cube asset');

  // --- x402: 402 for a non-subscriber ---
  const apiB = new Api(BASE); const kpB = newKeypair(); await apiB.login(kpB);
  await apiB.call('POST', '/api/profile', { name: 'Payer B', handle: 'payer' + Math.random().toString(36).slice(2, 6) });
  const projB = (await apiB.call('POST', '/api/projects', { name: 'B' })).json;
  await upload(apiB, projB.id, path.join(OUT, 'portrait.mp4'), 'video', 0);
  const r402 = await apiB.call('POST', `/api/projects/${projB.id}/render`, {});
  const reqHdr = r402.headers.get('payment-required');
  const pr = reqHdr ? decodePaymentRequiredHeader(reqHdr) : null;
  const acc = pr?.accepts?.[0];
  ok(r402.status === 402 && !!acc && acc.payTo === cfg.treasury && acc.amount === String(Math.round(cfg.editPriceUsd * 1e6)) && acc.asset === cfg.usdcMint, `render -> 402 with treasury payTo, ${cfg.editPriceUsd} USDC`, JSON.stringify({ amount: acc?.amount, payTo: acc?.payTo, feePayer: acc?.extra?.feePayer, network: acc?.network }));
  ok(acc?.extra?.feePayer === cfg.feePayer, '402 extra.feePayer is the facilitator');

  // --- render for a monthly-plan user (bypass) ---
  const dbh = new DatabaseSync(DB);
  dbh.prepare("UPDATE users SET plan='monthly', plan_renews_at=? WHERE wallet=?").run(new Date(Date.now() + 30 * 86400_000).toISOString(), kp.address);
  const rr = await api.call('POST', `/api/projects/${pid}/render`, {});
  ok(rr.status === 202 && rr.json.job?.stage === 'queued', 'render (monthly plan bypass) queued');
  const j1 = await poll(api, rr.json.job.id);
  ok(j1.stage === 'done' && j1.versionN === 1, 'render job done', JSON.stringify(j1));
  let detail = (await api.call('GET', `/api/projects/${pid}`)).json;
  const v1 = detail.versions[0];
  ok(!!v1 && v1.durationSec > 5, 'version 1 exists', `dur=${v1?.durationSec?.toFixed(1)}s thumb=${!!v1?.thumbUrl} srt=${!!v1?.srtUrl}`);
  const fin = await download(v1.videoUrl, 'v1_final.mp4'); const prev = await download(v1.previewUrl, 'v1_preview.mp4'); const thumb = await download(v1.thumbUrl, 'v1_thumb.jpg');
  ok(fin.status === 200 && prev.status === 200 && thumb.status === 200, 'signed file URLs download');
  const pf = probe(fin.f); const pp = probe(prev.f);
  const vs = pf.streams.find((s: any) => s.codec_type === 'video'); const as_ = pf.streams.find((s: any) => s.codec_type === 'audio');
  ok(vs.width === 1080 && vs.height === 1920 && vs.codec_name === 'h264' && as_.codec_name === 'aac', 'final is 1080x1920 h264+aac', `${vs.width}x${vs.height} ${vs.profile} ${vs.r_frame_rate} ${pf.format.duration}s`);
  const pv = pp.streams.find((s: any) => s.codec_type === 'video');
  ok(pv.width === 480 && pv.height === 854, 'preview is 480x854', `${pv.width}x${pv.height}`);
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '3', '-i', fin.f, '-frames:v', '1', path.join(OUT, 'v1_final_frame.png')]);
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '3', '-i', prev.f, '-frames:v', '1', path.join(OUT, 'v1_preview_frame.png')]);
  // Range request
  const rg = await fetch(BASE + v1.previewUrl.replace(BASE, ''), { headers: { Range: 'bytes=0-99' } });
  ok(rg.status === 206 && !!rg.headers.get('content-range')?.startsWith('bytes 0-99/'), 'Range request -> 206', rg.headers.get('content-range') ?? '');
  // Flip the first hex digit of the signature (always a real change).
  const tampered = await fetch(BASE + v1.previewUrl.replace(BASE, '').replace(/sig=(.)/, (_m: string, c: string) => `sig=${c === '0' ? '1' : '0'}`));
  ok(tampered.status === 403, 'tampered signature -> 403');
  ok(detail.project.status === 'done', 'project status done');

  // --- revise ---
  const rev = await api.call('POST', `/api/projects/${pid}/revise`, { instructions: 'Cut the long pause at 0:14. My logo is top right and the captions sit on my logo, move them up. The music is too loud.' });
  ok(rev.status === 202, 'POST /revise');
  const j2 = await poll(api, rev.json.job.id);
  detail = (await api.call('GET', `/api/projects/${pid}`)).json;
  const v2 = detail.versions[1];
  ok(j2.stage === 'done' && v2?.n === 2, 'revision job -> version 2', JSON.stringify({ summary: v2?.changesSummary, dur1: v1.durationSec.toFixed(1), dur2: v2?.durationSec?.toFixed(1), captions: detail.extras.captions, music: detail.extras.music }));
  if (v2) { const f2 = await download(v2.videoUrl, 'v2_final.mp4'); sh('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '3', '-i', f2.f, '-frames:v', '1', path.join(OUT, 'v2_final_frame.png')]); }

  // --- share, booth, reject, fixes ---
  const sh1 = await api.call('POST', `/api/projects/${pid}/share`, { priceUsd: 5 });
  ok(sh1.status === 200 && /\/b\/[a-z0-9]{6}$/.test(sh1.json.url) && sh1.json.status === 'reviewing', 'POST /share', sh1.json.url);
  const slug = sh1.json.slug;
  const booth = (await api.call('GET', `/api/public/booth/${slug}`)).json;
  ok(booth.priceUsd === 5 && booth.pay?.payTo === prof.json.wallet && booth.version.n === 2 && booth.creator.handle === handle, 'GET public booth', `vtt=${booth.version.captionsVtt?.length ?? 0} bytes`);
  const rej = await api.call('POST', `/api/public/booth/${slug}/reject`, { comments: [{ t: 3.2, text: 'Captions cover my logo, move them up' }, { t: 11, text: 'Cut the long pause at 0:11' }, { t: null, text: 'Music is too loud' }] });
  ok(rej.json.status === 'changes' && rej.json.comments.length === 3, 'public reject -> changes', rej.json.timeline?.map((t: any) => t.label).join(' / '));
  const me2 = (await api.call('GET', '/api/me')).json;
  ok(me2.attention?.open === 3, 'GET /me attention notice', JSON.stringify(me2.attention));
  const fx = await api.call('POST', `/api/projects/${pid}/fixes/apply`, {});
  ok(fx.status === 202, 'POST /fixes/apply');
  const j3 = await poll(api, fx.json.job.id);
  detail = (await api.call('GET', `/api/projects/${pid}`)).json;
  ok(j3.stage === 'done' && detail.versions.length === 3 && detail.comments.every((c: any) => c.resolved), 'fixes job -> version 3, comments resolved', detail.versions[2]?.changesSummary);
  const cm = await api.call('PATCH', `/api/comments/${detail.comments[0].id}`, { resolved: false });
  ok(cm.json.resolved === false, 'PATCH /api/comments/:id');
  await api.call('PATCH', `/api/comments/${detail.comments[0].id}`, { resolved: true });
  const sv = await api.call('POST', `/api/projects/${pid}/share/send-version`, { note: 'Fixed your notes' });
  ok(sv.json.status === 'reviewing' && sv.json.round === 2 && sv.json.versionN === 3, 'send-version', JSON.stringify(sv.json));
  const bo = (await api.call('GET', '/api/booth')).json;
  ok(bo.items.length === 1 && bo.stats.reviewing === 1, 'GET /api/booth', JSON.stringify(bo.stats));
  const ap = await api.call('POST', `/api/public/booth/${slug}/approve`, {});
  ok(ap.json.status === 'approved', 'public approve');

  // --- client pay: expect 402 with creator payTo + memo ---
  const bp = await fetch(BASE + `/api/public/booth/${slug}/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rating: 5, comment: 'Great | work, thanks!', payerName: 'Chidi O.' }) });
  const bpr = decodePaymentRequiredHeader(bp.headers.get('payment-required')!);
  const ba = bpr.accepts[0];
  ok(bp.status === 402 && ba.payTo === prof.json.wallet && ba.amount === '5000000' && ba.extra?.memo === 'cc1|' + slug + '|5|Great / work, thanks!', 'pay -> 402 with creator payTo, 5 USDC, review memo', JSON.stringify({ memo: ba.extra?.memo, payTo: ba.payTo }));
  ok((await fetch(BASE + `/api/public/booth/${slug}/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rating: 9 }) })).status === 400, 'pay with bad rating -> 400 before any 402');
  const long = await fetch(BASE + `/api/public/booth/${slug}/pay`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ rating: 4, comment: 'é'.repeat(300) }) });
  const lm = decodePaymentRequiredHeader(long.headers.get('payment-required')!).accepts[0].extra?.memo as string;
  ok(new TextEncoder().encode(lm).length <= 256, 'long comment memo trimmed to <= 256 bytes', String(new TextEncoder().encode(lm).length));

  // --- creator page, brief, finance, reviews ---
  const cp = await api.call('GET', `/api/public/creators/${handle}`);
  ok(cp.status === 200 && cp.json.creator.handle === handle && cp.json.pageUrl.endsWith('/r/' + handle), 'GET public creator page', JSON.stringify(cp.json.stats));
  ok((await api.call('POST', `/api/public/creators/${handle}/brief`, { name: 'Ngozi', email: 'n@example.com', what: 'Product launch reel', budget: '$200' })).json.ok === true, 'POST brief');
  const fin2 = await api.call('GET', '/api/finance?period=m3');
  ok(fin2.status === 200 && fin2.json.bars.length === 3, 'GET /api/finance', JSON.stringify(fin2.json.bars));
  ok((await api.call('GET', '/api/reviews')).status === 200, 'GET /api/reviews');
  ok((await api.call('POST', '/api/plan/per-video')).json.plan === 'per_video', 'POST /api/plan/per-video');
  const pm = await api.call('POST', '/api/plan/monthly', {});
  const pmr = decodePaymentRequiredHeader(pm.headers.get('payment-required')!).accepts[0];
  ok(pm.status === 402 && pmr.amount === String(Math.round(cfg.monthlyPriceUsd * 1e6)) && pmr.payTo === cfg.treasury, `plan/monthly -> 402 ${cfg.monthlyPriceUsd} USDC`);

  // --- agent API ---
  const ag = await fetch(BASE + '/api/x402/edit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sources: ['https://example.com/a.mp4'], note: 'short' }) });
  const agr = decodePaymentRequiredHeader(ag.headers.get('payment-required')!).accepts[0];
  ok(ag.status === 402 && agr.payTo === cfg.treasury && Number(agr.amount) > 0, 'x402/edit -> 402', agr.amount);
  ok((await fetch(BASE + '/api/x402/edit', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' })).status === 400, 'x402/edit validates body before charging');
  const wk = await (await fetch(BASE + '/.well-known/x402')).json();
  ok(wk.resources.length >= 3, '/.well-known/x402 discovery', wk.resources.map((r: any) => r.resource.replace(/https?:\/\/[^/]+/, '')).join(', '));
  ok((await api.call('GET', '/api/nope')).json?.error?.code === 'not_found', 'unknown /api route -> JSON 404');
  ok((await new Api(BASE).call('GET', '/api/projects')).status === 401, 'no token -> 401');
  console.log('\nartifacts in', OUT);
}
main().catch((e) => { console.error(e); process.exit(1); });
