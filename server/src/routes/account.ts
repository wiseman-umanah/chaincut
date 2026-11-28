import { Router } from 'express';
import type { AppConfig } from '../../../shared/types.js';
import { config } from '../config.js';
import { db } from '../db.js';
import { checkEmailCode, makeChallenge, requireAuth, requireProfile, startEmailCode, toUser, verifyLogin, isAddress } from '../auth.js';
import { ApiErr, bad, nid, nowIso, str } from '../util.js';
import { facilitatorSigner, treasury } from '../keys.js';
import { llmEnabled } from '../media/llm.js';
import { sttEnabled } from '../media/stt.js';
import { welcomeGrant } from '../solana.js';
import { financeView, meView, walletView, creatorPage } from '../views.js';
import { publicBase } from '../views.js';
import { gate } from '../x402.js';
import { toMicro } from '../config.js';

export const account = Router();
const RESERVED = new Set(['ada', 'admin', 'chaincut', 'support', 'help']);
const HANDLE = /^[a-z0-9_]{3,24}$/;

account.get('/api/config', (_req, res) => {
  const c: AppConfig = {
    network: 'solana-devnet', caip2: config.caip2, rpcUrl: config.rpcUrl, usdcMint: config.usdcMint, treasury: treasury.address, feePayer: facilitatorSigner.address,
    editPriceUsd: config.editPriceUsd, monthlyPriceUsd: config.monthlyPriceUsd, maxInputSec: config.maxInputSec, maxOutputSec: config.maxOutputSec, publicUrl: publicBase(),
    features: { transcription: sttEnabled(), llm: llmEnabled(), music: !!config.elevenKey && config.elevenMusic, welcomeGrant: true },
  };
  res.json(c);
});

account.post('/api/auth/challenge', async (req, res) => {
  res.json({ message: await makeChallenge(str(req.body?.address, 64)) });
});
account.post('/api/auth/verify', async (req, res) => {
  const { address, message, signature } = req.body ?? {};
  if (!isAddress(address) || typeof message !== 'string' || typeof signature !== 'string') throw bad('bad_request', 'address, message and signature are required');
  res.json(await verifyLogin(address, message, signature));
});

account.post('/api/auth/email/start', requireAuth, async (req, res) => {
  const email = str(req.body?.email, 200).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw bad('bad_email', 'Enter a valid email address');
  const devCode = await startEmailCode(email);
  res.json(devCode ? { ok: true, devCode, autofill: true } : { ok: true });
});
account.post('/api/auth/email/verify', requireAuth, async (req, res) => {
  const email = str(req.body?.email, 200).toLowerCase(); const code = str(req.body?.code, 12);
  if (!(await checkEmailCode(email, code))) throw new ApiErr(400, 'bad_code', 'That code is wrong or has expired');
  await db.run('UPDATE users SET email = ?, email_verified = 1 WHERE id = ?', [email, req.userRow.id]);
  res.json({ ok: true });
});

account.get('/api/handles/:handle', async (req, res) => {
  const h = String(req.params.handle).toLowerCase();
  if (!HANDLE.test(h) || RESERVED.has(h)) { res.json({ available: false }); return; }
  const u = await db.get('SELECT id FROM users WHERE handle = ?', [h]);
  res.json({ available: !u });
});

account.post('/api/profile', requireAuth, async (req, res) => {
  const name = str(req.body?.name, 60); const handle = str(req.body?.handle, 40).toLowerCase().replace(/^@/, '');
  if (!name) throw bad('name_required', 'Add your name');
  if (!HANDLE.test(handle)) throw bad('bad_handle', 'Handle must be 3-24 letters, numbers or underscores');
  const me = req.userRow;
  if (handle !== me.handle) {
    const taken = await db.get('SELECT id FROM users WHERE handle = ?', [handle]);
    if (RESERVED.has(handle) || taken) throw new ApiErr(409, 'handle_taken', 'That handle is taken');
  }
  await db.run('UPDATE users SET name = ?, handle = ?, city = ?, bio = ? WHERE id = ?', [name, handle, str(req.body?.city, 80) || null, str(req.body?.bio, 400) || null, me.id]);
  res.json(toUser(await db.get('SELECT * FROM users WHERE id = ?', [me.id])));
});

account.get('/api/me', requireProfile, async (req, res) => { res.json(await meView(req.userRow)); });

account.post('/api/wallet/welcome', requireAuth, async (req, res) => {
  const u = req.userRow;
  const claim = await db.run('UPDATE users SET welcome_granted = 1 WHERE id = ? AND welcome_granted = 0', [u.id]);
  if (!claim.changes) throw new ApiErr(409, 'already_granted', 'You already received the welcome grant');
  try {
    const g = await welcomeGrant(u.wallet);
    await db.run('INSERT INTO payments(id, kind, user_id, amount_micro, asset, payer, pay_to, tx, created_at) VALUES(?,?,?,?,?,?,?,?,?)', [nid(), 'welcome', u.id, g.usdcMicro, 'USDC', treasury.address, u.wallet, g.tx, nowIso()]);
    res.json(g);
  } catch (e) {
    await db.run('UPDATE users SET welcome_granted = 0 WHERE id = ?', [u.id]);
    if (e instanceof ApiErr) throw e;
    throw new ApiErr(502, 'grant_failed', `Welcome grant failed: ${(e as Error).message.slice(0, 200)}`);
  }
});

account.get('/api/wallet', requireProfile, async (req, res) => { res.json(await walletView(req.userRow)); });

account.get('/api/finance', requireProfile, async (req, res) => {
  const p = String(req.query.period ?? 'm0');
  if (!['m0', 'm1', 'm3'].includes(p)) throw bad('bad_period', 'period must be m0, m1 or m3');
  res.json(await financeView(req.userRow, p as 'm0'));
});
account.get('/api/reviews', requireProfile, async (req, res) => { res.json(await creatorPage(req.userRow)); });

// ---- plan ----
account.post('/api/plan/monthly', requireProfile, async (req, res) => {
  const g = await gate(req, res, { usd: config.monthlyPriceUsd, payTo: treasury.address, description: 'ChainCut monthly plan: unlimited edits for 30 days' });
  if (!g) return;
  const u = req.userRow;
  const base = u.plan === 'monthly' && u.plan_renews_at && u.plan_renews_at > nowIso() ? Date.parse(u.plan_renews_at) : Date.now();
  await db.run('UPDATE users SET plan = ?, plan_renews_at = ? WHERE id = ?', ['monthly', new Date(base + 30 * 86400_000).toISOString(), u.id]);
  await db.run('INSERT INTO payments(id, kind, user_id, amount_micro, asset, payer, pay_to, tx, created_at) VALUES(?,?,?,?,?,?,?,?,?)', [nid(), 'plan', u.id, toMicro(config.monthlyPriceUsd), 'USDC', g.payer, treasury.address, g.settle.transaction, nowIso()]);
  res.json(toUser(await db.get('SELECT * FROM users WHERE id = ?', [u.id])));
});
account.post('/api/plan/per-video', requireProfile, async (req, res) => {
  await db.run("UPDATE users SET plan = 'per_video', plan_renews_at = NULL WHERE id = ?", [req.userRow.id]);
  res.json(toUser(await db.get('SELECT * FROM users WHERE id = ?', [req.userRow.id])));
});
