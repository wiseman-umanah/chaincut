import type {
  Asset, Booth, BoothPublic, Clip, Comment, CreatorPage, Extras, Finance, Me, PayReceipt, ProjectDetail, ProjectSummary, Review, Share, ShareStatus, Version, WalletInfo, Activity,
} from '../../shared/types.js';
import { config, usd } from './config.js';
import { db } from './db.js';
import { toJobStatus } from './jobs.js';
import { storage, fileUrl, fileUrlOrNull, signedPath } from './storage.js';
import { toUser } from './auth.js';
import { currentBase, notFound, parseJson, round1 } from './util.js';
import { chainActivity, getSolBalance, getUsdcBalance } from './solana.js';

export const publicBase = () => config.publicUrl || currentBase();
export const explorer = (tx: string) => `https://explorer.solana.com/tx/${tx}?cluster=devnet`;

export function shareView(s: any): Share {
  return { id: s.id, slug: s.slug, url: `${publicBase()}/b/${s.slug}`, priceUsd: usd(s.price_micro), status: s.status as ShareStatus, versionN: s.version_n, round: s.round, clientName: s.client_name ?? null, updatedAt: s.updated_at };
}
export const commentView = (c: any): Comment => ({ id: c.id, versionN: c.version_n, tSec: c.t_sec ?? null, text: c.text, resolved: !!c.resolved, createdAt: c.created_at });
export const versionView = (v: any): Version => ({
  n: v.n, videoUrl: fileUrl(v.video_key), previewUrl: fileUrl(v.preview_key), thumbUrl: fileUrl(v.thumb_key), srtUrl: fileUrlOrNull(v.srt_key),
  durationSec: Number(v.duration_sec), changesSummary: v.changes_summary ?? null, createdAt: v.created_at,
});

export async function projectSummaries(userId: string, onlyId?: string): Promise<ProjectSummary[]> {
  const rows = await db.all(
    `SELECT p.*, s.status AS share_status, s.price_micro AS share_price,
       (SELECT thumb_key FROM versions v WHERE v.project_id = p.id ORDER BY n DESC LIMIT 1) AS thumb_key,
       (SELECT duration_sec FROM versions v WHERE v.project_id = p.id ORDER BY n DESC LIMIT 1) AS dur
     FROM projects p LEFT JOIN shares s ON s.project_id = p.id
     WHERE p.user_id = ? ${onlyId ? 'AND p.id = ?' : ''} ORDER BY p.updated_at DESC`, onlyId ? [userId, onlyId] : [userId]);
  return rows.map((r: any) => ({
    id: r.id, name: r.name, description: r.description ?? null, status: r.status, durationSec: r.dur === null || r.dur === undefined ? null : Number(r.dur),
    thumbUrl: fileUrlOrNull(r.thumb_key), shareStatus: (r.share_status as ShareStatus) ?? null, priceUsd: r.share_price === null || r.share_price === undefined ? null : usd(r.share_price),
    updatedAt: r.updated_at, createdAt: r.created_at,
  }));
}

export async function ownedProject(userId: string, id: string) {
  const p = await db.get('SELECT * FROM projects WHERE id = ? AND user_id = ?', [id, userId]);
  if (!p) throw notFound('Project not found');
  return p;
}

export async function clipView(c: any): Promise<Clip> {
  return { id: c.id, kind: c.kind, name: c.name, durationSec: Number(c.duration_sec), position: c.position, thumbUrl: c.kind === 'photo' ? fileUrl(c.storage_key) : null };
}
export const assetView = (a: any): Asset => ({ id: a.id, kind: a.kind, name: a.name, url: fileUrl(a.storage_key) });

export async function projectDetail(userId: string, id: string): Promise<ProjectDetail> {
  const p = await ownedProject(userId, id);
  const [summary] = await projectSummaries(userId, id);
  const clips = await db.all('SELECT * FROM clips WHERE project_id = ? ORDER BY position, rowid', [id]);
  const assets = await db.all('SELECT * FROM assets WHERE project_id = ? ORDER BY rowid', [id]);
  const versions = await db.all('SELECT * FROM versions WHERE project_id = ? ORDER BY n', [id]);
  const job = await db.get('SELECT * FROM jobs WHERE project_id = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', [id]);
  const share = await db.get('SELECT * FROM shares WHERE project_id = ?', [id]);
  const comments = share ? await db.all('SELECT * FROM comments WHERE share_id = ? ORDER BY version_n DESC, t_sec, created_at', [share.id]) : [];
  return {
    project: summary, clips: await Promise.all(clips.map(clipView)), assets: assets.map(assetView), extras: parseJson<Extras>(p.extras, {}), inputSec: Number(p.input_sec),
    versions: versions.map(versionView), job: job ? toJobStatus(job) : null, share: share ? shareView(share) : null, comments: comments.map(commentView), clientNote: share?.note ?? null,
  };
}

export async function boothFor(userId: string): Promise<Booth> {
  const rows = await db.all(
    `SELECT s.*, p.id AS pid, p.name AS pname,
       (SELECT thumb_key FROM versions v WHERE v.project_id = p.id AND v.n = s.version_n) AS thumb_key
     FROM shares s JOIN projects p ON p.id = s.project_id WHERE p.user_id = ? ORDER BY s.updated_at DESC`, [userId]);
  const items = rows.map((r: any) => ({ ...shareView(r), projectId: r.pid, projectName: r.pname, thumbUrl: fileUrlOrNull(r.thumb_key) }));
  const reviewing = rows.filter((r: any) => r.status === 'reviewing' || r.status === 'changes').length;
  const pending = rows.filter((r: any) => ['reviewing', 'changes', 'approved'].includes(r.status)).reduce((a: number, r: any) => a + usd(r.price_micro), 0);
  const paid = rows.filter((r: any) => r.status === 'paid').reduce((a: number, r: any) => a + usd(r.price_micro), 0);
  return { stats: { reviewing, pendingUsd: pending, paidUsd: paid }, items };
}

// ---------------------------------------------------------------------------------------------

export async function meView(u: any): Promise<Me> {
  const projects = await db.get('SELECT COUNT(*) AS c FROM projects WHERE user_id = ?', [u.id]);
  const rv = await db.get('SELECT COUNT(*) AS c, AVG(rating) AS a FROM reviews WHERE creator_id = ?', [u.id]);
  const day = 86400_000;
  const earned = async (since: number) => {
    const r = await db.get("SELECT COALESCE(SUM(amount_micro),0) AS s FROM payments WHERE kind = 'client' AND pay_to = ? AND created_at >= ?", [u.wallet, new Date(Date.now() - since).toISOString()]);
    return usd(r.s);
  };
  const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0);
  const monthRow = await db.get("SELECT COALESCE(SUM(amount_micro),0) AS s FROM payments WHERE kind = 'client' AND pay_to = ? AND created_at >= ?", [u.wallet, start.toISOString()]);
  const reviewing = await db.get("SELECT COUNT(*) AS c FROM shares s JOIN projects p ON p.id = s.project_id WHERE p.user_id = ? AND s.status = 'reviewing'", [u.id]);
  const att = await db.get(
    `SELECT p.id AS pid, p.name AS pname, s.id AS sid, s.client_name AS cn,
       (SELECT COUNT(*) FROM comments c WHERE c.share_id = s.id AND c.resolved = 0) AS open,
       (SELECT COUNT(*) FROM comments c WHERE c.share_id = s.id) AS total
     FROM shares s JOIN projects p ON p.id = s.project_id WHERE p.user_id = ? AND s.status = 'changes' ORDER BY s.updated_at DESC LIMIT 1`, [u.id]);
  return {
    user: toUser(u),
    stats: {
      projects: Number(projects.c), rating: rv.c ? round1(Number(rv.a)) : null, reviews: Number(rv.c),
      earnedThisMonthUsd: usd(monthRow.s), earnedThisWeekUsd: await earned(7 * day), boothReviewing: Number(reviewing.c),
    },
    attention: att ? { projectId: att.pid, projectName: att.pname, clientName: att.cn ?? 'Your client', open: Number(att.open), total: Number(att.total) } : null,
  };
}

// ---------------------------------------------------------------------------------------------

const label = (p: any): string => {
  switch (p.kind) {
    case 'client': return p.payer_name ? `Paid by ${p.payer_name}` : 'Client payment';
    case 'edit': return 'Video edit';
    case 'plan': return 'Monthly plan';
    case 'welcome': return 'Welcome grant';
    case 'api': return 'API edit';
    default: return p.kind;
  }
};

export async function walletView(u: any): Promise<WalletInfo> {
  let usdc = 0n; let sol = 0n;
  try { [usdc, sol] = await Promise.all([getUsdcBalance(u.wallet), getSolBalance(u.wallet)]); } catch (e) { console.warn('[wallet] RPC balance failed', (e as Error).message.slice(0, 100)); }
  const rows = await db.all(
    `SELECT p.*, r.payer_name FROM payments p LEFT JOIN reviews r ON r.tx = p.tx WHERE p.user_id = ? OR p.pay_to = ? ORDER BY p.created_at DESC LIMIT 40`, [u.id, u.wallet]);
  const seen = new Set<string>();
  const act: Activity[] = rows.filter((p: any) => { if (seen.has(p.tx)) return false; seen.add(p.tx); return true; }).map((p: any) => {
    const incoming = p.pay_to === u.wallet && p.kind === 'client';
    const welcome = p.kind === 'welcome';
    const proj = p.kind === 'client' || p.kind === 'welcome';
    void proj;
    return {
      kind: p.kind === 'client' ? 'client' : p.kind, label: label(p), amountMicro: String(incoming || welcome ? p.amount_micro : -p.amount_micro), lamports: null, asset: 'USDC', tx: p.tx, at: p.created_at,
    } as Activity;
  });
  for (const a of await chainActivity(u.wallet, seen)) act.push(a);
  act.sort((a, b) => (a.at < b.at ? 1 : -1));
  const solUsd = config.solUsd;
  return { address: u.wallet, usdcMicro: usdc.toString(), solLamports: sol.toString(), usd: Math.round((Number(usdc) / 1e6 + (Number(sol) / 1e9) * solUsd) * 100) / 100, solUsd, activity: act.slice(0, 40) };
}

export async function financeView(u: any, period: 'm0' | 'm1' | 'm3'): Promise<Finance> {
  const now = new Date();
  const monthStart = (back: number) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
  const from = period === 'm0' ? monthStart(0) : period === 'm1' ? monthStart(1) : monthStart(2);
  const to = period === 'm1' ? monthStart(0) : new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  const rows = await db.all(
    `SELECT p.*, pr.name AS pname, r.payer_name FROM payments p
       LEFT JOIN shares s ON s.id = p.share_id LEFT JOIN projects pr ON pr.id = s.project_id LEFT JOIN reviews r ON r.tx = p.tx
     WHERE p.pay_to = ? AND p.kind = 'client' AND p.created_at >= ? AND p.created_at < ? ORDER BY p.created_at DESC`, [u.wallet, from.toISOString(), to.toISOString()]);
  const total = rows.reduce((a: number, r: any) => a + usd(r.amount_micro), 0);
  const bars: { label: string; usd: number }[] = [];
  if (period === 'm3') {
    for (let i = 2; i >= 0; i--) {
      const a = monthStart(i); const b = monthStart(i - 1);
      const sum = rows.filter((r: any) => r.created_at >= a.toISOString() && r.created_at < b.toISOString()).reduce((x: number, r: any) => x + usd(r.amount_micro), 0);
      bars.push({ label: a.toLocaleString('en', { month: 'short', timeZone: 'UTC' }), usd: sum });
    }
  } else {
    const end = period === 'm0' ? now : new Date(to.getTime() - 1);
    const weeks = Math.ceil(end.getUTCDate() / 7);
    for (let w = 0; w < Math.max(weeks, 4); w++) {
      const a = new Date(from.getTime() + w * 7 * 86400_000); const b = new Date(a.getTime() + 7 * 86400_000);
      const sum = rows.filter((r: any) => r.created_at >= a.toISOString() && r.created_at < b.toISOString()).reduce((x: number, r: any) => x + usd(r.amount_micro), 0);
      bars.push({ label: `W${w + 1}`, usd: sum });
    }
  }
  return {
    period, earnedUsd: Math.round(total * 100) / 100, paidIn: [{ asset: 'USDC', usd: Math.round(total * 100) / 100 }], bars,
    transactions: rows.map((r: any) => ({ title: r.pname ?? 'Client payment', who: r.payer_name ?? null, at: r.created_at, usd: usd(r.amount_micro), asset: 'USDC' as const, tx: r.tx })),
  };
}

// ---------------------------------------------------------------------------------------------

export const reviewView = (r: any): Review => ({
  rating: r.rating, text: r.text, payerName: r.payer_name ?? null, payerAddress: r.payer_address, projectName: r.project_name, tx: r.tx, explorerUrl: explorer(r.tx), at: r.created_at, seeded: !!r.seeded,
});

export async function creatorPage(u: any): Promise<CreatorPage> {
  const rows = await db.all('SELECT * FROM reviews WHERE creator_id = ? ORDER BY created_at DESC', [u.id]);
  const dist: Record<'1' | '2' | '3' | '4' | '5', number> = { '1': 0, '2': 0, '3': 0, '4': 0, '5': 0 };
  for (const r of rows) dist[String(r.rating) as '1'] += 1;
  const avg = rows.length ? round1(rows.reduce((a: number, r: any) => a + r.rating, 0) / rows.length) : null;
  const start = new Date(); start.setUTCDate(1); start.setUTCHours(0, 0, 0, 0);
  const vm = await db.get('SELECT COUNT(*) AS c FROM versions v JOIN projects p ON p.id = v.project_id WHERE p.user_id = ? AND v.n = 1 AND v.created_at >= ?', [u.id, start.toISOString()]);
  const done = await db.all(
    `SELECT p.name, v.duration_sec, v.thumb_key, v.preview_key, v.created_at, p.created_at AS pc
     FROM projects p JOIN versions v ON v.project_id = p.id AND v.n = (SELECT MAX(n) FROM versions WHERE project_id = p.id)
     JOIN shares s ON s.project_id = p.id AND s.status IN ('paid','free','approved') WHERE p.user_id = ? ORDER BY v.created_at DESC LIMIT 12`, [u.id]);
  const first = await db.all(
    `SELECT p.created_at AS a, MIN(v.created_at) AS b FROM projects p JOIN versions v ON v.project_id = p.id WHERE p.user_id = ? GROUP BY p.id, p.created_at`, [u.id]);
  const days = first.map((r: any) => (Date.parse(r.b) - Date.parse(r.a)) / 86400_000).filter((d: number) => d >= 0);
  const paidCount = await db.get("SELECT COUNT(*) AS c FROM shares s JOIN projects p ON p.id = s.project_id WHERE p.user_id = ? AND s.status = 'paid'", [u.id]);
  const nonFree = await db.get("SELECT COUNT(*) AS c FROM shares s JOIN projects p ON p.id = s.project_id WHERE p.user_id = ? AND s.price_micro > 0", [u.id]);
  return {
    creator: { name: u.name, handle: u.handle, city: u.city ?? null, bio: u.bio ?? null, wallet: u.wallet, initial: (u.name || u.handle || '?').trim().charAt(0).toUpperCase() },
    stats: {
      rating: avg, reviews: rows.length, dist, videosThisMonth: Number(vm.c), paidOnSolanaPct: Number(nonFree.c) ? Math.round((Number(paidCount.c) / Number(nonFree.c)) * 100) : 100,
      turnaroundDays: days.length ? Math.max(0, round1(days.reduce((a: number, b: number) => a + b, 0) / days.length)) : null,
    },
    work: done.map((d: any) => ({ title: d.name, durationSec: Number(d.duration_sec), thumbUrl: fileUrl(d.thumb_key), previewUrl: fileUrl(d.preview_key) })),
    reviews: rows.map(reviewView), pageUrl: `${publicBase()}/r/${u.handle}`,
  };
}

// ---------------------------------------------------------------------------------------------

export async function receiptFor(shareId: string): Promise<PayReceipt | null> {
  const s = await db.get('SELECT * FROM shares WHERE id = ?', [shareId]);
  if (!s || s.status !== 'paid') return null;
  const pay = await db.get("SELECT * FROM payments WHERE share_id = ? AND kind = 'client' ORDER BY created_at DESC LIMIT 1", [shareId]);
  const rv = await db.get('SELECT * FROM reviews WHERE share_id = ? ORDER BY created_at DESC LIMIT 1', [shareId]);
  const v = await db.get('SELECT video_key FROM versions WHERE project_id = ? AND n = ?', [s.project_id, s.version_n]);
  if (!pay || !v) return null;
  return {
    tx: pay.tx, explorerUrl: explorer(pay.tx), paidMicro: String(pay.amount_micro), creatorReceivedMicro: String(pay.amount_micro), rating: rv?.rating ?? 5, comment: rv?.text || null,
    downloadUrl: currentBase() + signedPath(v.video_key, 7 * 86400) + '&download=1',
  };
}

async function freeReceipt(projectId: string, n: number): Promise<PayReceipt | null> {
  const d = await freeDownload(projectId, n);
  return d ? { tx: '', explorerUrl: '', paidMicro: '0', creatorReceivedMicro: '0', rating: 0, comment: null, downloadUrl: d } : null;
}

async function freeDownload(projectId: string, n: number): Promise<string | null> {
  const v = await db.get('SELECT video_key FROM versions WHERE project_id = ? AND n = ?', [projectId, n]);
  return v ? currentBase() + signedPath(v.video_key, 7 * 86400) + '&download=1' : null;
}

export async function boothPublic(slug: string): Promise<BoothPublic> {
  const s = await db.get('SELECT * FROM shares WHERE slug = ?', [slug]);
  if (!s) throw notFound('This review link does not exist');
  const p = await db.get('SELECT * FROM projects WHERE id = ?', [s.project_id]);
  const u = await db.get('SELECT * FROM users WHERE id = ?', [p.user_id]);
  const v = await db.get('SELECT * FROM versions WHERE project_id = ? AND n = ?', [s.project_id, s.version_n]);
  if (!v) throw notFound('This video is not ready yet');
  const comments = await db.all('SELECT * FROM comments WHERE share_id = ? ORDER BY version_n DESC, t_sec, created_at', [s.id]);
  const price = Number(s.price_micro);
  const first = (u.name || u.handle).split(' ')[0];
  const verLabel = `Version ${s.version_n}`;
  const st = s.status as ShareStatus;
  const T = (label: string, at: string | null, state: 'done' | 'now' | 'todo') => ({ label, at, state });
  let timeline;
  if (st === 'changes') timeline = [T(`${verLabel} sent`, s.created_at, 'done'), T('You rejected it with comments', s.updated_at, 'done'), T(`${first} is revising`, null, 'now'), T(`Version ${s.version_n + 1} ready`, null, 'todo')];
  else if (st === 'paid') timeline = [T(`${verLabel} sent`, s.created_at, 'done'), T('Approved', s.updated_at, 'done'), T('Paid', s.updated_at, 'done')];
  else if (st === 'approved') timeline = [T(`${verLabel} sent`, s.created_at, 'done'), T('Approved', s.updated_at, 'done'), T(price ? 'Pay to download' : 'Download', null, 'now')];
  else timeline = [T(`${verLabel} sent`, s.created_at, 'done'), T('Review it, then approve and pay', null, 'now')];
  return {
    slug, creator: { name: u.name, handle: u.handle, initial: (u.name || u.handle).charAt(0).toUpperCase(), wallet: u.wallet },
    project: { name: p.name, durationSec: Number(v.duration_sec), aspect: '9:16' },
    version: { n: v.n, previewUrl: fileUrl(v.preview_key), thumbUrl: fileUrl(v.thumb_key), changesSummary: v.changes_summary ?? null, captionsVtt: v.vtt_key ? fileUrl(v.vtt_key) : null },
    creatorNote: s.creator_note ?? null,
    downloadUrl: st === 'free' ? await freeDownload(s.project_id, s.version_n) : null,
    priceUsd: usd(price), status: st, comments: comments.map(commentView), timeline,
    pay: price > 0 ? { network: config.caip2, usdcMint: config.usdcMint, payTo: u.wallet, amountMicro: String(price) } : null,
    receipt: st === 'paid' ? await receiptFor(s.id) : st === 'free' ? await freeReceipt(s.project_id, s.version_n) : null,
  };
}
