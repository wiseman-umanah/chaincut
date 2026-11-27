import { useEffect, useState } from 'react';
import { useWallets, useConnect, type UiWallet, type UiWalletAccount } from '@wallet-standard/react';
import { useWalletAccountTransactionSigner } from '@solana/react';
import type { TransactionSigner } from '@solana/kit';
import { shortAddr } from '../format';

export const DEVNET_CHAIN = 'solana:devnet';

export type Selection =
  | { kind: 'wallet'; wallet: UiWallet; account: UiWalletAccount }
  | { kind: 'mock'; address: string };

export const selAddress = (s: Selection) => (s.kind === 'wallet' ? s.account.address : s.address);

const isSolanaWallet = (w: UiWallet) =>
  w.features.includes('solana:signTransaction') && w.chains.some((c) => c.startsWith('solana:'));

export const supportsDevnet = (a: UiWalletAccount) => a.chains.includes(DEVNET_CHAIN);

export const isMobile = () => /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

const here = () => location.href;
export const phantomDeepLink = () =>
  `https://phantom.app/ul/browse/${encodeURIComponent(here())}?ref=${encodeURIComponent(location.origin)}`;
export const solflareDeepLink = () =>
  `https://solflare.com/ul/v1/browse/${encodeURIComponent(here())}?ref=${encodeURIComponent(location.origin)}`;

/** Renders nothing; resolves a kit TransactionSigner for the account on solana:devnet and hands it up. */
export function SignerBridge({ account, onSigner }: { account: UiWalletAccount; onSigner: (s: TransactionSigner | null) => void }) {
  const signer = useWalletAccountTransactionSigner(account, DEVNET_CHAIN);
  useEffect(() => {
    onSigner(signer as unknown as TransactionSigner);
    return () => onSigner(null);
  }, [signer, onSigner]);
  return null;
}

function WalletRow({ wallet, onConnected, onError }: { wallet: UiWallet; onConnected: (a: UiWalletAccount) => void; onError: (e: unknown) => void }) {
  const [connecting, connect] = useConnect(wallet);
  return (
    <button
      className="wallet-row" disabled={connecting}
      onClick={async () => {
        try {
          const accounts = await connect();
          const a = accounts[0] ?? wallet.accounts[0];
          if (a) onConnected(a);
        } catch (e) { onError(e); }
      }}
    >
      <img src={wallet.icon} alt="" width={36} height={36} />
      <span><b>{wallet.name}</b><span className="d">{connecting ? 'Check your wallet…' : 'Connect'}</span></span>
      <span aria-hidden="true">{connecting ? <i className="spin" /> : '›'}</span>
    </button>
  );
}

export function WalletPicker({ onSelect, onError, mockMode }: {
  onSelect: (s: Selection) => void; onError: (e: unknown) => void; mockMode: boolean;
}) {
  const wallets = useWallets().filter(isSolanaWallet);
  const mobile = isMobile();
  return (
    <div className="wallets">
      {wallets.map((w) => (
        <WalletRow key={w.name} wallet={w} onError={onError} onConnected={(account) => onSelect({ kind: 'wallet', wallet: w, account })} />
      ))}
      {mockMode && new URLSearchParams(location.search).get('wallet') !== 'none' && (
        <button className="wallet-row" onClick={() => onSelect({ kind: 'mock', address: '7Hq3GzXn5J2dEoSv9sT8KpCjmL4W1bYrAfN6uVxQeMtD' })}>
          <span className="tile-ic" style={{ width: 36, height: 36, borderRadius: 10, fontSize: 14 }}>M</span>
          <span><b>Mock wallet</b><span className="d">Prototype only, no real transaction</span></span>
          <span aria-hidden="true">›</span>
        </button>
      )}
      {wallets.length === 0 && (!mockMode || new URLSearchParams(location.search).get('wallet') === 'none') && (
        <div className="group" style={{ marginTop: 0 }}>
          <div className="wallet-none">
            <b>No Solana wallet found</b>
            <span className="cap" style={{ fontSize: 14 }}>
              {mobile ? 'Open this page inside your wallet app to pay.' : 'Install a wallet extension, then reload this page.'}
            </span>
            {mobile ? (
              <div className="two">
                <a className="btn" href={phantomDeepLink()}>Open in Phantom</a>
                <a className="btn soft" href={solflareDeepLink()}>Open in Solflare</a>
              </div>
            ) : (
              <div className="chips">
                <a className="chip" href="https://phantom.app/download" target="_blank" rel="noreferrer">Get Phantom</a>
                <a className="chip" href="https://solflare.com/download" target="_blank" rel="noreferrer">Get Solflare</a>
                <a className="chip" href="https://backpack.app/downloads" target="_blank" rel="noreferrer">Get Backpack</a>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function ConnectedWallet({ sel, onDisconnect }: { sel: Selection; onDisconnect: () => void }) {
  const name = sel.kind === 'wallet' ? sel.wallet.name : 'Mock wallet';
  return (
    <div className="wallet-row connected">
      {sel.kind === 'wallet' ? <img src={sel.wallet.icon} alt="" width={36} height={36} /> : <span className="tile-ic" style={{ width: 36, height: 36, borderRadius: 10, fontSize: 14 }}>M</span>}
      <span><b>{name}</b><span className="d num">{shortAddr(selAddress(sel), 4, 4)}</span></span>
      <button className="text-btn" style={{ minHeight: 36, fontSize: 15 }} onClick={onDisconnect}>Change</button>
    </div>
  );
}
