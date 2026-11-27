// Run: npm test   (node --test, TypeScript stripped natively)
// Proves the booth payment path end to end against a fake 402 server and a fake devnet RPC, with a test keypair
// signer standing in for the browser wallet.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { generateKeyPairSigner, getTransactionDecoder, getBase64Encoder, getBase58Decoder } from '@solana/kit';
import { encodePaymentRequiredHeader, decodePaymentSignatureHeader } from '@x402/core/http';
import { createPayFetch, payRequest, classifyPayError, PayError, DEVNET_CAIP2, fetchUsdcBalance } from '../src/x402.ts';
import { buildMemo, commentBudget, trimToBytes, byteLen, MEMO_MAX_BYTES } from '../src/memo.ts';
import { microToDecimal } from '../src/format.ts';

const USDC = '4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU';
const TOKEN_PROGRAM = 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA';
const MEMO_PROGRAM = 'MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr';

// ---------- memo counter ----------
test('memo: prefix + comment never exceeds 256 bytes, never splits a code point, replaces |', () => {
  const m = buildMemo('abc123', 5, 'a|b ' + 'é'.repeat(400) + '🙂');
  assert.ok(byteLen(m) <= MEMO_MAX_BYTES, `memo is ${byteLen(m)} bytes`);
  assert.ok(m.startsWith('cc1|abc123|5|a/b '));
  assert.ok(!m.includes('�'));
  assert.ok(byteLen(m) >= 255); // é is 2 bytes, so at most one byte is left unused
  const b = commentBudget('abc123', 4, '');
  assert.equal(b.max, 256 - byteLen('cc1|abc123|4|'));
  const c = commentBudget('abc123', 4, 'hi 🙂');
  assert.equal(c.used, 7); // 'hi ' 3 + emoji 4
  assert.equal(c.left, b.max - 7);
  assert.equal(trimToBytes('🙂🙂🙂', 9), '🙂🙂'); // 3rd emoji would need bytes 9..12
  assert.equal(trimToBytes('abc', 0), '');
});

test('format: micro -> decimal', () => {
  assert.equal(microToDecimal('3500000'), '3.50');
  assert.equal(microToDecimal('120000000'), '120.00');
  assert.equal(microToDecimal('1234567'), '1.234567');
  assert.equal(microToDecimal('1'), '0.000001');
});

// ---------- fake devnet RPC + fake booth ----------
function mintAccountB64(decimals: number): string {
  const b = Buffer.alloc(82);
  b.writeUInt32LE(0, 0); // no mint authority
  b.writeBigUInt64LE(1_000_000_000n, 36); // supply
  b.writeUInt8(decimals, 44);
  b.writeUInt8(1, 45); // initialized
  return b.toString('base64');
}

function startServers(opts: { memo: string; payTo: string; amount: string; feePayer: string }) {
  const seen: { signature?: string; rpcMethods: string[] } = { rpcMethods: [] };
  const rpc = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const j = JSON.parse(body);
      seen.rpcMethods.push(j.method);
      let result: unknown;
      if (j.method === 'getAccountInfo') {
        result = { context: { slot: 1 }, value: { data: [mintAccountB64(6), 'base64'], executable: false, lamports: 1461600, owner: TOKEN_PROGRAM, rentEpoch: 0, space: 82 } };
      } else if (j.method === 'getLatestBlockhash') {
        result = { context: { slot: 1 }, value: { blockhash: '4NCYB3kRT8sCNodPNuCZo8VUh4xqpBQxsxed2wd9xaD4', lastValidBlockHeight: 1000 } };
      } else if (j.method === 'getTokenAccountsByOwner') {
        result = { context: { slot: 1 }, value: [{ account: { data: { parsed: { info: { tokenAmount: { amount: '2500000' } } } } } }, { account: { data: { parsed: { info: { tokenAmount: { amount: '500000' } } } } } }] };
      }
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ jsonrpc: '2.0', id: j.id, result }));
    });
  });
  const app = http.createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      const sig = req.headers['payment-signature'] as string | undefined;
      if (!sig) {
        const header = encodePaymentRequiredHeader({
          x402Version: 2,
          resource: { url: `http://x/api/public/booth/abc123/pay`, description: 'review', mimeType: 'application/json' },
          accepts: [{
            scheme: 'exact', network: DEVNET_CAIP2, asset: USDC, amount: opts.amount, payTo: opts.payTo, maxTimeoutSeconds: 60,
            extra: { feePayer: opts.feePayer, memo: opts.memo, recentBlockhash: '4NCYB3kRT8sCNodPNuCZo8VUh4xqpBQxsxed2wd9xaD4', lastValidBlockHeight: '1000' },
          }],
        });
        res.statusCode = 402;
        res.setHeader('PAYMENT-REQUIRED', header);
        res.setHeader('content-type', 'application/json');
        res.end('{}');
        return;
      }
      seen.signature = sig;
      res.setHeader('content-type', 'application/json');
      res.end(JSON.stringify({ tx: 'FAKE', explorerUrl: 'x', paidMicro: opts.amount, creatorReceivedMicro: opts.amount, rating: JSON.parse(body).rating, comment: null, downloadUrl: '/files/x' }));
    });
  });
  return new Promise<{ rpcUrl: string; payUrl: string; seen: typeof seen; close: () => void }>((resolve) => {
    rpc.listen(0, '127.0.0.1', () => {
      app.listen(0, '127.0.0.1', () => {
        resolve({
          rpcUrl: `http://127.0.0.1:${(rpc.address() as AddressInfo).port}`,
          payUrl: `http://127.0.0.1:${(app.address() as AddressInfo).port}/api/public/booth/abc123/pay`,
          seen,
          close: () => { rpc.close(); app.close(); },
        });
      });
    });
  });
}

test('x402: 402 -> signed USDC transfer + memo payload is created and the paid retry succeeds', async () => {
  const signer = await generateKeyPairSigner();
  const creator = (await generateKeyPairSigner()).address;
  const feePayer = (await generateKeyPairSigner()).address;
  const memo = buildMemo('abc123', 5, 'Great work');
  const srv = await startServers({ memo, payTo: creator, amount: '120000000', feePayer });
  try {
    let settling = 0;
    const payFetch = createPayFetch({
      signer,
      rpcUrl: srv.rpcUrl,
      terms: { network: DEVNET_CAIP2, usdcMint: USDC, payTo: creator, amountMicro: '120000000' },
      onSettling: () => { settling++; },
    });
    const receipt = await payRequest<{ rating: number }>(payFetch, srv.payUrl, { rating: 5, comment: 'Great work', payerName: 'Ada' });
    assert.equal(receipt.rating, 5);
    assert.equal(settling, 1);
    assert.ok(srv.seen.signature, 'PAYMENT-SIGNATURE header was sent');
    const payload = decodePaymentSignatureHeader(srv.seen.signature!);
    assert.equal(payload.x402Version, 2);
    assert.equal(payload.accepted.payTo, creator);
    assert.equal(payload.accepted.amount, '120000000');
    const wire = (payload.payload as { transaction: string }).transaction;
    const tx = getTransactionDecoder().decode(getBase64Encoder().encode(wire));
    // signer slot is filled, fee payer slot (facilitator) is left empty for the server to complete
    const addrs = Object.keys(tx.signatures);
    assert.ok(addrs.includes(signer.address) && addrs.includes(feePayer));
    assert.ok(tx.signatures[signer.address as keyof typeof tx.signatures], 'visitor signature present');
    assert.equal(tx.signatures[feePayer as keyof typeof tx.signatures], null, 'fee payer signature left for the facilitator');
    // the memo instruction carries the exact review memo from extra.memo
    const raw = Buffer.from(getBase64Encoder().encode(wire));
    assert.ok(raw.includes(Buffer.from(memo)), 'memo bytes are inside the transaction');
    assert.ok(getBase58Decoder().decode(new Uint8Array(32)).length > 0 && MEMO_PROGRAM.length > 0);
    assert.ok(srv.seen.rpcMethods.includes('getAccountInfo'));
  } finally { srv.close(); }
});

test('x402: policy refuses a 402 whose payTo is not the booth creator (nothing is signed)', async () => {
  const signer = await generateKeyPairSigner();
  const creator = (await generateKeyPairSigner()).address;
  const attacker = (await generateKeyPairSigner()).address;
  const feePayer = (await generateKeyPairSigner()).address;
  const srv = await startServers({ memo: 'cc1|abc123|5|', payTo: attacker, amount: '120000000', feePayer });
  try {
    const payFetch = createPayFetch({ signer, rpcUrl: srv.rpcUrl, terms: { network: DEVNET_CAIP2, usdcMint: USDC, payTo: creator, amountMicro: '120000000' } });
    await assert.rejects(payRequest(payFetch, srv.payUrl, { rating: 5 }), (e: unknown) => e instanceof PayError && e.code === 'requirements_mismatch');
    assert.equal(srv.seen.signature, undefined);
  } finally { srv.close(); }
});

test('x402: spend cap equals the share price (a higher amount is refused)', async () => {
  const signer = await generateKeyPairSigner();
  const creator = (await generateKeyPairSigner()).address;
  const feePayer = (await generateKeyPairSigner()).address;
  const srv = await startServers({ memo: 'cc1|abc123|5|', payTo: creator, amount: '120000000', feePayer });
  try {
    // booth said 100 USDC, server asks 120: both the policy and the spend cap must refuse
    const payFetch = createPayFetch({ signer, rpcUrl: srv.rpcUrl, terms: { network: DEVNET_CAIP2, usdcMint: USDC, payTo: creator, amountMicro: '100000000' } });
    await assert.rejects(payRequest(payFetch, srv.payUrl, { rating: 5 }));
    assert.equal(srv.seen.signature, undefined);
  } finally { srv.close(); }
});

test('balance + error classification', async () => {
  const srv = await startServers({ memo: '', payTo: 'x', amount: '1', feePayer: 'y' });
  try {
    assert.equal(await fetchUsdcBalance('owner', USDC, srv.rpcUrl), 3_000_000n);
    assert.equal(await fetchUsdcBalance('owner', USDC, 'http://127.0.0.1:1'), null);
  } finally { srv.close(); }
  assert.equal(classifyPayError(Object.assign(new Error('User rejected the request.'), { code: 4001 })).kind, 'rejected');
  assert.equal(classifyPayError(new Error('Simulation failed: insufficient funds')).kind, 'insufficient');
  assert.equal(classifyPayError(new PayError('Settlement failed: blockhash expired', 402)).kind, 'server');
  assert.equal(classifyPayError(new Error('Chain solana:devnet not supported by this account')).kind, 'network');
});
