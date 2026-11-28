import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const envFile = path.join(ROOT, '.env');
if (fs.existsSync(envFile)) {
  try { process.loadEnvFile(envFile); } catch { /* ignore */ }
}

const env = (k: string, d = '') => (process.env[k] ?? '').trim() || d;
const num = (k: string, d: number) => { const v = parseFloat(env(k)); return Number.isFinite(v) ? v : d; };

export const DATA_DIR = path.resolve(ROOT, env('DATA_DIR', 'data'));
export const KEYS_DIR = path.join(DATA_DIR, 'keys');
fs.mkdirSync(KEYS_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'tmp'), { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'work'), { recursive: true });

function secret(): string {
  if (env('JWT_SECRET')) return env('JWT_SECRET');
  const f = path.join(KEYS_DIR, 'secret');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  const s = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(f, s, { mode: 0o600 });
  return s;
}

export const config = {
  port: num('PORT', 4000),
  production: env('NODE_ENV') === 'production',
  publicUrl: env('PUBLIC_URL').replace(/\/$/, ''),
  jwtSecret: secret(),
  corsOrigins: env('CORS_ORIGINS').split(',').map((s) => s.trim()).filter(Boolean),
  rpcUrl: env('RPC_URL', 'https://api.devnet.solana.com'),
  caip2: 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1',
  usdcMint: '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU',
  treasuryKeyfile: path.resolve(ROOT, env('TREASURY_KEYPAIR', 'data/keys/treasury.json')),
  facilitatorKeyfile: path.resolve(ROOT, env('FACILITATOR_KEYPAIR', 'data/keys/facilitator.json')),
  editPriceUsd: num('EDIT_PRICE_USD', 3.5),
  monthlyPriceUsd: num('MONTHLY_PRICE_USD', 15),
  apiEditPriceUsd: num('API_EDIT_PRICE_USD', num('EDIT_PRICE_USD', 3.5)),
  welcomeUsdc: num('WELCOME_USDC', 10),
  welcomeSol: num('WELCOME_SOL', 0.02),
  solUsd: num('SOL_USD', 150),
  maxInputSec: 600,
  maxOutputSec: 180,
  databaseUrl: env('DATABASE_URL'),
  supabaseUrl: env('SUPABASE_URL').replace(/\/$/, ''),
  supabaseKey: env('SUPABASE_SERVICE_ROLE_KEY'),
  supabaseBucket: env('SUPABASE_BUCKET', 'chaincut'),
  elevenKey: env('ELEVENLABS_API_KEY'),
  elevenSttModel: env('ELEVENLABS_STT_MODEL', 'scribe_v2'),
  elevenMusic: env('ELEVENLABS_MUSIC', '1') !== '0',
  groqKey: env('GROQ_API_KEY'),
  groqModel: env('GROQ_MODEL'),
  resendKey: env('RESEND_API_KEY'),
  emailFrom: env('EMAIL_FROM', 'ChainCut <onboarding@resend.dev>'),
  // Until email sending (Resend) is set up, the verification code is returned to the app, which fills it in
  // automatically. OTP_AUTOFILL=1 forces this on, 0 forces it off; by default it's on only when RESEND_API_KEY is unset.
  otpAutofill: env('OTP_AUTOFILL') === '1' || (env('OTP_AUTOFILL') !== '0' && !env('RESEND_API_KEY')),
};

export const usd = (micro: number | string | bigint) => Number(micro) / 1e6;
export const toMicro = (u: number) => Math.round(u * 1e6);
