// BIP39 mnemonic -> SLIP-0010 ed25519 (hardened path m/44'/501'/0'/0', the Phantom / Solana CLI default).
import { hmac } from '@noble/hashes/hmac.js';
import { sha512 } from '@noble/hashes/sha2.js';
import { ed25519 } from '@noble/curves/ed25519.js';
import { generateMnemonic, mnemonicToSeed, validateMnemonic } from '@scure/bip39';
import { wordlist } from '@scure/bip39/wordlists/english.js';
import { getAddressDecoder } from '@solana/kit';

export const SOLANA_PATH = [44, 501, 0, 0]; // all hardened

const enc = new TextEncoder();
const H = 0x80000000;

/** SLIP-0010 ed25519 derivation. Returns the 32-byte private key (seed) at `path` (indices without the hardened bit). */
export function slip10Ed25519(seed: Uint8Array, path: number[]): Uint8Array {
  let I = hmac(sha512, enc.encode('ed25519 seed'), seed);
  let k = I.slice(0, 32);
  let c = I.slice(32);
  for (const idx of path) {
    const data = new Uint8Array(37);
    data[0] = 0;
    data.set(k, 1);
    new DataView(data.buffer).setUint32(33, (idx | H) >>> 0, false);
    I = hmac(sha512, c, data);
    k = I.slice(0, 32);
    c = I.slice(32);
  }
  return k;
}

export const newMnemonic = () => generateMnemonic(wordlist, 128);
export const normalizeMnemonic = (m: string) => m.trim().toLowerCase().split(/\s+/).join(' ');
export const isValidMnemonic = (m: string) => validateMnemonic(normalizeMnemonic(m), wordlist);

export interface DerivedKey { secret: Uint8Array; publicKey: Uint8Array; address: string }

export function keyFromSecret(secret: Uint8Array): DerivedKey {
  const publicKey = ed25519.getPublicKey(secret);
  return { secret, publicKey, address: getAddressDecoder().decode(publicKey) };
}

export async function deriveFromMnemonic(mnemonic: string, path = SOLANA_PATH): Promise<DerivedKey> {
  const seed = await mnemonicToSeed(normalizeMnemonic(mnemonic));
  return keyFromSecret(slip10Ed25519(seed, path));
}
