// Kit-compatible signer backed by @noble/curves (no crypto.subtle Ed25519, which Hermes lacks).
// Implements TransactionPartialSigner + MessagePartialSigner so it works with kit's
// partiallySignTransactionMessageWithSigners and with @x402/svm's toClientSvmSigner (ClientSvmSigner = TransactionSigner).
import { ed25519 } from '@noble/curves/ed25519.js';
import type {
  Address, MessagePartialSigner, SignatureBytes, SignatureDictionary, TransactionPartialSigner,
} from '@solana/kit';
import type { DerivedKey } from './derive';

export type NobleSigner = TransactionPartialSigner & MessagePartialSigner;

export function createNobleSigner(key: DerivedKey): NobleSigner {
  const address = key.address as Address;
  const sign = (bytes: Uint8Array): SignatureBytes => ed25519.sign(bytes, key.secret) as SignatureBytes;
  return Object.freeze({
    address,
    async signTransactions(transactions) {
      return transactions.map((tx) => Object.freeze({ [address]: sign(tx.messageBytes as unknown as Uint8Array) }) as SignatureDictionary);
    },
    async signMessages(messages) {
      return messages.map((m) => Object.freeze({ [address]: sign(m.content as unknown as Uint8Array) }) as SignatureDictionary);
    },
  });
}

/** Sign a UTF-8 string (SIWS challenge) and return the 64-byte signature. */
export function signUtf8(key: DerivedKey, text: string): Uint8Array {
  return ed25519.sign(new TextEncoder().encode(text), key.secret);
}
