import type { Request, Response } from 'express';
import { x402Facilitator } from '@x402/core/facilitator';
import { decodePaymentSignatureHeader, encodePaymentRequiredHeader, encodePaymentResponseHeader } from '@x402/core/http';
import { x402ResourceServer, type FacilitatorClient } from '@x402/core/server';
import type { PaymentPayload, PaymentRequirements, SettleResponse } from '@x402/core/types';
import { registerExactSvmScheme } from '@x402/svm/exact/facilitator';
import { ExactSvmScheme } from '@x402/svm/exact/server';
import { toFacilitatorSvmSigner } from '@x402/svm';
import { config } from './config.js';
import { facilitatorSigner } from './keys.js';
import { currentBase } from './util.js';
import { rpc } from './solana.js';

export let resourceServer!: x402ResourceServer;
export let facilitator!: x402Facilitator;

export async function initX402() {
  facilitator = new x402Facilitator();
  registerExactSvmScheme(facilitator, {
    // Map keyed by network: the library looks the network up on this object, so passing the client itself breaks.
    signer: toFacilitatorSvmSigner(facilitatorSigner, { [config.caip2]: rpc } as any), // shared RPC client with per-call timeouts
    networks: config.caip2 as any,
  });
  // In-process facilitator exposed through the standard FacilitatorClient interface.
  const local: FacilitatorClient = {
    verify: (p, r) => facilitator.verify(p, r),
    settle: (p, r) => facilitator.settle(p, r),
    getSupported: async () => facilitator.getSupported() as any,
  };
  resourceServer = new x402ResourceServer(local).register(config.caip2 as any, new ExactSvmScheme());
  await resourceServer.initialize();
}

export interface GateOptions {
  usd: number;          // price in USD == USDC
  payTo: string;
  memo?: string;        // goes into extra.memo, which the payer's tx must carry (facilitator verifies)
  description: string;
  resource?: string;    // absolute URL shown in the 402
}
export interface GateResult { settle: SettleResponse; payer: string; payload: PaymentPayload; requirements: PaymentRequirements }

export const microFromUsd = (u: number) => String(Math.round(u * 1e6));

async function buildRequirements(o: GateOptions): Promise<PaymentRequirements[]> {
  return resourceServer.buildPaymentRequirementsFromOptions([{
    scheme: 'exact', network: config.caip2 as any, payTo: o.payTo,
    price: { amount: microFromUsd(o.usd), asset: config.usdcMint } as any,
    maxTimeoutSeconds: 90,
    extra: o.memo ? { memo: o.memo } : undefined,
  }], undefined);
}

function reject402(res: Response, paymentRequired: any, error: string) {
  res.status(402).setHeader('PAYMENT-REQUIRED', encodePaymentRequiredHeader(paymentRequired)).setHeader('Cache-Control', 'no-store')
    .json({ error: { code: 'payment_required', message: error }, x402Version: paymentRequired.x402Version });
}

/**
 * Standard x402 v2 flow for one request: 402 + PAYMENT-REQUIRED when no PAYMENT-SIGNATURE,
 * otherwise match requirements, verify, settle, and set PAYMENT-RESPONSE.
 * Returns null when it already answered (402/err); the caller must `return`.
 */
export async function gate(req: Request, res: Response, o: GateOptions): Promise<GateResult | null> {
  const reqs = await buildRequirements(o);
  const url = o.resource ?? `${currentBase()}${req.originalUrl.split('?')[0]}`;
  const header = req.header('payment-signature') ?? req.header('x-payment');
  const info = { url, description: o.description, mimeType: 'application/json' };
  if (!header) {
    reject402(res, await resourceServer.createPaymentRequiredResponse(reqs, info, 'Payment required'), 'Payment required');
    return null;
  }
  let payload: PaymentPayload;
  try { payload = decodePaymentSignatureHeader(header); }
  catch { reject402(res, await resourceServer.createPaymentRequiredResponse(reqs, info, 'Invalid PAYMENT-SIGNATURE header'), 'Invalid PAYMENT-SIGNATURE header'); return null; }
  const match = resourceServer.findMatchingRequirements(reqs, payload);
  if (!match) { reject402(res, await resourceServer.createPaymentRequiredResponse(reqs, info, 'No matching payment requirements', undefined, undefined, payload), 'Payment does not match the requirements'); return null; }
  const v = await resourceServer.verifyPayment(payload, match);
  if (!v.isValid) {
    const why = `${v.invalidReason ?? 'invalid_payment'}${v.invalidMessage ? ': ' + v.invalidMessage : ''}`;
    reject402(res, await resourceServer.createPaymentRequiredResponse(reqs, info, why, undefined, undefined, payload), why);
    return null;
  }
  const s = await resourceServer.settlePayment(payload, match);
  if (!s.success) {
    const why = `${s.errorReason ?? 'settlement_failed'}${s.errorMessage ? ': ' + s.errorMessage : ''}`;
    reject402(res, await resourceServer.createPaymentRequiredResponse(reqs, info, why, undefined, undefined, payload), why);
    return null;
  }
  res.setHeader('PAYMENT-RESPONSE', encodePaymentResponseHeader(s));
  return { settle: s, payer: s.payer ?? v.payer ?? '', payload, requirements: match };
}

export function reviewMemo(slug: string, rating: number, comment: string): string {
  const head = `cc1|${slug}|${rating}|`;
  let text = comment.replace(/\|/g, '/').replace(/[\r\n]+/g, ' ').trim();
  const enc = new TextEncoder();
  while (enc.encode(head + text).length > 256) text = text.slice(0, -1);
  return (head + text).trimEnd();
}
