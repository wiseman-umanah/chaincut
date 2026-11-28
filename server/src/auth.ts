import crypto from 'node:crypto';
import bs58 from 'bs58';
import { SignJWT, jwtVerify } from 'jose';
import type { Request, Response, NextFunction } from 'express';
import type { User } from '../../shared/types.js';
import { config } from './config.js';
import { db } from './db.js';
import { ApiErr, bad, nid, nowIso } from './util.js';

const key = new TextEncoder().encode(config.jwtSecret);
const SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export function verifyEd25519(address: string, message: string, signatureB58: string): boolean {
  try {
    const pub = Buffer.from(bs58.decode(address));
    const sig = Buffer.from(bs58.decode(signatureB58));
    if (pub.length !== 32 || sig.length !== 64) return false;
    const k = crypto.createPublicKey({ key: Buffer.concat([SPKI_PREFIX, pub]), format: 'der', type: 'spki' });
    return crypto.verify(null, Buffer.from(message, 'utf8'), k, sig);
  } catch { return false; }
}

export const isAddress = (a: unknown): a is string => {
  if (typeof a !== 'string' || a.length < 32 || a.length > 44) return false;
  try { return bs58.decode(a).length === 32; } catch { return false; }
};

export async function makeChallenge(address: string): Promise<string> {
  if (!isAddress(address)) throw bad('bad_address', 'That does not look like a Solana address');
  const nonce = crypto.randomBytes(16).toString('hex');
  const issued = nowIso();
  const message = `chaincut wants you to sign in with your Solana account:\n${address}\n\nSign in to ChainCut. This does not cost anything.\n\nNonce: ${nonce}\nIssued At: ${issued}`;
  await db.run('DELETE FROM auth_nonces WHERE expires_at < ?', [nowIso()]);
  await db.run('INSERT INTO auth_nonces(address, nonce, message, expires_at) VALUES(?,?,?,?)', [address, nonce, message, new Date(Date.now() + 10 * 60_000).toISOString()]);
  return message;
}

export async function signToken(userId: string, wallet: string): Promise<string> {
  return new SignJWT({ wal: wallet }).setProtectedHeader({ alg: 'HS256' }).setSubject(userId).setIssuedAt().setExpirationTime('30d').sign(key);
}

export function toUser(r: any): User {
  return {
    id: r.id, wallet: r.wallet, email: r.email ?? null, emailVerified: !!r.email_verified, name: r.name ?? '', handle: r.handle ?? '',
    city: r.city ?? null, bio: r.bio ?? null, plan: r.plan === 'monthly' && r.plan_renews_at && r.plan_renews_at > nowIso() ? 'monthly' : 'per_video', planRenewsAt: r.plan_renews_at ?? null,
    welcomeGranted: !!r.welcome_granted, createdAt: r.created_at,
  };
}

export async function verifyLogin(address: string, message: string, signature: string): Promise<{ token: string; user: User | null }> {
  const n = await db.get('SELECT * FROM auth_nonces WHERE address = ? AND message = ?', [address, message]);
  if (!n || n.expires_at < nowIso()) throw new ApiErr(401, 'bad_challenge', 'Sign-in expired. Try again.');
  if (!verifyEd25519(address, message, signature)) throw new ApiErr(401, 'bad_signature', 'Signature did not match this wallet');
  await db.run('DELETE FROM auth_nonces WHERE address = ? AND nonce = ?', [address, n.nonce]);
  let u = await db.get('SELECT * FROM users WHERE wallet = ?', [address]);
  if (!u) {
    const id = nid();
    await db.run('INSERT INTO users(id, wallet, created_at) VALUES(?,?,?)', [id, address, nowIso()]);
    u = await db.get('SELECT * FROM users WHERE id = ?', [id]);
  }
  return { token: await signToken(u.id, u.wallet), user: u.handle ? toUser(u) : null };
}

declare global { namespace Express { interface Request { userRow?: any } } }

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const h = req.headers.authorization ?? '';
  const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
  if (!tok) throw new ApiErr(401, 'unauthorized', 'Sign in required');
  let sub: string | undefined;
  try { sub = (await jwtVerify(tok, key)).payload.sub; } catch { throw new ApiErr(401, 'unauthorized', 'Session expired. Sign in again.'); }
  const u = await db.get('SELECT * FROM users WHERE id = ?', [sub]);
  if (!u) throw new ApiErr(401, 'unauthorized', 'Account not found');
  req.userRow = u;
  next();
}

/** Same as requireAuth but also requires a finished profile (handle set). */
export async function requireProfile(req: Request, res: Response, next: NextFunction) {
  await requireAuth(req, res, () => {});
  if (!req.userRow.handle) throw new ApiErr(403, 'profile_required', 'Finish your profile first');
  next();
}

// ---- email codes ----
export async function startEmailCode(email: string): Promise<string | undefined> {
  const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
  await db.run('DELETE FROM email_codes WHERE email = ?', [email]);
  await db.run('INSERT INTO email_codes(email, code, expires_at) VALUES(?,?,?)', [email, code, new Date(Date.now() + 10 * 60_000).toISOString()]);
  console.log(`[email] verification code for ${email}: ${code}`);
  if (config.resendKey) {
    try {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${config.resendKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: config.emailFrom, to: [email], subject: `Your ChainCut code: ${code}`, text: `Your ChainCut verification code is ${code}. It expires in 10 minutes.` }),
      });
      if (!r.ok) console.warn('[email] resend failed', r.status, (await r.text()).slice(0, 200));
    } catch (e) { console.warn('[email] resend error', (e as Error).message); }
  }
  return config.otpAutofill ? code : undefined;
}

export async function checkEmailCode(email: string, code: string): Promise<boolean> {
  const r = await db.get('SELECT * FROM email_codes WHERE email = ?', [email]);
  if (!r || r.expires_at < nowIso() || r.code !== code) return false;
  await db.run('DELETE FROM email_codes WHERE email = ?', [email]);
  return true;
}
