// In-app mock server (EXPO_PUBLIC_MOCK=1). Mirrors docs/CONTRACT.md closely enough to exercise every screen offline.
import type {
  Activity, AppConfig, Booth, Clip, Comment, CreatorPage, Extras, Finance, JobStatus, Me, ProjectDetail, ProjectSummary, Share, User, Version, WalletInfo,
} from './types';

const SAMPLE = 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4';
const now = () => new Date().toISOString();
const ago = (d: number) => new Date(Date.now() - d * 86400000).toISOString();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rid = () => Math.random().toString(36).slice(2, 14);

export const MOCK_CONFIG: AppConfig = {
  network: 'solana-devnet', caip2: 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1', rpcUrl: 'https://api.devnet.solana.com',
  usdcMint: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU', treasury: '5ZW6VwkM7W4X4wYSj1r6nX2Tqf6nB7kD9pQ3mA8cYhzE',
  feePayer: '8YtqfWqzsPz8Vn3fC4pQq5wH2vB7mJ9dKx6LrNa1TgUe', editPriceUsd: 3.5, monthlyPriceUsd: 15, maxInputSec: 600, maxOutputSec: 180,
  publicUrl: 'https://chaincut.example', features: { transcription: true, llm: true, music: false, welcomeGrant: true },
};

let user: User | null = null;
let granted = false;
let email: string | null = null;
let lastAddr = 'MockWa11et1111111111111111111111111111111111';
const taken = ['ada', 'admin', 'chaincut', 'support', 'help'];

const version = (n: number, dur: number): Version => ({ n, videoUrl: SAMPLE, previewUrl: SAMPLE, thumbUrl: '', srtUrl: null, durationSec: dur, changesSummary: n > 1 ? 'Trimmed the pause, moved captions up, lowered the music.' : null, createdAt: ago(2) });

function summary(id: string, name: string, status: ProjectSummary['status'], dur: number | null, shareStatus: ProjectSummary['shareStatus'], price: number | null, daysAgo: number): ProjectSummary {
  return { id, name, description: null, status, durationSec: dur, thumbUrl: null, shareStatus, priceUsd: price, updatedAt: ago(daysAgo), createdAt: ago(daysAgo + 1) };
}
const share = (slug: string, price: number, status: Share['status'], round = 1, client: string | null = null): Share => ({ id: 'sh' + slug, slug, url: `${MOCK_CONFIG.publicUrl}/b/${slug}`, priceUsd: price, status, versionN: round, round, clientName: client, updatedAt: ago(1) });
const cm = (id: string, t: number | null, text: string, resolved = false): Comment => ({ id, versionN: 1, tSec: t, text, resolved, createdAt: ago(1) });

const details = new Map<string, ProjectDetail>();
function put(s: ProjectSummary, extra: Partial<ProjectDetail> = {}) {
  details.set(s.id, {
    project: s, clips: [], assets: [], extras: {}, inputSec: 300, versions: s.status === 'done' ? [version(1, s.durationSec ?? 90)] : [], job: null, share: null, comments: [], clientNote: null, ...extra,
  });
}
function seed() {
  details.clear();
  put(summary('p8', 'Meet the team', 'draft', null, null, null, 0));
  put(summary('p7', 'Lagos pitch', 'done', 167, null, null, 2));
  put(summary('p6', 'Brand reel', 'done', 92, 'changes', 250, 3), {
    share: share('k4m9xa', 250, 'changes', 1, 'Ife A.'),
    comments: [cm('c1', 14, 'Cut the long pause before "Lagos". It drags.'), cm('c2', 41, 'The captions sit on top of my logo. Move them up a little.'), cm('c3', 73, 'Music is too loud under your voice here.')],
    clientNote: 'Good start. Fix these three things and I will pay straight away.',
  });
  put(summary('p5', 'Founder story', 'done', 118, 'reviewing', 120, 4), { share: share('q7r2dn', 120, 'reviewing') });
  put(summary('p4', 'Launch teaser', 'processing', null, null, null, 0));
  put(summary('p3', 'Wedding recap', 'done', 174, 'paid', 80, 7), { share: share('w3t8pz', 80, 'paid', 1, 'Amara N.') });
  put(summary('p2', 'Podcast cold open', 'draft', null, null, null, 1));
  put(summary('p1', 'Product walkthrough', 'done', 141, 'free', 0, 14), { share: share('h5c1vy', 0, 'free') });
}
seed();

const jobs = new Map<string, { t0: number; projectId: string; kind: JobStatus['kind']; vn: number }>();
function jobStatus(id: string): JobStatus {
  const j = jobs.get(id);
  if (!j) throw merr(404, 'not_found', 'Job not found');
  const el = (Date.now() - j.t0) / 1000;
  const a = Math.min(100, (el / 4) * 100), b = Math.min(100, Math.max(0, ((el - 2.5) / 4) * 100)), c = Math.min(100, Math.max(0, ((el - 5.5) / 4) * 100));
  const done = c >= 100;
  const stage: JobStatus['stage'] = done ? 'done' : a < 100 ? 'listening' : b < 100 ? 'deciding' : 'cutting';
  if (done) {
    const d = details.get(j.projectId);
    if (d && !d.versions.find((v) => v.n === j.vn)) {
      d.versions.push(version(j.vn, 95));
      d.project = { ...d.project, status: 'done', durationSec: 95, updatedAt: now() };
    }
  }
  return { id, projectId: j.projectId, kind: j.kind, stage, progress: Math.round((a + b + c) / 3), stageProgress: [Math.round(a), Math.round(b), Math.round(c)], versionN: done ? j.vn : null, error: null, paymentTx: null };
}

function merr(status: number, code: string, message: string) {
  const e: any = new Error(message); e.status = status; e.code = code; return e;
}

function me(): Me {
  const plist = [...details.values()].map((d) => d.project);
  const fix = [...details.values()].find((d) => d.share?.status === 'changes');
  const open = fix ? fix.comments.filter((c) => !c.resolved).length : 0;
  return {
    user: user!, stats: { projects: plist.length, rating: 4.9, reviews: 18, earnedThisMonthUsd: 312, earnedThisWeekUsd: 42, boothReviewing: plist.filter((p) => p.shareStatus === 'reviewing').length },
    attention: fix ? { projectId: fix.project.id, projectName: fix.project.name, clientName: fix.share?.clientName ?? 'Client', open, total: fix.comments.length } : null,
  };
}

const ACT: Activity[] = [
  { kind: 'client', label: 'Paid by Amara N.', amountMicro: '80000000', lamports: null, asset: 'USDC', tx: '5Kq1mockTx1', at: ago(9) },
  { kind: 'edit', label: 'Founder story edit', amountMicro: '-3500000', lamports: null, asset: 'USDC', tx: '5Kq1mockTx2', at: ago(10) },
  { kind: 'send', label: 'Sent to 9xQ…b7Mi', amountMicro: '-20000000', lamports: null, asset: 'USDC', tx: '5Kq1mockTx3', at: ago(12) },
  { kind: 'welcome', label: 'Welcome grant', amountMicro: '25000000', lamports: '50000000', asset: 'USDC', tx: '5Kq1mockTx4', at: ago(20) },
];
const wallet = { usdc: 84_240_000n, lamports: 2_500_000_000n };

function finance(period: 'm0' | 'm1' | 'm3'): Finance {
  const tx = [
    { title: 'Wedding recap', who: 'Amara N.', at: ago(9), usd: 80, asset: 'USDC' as const, tx: '5Kq1mockTx1' },
    { title: 'Podcast intro', who: 'Tunde A.', at: ago(13), usd: 60, asset: 'USDC' as const, tx: '5Kq1mockTx5' },
    { title: 'Salon promo', who: 'Chidi O.', at: ago(18), usd: 102, asset: 'USDC' as const, tx: '5Kq1mockTx6' },
    { title: 'Menu reel', who: 'Bola K.', at: ago(24), usd: 70, asset: 'USDC' as const, tx: '5Kq1mockTx7' },
  ];
  const bars = period === 'm3' ? [{ label: 'Sep', usd: 410 }, { label: 'Oct', usd: 480 }, { label: 'Nov', usd: 312 }] : [{ label: 'Wk 1', usd: 70 }, { label: 'Wk 2', usd: 162 }, { label: 'Wk 3', usd: 80 }, { label: 'Wk 4', usd: 0 }];
  return { period, earnedUsd: period === 'm3' ? 1202 : 312, paidIn: [{ asset: 'USDC', usd: period === 'm3' ? 1202 : 312 }], bars, transactions: period === 'm1' ? tx.slice(0, 2) : tx };
}

const REV = [
  { rating: 5, text: 'Sent it straight to the whole team.', payerName: 'Amara N.', projectName: 'Wedding recap', tx: '8Lm1mockTxA' },
  { rating: 4, text: 'Great timing on the zooms.', payerName: 'Tunde A.', projectName: 'Podcast intro', tx: '2Qw9mockTxB' },
  { rating: 5, text: 'Clean cut, and the captions were exactly right.', payerName: 'Chidi O.', projectName: 'Salon promo', tx: '4fT2mockTxC' },
  { rating: 5, text: 'Understood the brief without me explaining it twice.', payerName: 'Bola K.', projectName: 'Menu reel', tx: '9Hd4mockTxD' },
  { rating: 5, text: 'The preview was clear, and I paid in a minute.', payerName: 'Ife A.', projectName: 'Brand reel', tx: '6Rt7mockTxE' },
];
function creatorPage(): CreatorPage {
  const u = user!;
  return {
    creator: { name: u.name, handle: u.handle, city: u.city, bio: u.bio, wallet: u.wallet, initial: u.name.charAt(0).toUpperCase() },
    stats: { rating: 4.9, reviews: 18, dist: { '5': 16, '4': 2, '3': 0, '2': 0, '1': 0 }, videosThisMonth: 14, paidOnSolanaPct: 100, turnaroundDays: 1 },
    work: [], reviews: REV.map((r, i) => ({ ...r, payerAddress: '9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin', explorerUrl: `https://explorer.solana.com/tx/${r.tx}?cluster=devnet`, at: ago(5 + i * 6) })),
    pageUrl: `${MOCK_CONFIG.publicUrl}/r/${u.handle}`,
  };
}

export async function mockUpload(path: string, fields: Record<string, string>, onProgress?: (p: number) => void) {
  for (let i = 1; i <= 5; i++) { await sleep(120); onProgress?.(i / 5); }
  const m = path.match(/^\/api\/projects\/([^/]+)\/(clips|assets)/);
  const d = m && details.get(m[1]);
  if (m && d && m[2] === 'clips') {
    const c: Clip = { id: rid(), kind: (fields.kind as any) || 'video', name: fields.name || 'clip', durationSec: 0, position: Number(fields.position || 0), thumbUrl: null };
    d.clips.push(c); return c;
  }
  const a = { id: rid(), kind: (fields.kind as any) || 'audio', name: fields.name || 'file', url: '' };
  d?.assets.push(a); return a;
}

export async function mockRequest(method: string, rawPath: string, body: any): Promise<any> {
  await sleep(120);
  const [path, qs] = rawPath.split('?');
  const q = new URLSearchParams(qs || '');
  let m: RegExpMatchArray | null;

  if (path === '/api/config') return MOCK_CONFIG;
  if (path === '/api/auth/challenge') return { message: `ChainCut wants you to sign in with your Solana account:\n${body.address}\n\nNonce: ${rid()}` };
  if (path === '/api/auth/verify') { lastAddr = body.address; if (user) user.wallet = body.address; return { token: 'mock.jwt.token', user }; }
  if (path === '/api/auth/email/start') { email = body.email; return { ok: true, devCode: '123456' }; }
  if (path === '/api/auth/email/verify') { if (body.code !== '123456') throw merr(400, 'bad_code', 'That code is not right. In mock mode it is 123456.'); return { ok: true }; }
  if ((m = path.match(/^\/api\/handles\/(.+)$/))) return { available: !taken.includes(decodeURIComponent(m[1]).toLowerCase()) };
  if (path === '/api/profile') {
    user = { id: 'u1', wallet: lastAddr, email, emailVerified: true, name: body.name, handle: body.handle, city: body.city ?? null, bio: null, plan: user?.plan ?? 'per_video', planRenewsAt: null, welcomeGranted: granted, createdAt: now() };
    return user;
  }
  if (path === '/api/me') { if (!user) throw merr(404, 'no_profile', 'No profile yet'); return me(); }
  if (path === '/api/wallet/welcome') {
    if (granted) throw merr(409, 'already_granted', 'Already granted');
    granted = true; if (user) user.welcomeGranted = true; wallet.usdc += 25_000_000n; wallet.lamports += 50_000_000n;
    return { usdcMicro: '25000000', solLamports: '50000000', tx: '5Kq1mockTx4' };
  }
  if (path === '/api/wallet') {
    const sol = Number(wallet.lamports) / 1e9, usdc = Number(wallet.usdc) / 1e6;
    return { address: user?.wallet ?? '', usdcMicro: wallet.usdc.toString(), solLamports: wallet.lamports.toString(), usd: usdc + sol * 150, solUsd: 150, activity: ACT } as WalletInfo;
  }
  if (path === '/api/projects' && method === 'GET') return [...details.values()].map((d) => d.project).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  if (path === '/api/projects' && method === 'POST') {
    const id = rid(); const s = { ...summary(id, body.name, 'draft', null, null, null, 0), description: body.description ?? null };
    put(s); return s;
  }
  if ((m = path.match(/^\/api\/projects\/([^/]+)$/))) {
    const d = details.get(m[1]); if (!d) throw merr(404, 'not_found', 'Project not found');
    if (method === 'PATCH') {
      if (body.name) d.project.name = body.name;
      if (body.description !== undefined) d.project.description = body.description;
      if (body.extras) d.extras = body.extras as Extras;
      return d.project;
    }
    return d;
  }
  if ((m = path.match(/^\/api\/projects\/([^/]+)\/render$/))) {
    const d = details.get(m[1])!; d.project.status = 'processing';
    const id = rid(); jobs.set(id, { t0: Date.now(), projectId: m[1], kind: 'render', vn: 1 });
    d.job = jobStatus(id); return { job: d.job };
  }
  if ((m = path.match(/^\/api\/projects\/([^/]+)\/(revise|fixes\/apply)$/))) {
    const d = details.get(m[1])!; const id = rid(); const vn = d.versions.length + 1;
    jobs.set(id, { t0: Date.now(), projectId: m[1], kind: 'revise', vn });
    if (m[2] === 'fixes/apply') setTimeout(() => d.comments.forEach((c) => { c.resolved = true; }), 7000);
    return { job: jobStatus(id) };
  }
  if ((m = path.match(/^\/api\/jobs\/([^/]+)$/))) return jobStatus(m[1]);
  if ((m = path.match(/^\/api\/projects\/([^/]+)\/share$/))) {
    const d = details.get(m[1])!; const price = Number(body.priceUsd) || 0;
    d.share = share(rid().slice(0, 6).toLowerCase(), price, price > 0 ? 'reviewing' : 'free');
    d.project.shareStatus = d.share.status; d.project.priceUsd = price; return d.share;
  }
  if ((m = path.match(/^\/api\/projects\/([^/]+)\/share\/send-version$/))) {
    const d = details.get(m[1])!; if (d.share) { d.share = { ...d.share, status: 'reviewing', round: d.share.round + 1, versionN: d.versions.length }; d.project.shareStatus = 'reviewing'; }
    return d.share;
  }
  if ((m = path.match(/^\/api\/comments\/([^/]+)$/))) {
    for (const d of details.values()) { const c = d.comments.find((x) => x.id === m![1]); if (c) { c.resolved = !!body.resolved; return c; } }
    throw merr(404, 'not_found', 'Comment not found');
  }
  if (path === '/api/booth') {
    const items = [...details.values()].filter((d) => d.share).map((d) => ({ ...d.share!, projectId: d.project.id, projectName: d.project.name, thumbUrl: null }));
    return { stats: { reviewing: items.filter((i) => i.status === 'reviewing').length, pendingUsd: items.filter((i) => i.status === 'reviewing').reduce((a, i) => a + i.priceUsd, 0), paidUsd: items.filter((i) => i.status === 'paid').reduce((a, i) => a + i.priceUsd, 0) }, items } as Booth;
  }
  if (path === '/api/plan/monthly') { user!.plan = 'monthly'; user!.planRenewsAt = new Date(Date.now() + 30 * 86400000).toISOString(); return user; }
  if (path === '/api/plan/per-video') { user!.plan = 'per_video'; user!.planRenewsAt = null; return user; }
  if (path === '/api/finance') return finance((q.get('period') as any) || 'm0');
  if (path === '/api/reviews') return creatorPage();
  throw merr(404, 'not_found', `Mock: no route for ${method} ${path}`);
}

/** Mock helper: pretend the device wallet signed in. */
export function mockSetWallet(addr: string) { if (user) user.wallet = addr; }
export function mockReset() { user = null; granted = false; seed(); }
export function mockHasUser() { return !!user; }
export function mockSeedUser(addr: string) {
  user = { id: 'u1', wallet: addr, email: 'ada@example.com', emailVerified: true, name: 'Ada Okafor', handle: 'adaok', city: 'Lagos', bio: null, plan: 'per_video', planRenewsAt: null, welcomeGranted: true, createdAt: ago(40) };
  granted = true;
}
