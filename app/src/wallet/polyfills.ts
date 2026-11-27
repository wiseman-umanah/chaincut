// Runtime shims Solana kit / x402 / noble need on Hermes. Import this file FIRST (src/app/_layout.tsx does).
import * as ExpoCrypto from 'expo-crypto';

const g = globalThis as any;

// crypto.getRandomValues (Hermes has no WebCrypto). Backed by the platform CSPRNG via expo-crypto.
if (!g.crypto) g.crypto = {};
if (typeof g.crypto.getRandomValues !== 'function') {
  g.crypto.getRandomValues = <T extends ArrayBufferView>(arr: T): T => ExpoCrypto.getRandomValues(arr as any) as any;
}

// structuredClone is used by @x402/core when building payment payloads.
if (typeof g.structuredClone !== 'function') {
  g.structuredClone = (v: unknown) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));
}

// Buffer is only a fallback inside @x402/core (btoa/atob exist in Hermes), but provide it anyway.
if (typeof g.Buffer === 'undefined') {
  try { g.Buffer = require('buffer').Buffer; } catch { /* optional */ }
}
