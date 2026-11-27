// x402 client: pays 402 responses from the device wallet (exact SVM scheme, USDC on devnet).
import { x402Client, wrapFetchWithPayment, decodePaymentResponseHeader } from '@x402/fetch';
import { ExactSvmScheme } from '@x402/svm/exact/client';
import { toClientSvmSigner } from '@x402/svm';
import type { NobleSigner } from './signer';

export interface PayingFetchOpts {
  signer: NobleSigner;
  caip2: string;
  /** RPC the exact scheme uses to read the mint and the latest blockhash (use config.rpcUrl, not the public default). */
  rpcUrl: string;
  /** Only requirements whose payTo is in this list are ever signed (config.treasury, or the creator's own flows). */
  allowedPayTo: string[];
  /** Per-payment USD cap. The SDK default is $1, which would block a $3.50 edit. */
  maxUsd: number;
  /** Called with the payment requirements right before signing (for logging / UI). */
  onPay?: (info: { amount: string; payTo: string }) => void;
}

export function createPayingClient(o: PayingFetchOpts): x402Client {
  const client = new x402Client();
  client.register(o.caip2 as any, new ExactSvmScheme(toClientSvmSigner(o.signer), { rpcUrl: o.rpcUrl }));
  client.setSpendControls({ maxAmountPerPayment: o.maxUsd });
  const allow = new Set(o.allowedPayTo);
  client.registerPolicy((_v, reqs) => reqs.filter((r) => allow.has(r.payTo)));
  if (o.onPay) client.onBeforePaymentCreation(async (ctx: any) => {
    const r = ctx?.selectedRequirements ?? ctx?.paymentRequirements;
    if (r) o.onPay!({ amount: String(r.amount ?? r.maxAmountRequired ?? ''), payTo: String(r.payTo) });
  });
  return client;
}

export function createPayingFetch(o: PayingFetchOpts) {
  return wrapFetchWithPayment(fetch, createPayingClient(o));
}

/** Settlement tx signature from the PAYMENT-RESPONSE header (null when the endpoint was free). */
export function settlementFromResponse(res: Response): { tx: string | null; payer?: string; network?: string } {
  const h = res.headers.get('PAYMENT-RESPONSE') ?? res.headers.get('payment-response');
  if (!h) return { tx: null };
  try {
    const d: any = decodePaymentResponseHeader(h);
    return { tx: d.transaction ?? null, payer: d.payer, network: d.network };
  } catch { return { tx: null }; }
}
