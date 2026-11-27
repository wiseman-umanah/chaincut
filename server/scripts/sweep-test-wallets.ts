// Send leftover devnet USDC from saved e2e test wallets back to the treasury, so test runs don't strand funds.
// Usage: npx tsx scripts/sweep-test-wallets.ts [dir]   (default: data-e2e/test-wallets)
import fs from 'node:fs';
import path from 'node:path';
import { address, createKeyPairSignerFromBytes } from '@solana/kit';
import { getTransferCheckedInstruction } from '@solana-program/token';
import { config } from '../src/config.js';
import { getSolBalance, getUsdcBalance, sendInstructions, usdcAta } from '../src/solana.js';
import { loadOrCreateSigner } from '../src/keys.js';

const dir = path.resolve(process.argv[2] ?? 'data-e2e/test-wallets');
const treasury = (await loadOrCreateSigner(config.treasuryKeyfile, 'treasury')).signer.address;
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.json')) : [];
let total = 0n;
for (const f of files) {
  const signer = await createKeyPairSignerFromBytes(new Uint8Array(JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))));
  const bal = await getUsdcBalance(signer.address);
  if (bal === 0n) { console.log(`${f}  ${signer.address}  empty`); continue; }
  if ((await getSolBalance(signer.address)) < 10_000n) { console.log(`${f}  ${signer.address}  ${Number(bal) / 1e6} USDC but no SOL for the fee, skipped`); continue; }
  const ix = getTransferCheckedInstruction({
    source: await usdcAta(signer.address), mint: address(config.usdcMint), destination: await usdcAta(treasury),
    authority: signer, amount: bal, decimals: 6,
  });
  const sig = await sendInstructions(signer, [ix]);
  total += bal;
  console.log(`${f}  ${signer.address}  swept ${Number(bal) / 1e6} USDC  ${sig}`);
}
console.log(`returned ${Number(total) / 1e6} USDC to treasury ${treasury}`);
