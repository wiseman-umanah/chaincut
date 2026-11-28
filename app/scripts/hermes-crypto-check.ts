// Simulates Hermes (no crypto.subtle), loads the app's polyfills, and derives a USDC token account
// with @solana/kit. Compare against the account the RPC reports for the same owner.
// Usage: npx tsx scripts/hermes-crypto-check.ts <owner>
const real = globalThis.crypto;
Object.defineProperty(globalThis, 'crypto', { value: { getRandomValues: real.getRandomValues.bind(real) }, configurable: true, writable: true });
if ((globalThis as any).crypto.subtle) throw new Error('simulation failed: subtle still present');
// expo-crypto is a native module; stand in a Node-backed getRandomValues for this check.
const Module = require('node:module');
const origLoad = Module._load;
Module._load = function (req: string, ...rest: unknown[]) {
  if (req === 'expo-crypto') return { getRandomValues: (a: any) => real.getRandomValues(a) };
  return origLoad.call(this, req, ...rest);
};
require('../src/wallet/polyfills');
const { findAssociatedTokenPda, TOKEN_PROGRAM_ADDRESS } = require('@solana-program/token');
const { address } = require('@solana/kit');
const owner = process.argv[2];
const MINT = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
(async () => {
  const [ata] = await findAssociatedTokenPda({ owner: address(owner), mint: address(MINT), tokenProgram: TOKEN_PROGRAM_ADDRESS });
  const r = await fetch('https://api.devnet.solana.com', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTokenAccountsByOwner', params: [owner, { mint: MINT }, { encoding: 'jsonParsed' }] }) });
  const onChain = ((await r.json()) as any).result.value.map((v: any) => v.pubkey);
  console.log('derived with polyfill:', ata);
  console.log('on-chain token accts :', onChain.join(', '));
  console.log(onChain.includes(ata) ? 'PASS  polyfilled SHA-256 derives the real USDC account' : 'FAIL');
})();
