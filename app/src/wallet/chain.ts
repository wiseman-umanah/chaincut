// Solana devnet helpers: balances and device-signed transfers (SOL + USDC). Built with @solana/kit.
import {
  address, appendTransactionMessageInstructions, createSolanaRpc, createTransactionMessage, getBase64EncodedWireTransaction,
  getSignatureFromTransaction, isAddress, lamports, pipe, setTransactionMessageFeePayerSigner,
  setTransactionMessageLifetimeUsingBlockhash, signTransactionMessageWithSigners,
} from '@solana/kit';
import { getTransferSolInstruction } from '@solana-program/system';
import {
  findAssociatedTokenPda, getCreateAssociatedTokenIdempotentInstruction, getTransferCheckedInstruction, TOKEN_PROGRAM_ADDRESS,
} from '@solana-program/token';
import type { NobleSigner } from './signer';

export const USDC_DECIMALS = 6;
export const LAMPORTS_PER_SOL = 1_000_000_000n;
export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;
export const explorerAddr = (a: string) => `https://explorer.solana.com/address/${a}?cluster=devnet`;
export const isSolAddress = (s: string) => isAddress(s.trim());

export const makeRpc = (url: string) => createSolanaRpc(url as any);
export type Rpc = ReturnType<typeof makeRpc>;

export interface Balances { usdcMicro: bigint; lamports: bigint }

export async function usdcAta(owner: string, mint: string) {
  const [ata] = await findAssociatedTokenPda({ owner: address(owner), mint: address(mint), tokenProgram: TOKEN_PROGRAM_ADDRESS });
  return ata;
}

export async function fetchBalances(rpc: Rpc, owner: string, usdcMint: string): Promise<Balances> {
  const sol = await rpc.getBalance(address(owner)).send();
  let usdc = 0n;
  try {
    const ata = await usdcAta(owner, usdcMint);
    const res = await rpc.getTokenAccountBalance(ata).send();
    usdc = BigInt(res.value.amount);
  } catch (e) {
    // Only "token account not created yet" means a zero balance; anything else (e.g. a missing crypto
    // capability) must surface instead of silently showing 0 USDC.
    if (!/could not find account|invalid param/i.test(String((e as Error)?.message ?? e))) throw e;
  }
  return { usdcMicro: usdc, lamports: BigInt(sol.value) };
}

/** Parse a decimal string into atomic units without float error. */
export function toAtomic(text: string, decimals: number): bigint {
  const t = text.trim();
  if (!/^\d*\.?\d*$/.test(t) || t === '' || t === '.') return 0n;
  const [w, f = ''] = t.split('.');
  const frac = (f + '0'.repeat(decimals)).slice(0, decimals);
  return BigInt(w || '0') * 10n ** BigInt(decimals) + BigInt(frac || '0');
}
export function fromAtomic(v: bigint, decimals: number, maxFrac = decimals): string {
  const neg = v < 0n; const a = neg ? -v : v;
  const base = 10n ** BigInt(decimals);
  const whole = a / base; let frac = (a % base).toString().padStart(decimals, '0').slice(0, maxFrac).replace(/0+$/, '');
  return (neg ? '-' : '') + whole.toString() + (frac ? '.' + frac : '');
}


export interface BuildArgs { signer: NobleSigner; asset: 'USDC' | 'SOL'; to: string; amount: bigint; usdcMint: string; blockhash: { blockhash: string; lastValidBlockHeight: bigint } }

/** Pure builder (no network): a v0 transfer message whose fee payer and authority is the device signer. */
export async function buildTransferMessage({ signer, asset, to, amount, usdcMint, blockhash }: BuildArgs) {
  const dest = address(to.trim());
  let instructions;
  if (asset === 'SOL') {
    instructions = [getTransferSolInstruction({ source: signer as any, destination: dest, amount: lamports(amount) })];
  } else {
    const mint = address(usdcMint);
    const source = await usdcAta(signer.address, usdcMint);
    const destination = await usdcAta(to.trim(), usdcMint);
    instructions = [
      getCreateAssociatedTokenIdempotentInstruction({ payer: signer as any, ata: destination, owner: dest, mint }),
      getTransferCheckedInstruction({ source, mint, destination, authority: signer as any, amount, decimals: USDC_DECIMALS }),
    ];
  }
  return pipe(
    createTransactionMessage({ version: 0 }),
    (m) => setTransactionMessageFeePayerSigner(signer, m),
    (m) => setTransactionMessageLifetimeUsingBlockhash(blockhash as any, m),
    (m) => appendTransactionMessageInstructions(instructions, m),
  );
}

export interface SendArgs { rpc: Rpc; signer: NobleSigner; asset: 'USDC' | 'SOL'; to: string; amount: bigint; usdcMint: string }

/** Build, sign (on device) and submit a transfer. Resolves with the signature once the cluster reports it. */
export async function sendTransfer({ rpc, signer, asset, to, amount, usdcMint }: SendArgs): Promise<string> {
  const { value: blockhash } = await rpc.getLatestBlockhash({ commitment: 'confirmed' }).send();
  const message = await buildTransferMessage({ signer, asset, to, amount, usdcMint, blockhash });
  const signed = await signTransactionMessageWithSigners(message as any);
  const signature = getSignatureFromTransaction(signed as any);
  await rpc.sendTransaction(getBase64EncodedWireTransaction(signed as any), { encoding: 'base64', preflightCommitment: 'confirmed' }).send();
  await confirmSignature(rpc, signature);
  return signature;
}

export async function confirmSignature(rpc: Rpc, signature: string, timeoutMs = 45_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const { value } = await rpc.getSignatureStatuses([signature as any]).send();
    const st = value[0];
    if (st) {
      if (st.err) throw new Error('Transaction failed on-chain');
      if (st.confirmationStatus === 'confirmed' || st.confirmationStatus === 'finalized') return;
    }
    await new Promise((r) => setTimeout(r, 1200));
  }
  throw new Error('Timed out waiting for confirmation. Check the explorer before retrying.');
}
