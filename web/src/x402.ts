// x402 client wiring for the booth payment. Pure (no React / DOM) so it can be unit-tested in node.
import { x402Client } from '@x402/core/client';
import { decodePaymentRequiredHeader } from '@x402/core/http';
import type { PaymentRequirements } from '@x402/core/types';
import { wrapFetchWithPayment } from '@x402/fetch';
import { ExactSvmScheme } from '@x402/svm/exact/client';
import type { TransactionSigner } from '@solana/kit';
import { microToDecimal } from './format.ts';

export const DEVNET_CAIP2 = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1';
export const DEVNET_RPC = 'https://api.devnet.solana.com';

export interface PayTerms { network: string; usdcMint: string; payTo: string; amountMicro: string }
export interface PayBody { rating: number; comment?: string; payerName?: string }

export class PayError extends Error {
  status: number;
  code: string | null;
  constructor(message: string, status = 0, code: string | null = null) {
    super(message);
    this.name = 'PayError';
    this.status = status;
    this.code = code;
  }
}

export interface PayFetchOptions {
  signer: TransactionSigner;
  terms: PayTerms;
  rpcUrl?: string;
  baseFetch?: typeof fetch;
  /** Called once the signed payment exists and the paid retry is on its way (server is settling). */
  onSettling?: () => void;
}

/**
 * fetch wrapper that answers the booth's 402 with a USDC transfer (+ review memo, set by the server in
 * `extra.memo`) signed by the visitor's wallet. Guard rails:
 *  - spendControls.maxAmountPerPayment is raised to exactly the share price (the SDK default is $1)
 *  - a policy only accepts requirements where payTo/asset/amount/network equal the booth's `pay` block
 */
export function createPayFetch(opts: PayFetchOptions): typeof fetch {
  const { signer, terms } = opts;
  const state = { mismatch: false };
  const client = new x402Client();
  // Wallets cannot sign v1 transactions, so pin message version 0.
  client.register(DEVNET_CAIP2, new ExactSvmScheme(signer, { rpcUrl: opts.rpcUrl, transactionVersions: [0] }));
  client.setSpendControls({ maxAmountPerPayment: `$${microToDecimal(terms.amountMicro)}` });
  client.registerPolicy((_v, reqs: PaymentRequirements[]) => {
    const ok = reqs.filter(
      (r) =>
        r.network === DEVNET_CAIP2 &&
        r.payTo === terms.payTo &&
        r.asset === terms.usdcMint &&
        BigInt(r.amount) <= BigInt(terms.amountMicro),
    );
    if (ok.length === 0) state.mismatch = true;
    return ok;
  });
  client.onAfterPaymentCreation(async () => {
    opts.onSettling?.();
  });
  const wrapped = wrapFetchWithPayment(opts.baseFetch ?? fetch, client);
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    try {
      return await wrapped(input, init);
    } catch (e) {
      if (state.mismatch) {
        throw new PayError(
          'The payment request does not match this booth (recipient or amount changed). Nothing was charged.',
          402,
          'requirements_mismatch',
        );
      }
      throw e;
    }
  }) as typeof fetch;
}

async function errorFrom(res: Response): Promise<PayError> {
  let message = '';
  let code: string | null = null;
  try {
    const j = (await res.clone().json()) as { error?: unknown; message?: unknown };
    if (j && typeof j.error === 'object' && j.error) {
      const e = j.error as { message?: string; code?: string };
      message = e.message ?? '';
      code = e.code ?? null;
    } else if (typeof j?.error === 'string') message = j.error;
    else if (typeof j?.message === 'string') message = j.message;
  } catch { /* not json */ }
  if (!message) {
    const h = res.headers.get('PAYMENT-REQUIRED');
    if (h) {
      try { message = decodePaymentRequiredHeader(h).error ?? ''; } catch { /* ignore */ }
    }
  }
  return new PayError(message || `Payment failed (HTTP ${res.status}).`, res.status, code);
}

/** POST the review body through the wrapped fetch and return the parsed receipt (or throw a PayError). */
export async function payRequest<T>(payFetch: typeof fetch, url: string, body: PayBody): Promise<T> {
  const res = await payFetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw await errorFrom(res);
  return (await res.json()) as T;
}

export type PayFailure = 'rejected' | 'insufficient' | 'network' | 'mismatch' | 'server';

/** Map whatever the wallet / SDK / server threw to one of the states the UI has copy for. */
export function classifyPayError(e: unknown): { kind: PayFailure; message: string } {
  const message = e instanceof Error ? e.message : String(e);
  const code = (e as { code?: unknown } | null)?.code;
  if (e instanceof PayError) {
    if (e.code === 'requirements_mismatch') return { kind: 'mismatch', message };
    if (/insufficient|not enough|no record of a prior credit|TokenAccountNotFound/i.test(message)) return { kind: 'insufficient', message };
    return { kind: 'server', message };
  }
  if (code === 4001 || /reject|denied|declin|cancel|user abort/i.test(message)) {
    return { kind: 'rejected', message: 'You cancelled in your wallet. Nothing was charged.' };
  }
  if (/insufficient|not enough|0x1\b|could not find account|AccountNotFound|no record of a prior credit/i.test(message)) {
    return { kind: 'insufficient', message };
  }
  if (/network|chain|cluster|genesis|unsupported/i.test(message) && !/fetch|timeout/i.test(message)) {
    return { kind: 'network', message };
  }
  return { kind: 'server', message };
}

/** USDC balance (micro) of `owner` on devnet via plain JSON-RPC; null if it cannot be determined. */
export async function fetchUsdcBalance(owner: string, mint: string, rpcUrl = DEVNET_RPC, f: typeof fetch = fetch): Promise<bigint | null> {
  try {
    const res = await f(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'getTokenAccountsByOwner',
        params: [owner, { mint }, { encoding: 'jsonParsed' }],
      }),
    });
    const j = (await res.json()) as { result?: { value?: { account: { data: { parsed: { info: { tokenAmount: { amount: string } } } } } }[] } };
    const list = j.result?.value;
    if (!list) return null;
    return list.reduce((s, a) => s + BigInt(a.account.data.parsed.info.tokenAmount.amount), 0n);
  } catch {
    return null;
  }
}
