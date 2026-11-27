import { useCallback, useEffect, useRef, useState } from 'react';
import type { TransactionSigner } from '@solana/kit';
import { getRpcUrl, MOCK, payUrl } from '../api';
import type { BoothPublic, PayReceipt } from '../types';
import { fmtTime, firstName, microToDecimal, money, shortAddr } from '../format';
import { commentBudget, trimToBytes } from '../memo';
import { Chain, Pop, StarPicker, Thumb } from '../ui';
import { classifyPayError, createPayFetch, fetchUsdcBalance, payRequest, type PayFailure } from '../x402';
import { ConnectedWallet, DEVNET_CHAIN, SignerBridge, WalletPicker, selAddress, supportsDevnet, type Selection } from './wallet';

const WORDS = ['', 'Poor', 'Fair', 'Good', 'Great', 'Excellent'];
const CHIPS = ['Great communication', 'Delivered on time', 'Would hire again'];
const FAUCET = 'https://faucet.circle.com';

type Stage = 'idle' | 'sign' | 'settle';
interface Problem { kind: PayFailure | 'wallet'; message: string }

export function PayView({ data, onPaid }: { data: BoothPublic; onPaid: (d: BoothPublic) => void }) {
  const pay = data.pay;
  const first = firstName(data.creator.name);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [name, setName] = useState('');
  const [sel, setSel] = useState<Selection | null>(null);
  const [signer, setSigner] = useState<TransactionSigner | null>(null);
  const [stage, setStage] = useState<Stage>('idle');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [balance, setBalance] = useState<bigint | null | undefined>(undefined); // undefined = loading, null = unknown
  const probRef = useRef<HTMLDivElement>(null);
  const onSigner = useCallback((s: TransactionSigner | null) => setSigner(s), []);

  useEffect(() => { if (problem) probRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }); }, [problem]);

  const budget = commentBudget(data.slug, rating, comment);
  const amountMicro = pay?.amountMicro ?? '0';
  const amount = microToDecimal(amountMicro);
  const wrongNet = sel?.kind === 'wallet' && !supportsDevnet(sel.account);
  const short = balance != null && balance < BigInt(amountMicro);

  const refreshBalance = useCallback(async () => {
    if (!sel || !pay) return;
    setBalance(undefined);
    if (MOCK) { const m = await import('../mock'); setBalance(m.mockBalance()); return; }
    setBalance(await fetchUsdcBalance(selAddress(sel), pay.usdcMint, await getRpcUrl()));
  }, [sel, pay]);
  useEffect(() => { if (sel && !wrongNet) void refreshBalance(); else setBalance(undefined); }, [sel, wrongNet, refreshBalance]);

  function setCommentText(v: string) {
    const max = commentBudget(data.slug, rating, '').max;
    setComment(trimToBytes(v, max));
  }
  function addChip(c: string) {
    const next = comment ? `${comment}. ${c}` : c;
    if (commentBudget(data.slug, rating, next).over) return;
    setComment(next);
  }

  async function go() {
    if (!pay || !sel || rating < 1) return;
    setProblem(null); setStage('sign');
    const body = { rating, comment: comment.trim() || undefined, payerName: name.trim() || undefined };
    try {
      let receipt: PayReceipt;
      if (MOCK && sel.kind === 'mock') {
        receipt = await (await import('../mock')).mockPay(data.slug, body, () => setStage('settle'));
      } else {
        if (!signer) throw new Error('Your wallet is not ready. Reconnect it and try again.');
        const payFetch = createPayFetch({ signer, terms: pay, rpcUrl: await getRpcUrl(), onSettling: () => setStage('settle') });
        receipt = await payRequest<PayReceipt>(payFetch, payUrl(data.slug), body);
      }
      onPaid({ ...data, status: 'paid', receipt });
    } catch (e) {
      const c = classifyPayError(e);
      setProblem({ kind: c.kind, message: c.message });
      setStage('idle');
      if (c.kind === 'insufficient') void refreshBalance();
    }
  }

  const walletName = sel?.kind === 'wallet' ? sel.wallet.name : 'your wallet';
  let label = `Pay ${amount} USDC`;
  let disabled = false;
  if (rating < 1) { label = 'Add a rating to pay'; disabled = true; }
  else if (!sel) { label = 'Connect a wallet to pay'; disabled = true; }
  else if (wrongNet) { label = 'Switch wallet to Solana devnet'; disabled = true; }
  else if (short) { label = 'Not enough devnet USDC'; disabled = true; }
  else if (stage === 'sign') { label = `Confirm in ${walletName}…`; disabled = true; }
  else if (stage === 'settle') { label = 'Posting your review…'; disabled = true; }
  else if (sel.kind === 'wallet' && !signer) { label = 'Preparing wallet…'; disabled = true; }

  if (!pay) return null; // approved shares always carry pay terms

  return (
    <main id="v-pay" className="view">
      <div className="approved-row" style={{ marginTop: 6 }}>
        <span className="thumb"><Thumb src={data.version.thumbUrl} seed={data.version.n * 11} /></span>
        <div style={{ minWidth: 0 }}>
          <b>{data.project.name}</b>
          <span className="cap" style={{ display: 'block', marginTop: 2 }}>{fmtTime(data.project.durationSec)} · Version {data.version.n}</span>
        </div>
        <span className="tag" style={{ ['--t' as string]: 'var(--a2)' }}>Approved</span>
      </div>
      <h1 className="large" style={{ marginTop: 22 }}>Pay and <em>review</em></h1>
      <p className="sub-p">Rate {first}'s work and pay {amount} USDC on Solana devnet. Your review is written into the same Solana transaction as your payment.</p>

      <p className="sec">Rate {first}'s work</p>
      <StarPicker value={rating} onChange={setRating} />
      <p className="cap" style={{ marginTop: 6, minHeight: 18, fontSize: 14 }}>{WORDS[rating] || 'Tap a star to rate'}</p>
      <textarea className="field" style={{ marginTop: 10 }} value={comment} onChange={(e) => setCommentText(e.target.value)} placeholder={`What was it like to work with ${first}? (optional)`} aria-label="Review comment" aria-describedby="memoCount" />
      <p id="memoCount" className="cap num" style={{ marginTop: 6, fontSize: 13, color: budget.left < 20 ? '#b3261e' : undefined }}>
        {budget.used} / {budget.max} bytes · stored on Solana with your payment
      </p>
      <div className="chips" style={{ marginTop: 10 }}>
        {CHIPS.map((c) => <button key={c} className="chip" onClick={() => addChip(c)}>{c}</button>)}
      </div>
      <p className="sec">Your name, shown with your review</p>
      <input className="field" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} placeholder="Optional" autoComplete="name" aria-label="Your name" />

      <p className="sec" style={{ marginTop: 26 }}>Pay with</p>
      {sel ? (
        <>
          <ConnectedWallet sel={sel} onDisconnect={() => { setSel(null); setProblem(null); }} />
          {sel.kind === 'wallet' && !wrongNet && <SignerBridge account={sel.account} onSigner={onSigner} />}
          {!wrongNet && balance !== undefined && balance !== null && (
            <p className="cap num" style={{ marginTop: 8, fontSize: 13 }}>Wallet balance: {microToDecimal(balance)} USDC (devnet)</p>
          )}
        </>
      ) : (
        <WalletPicker mockMode={MOCK} onSelect={(s) => { setSel(s); setProblem(null); }} onError={(e) => setProblem({ kind: 'wallet', message: classifyPayError(e).kind === 'rejected' ? 'Connection cancelled. Choose a wallet to try again.' : (e as Error).message })} />
      )}

      {wrongNet && (
        <div className="banner" style={{ marginTop: 14 }} role="alert">
          <b>Wrong network</b>
          <span className="cap" style={{ color: 'inherit', opacity: 0.7, fontSize: 14 }}>
            This account is not available on {DEVNET_CHAIN.replace('solana:', 'Solana ')}. In your wallet, turn on Testnet Mode (Settings, Developer Settings) and select Solana Devnet, then connect again.
          </span>
        </div>
      )}
      {short && !wrongNet && (
        <div className="banner" style={{ marginTop: 14 }} role="alert">
          <b>Not enough devnet USDC</b>
          <span className="cap" style={{ color: 'inherit', opacity: 0.7, fontSize: 14 }}>
            You need {amount} USDC and have {microToDecimal(balance ?? 0n)}. Get free devnet USDC at <a href={FAUCET} target="_blank" rel="noreferrer" style={{ color: 'inherit', fontWeight: 600 }}>faucet.circle.com</a> (choose Solana Devnet), then check again.
          </span>
          <button className="btn soft" style={{ minHeight: 40 }} onClick={() => void refreshBalance()}>Check again</button>
        </div>
      )}

      <div className="group" id="paySum">
        <div className="kv"><span>Price</span><b className="num">${money(data.priceUsd)}</b></div>
        <div className="kv"><span>Network</span><b>Solana devnet</b></div>
        <div className="kv"><span>Fee</span><b>None · network fee paid by ChainCut</b></div>
        <div className="kv"><span>Pays to</span><b className="num" title={pay.payTo} style={{ fontFamily: 'var(--mono)', fontSize: 14 }}>{first} · {shortAddr(pay.payTo, 4, 4)}</b></div>
        <div className="kv"><span>You pay</span><b className="get num">{amount} USDC</b></div>
      </div>
      <p className="note">Your review is written into the same Solana transaction as your payment.</p>

      {problem && problem.kind !== 'insufficient' && (
        <div className="banner" ref={probRef} style={{ marginTop: 14 }} role="alert">
          <b>{problem.kind === 'rejected' ? 'Payment cancelled' : problem.kind === 'network' ? 'Wrong network' : problem.kind === 'mismatch' ? 'Payment blocked' : problem.kind === 'wallet' ? 'Wallet not connected' : 'Payment did not go through'}</b>
          <span className="cap" style={{ color: 'inherit', opacity: 0.7, fontSize: 14 }}>
            {problem.message}
            {problem.kind === 'network' && ' In your wallet, turn on Testnet Mode and select Solana Devnet.'}
          </span>
        </div>
      )}
      {problem?.kind === 'insufficient' && !short && (
        <div className="banner" ref={probRef} style={{ marginTop: 14 }} role="alert">
          <b>Not enough devnet USDC</b>
          <span className="cap" style={{ color: 'inherit', opacity: 0.7, fontSize: 14 }}>
            Your wallet could not cover this payment. Get free devnet USDC at <a href={FAUCET} target="_blank" rel="noreferrer" style={{ color: 'inherit', fontWeight: 600 }}>faucet.circle.com</a> (choose Solana Devnet) and try again.
          </span>
        </div>
      )}

      <div className="dock"><button className="btn" id="payGo" disabled={disabled} onClick={() => void go()}>{stage === 'sign' && <i className="spin" style={{ borderTopColor: '#fff', borderColor: 'rgb(255 255 255 / .3)', width: 18, height: 18 }} />}{label}</button></div>

      {stage === 'settle' && (
        <Pop label="Posting your review">
          <div className="chain-wrap" style={{ margin: '4px 0' }}><Chain h={44} accent="var(--a2)" dur={1.4} /></div>
          <h2 className="large" style={{ fontSize: 30, textAlign: 'center' }}>Payment <em>received</em></h2>
          <p className="cap" style={{ textAlign: 'center', fontSize: 15 }}>Posting your review…</p>
        </Pop>
      )}
    </main>
  );
}
