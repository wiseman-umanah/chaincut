import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { createKeyPairSignerFromBytes, type KeyPairSigner } from '@solana/kit';
import { config } from './config.js';

export function generateSecretBytes(): Uint8Array {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
  const seed = privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32);
  const pub = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return new Uint8Array(Buffer.concat([seed, pub]));
}

export async function loadOrCreateSigner(file: string, label: string): Promise<{ signer: KeyPairSigner; created: boolean }> {
  let created = false;
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(Array.from(generateSecretBytes())), { mode: 0o600 });
    fs.chmodSync(file, 0o600);
    created = true;
    console.log(`[keys] generated ${label} keypair at ${file}`);
  }
  const bytes = new Uint8Array(JSON.parse(fs.readFileSync(file, 'utf8')));
  const signer = await createKeyPairSignerFromBytes(bytes);
  return { signer, created };
}

export let treasury!: KeyPairSigner;
export let facilitatorSigner!: KeyPairSigner;

export async function initKeys() {
  treasury = (await loadOrCreateSigner(config.treasuryKeyfile, 'treasury')).signer;
  facilitatorSigner = (await loadOrCreateSigner(config.facilitatorKeyfile, 'facilitator')).signer;
}
