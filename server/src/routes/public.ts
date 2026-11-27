import { Router } from 'express';
import type { PayReceipt } from '../../../shared/types.js';
import { config, toMicro } from '../config.js';
import { db } from '../db.js';
import { ApiErr, bad, nid, nowIso, notFound, str } from '../util.js';
import { boothPublic, creatorPage, explorer, reviewView } from '../views.js';
import { gate, reviewMemo } from '../x402.js';
import { ensureUsdcAta, rpc } from '../solana.js';
import { signedPath } from '../storage.js';
import { currentBase } from '../util.js';

export const pub = Router();
const inFlight = new Set<string>();

async function shareBySlug(slug: string) {
  const s = await db.get('SELECT * FROM shares WHERE slug = ?', [slug]);
  if (!s) throw notFound('This review link does not exist');
  return s;
}

pub.get('/api/public/booth/:slug', async (req, res) => { res.json(await boothPublic(req.params.slug)); });

pub.post('/api/public/booth/:slug/reject', async (req, res) => {
  const s = await shareBySlug(req.params.slug);
  if (s.status === 'paid') throw new ApiErr(409, 'already_paid', 'This video is already paid and delivered');
  const list: any[] = Array.isArray(req.body?.comments) ? req.body.comments : [];
  const items = list.map((c) => ({ t: typeof c?.t === 'number' && Number.isFinite(c.t) && c.t >= 0 ? c.t : null, text: str(c?.text, 600) })).filter((c) => c.text).slice(0, 50);
  if (!items.length) throw bad('comments_required', 'Add at least one comment so Ada knows what to change');
  const now = nowIso();
  for (const c of items) await db.run('INSERT INTO comments(id, share_id, version_n, t_sec, text, resolved, created_at) VALUES(?,?,?,?,?,?,?)', [nid(), s.id, s.version_n, c.t, c.text, 0, now]);
  const general = items.filter((c) => c.t === null).map((c) => c.text).join('\n');
  await db.run('UPDATE shares SET status = ?, note = ?, client_name = COALESCE(?, client_name), updated_at = ? WHERE id = ?', ['changes', general || null, str(req.body?.name, 60) || null, now, s.id]);
  res.json(await boothPublic(s.slug));
});

pub.post('/api/public/booth/:slug/approve', async (req, res) => {
  const s = await shareBySlug(req.params.slug);
  if (s.status === 'paid') { res.json(await boothPublic(s.slug)); return; }
  if (s.status === 'changes') throw new ApiErr(409, 'changes_requested', 'You asked for changes on this version. Wait for the next one.');
  const status = Number(s.price_micro) > 0 ? 'approved' : 'free';
  await db.run('UPDATE shares SET status = ?, updated_at = ? WHERE id = ?', [status, nowIso(), s.id]);
  res.json(await boothPublic(s.slug));
});

pub.post('/api/public/booth/:slug/pay', async (req, res) => {
  const s = await shareBySlug(req.params.slug);
  const price = Number(s.price_micro);
  if (price <= 0) throw new ApiErr(400, 'not_priced', 'This video is free: no payment needed');
  if (s.status === 'paid') throw new ApiErr(409, 'already_paid', 'This video has already been paid for');
  if (s.status === 'changes') throw new ApiErr(409, 'changes_requested', 'Changes were requested on this version. Wait for the next one.');
  if (s.status !== 'approved' && s.status !== 'reviewing') throw new ApiErr(409, 'not_payable', 'This video cannot be paid right now');
  const rating = Number(req.body?.rating);
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw bad('bad_rating', 'Pick a rating from 1 to 5');
  const comment = str(req.body?.comment, 400); const payerName = str(req.body?.payerName, 60);
  const p = await db.get('SELECT * FROM projects WHERE id = ?', [s.project_id]);
  const creator = await db.get('SELECT * FROM users WHERE id = ?', [p.user_id]);
  const memo = reviewMemo(s.slug, rating, comment);
  const paying = !!(req.header('payment-signature') || req.header('x-payment'));
  if (!paying) await ensureUsdcAta(creator.wallet);
  // One settlement per share at a time, so two simultaneous payments can't both pass the "not paid yet" check.
  if (paying) {
    if (inFlight.has(s.id)) throw new ApiErr(409, 'payment_in_progress', 'A payment for this video is already being processed');
    inFlight.add(s.id);
  }
  let g: Awaited<ReturnType<typeof gate>>;
  try {
    if (paying) {
      const fresh = await db.get('SELECT status FROM shares WHERE id = ?', [s.id]);
      if (fresh.status === 'paid') throw new ApiErr(409, 'already_paid', 'This video has already been paid for');
    }
    g = await gate(req, res, { usd: price / 1e6, payTo: creator.wallet, memo, description: `Pay ${creator.name} for "${p.name}" and leave a review (stored on-chain in the payment memo)` });
    if (!g) return;
    const tx = g.settle.transaction; const now = nowIso();
    await db.run('INSERT INTO payments(id, kind, user_id, share_id, amount_micro, asset, payer, pay_to, tx, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', [nid(), 'client', creator.id, s.id, price, 'USDC', g.payer, creator.wallet, tx, now]);
    await db.run('INSERT INTO reviews(id, share_id, creator_id, rating, text, payer_name, payer_address, project_name, tx, seeded, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', [nid(), s.id, creator.id, rating, comment, payerName || null, g.payer, p.name, tx, 0, now]);
    await db.run("UPDATE shares SET status = 'paid', client_name = COALESCE(?, client_name), updated_at = ? WHERE id = ?", [payerName || null, now, s.id]);
    const v = await db.get('SELECT video_key FROM versions WHERE project_id = ? AND n = ?', [s.project_id, s.version_n]);
    const receipt: PayReceipt = {
      tx, explorerUrl: explorer(tx), paidMicro: String(price), creatorReceivedMicro: String(price), rating, comment: comment || null,
      downloadUrl: currentBase() + signedPath(v.video_key, 7 * 86400) + '&download=1',
    };
    res.json(receipt);
  } finally { if (paying) inFlight.delete(s.id); }
});

pub.get('/api/public/creators/:handle', async (req, res) => {
  const u = await db.get('SELECT * FROM users WHERE handle = ?', [req.params.handle.toLowerCase()]);
  if (!u) throw notFound('No creator with that handle');
  const page: any = await creatorPage(u);
  if (req.query.verify === '1') {
    await Promise.all(page.reviews.map(async (r: any) => {
      if (r.seeded) { r.verified = false; return; }
      try {
        const tx: any = await rpc.getTransaction(r.tx as any, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }).send();
        const memos = (tx?.transaction?.message?.instructions ?? []).filter((i: any) => i.program === 'spl-memo').map((i: any) => String(i.parsed));
        r.verified = !tx?.meta?.err && memos.some((m: string) => /^cc1\|[^|]+\|(\d)\|/.test(m) && Number(/^cc1\|[^|]+\|(\d)\|/.exec(m)![1]) === r.rating);
      } catch { r.verified = false; }
    }));
  }
  res.json(page);
});

pub.post('/api/public/creators/:handle/brief', async (req, res) => {
  const u = await db.get('SELECT * FROM users WHERE handle = ?', [req.params.handle.toLowerCase()]);
  if (!u) throw notFound('No creator with that handle');
  const name = str(req.body?.name, 80); const email = str(req.body?.email, 200); const what = str(req.body?.what, 2000);
  if (!name || !what) throw bad('bad_request', 'Add your name and what you need');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw bad('bad_email', 'Enter a valid email address');
  await db.run('INSERT INTO briefs(id, creator_id, name, email, what, budget, created_at) VALUES(?,?,?,?,?,?,?)', [nid(), u.id, name, email, what, str(req.body?.budget, 80) || null, nowIso()]);
  res.json({ ok: true });
});

void config; void toMicro; void reviewView;
