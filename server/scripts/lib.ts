import crypto from 'node:crypto';
import fs from 'node:fs';
import bs58 from 'bs58';
import { createKeyPairSignerFromBytes } from '@solana/kit';

export interface Kp { address: string; secret: Uint8Array; sign(msg: string): string }
export function newKeypair(secret?: Uint8Array): Kp {
  let seed: Buffer; let pub: Buffer;
  if (secret) { seed = Buffer.from(secret.subarray(0, 32)); pub = Buffer.from(secret.subarray(32)); }
  else {
    const k = crypto.generateKeyPairSync('ed25519');
    seed = Buffer.from(k.privateKey.export({ format: 'der', type: 'pkcs8' }).subarray(-32));
    pub = Buffer.from(k.publicKey.export({ format: 'der', type: 'spki' }).subarray(-32));
  }
  const pk = crypto.createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b657004220420', 'hex'), seed]), format: 'der', type: 'pkcs8' });
  return { address: bs58.encode(pub), secret: new Uint8Array(Buffer.concat([seed, pub])), sign: (m) => bs58.encode(crypto.sign(null, Buffer.from(m, 'utf8'), pk)) };
}
export function loadKeypairFile(file: string): Kp { return newKeypair(new Uint8Array(JSON.parse(fs.readFileSync(file, 'utf8')))); }
export const toSigner = (kp: Kp) => createKeyPairSignerFromBytes(kp.secret);

export class Api {
  token = '';
  constructor(public base: string) {}
  async call(method: string, path: string, body?: unknown, extra: RequestInit = {}) {
    const headers: Record<string, string> = { ...(extra.headers as any) };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    let b: any = body;
    if (body !== undefined && !(body instanceof FormData)) { headers['content-type'] = 'application/json'; b = JSON.stringify(body); }
    const { headers: _ignored, ...rest } = extra; void _ignored; // extra headers were merged above; don't let them replace Authorization
    const r = await fetch(this.base + path, { method, headers, body: b, ...rest, redirect: 'manual' });
    const text = await r.text();
    let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
    return { status: r.status, json, headers: r.headers, text };
  }
  async login(kp: Kp) {
    const ch = await this.call('POST', '/api/auth/challenge', { address: kp.address });
    const v = await this.call('POST', '/api/auth/verify', { address: kp.address, message: ch.json.message, signature: kp.sign(ch.json.message) });
    if (v.status !== 200) throw new Error('login failed ' + v.text);
    this.token = v.json.token;
    return v.json.user;
  }
}
