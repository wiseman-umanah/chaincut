// Real-money end-to-end test on Solana devnet against a running server.
// Moves real devnet USDC: welcome grants, a paid edit, a monthly plan, a client payment with an on-chain
// review memo, and an agent buying an edit. Also checks that bad or replayed payments move no money.
//
// Run with low prices so a 20 USDC treasury covers it, e.g. server env:
//   EDIT_PRICE_USD=1 API_EDIT_PRICE_USD=0.5 MONTHLY_PRICE_USD=1.5 WELCOME_USDC=3 WELCOME_SOL=0.01
// then: BASE=http://localhost:4100 npx tsx scripts/e2e-devnet.ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { x402Client } from '@x402/core/client';
import { x402HTTPClient, decodePaymentRequiredHeader, decodePaymentResponseHeader } from '@x402/core/http';
import { ExactSvmScheme } from '@x402/svm/exact/client';
import { Api, newKeypair, toSigner, type Kp } from './lib.js';

const BASE = process.env.BASE ?? 'http://localhost:4100';
const ELEVEN = process.env.ELEVENLABS_API_KEY ?? readEnv('ELEVENLABS_API_KEY');
const OUT = fs.mkdtempSync(path.join(os.tmpdir(), 'chaincut-e2e-'));
let failures = 0;
const ok = (c: boolean, m: string, extra = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}${extra ? '  ' + extra : ''}`); if (!c) failures++; };
const info = (m: string) => console.log(`INFO  ${m}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const sh = (cmd: string, args: string[]) => { const r = spawnSync(cmd, args, { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`${cmd} failed: ${r.stderr}`); return r.stdout; };

function readEnv(k: string): string {
  const f = path.resolve(import.meta.dirname, '../.env');
  if (!fs.existsSync(f)) return '';
  const m = new RegExp(`^${k}=(.*)$`, 'm').exec(fs.readFileSync(f, 'utf8'));
  return m ? m[1].trim() : '';
}

// Every test wallet is saved so leftover USDC can be swept back (scripts/sweep-test-wallets.ts).
const WALLET_DIR = path.resolve(import.meta.dirname, '..', process.env.E2E_WALLETS ?? 'data-e2e/test-wallets');
function testWallet(role: string): Kp {
  const kp = newKeypair();
  fs.mkdirSync(WALLET_DIR, { recursive: true });
  fs.writeFileSync(path.join(WALLET_DIR, `${role}-${Date.now()}-${kp.address.slice(0, 6)}.json`), JSON.stringify(Array.from(kp.secret)), { mode: 0o600 });
  return kp;
}

// ---------- devnet RPC helpers ----------
let RPC = 'https://api.devnet.solana.com';
let MINT = '';
async function rpc(method: string, params: unknown[]): Promise<any> {
  for (let i = 0; i < 6; i++) {
    const r = await fetch(RPC, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) });
    if (r.status === 429) { await sleep(1500 * (i + 1)); continue; }
    const j: any = await r.json();
    if (j.error) throw new Error(`${method}: ${JSON.stringify(j.error)}`);
    return j.result;
  }
  throw new Error(`${method}: rate limited`);
}
async function usdc(owner: string): Promise<number> {
  const r = await rpc('getTokenAccountsByOwner', [owner, { mint: MINT }, { encoding: 'jsonParsed', commitment: 'confirmed' }]);
  return r.value.reduce((a: number, x: any) => a + Number(x.account.data.parsed.info.tokenAmount.amount), 0) / 1e6;
}
async function sol(owner: string): Promise<number> { return (await rpc('getBalance', [owner, { commitment: 'confirmed' }])).value / 1e9; }
async function getTx(sig: string): Promise<any> {
  for (let i = 0; i < 20; i++) {
    const t = await rpc('getTransaction', [sig, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }]);
    if (t) return t;
    await sleep(1500);
  }
  throw new Error(`tx ${sig} not found`);
}
/** Inspect a settled payment on-chain: fee payer, memo, USDC deltas per owner. */
async function inspect(sig: string) {
  const t = await getTx(sig);
  const keys = t.transaction.message.accountKeys.map((k: any) => (typeof k === 'string' ? k : k.pubkey));
  const memos = t.transaction.message.instructions.filter((i: any) => i.program === 'spl-memo').map((i: any) => String(i.parsed));
  const delta: Record<string, number> = {};
  const bal = (arr: any[], sign: number) => arr.filter((b) => b.mint === MINT).forEach((b) => { delta[b.owner] = (delta[b.owner] ?? 0) + sign * Number(b.uiTokenAmount.amount) / 1e6; });
  bal(t.meta.postTokenBalances ?? [], 1); bal(t.meta.preTokenBalances ?? [], -1);
  return { err: t.meta.err, feePayer: keys[0], fee: t.meta.fee, memos, delta };
}

// ---------- x402 client ----------
async function x402For(kp: Kp, caip2: string) {
  const core = x402Client.fromConfig({
    schemes: [{ network: caip2 as any, client: new ExactSvmScheme((await toSigner(kp)) as any, { rpcUrl: RPC } as any) }],
    spendControls: { maxAmountPerPayment: '$5' },
  } as any);
  return new x402HTTPClient(core);
}
/** Do one x402 request by hand so the test can see and replay the PAYMENT-SIGNATURE header. */
async function payRequest(api: Api, client: x402HTTPClient, method: string, p: string, body: unknown) {
  const first = await api.call(method, p, body);
  if (first.status !== 402) return { first, paid: null as any, header: null as any };
  const required = client.getPaymentRequiredResponse((n) => first.headers.get(n), first.json);
  const payload = await client.createPaymentPayload(required);
  const header = client.encodePaymentSignatureHeader(payload);
  const paid = await api.call(method, p, body, { headers: header as any });
  return { first, paid, header };
}
const settledTx = (r: { headers: Headers }) => { const h = r.headers.get('payment-response'); return h ? decodePaymentResponseHeader(h).transaction : null; };

// ---------- users ----------
async function signUp(api: Api, kp: Kp, name: string, handle: string) {
  await api.login(kp);
  const p = await api.call('POST', '/api/profile', { name, handle, city: 'Lagos' });
  if (p.status !== 200) throw new Error('profile ' + p.text);
  const s = await api.call('POST', '/api/auth/email/start', { email: `${handle}@example.com` });
  await api.call('POST', '/api/auth/email/verify', { email: `${handle}@example.com`, code: s.json.devCode });
}
async function poll(api: Api, jobId: string, label: string) {
  let last = '';
  for (let i = 0; i < 2400; i++) {
    const j = (await api.call('GET', `/api/jobs/${jobId}`)).json;
    if (j.stage !== last) { info(`${label}: ${j.stage}`); last = j.stage; }
    if (j.stage === 'done' || j.stage === 'error') return j;
    await sleep(1000);
  }
  throw new Error('job timeout');
}
async function upload(api: Api, pid: string, file: string) {
  const fd = new FormData();
  fd.set('kind', 'video'); fd.set('position', '0'); fd.set('name', path.basename(file));
  fd.set('file', await fs.openAsBlob(file), path.basename(file));
  return api.call('POST', `/api/projects/${pid}/clips`, fd);
}

// ---------- footage: a real spoken clip from ElevenLabs TTS, with filler words and a long pause ----------
async function tts(text: string, file: string) {
  const voices: any = await (await fetch('https://api.elevenlabs.io/v1/voices', { headers: { 'xi-api-key': ELEVEN } })).json();
  const voice = voices.voices?.[0]?.voice_id;
  if (!voice) throw new Error('no ElevenLabs voice available: ' + JSON.stringify(voices).slice(0, 200));
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voice}?output_format=mp3_44100_128`, {
    method: 'POST', headers: { 'xi-api-key': ELEVEN, 'content-type': 'application/json' },
    body: JSON.stringify({ text, model_id: 'eleven_flash_v2_5' }),
  });
  if (!r.ok) throw new Error(`TTS ${r.status}: ${(await r.text()).slice(0, 300)}`);
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}
async function makeTalkingClip(): Promise<string> {
  const a = path.join(OUT, 'a.mp3'), b = path.join(OUT, 'b.mp3'), out = path.join(OUT, 'talk.mp4');
  await tts('Um, so most founders wait for permission. Uh, I stopped waiting, and I shipped from Lagos in three days.', a);
  await tts('Erm, we built it on Solana. No middlemen, just clients and fast money. Thanks for watching.', b);
  // 3 s of silence between the two takes, over a moving 9:16 picture
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-i', a, '-i', b, '-f', 'lavfi', '-i', 'anullsrc=r=44100:cl=mono',
    '-filter_complex', '[2:a]atrim=0:3[s];[0:a][s][1:a]concat=n=3:v=0:a=1[aud]', '-map', '[aud]', path.join(OUT, 'voice.wav')]);
  const dur = parseFloat(sh('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', path.join(OUT, 'voice.wav')]));
  sh('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc2=size=720x1280:rate=30:duration=${dur}`, '-i', path.join(OUT, 'voice.wav'),
    '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', out]);
  info(`talking clip ${dur.toFixed(1)} s at ${out}`);
  return out;
}

async function main() {
  const cfg = (await (await fetch(`${BASE}/api/config`)).json()) as any;
  RPC = cfg.rpcUrl; MINT = cfg.usdcMint;
  info(`server ${BASE}  edit $${cfg.editPriceUsd}  monthly $${cfg.monthlyPriceUsd}  features ${JSON.stringify(cfg.features)}`);
  ok(cfg.features.transcription && cfg.features.llm, 'ElevenLabs and Groq are enabled');
  const treasuryStart = await usdc(cfg.treasury);
  const facSolStart = await sol(cfg.feePayer);
  info(`treasury ${treasuryStart} USDC, facilitator ${facSolStart} SOL`);

  const clip = await makeTalkingClip();

  // ===== Creator signs up and gets the welcome grant =====
  const C = testWallet('creator'); const capi = new Api(BASE);
  await signUp(capi, C, 'Ada Test', `ada${Date.now().toString(36).slice(-6)}`);
  const w = await capi.call('POST', '/api/wallet/welcome');
  ok(w.status === 200 && !!w.json.tx, 'welcome grant settles on devnet', w.json?.tx ?? w.text);
  ok((await capi.call('POST', '/api/wallet/welcome')).status === 409, 'second welcome grant is refused');
  const cUsdc0 = await usdc(C.address); const cSol0 = await sol(C.address);
  ok(Math.abs(cUsdc0 - Number(w.json.usdcMicro) / 1e6) < 1e-9, 'creator wallet holds the granted USDC', `${cUsdc0} USDC, ${cSol0} SOL`);

  // E2E_TAIL=1 skips straight to the monthly plan, broke wallet and agent sections (for re-runs on a low treasury).
  const TAIL = process.env.E2E_TAIL === '1';
  let proj: any, proj2: any, payTx: string | undefined;
  const cClient = await x402For(C, cfg.caip2);
  if (TAIL) {
    proj = (await capi.call('POST', '/api/projects', { name: 'Tail project' })).json;
    ok((await upload(capi, proj.id, clip)).status === 201, 'upload spoken clip');
    proj2 = proj;
  } else {
  // ===== Paid edit (x402 #1) =====
  proj = (await capi.call('POST', '/api/projects', { name: 'Why Lagos', description: 'e2e' })).json;
  await capi.call('PATCH', `/api/projects/${proj.id}`, { extras: { note: { text: 'Keep it tight. Highlight the word Lagos.' }, audio: { mood: 'Uplifting', sfx: false }, stickers: { auto: true, tags: ['Lagos', 'Solana'] } } });
  ok((await upload(capi, proj.id, clip)).status === 201, 'upload spoken clip');
  const r1 = await payRequest(capi, cClient, 'POST', `/api/projects/${proj.id}/render`, {});
  const req1 = decodePaymentRequiredHeader(r1.first.headers.get('payment-required')!);
  ok(r1.first.status === 402 && req1.accepts[0].payTo === cfg.treasury && req1.accepts[0].amount === String(Math.round(cfg.editPriceUsd * 1e6)), 'render answers 402 with the edit price to the treasury');
  ok(r1.paid?.status === 202, 'render accepted after x402 payment', `${r1.paid?.status} ${r1.paid?.text?.slice(0, 160)}`);
  const editTx = settledTx(r1.paid);
  ok(!!editTx && r1.paid.json.job.paymentTx === editTx, 'PAYMENT-RESPONSE carries the settled tx and the job records it', editTx ?? '');
  if (editTx) {
    const t = await inspect(editTx);
    ok(!t.err, 'edit payment tx succeeded on-chain');
    ok(t.feePayer === cfg.feePayer, 'network fee paid by the ChainCut facilitator, not the creator');
    ok(Math.abs((t.delta[cfg.treasury] ?? 0) - cfg.editPriceUsd) < 1e-9 && Math.abs((t.delta[C.address] ?? 0) + cfg.editPriceUsd) < 1e-9, 'exactly the edit price moved creator → treasury', JSON.stringify(t.delta));
  }
  ok(Math.abs((await sol(C.address)) - cSol0) < 1e-9, "creator's SOL untouched by the payment");

  // Replay the same signed payment on another project: must not be accepted again
  proj2 = (await capi.call('POST', '/api/projects', { name: 'Replay target' })).json;
  await upload(capi, proj2.id, clip);
  const replay = await capi.call('POST', `/api/projects/${proj2.id}/render`, {}, { headers: r1.header });
  ok(replay.status === 402, 'replaying a used PAYMENT-SIGNATURE is rejected', `${replay.status} ${replay.json?.error?.message ?? ''}`);

  const job1 = await poll(capi, r1.paid.json.job.id, 'render v1');
  ok(job1.stage === 'done', 'render v1 finished', job1.error ?? '');
  let detail = (await capi.call('GET', `/api/projects/${proj.id}`)).json;
  const v1 = detail.versions.find((v: any) => v.n === 1);
  ok(!!v1, 'version 1 exists', v1 ? `${v1.durationSec}s · ${v1.changesSummary}` : '');
  if (v1) {
    const fin = path.join(OUT, 'v1.mp4');
    const fr = await fetch(new URL(v1.videoUrl, BASE)); fs.writeFileSync(fin, Buffer.from(await fr.arrayBuffer()));
    const probe = sh('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height', '-of', 'csv=p=0', fin]);
    ok(/video,1080,1920/.test(probe) && /audio/.test(probe), 'final is 1080x1920 with audio', probe.replace(/\n/g, ' '));
    ok(v1.durationSec < detail.inputSec - 2, 'edit is shorter than the footage (pause and fillers cut)', `${detail.inputSec}s → ${v1.durationSec}s`);
    const srt = v1.srtUrl ? await (await fetch(new URL(v1.srtUrl, BASE))).text() : '';
    ok(/lagos/i.test(srt) && /solana/i.test(srt), 'captions come from the real transcript', srt.split('\n').filter((l) => /[a-z]/i.test(l)).slice(0, 4).join(' / '));
    ok(!/\b(um|uh|erm)\b/i.test(srt), 'filler words are not in the captions');
    sh('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '2', '-i', fin, '-frames:v', '1', '-vf', 'scale=360:-2', path.join(OUT, 'v1-frame.png')]);
    const pr = path.join(OUT, 'preview.mp4'); fs.writeFileSync(pr, Buffer.from(await (await fetch(new URL(v1.previewUrl, BASE))).arrayBuffer()));
    sh('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '2', '-i', pr, '-frames:v', '1', path.join(OUT, 'preview-frame.png')]);
    const aud = sh('ffmpeg', ['-hide_banner', '-i', fin, '-af', 'volumedetect', '-f', 'null', '-']);
    void aud;
  }

  // ===== Revision via Groq =====
  const rv = await capi.call('POST', `/api/projects/${proj.id}/revise`, { instructions: 'Make the captions bigger and drop the "thanks for watching" at the end.' });
  ok(rv.status === 202 || rv.status === 200, 'revise accepted (free)', String(rv.status));
  const job2 = await poll(capi, rv.json.job.id, 'revise v2');
  detail = (await capi.call('GET', `/api/projects/${proj.id}`)).json;
  const v2 = detail.versions.find((v: any) => v.n === 2);
  ok(job2.stage === 'done' && !!v2, 'version 2 rendered', v2 ? `${v2.durationSec}s · ${v2.changesSummary}` : job2.error);
  if (v1 && v2) ok(v2.durationSec < v1.durationSec, 'v2 dropped the ending', `${v1.durationSec}s → ${v2.durationSec}s`);
  if (v2?.srtUrl) ok(!/thanks for watching/i.test(await (await fetch(new URL(v2.srtUrl, BASE))).text()), '"thanks for watching" is gone from v2 captions');

  // ===== Share at a price; client rejects, ChainCut applies fixes =====
  const share = (await capi.call('POST', `/api/projects/${proj.id}/share`, { priceUsd: 1 })).json;
  ok(!!share.slug && share.priceUsd === 1, 'share created at $1', share.url);
  const K = testWallet('client'); const kapi = new Api(BASE);
  await signUp(kapi, K, 'Chidi Client', `chidi${Date.now().toString(36).slice(-6)}`);
  const kw = await kapi.call('POST', '/api/wallet/welcome');
  ok(kw.status === 200, 'client funded with the welcome grant', kw.json?.tx ?? kw.text);
  const pubApi = new Api(BASE);
  let booth = (await pubApi.call('GET', `/api/public/booth/${share.slug}`)).json;
  ok(booth.pay?.payTo === C.address && booth.pay?.amountMicro === '1000000', 'booth shows creator wallet as payee and $1', JSON.stringify(booth.pay));
  const rej = await pubApi.call('POST', `/api/public/booth/${share.slug}/reject`, { comments: [{ t: 1.5, text: 'Music is too loud under your voice here.' }, { t: null, text: 'Move the captions up a little.' }], name: 'Chidi O.' });
  ok(rej.status === 200 && rej.json.status === 'changes', 'client rejects with comments → status changes');
  const payWhileChanges = await pubApi.call('POST', `/api/public/booth/${share.slug}/pay`, { rating: 5 });
  ok(payWhileChanges.status === 409, 'paying is blocked while changes are requested');
  const fx = await capi.call('POST', `/api/projects/${proj.id}/fixes/apply`, {});
  ok(fx.status === 202 || fx.status === 200, 'creator applies fixes', String(fx.status));
  const job3 = await poll(capi, fx.json.job.id, 'fixes v3');
  detail = (await capi.call('GET', `/api/projects/${proj.id}`)).json;
  const v3 = detail.versions.find((v: any) => v.n === 3);
  ok(job3.stage === 'done' && !!v3, 'version 3 rendered from client comments', v3?.changesSummary ?? job3.error);
  ok(detail.comments.every((c: any) => c.resolved), 'client comments marked resolved');
  const sv = await capi.call('POST', `/api/projects/${proj.id}/share/send-version`, { note: 'Fixed both.' });
  ok(sv.status === 200 && sv.json.versionN === 3 && sv.json.status === 'reviewing', 'version 3 sent to client');

  // ===== Client pays with review in the memo (x402 #2) =====
  booth = (await (await pubApi.call('POST', `/api/public/booth/${share.slug}/approve`, {})).json);
  ok(booth.status === 'approved', 'client approves');
  const kClient = await x402For(K, cfg.caip2);
  const kUsdc0 = await usdc(K.address); const cBefore = await usdc(C.address);

  // Tamper: sign a payment for a 5-star memo, then submit it with a 1-star body. Must be rejected, no money moves.
  const good = { rating: 5, comment: 'Clean cut, captions exactly right.', payerName: 'Chidi O.' };
  const g402 = await pubApi.call('POST', `/api/public/booth/${share.slug}/pay`, good);
  const req2 = decodePaymentRequiredHeader(g402.headers.get('payment-required')!);
  ok(g402.status === 402 && req2.accepts[0].payTo === C.address && (req2.accepts[0].extra as any)?.memo === `cc1|${share.slug}|5|Clean cut, captions exactly right.`, '402 carries creator payTo and the review memo', (req2.accepts[0].extra as any)?.memo);
  const forged = kClient.encodePaymentSignatureHeader(await kClient.createPaymentPayload(kClient.getPaymentRequiredResponse((n) => g402.headers.get(n), g402.json)));
  const tampered = await pubApi.call('POST', `/api/public/booth/${share.slug}/pay`, { ...good, rating: 1 }, { headers: forged as any });
  ok(tampered.status === 402, 'payment signed for 5★ cannot be submitted as 1★', `${tampered.status} ${tampered.json?.error?.message ?? ''}`);
  await sleep(4000);
  ok(Math.abs((await usdc(K.address)) - kUsdc0) < 1e-9, 'tampered attempt moved no USDC');

  // Real payment, double-submitted: two separately signed payments race for the same video. Exactly one may settle.
  const p402 = await pubApi.call('POST', `/api/public/booth/${share.slug}/pay`, good);
  const preq = kClient.getPaymentRequiredResponse((n) => p402.headers.get(n), p402.json);
  const hA = kClient.encodePaymentSignatureHeader(await kClient.createPaymentPayload(preq));
  const hB = kClient.encodePaymentSignatureHeader(await kClient.createPaymentPayload(preq));
  const [ra, rb] = await Promise.all([
    pubApi.call('POST', `/api/public/booth/${share.slug}/pay`, good, { headers: hA as any }),
    pubApi.call('POST', `/api/public/booth/${share.slug}/pay`, good, { headers: hB as any }),
  ]);
  const wins = [ra, rb].filter((r) => r.status === 200);
  ok(wins.length === 1, 'double-submitted payment settles exactly once', `${ra.status}/${rb.status} ${[ra, rb].find((r) => r.status !== 200)?.json?.error?.code ?? ''}`);
  await sleep(4000);
  ok(Math.abs(kUsdc0 - (await usdc(K.address)) - 1) < 1e-9, 'client was charged exactly $1');
  const paid = { paid: wins[0] ?? ra };
  ok(paid.paid?.status === 200, 'client payment settles', `${paid.paid?.status} ${paid.paid?.text?.slice(0, 200)}`);
  payTx = paid.paid?.json?.tx;
  if (payTx) {
    const t = await inspect(payTx);
    ok(!t.err, 'client payment tx succeeded on-chain', `https://explorer.solana.com/tx/${payTx}?cluster=devnet`);
    ok(t.feePayer === cfg.feePayer, 'client paid no network fee (facilitator did)');
    ok(t.memos.some((m: string) => m.endsWith(`cc1|${share.slug}|5|Clean cut, captions exactly right.`)), 'review memo is in the same transaction as the payment', JSON.stringify(t.memos));
    ok(Math.abs((t.delta[C.address] ?? 0) - 1) < 1e-9 && Math.abs((t.delta[K.address] ?? 0) + 1) < 1e-9, '$1 USDC went client → creator directly', JSON.stringify(t.delta));
  }
  ok(Math.abs((await usdc(C.address)) - cBefore - 1) < 1e-9, 'creator balance up by exactly $1');
  const dl = paid.paid?.json?.downloadUrl ? await fetch(paid.paid.json.downloadUrl) : null;
  ok(dl?.status === 200 && (dl.headers.get('content-type') ?? '').includes('video'), 'paid download link serves the full video', `${dl?.status} ${dl?.headers.get('content-type')}`);
  const again = await payRequest(pubApi, kClient, 'POST', `/api/public/booth/${share.slug}/pay`, good);
  ok(again.first.status === 409, 'second payment for the same video is refused before any 402');
  const page = (await pubApi.call('GET', `/api/public/creators/${(await capi.call('GET', '/api/me')).json.user.handle}?verify=1`)).json;
  const rvw = page.reviews?.find((r: any) => r.tx === payTx);
  ok(!!rvw && rvw.rating === 5 && rvw.verified === true && rvw.seeded !== true, 'review appears on the public page and verifies on-chain', JSON.stringify(rvw ?? null).slice(0, 200));
  booth = (await pubApi.call('GET', `/api/public/booth/${share.slug}`)).json;
  ok(booth.status === 'paid' && booth.receipt?.tx === payTx, 'booth shows paid + receipt on reload');

  }

  // ===== Monthly plan (x402 #1b), then a render needs no payment =====
  const mp = await payRequest(capi, cClient, 'POST', '/api/plan/monthly', {});
  ok(mp.first.status === 402 && mp.paid?.status === 200 && mp.paid.json.plan === 'monthly', 'monthly plan bought over x402', `${mp.paid?.status} ${settledTx(mp.paid) ?? mp.paid?.text?.slice(0, 120)}`);
  const free = await capi.call('POST', `/api/projects/${proj2.id}/render`, {});
  ok(free.status === 202 && !free.json.job.paymentTx, 'render on monthly plan needs no payment');
  if (free.status === 202) await poll(capi, free.json.job.id, 'monthly render');

  // ===== Broke user cannot pay =====
  const B = testWallet('broke'); const bapi = new Api(BASE);
  await signUp(bapi, B, 'Broke', `broke${Date.now().toString(36).slice(-6)}`);
  const bp = (await bapi.call('POST', '/api/projects', { name: 'x' })).json; await upload(bapi, bp.id, clip);
  let brokeStatus = 0; let brokeMsg = '';
  try {
    const br = await payRequest(bapi, await x402For(B, cfg.caip2), 'POST', `/api/projects/${bp.id}/render`, {});
    brokeStatus = br.paid?.status ?? br.first.status; brokeMsg = br.paid?.json?.error?.message ?? '';
  } catch (e: any) { brokeStatus = -1; brokeMsg = 'client refused: ' + e.message; }
  ok(brokeStatus === 402 || brokeStatus === -1, 'wallet with no USDC cannot start an edit', `${brokeStatus} ${brokeMsg.slice(0, 140)}`);
  ok((await bapi.call('GET', `/api/projects/${proj.id}`)).status === 404, "another user can't read the creator's project");

  // ===== Agent buys an edit (x402 #3) =====
  const A = testWallet('agent');
  // The agent itself needs no account; a throwaway profile is only used here to fund its wallet with the welcome grant.
  const aapi = new Api(BASE); await signUp(aapi, A, 'Agent', `agent${Date.now().toString(36).slice(-6)}`);
  ok((await aapi.call('POST', '/api/wallet/welcome')).status === 200, 'agent wallet funded');
  const apub = new Api(BASE);
  const ag = await payRequest(apub, await x402For(A, cfg.caip2), 'POST', '/api/x402/edit', { sources: ['https://download.samplelib.com/mp4/sample-10s.mp4'], note: 'Make it punchy', captions: true });
  ok(ag.first.status === 402 && ag.paid?.status === 202, 'agent buys an edit over x402 with no account', `${ag.paid?.status} ${settledTx(ag.paid) ?? ag.paid?.text?.slice(0, 160)}`);
  if (ag.paid?.status === 202) {
    let j: any;
    for (let i = 0; i < 2400; i++) { j = (await apub.call('GET', `/api/x402/edit/${ag.paid.json.jobId}`)).json; if (j.stage === 'done' || j.stage === 'error') break; await sleep(1000); }
    ok(j.stage === 'done' && !!j.resultUrl, 'agent edit finished with a result URL', j.error ?? j.resultUrl);
  }
  const wk = (await apub.call('GET', '/.well-known/x402')).json;
  ok(JSON.stringify(wk).includes('/api/x402/edit'), '/.well-known/x402 lists the edit API');

  // ===== Accounting =====
  const treasuryEnd = await usdc(cfg.treasury); const facSolEnd = await sol(cfg.feePayer);
  info(`treasury ${treasuryStart} → ${treasuryEnd} USDC; facilitator ${facSolStart} → ${facSolEnd} SOL (${((facSolStart - facSolEnd) * 1e9).toFixed(0)} lamports in fees/rent)`);
  if (!TAIL) {
    const fin = (await capi.call('GET', '/api/finance?period=m0')).json;
    ok(fin.earnedUsd >= 1, 'creator finance shows the $1 earned', JSON.stringify(fin).slice(0, 160));
    const wal = (await capi.call('GET', '/api/wallet')).json;
    ok(wal.activity.some((a: any) => a.tx === payTx), 'creator wallet activity lists the client payment');
  }

  console.log(`\nartifacts in ${OUT}`);
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exitCode = failures ? 1 : 0;
}
main().catch((e) => { console.error(e); process.exitCode = 1; });
