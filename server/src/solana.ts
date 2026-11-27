import {
  createSolanaRpcFromTransport, createDefaultRpcTransport, address, pipe, createTransactionMessage, setTransactionMessageFeePayerSigner, setTransactionMessageLifetimeUsingBlockhash,
  appendTransactionMessageInstructions, signTransactionMessageWithSigners, getBase64EncodedWireTransaction, getSignatureFromTransaction, lamports,
  type KeyPairSigner, type Instruction,
} from '@solana/kit';
import { findAssociatedTokenPda, getCreateAssociatedTokenIdempotentInstructionAsync, getTransferCheckedInstruction, TOKEN_PROGRAM_ADDRESS } from '@solana-program/token';
import { getTransferSolInstruction } from '@solana-program/system';
import { config, usd } from './config.js';
import { treasury, facilitatorSigner } from './keys.js';
import { db } from './db.js';
import { ApiErr, nowIso, sleep } from './util.js';
import type { Activity } from '../../shared/types.js';

// Every RPC call gets a hard timeout. Kit's default transport has none, and one stalled devnet request
// would otherwise hang a payment settlement forever (seen in testing on /api/plan/monthly).
const RPC_TIMEOUT_MS = 20_000;
const baseTransport = createDefaultRpcTransport({ url: config.rpcUrl });
const timedTransport = ((cfg: Parameters<typeof baseTransport>[0]) => {
  const t = AbortSignal.timeout(RPC_TIMEOUT_MS);
  return baseTransport({ ...cfg, signal: cfg.signal ? AbortSignal.any([cfg.signal, t]) : t });
}) as typeof baseTransport;
export const rpc = createSolanaRpcFromTransport(timedTransport);
const MINT = address(config.usdcMint);

export async function getSolBalance(addr: string): Promise<bigint> {
  return (await rpc.getBalance(address(addr), { commitment: 'confirmed' }).send()).value;
}
export async function getUsdcBalance(addr: string): Promise<bigint> {
  const r = await rpc.getTokenAccountsByOwner(address(addr), { mint: MINT }, { encoding: 'jsonParsed', commitment: 'confirmed' }).send();
  let total = 0n;
  for (const a of r.value as any[]) total += BigInt(a.account.data.parsed.info.tokenAmount.amount);
  return total;
}
export async function usdcAta(owner: string) {
  return (await findAssociatedTokenPda({ owner: address(owner), mint: MINT, tokenProgram: TOKEN_PROGRAM_ADDRESS }))[0];
}
export async function accountExists(addr: string): Promise<boolean> {
  return (await rpc.getAccountInfo(address(addr), { encoding: 'base64', commitment: 'confirmed' }).send()).value !== null;
}

export async function sendInstructions(payer: KeyPairSigner, instructions: Instruction[], extraSigners: KeyPairSigner[] = []): Promise<string> {
  void extraSigners;
  const { value: bh } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
  const msg = pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(payer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(bh, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
  const signed = await signTransactionMessageWithSigners(msg);
  const sig = getSignatureFromTransaction(signed);
  await rpc.sendTransaction(getBase64EncodedWireTransaction(signed), { encoding: 'base64', preflightCommitment: 'confirmed' }).send();
  for (let i = 0; i < 40; i++) {
    const st = (await rpc.getSignatureStatuses([sig]).send()).value[0];
    if (st?.err) throw new Error('Transaction failed on-chain: ' + JSON.stringify(st.err, (_k, v) => (typeof v === 'bigint' ? v.toString() : v)));
    if (st && (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized')) return sig;
    await sleep(1000);
  }
  throw new Error('Transaction not confirmed in time');
}

/** Create the owner's USDC token account if missing; facilitator pays rent. Best effort. */
export async function ensureUsdcAta(owner: string): Promise<void> {
  try {
    const ata = await usdcAta(owner);
    if (await accountExists(ata)) return;
    const ix = await getCreateAssociatedTokenIdempotentInstructionAsync({ payer: facilitatorSigner, owner: address(owner), mint: MINT });
    await sendInstructions(facilitatorSigner, [ix]);
  } catch (e) { console.warn(`[solana] ensureUsdcAta(${owner}) failed: ${(e as Error).message}`); }
}

export async function airdropIfLow(addr: string, minSol = 0.5) {
  try {
    const bal = await getSolBalance(addr);
    if (Number(bal) / 1e9 >= minSol) return;
    const sig = await rpc.requestAirdrop(address(addr), lamports(1_000_000_000n)).send();
    console.log(`[solana] requested 1 SOL devnet airdrop for ${addr} (${sig})`);
  } catch (e) { console.warn(`[solana] airdrop skipped: ${(e as Error).message.slice(0, 160)}`); }
}

export async function bootReport() {
  const t = treasury.address, f = facilitatorSigner.address;
  console.log(`[keys] treasury    ${t}\n[keys] facilitator ${f}`);
  try {
    await airdropIfLow(f);
    const [fs, ts, tu] = await Promise.all([getSolBalance(f), getSolBalance(t), getUsdcBalance(t)]);
    console.log(`[solana] facilitator ${Number(fs) / 1e9} SOL | treasury ${Number(ts) / 1e9} SOL, ${usd(tu)} USDC`);
    if (Number(fs) / 1e9 < 0.05) console.log(`[fund] facilitator needs devnet SOL for fees: https://faucet.solana.com -> ${f}`);
    if (tu < BigInt(Math.round((config.welcomeUsdc + 5) * 1e6))) console.log(`[fund] treasury needs devnet USDC for welcome grants: https://faucet.circle.com (Solana Devnet, USDC) -> ${t}`);
    if (Number(ts) / 1e9 < config.welcomeSol * 5) console.log(`[fund] treasury needs devnet SOL for welcome grants: https://faucet.solana.com -> ${t}`);
    if (Number(fs) / 1e9 >= 0.01) await ensureUsdcAta(t);
  } catch (e) { console.warn(`[solana] boot check failed (RPC unreachable?): ${(e as Error).message.slice(0, 160)}`); }
}

export async function welcomeGrant(userWallet: string): Promise<{ usdcMicro: string; solLamports: string; tx: string }> {
  const usdcMicro = BigInt(Math.round(config.welcomeUsdc * 1e6));
  const sol = BigInt(Math.round(config.welcomeSol * 1e9));
  let tu: bigint, ts: bigint;
  try { [tu, ts] = await Promise.all([getUsdcBalance(treasury.address), getSolBalance(treasury.address)]); }
  catch { throw new ApiErr(503, 'rpc_unavailable', 'Could not reach Solana devnet. Try again shortly.'); }
  if (tu < usdcMicro || ts < sol + 5_000_000n) {
    throw new ApiErr(503, 'treasury_unfunded', `Welcome grant unavailable: treasury ${treasury.address} needs devnet USDC (faucet.circle.com) and SOL (faucet.solana.com).`);
  }
  const ixs: Instruction[] = [];
  const dest = await usdcAta(userWallet);
  ixs.push(await getCreateAssociatedTokenIdempotentInstructionAsync({ payer: treasury, owner: address(userWallet), mint: MINT }));
  if (usdcMicro > 0n) ixs.push(getTransferCheckedInstruction({ source: await usdcAta(treasury.address), mint: MINT, destination: dest, authority: treasury, amount: usdcMicro, decimals: 6 }));
  if (sol > 0n) ixs.push(getTransferSolInstruction({ source: treasury, destination: address(userWallet), amount: lamports(sol) }));
  const tx = await sendInstructions(treasury, ixs);
  return { usdcMicro: usdcMicro.toString(), solLamports: sol.toString(), tx };
}

/** Recent on-chain transfers for an address that are not already in our payments table (cheap: max 6 lookups, cached). */
export async function chainActivity(addr: string, known: Set<string>): Promise<Activity[]> {
  const out: Activity[] = [];
  try {
    const sigs = await rpc.getSignaturesForAddress(address(addr), { limit: 12, commitment: 'confirmed' }).send();
    let looked = 0;
    for (const s of sigs) {
      if (s.err || known.has(s.signature)) continue;
      const cached = await db.get('SELECT value FROM kv WHERE key = ?', [`act:${addr}:${s.signature}`]);
      if (cached) { const v = JSON.parse(cached.value); if (v) out.push(v); continue; }
      if (looked++ >= 6) break;
      const tx: any = await rpc.getTransaction(s.signature, { encoding: 'jsonParsed', maxSupportedTransactionVersion: 1, commitment: 'confirmed' }).send();
      let act: Activity | null = null;
      if (tx?.meta) {
        const bal = (arr: any[] | undefined): bigint => (arr ?? []).filter((b) => b.owner === addr && b.mint === config.usdcMint).reduce((a: bigint, b: any) => a + BigInt(b.uiTokenAmount.amount), 0n);
        const delta = bal(tx.meta.postTokenBalances) - bal(tx.meta.preTokenBalances);
        const keys = tx.transaction.message.accountKeys.map((k: any) => (typeof k === 'string' ? k : k.pubkey));
        const idx = keys.indexOf(addr);
        const lam = idx >= 0 ? BigInt(tx.meta.postBalances[idx]) - BigInt(tx.meta.preBalances[idx]) : 0n;
        const at = new Date(Number(s.blockTime ?? Date.now() / 1000) * 1000).toISOString();
        if (delta !== 0n) act = { kind: delta > 0n ? 'receive' : 'send', label: delta > 0n ? 'Received USDC' : 'Sent USDC', amountMicro: delta.toString(), lamports: null, asset: 'USDC', tx: s.signature, at };
        else if (lam !== 0n && Math.abs(Number(lam)) > 10_000) act = { kind: lam > 0n ? 'receive' : 'send', label: lam > 0n ? 'Received SOL' : 'Sent SOL', amountMicro: null, lamports: lam.toString(), asset: 'SOL', tx: s.signature, at };
      }
      await db.run('INSERT INTO kv(key, value) VALUES(?,?) ON CONFLICT(key) DO NOTHING', [`act:${addr}:${s.signature}`, JSON.stringify(act)]);
      if (act) out.push(act);
    }
  } catch (e) { console.warn('[solana] chainActivity', (e as Error).message.slice(0, 120)); }
  void nowIso;
  return out;
}
