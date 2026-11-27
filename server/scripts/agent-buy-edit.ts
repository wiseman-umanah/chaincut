// An autonomous agent buying a video edit over x402 with @x402/fetch.
// Usage: AGENT_KEYPAIR=./data/keys/agent.json npm run agent -- [videoUrl ...]
import fs from 'node:fs';
import path from 'node:path';
import { wrapFetchWithPaymentFromConfig, decodePaymentResponseHeader } from '@x402/fetch';
import { ExactSvmScheme } from '@x402/svm/exact/client';
import { generateSecretBytes } from '../src/keys.js';
import { newKeypair, toSigner } from './lib.js';

const BASE = (process.env.BASE_URL ?? 'http://localhost:4000').replace(/\/$/, '');
const SAMPLE = 'https://download.samplelib.com/mp4/sample-10s.mp4';
const sources = process.argv.slice(2).length ? process.argv.slice(2) : [SAMPLE];

const file = path.resolve(process.env.AGENT_KEYPAIR || 'data/keys/agent.json');
if (!fs.existsSync(file)) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(Array.from(generateSecretBytes())), { mode: 0o600 });
  console.log('generated agent keypair at', file);
}
const kp = newKeypair(new Uint8Array(JSON.parse(fs.readFileSync(file, 'utf8'))));
console.log('agent address:', kp.address);
console.log('fund it with devnet USDC at https://faucet.circle.com (Solana Devnet). No SOL needed: ChainCut pays the fee.');

const cfg = (await (await fetch(`${BASE}/api/config`)).json()) as any;
const fetchPaid = wrapFetchWithPaymentFromConfig(fetch, {
  schemes: [{ network: cfg.caip2, client: new ExactSvmScheme((await toSigner(kp)) as any, { rpcUrl: cfg.rpcUrl } as any) }],
  spendControls: { maxAmountPerPayment: '$25' }, // default cap is $1, below the edit price
} as any);

console.log(`buying an edit of ${sources.join(', ')} for $${cfg.editPriceUsd}...`);
const r = await fetchPaid(`${BASE}/api/x402/edit`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sources, note: 'Make it punchy', captions: true }) });
if (!r.ok) { console.error('failed:', r.status, await r.text()); process.exit(1); }
const hdr = r.headers.get('payment-response');
if (hdr) { const s = decodePaymentResponseHeader(hdr); console.log('paid, tx:', s.transaction, `https://explorer.solana.com/tx/${s.transaction}?cluster=devnet`); }
const { jobId, statusUrl } = (await r.json()) as any;
console.log('job', jobId);
for (;;) {
  const j = (await (await fetch(statusUrl)).json()) as any;
  process.stdout.write(`\r${j.stage} ${j.progress}%   `);
  if (j.stage === 'done') { console.log('\nresult:', j.resultUrl); break; }
  if (j.stage === 'error') { console.error('\nerror:', j.error); process.exit(1); }
  await new Promise((res) => setTimeout(res, 1500));
}
