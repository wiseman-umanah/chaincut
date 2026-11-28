// Runtime shims Solana kit / x402 / noble need on Hermes. Import this file FIRST (src/app/_layout.tsx does).
import * as ExpoCrypto from 'expo-crypto';

const g = globalThis as any;

// crypto.getRandomValues (Hermes has no WebCrypto). Backed by the platform CSPRNG via expo-crypto.
if (!g.crypto) g.crypto = {};
if (typeof g.crypto.getRandomValues !== 'function') {
  g.crypto.getRandomValues = <T extends ArrayBufferView>(arr: T): T => ExpoCrypto.getRandomValues(arr as any) as any;
}

// crypto.subtle.digest('SHA-256'): @solana/kit derives program addresses (token accounts, PDAs) with it.
// Without it, USDC balances read as 0, USDC sends fail and x402 payments can't build their transfer.
// Node has it, which is why the off-device checks passed; Hermes does not.
if (!g.crypto.subtle) g.crypto.subtle = {};
if (typeof g.crypto.subtle.digest !== 'function') {
  const { sha256 } = require('@noble/hashes/sha2.js');
  g.crypto.subtle.digest = async (algorithm: string | { name: string }, data: ArrayBuffer | ArrayBufferView): Promise<ArrayBuffer> => {
    const name = (typeof algorithm === 'string' ? algorithm : algorithm?.name ?? '').toUpperCase();
    if (name !== 'SHA-256') throw new Error(`crypto.subtle.digest polyfill only supports SHA-256 (got ${name})`);
    const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
    const out: Uint8Array = sha256(bytes);
    return out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength) as ArrayBuffer;
  };
}

// structuredClone is used by @x402/core when building payment payloads.
if (typeof g.structuredClone !== 'function') {
  g.structuredClone = (v: unknown) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
}

// Buffer is only a fallback inside @x402/core (btoa/atob exist in Hermes), but provide it anyway.
if (typeof g.Buffer === 'undefined') {
  try { g.Buffer = require('buffer').Buffer; } catch { /* optional */ }
}
