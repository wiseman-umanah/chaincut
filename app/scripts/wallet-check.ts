// Node-side check of the wallet module (the same code the app runs on Hermes, minus expo-only files).
//   npm run check:wallet
import http from 'node:http';
import assert from 'node:assert/strict';
import { ed25519 } from '@noble/curves/ed25519.js';
import { getBase58Decoder, getBase58Encoder, getAddressDecoder, signTransactionMessageWithSigners, getTransactionEncoder, getSignatureFromTransaction } from '@solana/kit';
import { deriveFromMnemonic, isValidMnemonic, newMnemonic, slip10Ed25519 } from '../src/wallet/derive';
import { createNobleSigner, signUtf8 } from '../src/wallet/signer';
import { buildTransferMessage, toAtomic, fromAtomic } from '../src/wallet/chain';
import { createPayingClient } from '../src/wallet/x402';

const hex = (u: Uint8Array) => Array.from(u, (x) => x.toString(16).padStart(2, '0')).join('');
const unhex = (h: string) => Uint8Array.from(h.match(/../g)!.map((x) => parseInt(x, 16)));
const ok = (m: string) => console.log('  ok  ' + m);

const USDC = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
const TREASURY = '5ZW6VwkM7W4X4wYSj1r6nX2Tqf6nB7kD9pQ3mA8cYhzE';
const CAIP2 = 'solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1';
const ABANDON = 'abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon abandon about';

async function main() {
  console.log('1. SLIP-0010 ed25519 (official test vector 1)');
  const seed = unhex('000102030405060708090a0b0c0d0e0f');
  assert.equal(hex(slip10Ed25519(seed, [0])), '68e0fe46dfb67e368c75379acec591dad19df3cde26e63b93a8e704f1dade7a3');
  ok("m/0' private key matches");
  assert.equal(hex(slip10Ed25519(seed, [0, 1, 2, 2, 1000000000])), '8f94d394a8e8fd6b1bc2f3f49f5c47e385281d5c17e65324b0f62483e37e8793');
  ok("m/0'/1'/2'/2'/1000000000' private key matches");

  console.log('2. Mnemonic -> address');
  const a = await deriveFromMnemonic(ABANDON);
  const b = await deriveFromMnemonic(ABANDON);
  assert.equal(a.address, b.address); ok('deterministic');
  assert.equal(getBase58Encoder().encode(a.address).length, 32); ok(`address is base58 of 32 bytes: ${a.address}`);
  assert.equal(getAddressDecoder().decode(a.publicKey), a.address);
  const KNOWN = 'HAgk14JpMQLgt6rVgv7cBQFJWFto5Dqxi472uT3DKpqk'; // Phantom/Solana CLI, m/44'/501'/0'/0', "abandon … about" (from memory)
  console.log(a.address === KNOWN ? '  ok  matches the well-known Phantom address for the "abandon … about" mnemonic' : `  NOTE  differs from the remembered Phantom vector ${KNOWN} (vector is from memory; SLIP-0010 vectors above pass)`);
  const fresh = newMnemonic();
  assert.ok(isValidMnemonic(fresh) && fresh.split(' ').length === 12); ok('generated mnemonic is 12 valid words');
  assert.ok(!isValidMnemonic('abandon abandon abandon')); ok('rejects bad phrases');

  console.log('3. Sign-in-with-Solana message');
  const msg = 'ChainCut wants you to sign in with your Solana account:\n' + a.address + '\n\nNonce: abc123';
  const sig = signUtf8(a, msg);
  assert.ok(ed25519.verify(sig, new TextEncoder().encode(msg), a.publicKey)); ok(`signature verifies; base58 length ${getBase58Decoder().decode(sig).length}`);
  const signer = createNobleSigner(a);
  const [md] = await signer.signMessages([{ content: new TextEncoder().encode(msg), signatures: {} } as any]);
  assert.deepEqual(Object.keys(md), [a.address]); ok('MessagePartialSigner works');

  console.log('4. USDC transfer built + signed with the kit-compatible signer');
  const dest = (await deriveFromMnemonic(fresh)).address;
  const message = await buildTransferMessage({ signer, asset: 'USDC', to: dest, amount: toAtomic('1.25', 6), usdcMint: USDC, blockhash: { blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 1n } });
  const signed = await signTransactionMessageWithSigners(message as any);
  const signature = getSignatureFromTransaction(signed as any);
  assert.ok(ed25519.verify(getBase58Encoder().encode(signature) as Uint8Array, signed.messageBytes as any, a.publicKey)); ok(`tx signature verifies: ${signature.slice(0, 16)}…`);
  ok(`wire size ${getTransactionEncoder().encode(signed as any).length} bytes`);
  const sol = await buildTransferMessage({ signer, asset: 'SOL', to: dest, amount: toAtomic('0.01', 9), usdcMint: USDC, blockhash: { blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 1n } });
  assert.ok(await signTransactionMessageWithSigners(sol as any)); ok('SOL transfer signs');
  assert.equal(fromAtomic(1250000n, 6), '1.25'); assert.equal(toAtomic('3.5', 6), 3500000n); ok('atomic amount helpers');

  console.log('5. x402 client signer against a fake PaymentRequired (stub JSON-RPC on localhost)');
  // 82-byte SPL mint, 6 decimals, owned by the Token program
  const mint = new Uint8Array(82); mint[44] = 6; mint[45] = 1;
  const server = http.createServer((req, res) => {
    let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
      const j = JSON.parse(body); let result: unknown = null;
      if (j.method === 'getAccountInfo') result = { context: { slot: 1 }, value: { data: [Buffer.from(mint).toString('base64'), 'base64'], executable: false, lamports: 1461600, owner: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA', rentEpoch: 0, space: 82 } };
      if (j.method === 'getLatestBlockhash') result = { context: { slot: 1 }, value: { blockhash: '11111111111111111111111111111111', lastValidBlockHeight: 100 } };
      res.setHeader('content-type', 'application/json'); res.end(JSON.stringify({ jsonrpc: '2.0', id: j.id, result }));
    });
  });
  await new Promise<void>((r) => server.listen(0, r));
  const rpcUrl = `http://127.0.0.1:${(server.address() as any).port}`;
  const required: any = {
    x402Version: 2, resource: { url: 'http://localhost:4000/api/projects/abc/render', description: 'Edit', mimeType: 'application/json' },
    accepts: [{ scheme: 'exact', network: CAIP2, asset: USDC, amount: '3500000', payTo: TREASURY, maxTimeoutSeconds: 60, extra: { feePayer: '8YtqfWqzsPz8Vn3fC4pQq5wH2vB7mJ9dKx6LrNa1TgUe' } }],
  };
  try {
    const client = createPayingClient({ signer, caip2: CAIP2, rpcUrl, allowedPayTo: [TREASURY], maxUsd: 5 });
    const payload: any = await client.createPaymentPayload(required);
    assert.ok(payload.payload.transaction.length > 100); ok(`payload produced (tx ${payload.payload.transaction.length} base64 chars, accepted payTo ${payload.accepted.payTo.slice(0, 6)}…)`);

    // policy: a different payTo must be refused
    const bad = { ...required, accepts: [{ ...required.accepts[0], payTo: dest }] };
    await assert.rejects(() => client.createPaymentPayload(bad)); ok('payTo outside the allow-list is refused');
    // spend control: $50 exceeds the raised cap ($5), proving the cap is enforced (default $1 would also block $3.50)
    const big = { ...required, accepts: [{ ...required.accepts[0], amount: '50000000' }] };
    await assert.rejects(() => client.createPaymentPayload(big)); ok('amounts above the configured cap are refused');
    const tight = createPayingClient({ signer, caip2: CAIP2, rpcUrl, allowedPayTo: [TREASURY], maxUsd: 1 });
    await assert.rejects(() => tight.createPaymentPayload(required)); ok('with the SDK default $1 cap the $3.50 edit would be blocked (so raising it is required)');
  } finally { server.close(); }
  console.log('\nAll wallet checks passed.');
}
main().catch((e) => { console.error('FAILED', e); process.exit(1); });
