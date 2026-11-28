// App logic: boot, auth (sign-in-with-Solana), onboarding, uploads, paid edits, job tracking.
import '../wallet/polyfills';
import { getBase58Decoder } from '@solana/kit';
import {
  api, ApiErr, authHeaders, getBase, getToken, MOCK, setBase, setReauth, setToken, uploadFile, uploadClip, DEFAULT_API_URL,
} from '../api/client';
import type { AppConfig, JobStatus, Me, ProjectSummary, User, WalletInfo } from '../api/types';
import { MOCK_CONFIG, mockSeedUser, mockReset } from '../api/mock';
import {
  cacheProjects, clearDraft, Draft, emptyDraft, kvDel, kvGet, kvSet, LocalExtras, readCachedProjects, readDraft, saveDraft,
} from '../lib/db';
import { compressVideo } from '../lib/compress';
import * as KS from '../wallet/keystore';
import { deriveFromMnemonic, isValidMnemonic, newMnemonic, normalizeMnemonic } from '../wallet/derive';
import { signUtf8 } from '../wallet/signer';
import { createPayingFetch, settlementFromResponse } from '../wallet/x402';
import { getState, JobTrack, Onboarding, setState, toast } from './store';
import type { Extras } from '../api/types';

const b58 = getBase58Decoder();

// ---------- boot ----------
export async function boot() {
  const apiUrl = (await kvGet<string>('apiUrl')) || DEFAULT_API_URL;
  setBase(apiUrl);
  const [onboarding, email, faceOn, notifOn, address, config, me, projects, draft] = await Promise.all([
    kvGet<Onboarding>('onboarding'), kvGet<string>('email'), kvGet<boolean>('faceOn'), kvGet<boolean>('notifOn'), kvGet<string>('address'),
    kvGet<AppConfig>('config'), kvGet<Me>('me'), readCachedProjects(), readDraft(),
  ]);
  const wallet = await kvGet<WalletInfo>('wallet');
  const has = await KS.hasWallet();
  setState({
    apiUrl, onboarding: has ? (onboarding ?? 'done') : 'none', email, faceOn: faceOn ?? false, notifOn: notifOn ?? true,
    address: has ? address : null, config: config ?? (MOCK ? MOCK_CONFIG : null), me, wallet, projects, draft: draft ?? emptyDraft(), booted: true,
  });
  setReauth(async () => { try { await authenticate(); return getToken(); } catch { return null; } });
  ensureConfig().catch(() => {});
}

export async function ensureConfig(): Promise<AppConfig> {
  const cached = getState().config;
  try {
    const c = await api<AppConfig>('GET', '/api/config', undefined, { auth: false });
    setState({ config: c }); kvSet('config', c);
    return c;
  } catch (e) {
    if (cached) return cached;
    throw e;
  }
}
export const needConfig = async () => getState().config ?? (await ensureConfig());

export async function setApiUrl(url: string) {
  const u = url.trim().replace(/\/+$/, '');
  setBase(u); setState({ apiUrl: u }); await kvSet('apiUrl', u);
}
export async function resetApiUrl() { await kvDel('apiUrl'); setBase(DEFAULT_API_URL); setState({ apiUrl: DEFAULT_API_URL }); }

async function setOnboarding(o: Onboarding) { setState({ onboarding: o }); await kvSet('onboarding', o); }

// ---------- auth ----------
/** challenge -> sign on device -> JWT. Returns the profile (null = signed in but no profile yet). */
export async function authenticate(): Promise<User | null> {
  const key = await KS.requireKey();
  const { message } = await api<{ message: string }>('POST', '/api/auth/challenge', { address: key.address }, { auth: false });
  const signature = b58.decode(signUtf8(key, message));
  const r = await api<{ token: string; user: User | null }>('POST', '/api/auth/verify', { address: key.address, message, signature }, { auth: false });
  setToken(r.token); await KS.saveJwt(r.token);
  return r.user;
}

export async function loadMe(): Promise<Me | null> {
  try {
    const me = await api<Me>('GET', '/api/me');
    setState({ me }); kvSet('me', me);
    return me;
  } catch (e) {
    if (e instanceof ApiErr && (e.status === 404 || e.code === 'no_profile')) return null;
    throw e;
  }
}
export async function loadWallet() {
  try {
    const w = await api<WalletInfo>('GET', '/api/wallet');
    setState({ wallet: w }); kvSet('wallet', w);
    return w;
  } catch { return getState().wallet; }
}
export async function refreshProjects(): Promise<ProjectSummary[]> {
  const list = await api<ProjectSummary[]>('GET', '/api/projects');
  setState({ projects: list }); cacheProjects(list);
  return list;
}

/** After unlocking the device key: sign in and land on the right screen. Returns the route to open. */
export async function completeSignIn(): Promise<'/home' | '/setup'> {
  await needConfig().catch(() => {});
  let user = await authenticate();
  if (!user && MOCK) { mockSeedUser(getState().address ?? ''); user = await authenticate(); }
  if (!user) { await setOnboarding('setup'); return '/setup'; }
  await loadMe();
  refreshProjects().catch(() => {});
  setState({ authed: true });
  await setOnboarding('done');
  return '/home';
}

export async function unlockWithPin(pin: string): Promise<{ ok: boolean; fails: number }> {
  const r = await KS.checkPasscode(pin);
  if (r.ok) await KS.loadKey();
  return r;
}
export async function unlockWithBiometrics(reason = 'Unlock ChainCut'): Promise<boolean> {
  if (!getState().faceOn) return false;
  const ok = await KS.biometricPrompt(reason);
  if (ok) await KS.loadKey();
  return ok;
}

export async function signOut() {
  setToken(null); await KS.clearJwt(); KS.lock();
  setState({ authed: false, me: null, job: null });
}

// ---------- sign up ----------
export async function signupStart(email: string): Promise<string | undefined> {
  if (MOCK && !(await KS.hasWallet())) mockReset();
  let addr = getState().address;
  if (!(await KS.hasWallet())) {
    const mnemonic = newMnemonic();
    const key = await KS.storeWallet(mnemonic);
    addr = key.address;
    await kvSet('address', addr);
    setState({ address: addr, pendingMnemonic: mnemonic });
  } else {
    await KS.loadKey();
  }
  await needConfig().catch(() => {});
  await authenticate();
  const r = await api<{ ok: true; devCode?: string }>('POST', '/api/auth/email/start', { email });
  await kvSet('email', email);
  setState({ email });
  await setOnboarding('otp');
  return r.devCode;
}
export async function resendCode(): Promise<string | undefined> {
  const email = getState().email!;
  return (await api<{ ok: true; devCode?: string }>('POST', '/api/auth/email/start', { email })).devCode;
}
export async function verifyOtp(code: string) {
  await api('POST', '/api/auth/email/verify', { email: getState().email, code });
  await setOnboarding('setup');
}
export async function checkHandle(h: string): Promise<boolean> {
  return (await api<{ available: boolean }>('GET', `/api/handles/${encodeURIComponent(h)}`, undefined, { auth: false })).available;
}
export async function submitProfile(p: { name: string; handle: string; city?: string }) {
  const user = await api<User>('POST', '/api/profile', p);
  setState({ me: { user, stats: { projects: 0, rating: null, reviews: 0, earnedThisMonthUsd: 0, earnedThisWeekUsd: 0, boothReviewing: 0 }, attention: null } });
  await setOnboarding('passcode');
}
export async function savePasscode(pin: string) { await KS.setPasscode(pin); await setOnboarding('ready'); }
export async function setFace(on: boolean) { setState({ faceOn: on }); await kvSet('faceOn', on); }
export async function setNotif(on: boolean) { setState({ notifOn: on }); await kvSet('notifOn', on); }

/** "You're in": mark signed-in, load profile, and trigger the one-time welcome grant. */
export async function enterApp(): Promise<{ granted: boolean }> {
  let granted = false;
  try { await api('POST', '/api/wallet/welcome'); granted = true; } catch (e) { if (!(e instanceof ApiErr && e.code === 'already_granted')) { /* server or devnet hiccup: user can claim from Receive */ } }
  await loadMe().catch(() => {});
  refreshProjects().catch(() => {});
  setState({ authed: true });
  await setOnboarding('done');
  return { granted };
}
export async function claimWelcome(): Promise<boolean> {
  try { await api('POST', '/api/wallet/welcome'); await loadMe().catch(() => {}); toast('Welcome grant sent to your wallet'); return true; }
  catch (e) { toast(e instanceof ApiErr && e.code === 'already_granted' ? 'Welcome grant already claimed' : (e as Error).message); return false; }
}

// ---------- restore ----------
export async function restoreFromPhrase(phrase: string, pin: string): Promise<'/home' | '/setup'> {
  const m = normalizeMnemonic(phrase);
  if (!isValidMnemonic(m)) throw new Error('That recovery phrase is not valid. Check the 12 words and their order.');
  await deriveFromMnemonic(m);
  await KS.wipe(); setToken(null);
  const key = await KS.storeWallet(m);
  await KS.setPasscode(pin);
  await kvSet('address', key.address);
  setState({ address: key.address, authed: false });
  return completeSignIn();
}

// ---------- draft ----------
export function updateDraft(fn: (d: Draft) => Draft) {
  const d = fn(getState().draft);
  setState({ draft: d }); saveDraft(d);
}
export function resetDraft() { const d = emptyDraft(); setState({ draft: d }); clearDraft(); }

export function toApiExtras(x: LocalExtras): Extras {
  const o: Extras = {};
  if (x.audio) o.audio = { mood: x.audio.mood, sfx: x.audio.sfx };
  if (x.look) o.look = { strength: x.look.strength };
  if (x.effects) o.effects = { ...x.effects.on, density: x.effects.density };
  if (x.stickers) o.stickers = { auto: x.stickers.auto, tags: x.stickers.tags };
  if (x.note && x.note.text.trim()) o.note = { text: x.note.text.trim() };
  return o;
}

// ---------- paid requests (x402) ----------
export interface PaidResult<T> { data: T; tx: string | null }

/** POST a body to an x402-protected endpoint, paying from the device wallet. Only the treasury may be paid. */
export async function paidPost<T = any>(path: string, body: unknown): Promise<PaidResult<T>> {
  if (MOCK) { await new Promise((r) => setTimeout(r, 500)); return { data: await api<T>('POST', path, body), tx: 'MockSettlementTx1111111111111111111111111111111111111111111111111' }; }
  const cfg = await needConfig();
  const signer = await KS.requireSigner();
  const cap = Math.max(cfg.editPriceUsd, cfg.monthlyPriceUsd) + 1; // SDK default cap is $1; raise it just enough.
  const payFetch = createPayingFetch({ signer, caip2: cfg.caip2, rpcUrl: cfg.rpcUrl, allowedPayTo: [cfg.treasury], maxUsd: cap });
  const go = () => payFetch(getBase() + path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...authHeaders() }, body: JSON.stringify(body ?? {}) });
  let res: Response;
  try { res = await go(); } catch (e) {
    const msg = (e as Error).message || '';
    if (/Failed to create payment|spend|policy|No supported payment/i.test(msg)) throw new Error('The payment could not be created: ' + msg);
    throw new ApiErr(0, 'network', 'Cannot reach the ChainCut server.');
  }
  if (res.status === 401) { await authenticate(); res = await go(); }
  if (!res.ok) {
    let msg = `Payment failed (${res.status})`; let code = 'http_' + res.status;
    try { const j = await res.json(); if (j?.error) { msg = j.error.message; code = j.error.code; } } catch { /* ignore */ }
    if (res.status === 402) msg = 'Payment was not accepted. Check your USDC balance (Receive shows the devnet faucet).';
    throw new ApiErr(res.status, code, msg);
  }
  const { tx } = settlementFromResponse(res);
  return { data: (await res.json()) as T, tx };
}

export async function subscribeMonthly(): Promise<string | null> {
  const r = await paidPost<User>('/api/plan/monthly', {});
  const me = getState().me;
  if (me) { const next = { ...me, user: r.data }; setState({ me: next }); kvSet('me', next); }
  return r.tx;
}
export async function switchPerVideo() {
  const user = await api<User>('POST', '/api/plan/per-video');
  const me = getState().me;
  if (me) { const next = { ...me, user }; setState({ me: next }); kvSet('me', next); }
}

// ---------- the edit pipeline: create project, upload, pay, poll ----------
let poll: ReturnType<typeof setInterval> | null = null;
const isActive = (j: JobTrack | null) => !!j && (j.phase === 'uploading' || j.phase === 'paying' || j.phase === 'running');
export const jobActive = () => isActive(getState().job);

function patchJob(p: Partial<JobTrack>) { setState((s) => (s.job ? { job: { ...s.job, ...p } } : {})); }

export function trackJob(jobId: string, projectId: string | null) {
  if (poll) clearInterval(poll);
  const tick = async () => {
    try {
      const st = await api<JobStatus>('GET', `/api/jobs/${jobId}`);
      patchJob({ status: st, phase: st.stage === 'done' ? 'done' : st.stage === 'error' ? 'error' : 'running', error: st.error });
      if (st.stage === 'done' || st.stage === 'error') {
        if (poll) clearInterval(poll); poll = null;
        refreshProjects().catch(() => {}); loadMe().catch(() => {});
        if (st.stage === 'done') toast('Your edit is ready to review');
      }
    } catch { /* transient: keep polling */ }
  };
  tick();
  poll = setInterval(tick, 1000);
}

export async function startEdit(): Promise<void> {
  const d = getState().draft;
  const total = d.clips.length;
  const extrasN = Object.keys(d.extras).length;
  const inSec = d.clips.reduce((a, c) => a + (c.kind === 'video' ? c.durationSec : 0), 0);
  const mm = `${Math.floor(inSec / 60)}:${String(Math.round(inSec % 60)).padStart(2, '0')}`;
  const track: JobTrack = {
    projectId: d.projectId ?? null, projectName: d.name || 'Untitled project', phase: 'uploading', uploadPct: 0, uploadLabel: 'Preparing', status: null, error: null, paymentTx: null, kind: 'render',
    subtitle: `${d.name || 'Untitled project'} · ${total} ${total === 1 ? 'clip' : 'clips'} · ${mm} in${extrasN ? ` · ${extrasN} ${extrasN === 1 ? 'extra' : 'extras'}` : ''}`,
  };
  setState({ job: track });
  try {
    // 1. project
    let pid = d.projectId;
    if (!pid) {
      const p = await api<ProjectSummary>('POST', '/api/projects', { name: d.name || 'Untitled project', description: d.description || undefined });
      pid = p.id; updateDraft((x) => ({ ...x, projectId: pid }));
      patchJob({ projectId: pid });
    } else patchJob({ projectId: pid });

    // 2. clips (resumable: clips with remoteId are skipped)
    const assetsToUpload: { key: string; kind: string; uri: string; name: string; mime?: string }[] = [];
    const ex = getState().draft.extras;
    ex.audio?.files.forEach((f, i) => assetsToUpload.push({ key: `audio:${i}:${f.name}`, kind: 'audio', uri: f.uri, name: f.name, mime: f.mime }));
    if (ex.look?.lut) assetsToUpload.push({ key: 'lut:' + ex.look.lut.name, kind: 'lut', uri: ex.look.lut.uri, name: ex.look.lut.name, mime: ex.look.lut.mime });
    if (ex.look?.shot) assetsToUpload.push({ key: 'look_ref:' + ex.look.shot.name, kind: 'look_ref', uri: ex.look.shot.uri, name: ex.look.shot.name, mime: ex.look.shot.mime });
    ex.stickers?.uploads.forEach((f, i) => assetsToUpload.push({ key: `sticker:${i}:${f.name}`, kind: 'sticker', uri: f.uri, name: f.name, mime: f.mime }));
    const units = total + assetsToUpload.length;
    let doneUnits = 0;
    const setPct = (frac: number, label: string) => patchJob({ uploadPct: Math.round(((doneUnits + frac) / Math.max(1, units)) * 100), uploadLabel: label });

    for (let i = 0; i < total; i++) {
      const c = getState().draft.clips[i];
      if (c.remoteId) { doneUnits++; continue; }
      let uri = c.uri;
      if (c.kind === 'video' && !MOCK) {
        setPct(0, `Optimising clip ${i + 1} of ${total}`);
        uri = await compressVideo(c.uri, (p) => setPct(p * 0.3, `Optimising clip ${i + 1} of ${total}`));
      }
      const clip = await uploadClip<{ id: string }>(pid, uri, { kind: c.kind, position: String(i), name: c.name }, (p) => setPct(0.3 + p * 0.7, `Uploading clip ${i + 1} of ${total}`), c.kind === 'photo' ? 'image/jpeg' : 'video/mp4');
      updateDraft((x) => ({ ...x, clips: x.clips.map((cc, ci) => (ci === i ? { ...cc, remoteId: clip.id } : cc)) }));
      doneUnits++;
    }
    for (const a of assetsToUpload) {
      const uploaded = getState().draft.uploadedAssets ?? [];
      if (uploaded.includes(a.key)) { doneUnits++; continue; }
      await uploadFile(`/api/projects/${pid}/assets`, a.uri, { kind: a.kind, name: a.name }, (p) => setPct(p, `Uploading ${a.name}`), a.mime);
      updateDraft((x) => ({ ...x, uploadedAssets: [...(x.uploadedAssets ?? []), a.key] }));
      doneUnits++;
    }
    patchJob({ uploadPct: 100, uploadLabel: 'Uploaded' });

    // 3. extras
    await api('PATCH', `/api/projects/${pid}`, { extras: toApiExtras(getState().draft.extras) });

    // 4. start the edit (x402 from the device wallet unless on the monthly plan)
    patchJob({ phase: 'paying' });
    const r = await paidPost<{ job: JobStatus }>(`/api/projects/${pid}/render`, {});
    patchJob({ paymentTx: r.tx ?? r.data.job.paymentTx ?? null, status: r.data.job, phase: 'running' });
    if (r.tx || r.data.job.paymentTx) kvSet(`paytx:${pid}`, r.tx ?? r.data.job.paymentTx);
    resetDraft();
    trackJob(r.data.job.id, pid!);
    refreshProjects().catch(() => {});
  } catch (e) {
    patchJob({ phase: 'error', error: (e as Error).message || 'Something went wrong' });
  }
}

/** Track a revise / fixes job started elsewhere so the mini pill and Working screen can show it. */
export function adoptJob(job: JobStatus, projectId: string, projectName: string, kind: 'revise' | 'fixes') {
  setState({ job: { projectId, projectName, subtitle: kind === 'fixes' ? `${projectName} · applying client corrections` : `${projectName} · re-edit`, phase: 'running', uploadPct: 100, uploadLabel: '', status: job, error: null, paymentTx: null, kind } });
  trackJob(job.id, projectId);
}
export function dismissJob() { if (poll) clearInterval(poll); poll = null; setState({ job: null }); }
