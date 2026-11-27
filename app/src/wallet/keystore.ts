// Device key custody. The mnemonic and derived secret live in expo-secure-store (Android Keystore backed).
// The app passcode (6 digits, salted hash) and biometrics gate every use of the key at the app level.
import * as SecureStore from 'expo-secure-store';
import * as LocalAuthentication from 'expo-local-authentication';
import * as Crypto from 'expo-crypto';
import { sha256 } from '@noble/hashes/sha2.js';
import { deriveFromMnemonic, keyFromSecret, DerivedKey } from './derive';
import { createNobleSigner, NobleSigner } from './signer';

const K = { mnemonic: 'cc.mnemonic', secret: 'cc.secret', pin: 'cc.pin', salt: 'cc.salt', jwt: 'cc.jwt', fails: 'cc.fails' };
const OPTS: SecureStore.SecureStoreOptions = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

const b64 = {
  enc: (u: Uint8Array) => { let s = ''; u.forEach((x) => (s += String.fromCharCode(x))); return btoa(s); },
  dec: (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)),
};
const hexOf = (u: Uint8Array) => Array.from(u, (x) => x.toString(16).padStart(2, '0')).join('');
const hashPin = (pin: string, salt: string) => hexOf(sha256(new TextEncoder().encode(salt + ':' + pin)));

let unlocked: DerivedKey | null = null;

export const hasWallet = async () => !!(await SecureStore.getItemAsync(K.secret, OPTS).catch(() => null));

export async function storeWallet(mnemonic: string): Promise<DerivedKey> {
  const key = await deriveFromMnemonic(mnemonic);
  await SecureStore.setItemAsync(K.mnemonic, mnemonic, OPTS);
  await SecureStore.setItemAsync(K.secret, b64.enc(key.secret), OPTS);
  unlocked = key;
  return key;
}

export async function setPasscode(pin: string) {
  const salt = hexOf(Crypto.getRandomValues(new Uint8Array(16)));
  await SecureStore.setItemAsync(K.salt, salt, OPTS);
  await SecureStore.setItemAsync(K.pin, hashPin(pin, salt), OPTS);
  await SecureStore.setItemAsync(K.fails, '0', OPTS);
}

export const hasPasscode = async () => !!(await SecureStore.getItemAsync(K.pin, OPTS).catch(() => null));

/** Returns true when the PIN matches. Counts failures (surfaced to the UI as a cooldown). */
export async function checkPasscode(pin: string): Promise<{ ok: boolean; fails: number }> {
  const salt = await SecureStore.getItemAsync(K.salt, OPTS);
  const want = await SecureStore.getItemAsync(K.pin, OPTS);
  const fails = Number((await SecureStore.getItemAsync(K.fails, OPTS)) ?? '0');
  if (!salt || !want) return { ok: false, fails };
  const ok = hashPin(pin, salt) === want;
  const next = ok ? 0 : fails + 1;
  await SecureStore.setItemAsync(K.fails, String(next), OPTS);
  return { ok, fails: next };
}

export async function loadKey(): Promise<DerivedKey | null> {
  if (unlocked) return unlocked;
  const s = await SecureStore.getItemAsync(K.secret, OPTS).catch(() => null);
  if (!s) return null;
  unlocked = keyFromSecret(b64.dec(s));
  return unlocked;
}

export const lock = () => { unlocked = null; };
export const isUnlocked = () => unlocked != null;
export async function requireKey(): Promise<DerivedKey> {
  const k = await loadKey();
  if (!k) throw new Error('No wallet on this device');
  return k;
}
export async function requireSigner(): Promise<NobleSigner> {
  return createNobleSigner(await requireKey());
}

export async function readMnemonic(): Promise<string | null> {
  return SecureStore.getItemAsync(K.mnemonic, OPTS).catch(() => null);
}

export const saveJwt = (t: string) => SecureStore.setItemAsync(K.jwt, t, OPTS);
export const readJwt = () => SecureStore.getItemAsync(K.jwt, OPTS).catch(() => null);
export const clearJwt = () => SecureStore.deleteItemAsync(K.jwt, OPTS).catch(() => {});

/** Remove all key material from the device (sign out + forget wallet). */
export async function wipe() {
  unlocked = null;
  for (const k of Object.values(K)) await SecureStore.deleteItemAsync(k, OPTS).catch(() => {});
}

// ---- biometrics ----
export async function biometricsAvailable(): Promise<boolean> {
  try {
    return (await LocalAuthentication.hasHardwareAsync()) && (await LocalAuthentication.isEnrolledAsync());
  } catch { return false; }
}
export async function biometricPrompt(reason: string): Promise<boolean> {
  try {
    const r = await LocalAuthentication.authenticateAsync({ promptMessage: reason, cancelLabel: 'Use passcode', disableDeviceFallback: true });
    return r.success;
  } catch { return false; }
}
