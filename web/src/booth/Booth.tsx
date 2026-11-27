import { useCallback, useEffect, useRef, useState } from 'react';
import { ApiFail, approveBooth, getBooth, rejectBooth } from '../api';
import type { BoothPublic, Comment } from '../types';
import { fmtTime, fmtWhen, firstName, microToDecimal, money, shortAddr } from '../format';
import { Chain, EmTitle, Header, Icon, Sheet, StateScreen, Stars, useDocTitle, useToast, navigate } from '../ui';
import { Player, type PlayerHandle } from './Player';
import { PayView } from './PayView';

type ViewName = 'review' | 'waiting' | 'pay' | 'done';

export function viewFor(d: BoothPublic): ViewName {
  switch (d.status) {
    case 'changes': return 'waiting';
    case 'approved': return 'pay';
    case 'paid': return 'done';
    default: return 'review'; // reviewing | free
  }
}

export function Booth({ slug }: { slug: string }) {
  const [data, setData] = useState<BoothPublic | null>(null);
  const [err, setErr] = useState<ApiFail | null>(null);
  const toast = useToast();
  const prevVer = useRef<number | null>(null);

  const load = useCallback(async () => {
    setErr(null);
    try { setData(await getBooth(slug)); } catch (e) { setErr(e instanceof ApiFail ? e : new ApiFail(String((e as Error)?.message ?? e))); }
  }, [slug]);
  useEffect(() => { void load(); }, [load]);

  // While the creator is revising, poll every 5 s. A failed poll keeps the current screen.
  const waiting = data?.status === 'changes';
  useEffect(() => {
    if (!waiting) return;
    const id = window.setInterval(() => { getBooth(slug).then(setData, () => {}); }, 5000);
    return () => window.clearInterval(id);
  }, [waiting, slug]);

  useEffect(() => {
    if (!data) return;
    if (prevVer.current != null && data.version.n > prevVer.current && data.status === 'reviewing') {
      toast(`Version ${data.version.n} is ready`);
      window.scrollTo(0, 0);
    }
    prevVer.current = data.version.n;
  }, [data, toast]);

  useDocTitle(data ? `${data.project.name} · ChainCut` : 'ChainCut');

  if (err && !data) {
    const nf = err.status === 404 || err.code === 'not_found';
    return (
      <div className="app booth">
        <Header right={<span className="tag">ChainCut</span>} />
        <StateScreen
          kind={nf ? 'notfound' : 'offline'}
          title={nf ? 'Link not' : 'No'} em={nf ? 'found' : 'connection'}
          text={nf ? 'This review link is not valid, or it was removed. Ask the creator to send it again.' : err.message}
          action={nf ? undefined : <button className="btn" onClick={() => void load()}>Try again</button>}
        />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="app booth">
        <Header right={<span className="tag">Loading</span>} />
        <main className="view" aria-busy="true"><div className="chain-wrap" style={{ marginTop: 60 }}><Chain h={44} accent="var(--a1)" dur={2.4} /></div></main>
      </div>
    );
  }

  const view = viewFor(data);
  const first = firstName(data.creator.name);
  const tag = view === 'review' ? 'Step 1 of 3' : view === 'waiting' ? `Waiting for ${first}` : view === 'pay' ? 'Step 2 of 3' : 'Step 3 of 3';
  return (
    <div className="app booth">
      <Header right={<span className="tag" id="stepTag">{tag}</span>} />
      {view === 'review' && <ReviewView key={`r${data.version.n}`} data={data} onData={setData} />}
      {view === 'waiting' && <WaitingView data={data} />}
      {view === 'pay' && <PayView data={data} onPaid={setData} />}
      {view === 'done' && <DoneView data={data} />}
    </div>
  );
}

// ---------- comments ----------
function CommentRow({ c, showResolved }: { c: Comment; showResolved: boolean }) {
  return (
    <div className="cm">
      {c.tSec != null ? <span className="tag num">{fmtTime(c.tSec)}</span> : <span className="tag">General</span>}
      <p>{c.text}</p>
      {showResolved && c.resolved && <span className="tag" style={{ ['--t' as string]: 'var(--a2)' }}>Resolved</span>}
    </div>
  );
}

// ---------- review ----------
const QUICK = ['Tighten the intro', 'Captions too small', 'Music is too loud', 'Cut the long pause'];

function ReviewView({ data, onData }: { data: BoothPublic; onData: (d: BoothPublic) => void }) {
  const player = useRef<PlayerHandle>(null);
  const [sheet, setSheet] = useState<null | { pinAt: number | null }>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  const free = data.status === 'free' || data.priceUsd === 0;
  const first = firstName(data.creator.name);
  const [whole, cents] = money(data.priceUsd).split('.');

  async function approve() {
    player.current?.pause();
    setBusy(true); setError('');
    try { onData(await approveBooth(data.slug)); } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  async function freeDownload() {
    setBusy(true); setError('');
    try {
      let url = data.receipt?.downloadUrl;
      if (!url) { const b = await approveBooth(data.slug); url = b.receipt?.downloadUrl; }
      if (!url) throw new Error('The download is not ready yet. Try again in a moment.');
      const a = document.createElement('a');
      a.href = url; a.download = `${data.project.name}.mp4`; document.body.appendChild(a); a.click(); a.remove();
      toast('Download started');
    } catch (e) { setError((e as Error).message); }
    setBusy(false);
  }

  return (
    <main id="v-review" className="view">
      <div className="rv-grid">
        <Player ref={player} src={data.version.previewUrl} poster={data.version.thumbUrl} vtt={data.version.captionsVtt} version={data.version.n} fallbackDuration={data.project.durationSec} />
        <div className="side">
          <p className="cap" style={{ fontSize: 15 }}>{data.creator.name} sent you a video</p>
          <h1 className="large" style={{ marginTop: 8 }}><EmTitle text={data.project.name} /></h1>
          <p className="sub-p">{fmtTime(data.project.durationSec)} · {data.project.aspect} · Version {data.version.n}</p>
          {data.version.n > 1 && (
            <div className="banner paid" style={{ marginTop: 18 }}>
              <b>Version {data.version.n} is ready</b>
              <span className="cap" style={{ color: 'inherit', opacity: 0.65, fontSize: 14 }}>
                {data.version.changesSummary ? `${data.version.changesSummary} ` : ''}Your earlier comments are marked resolved.
              </span>
            </div>
          )}
          {free ? (
            <div className="price-card">
              <div><span className="cap">Price</span><div className="price-n num">Free</div></div>
              <p className="note" style={{ margin: 0, maxWidth: '24ch' }}>No payment needed. Download it once you are happy.</p>
            </div>
          ) : (
            <div className="price-card">
              <div><span className="cap">Price</span><div className="price-n num">${whole}<small>.{cents}</small></div></div>
              <p className="note" style={{ margin: 0, maxWidth: '24ch' }}>Nothing is charged until you approve and pay.</p>
            </div>
          )}
          {data.comments.length > 0 && (
            <div>
              <p className="sec">Your comments</p>
              <div className="group" style={{ marginTop: 0 }}>{data.comments.map((c) => <CommentRow key={c.id} c={c} showResolved />)}</div>
            </div>
          )}
          {error && <p className="note" role="alert" style={{ color: '#b3261e' }}>{error}</p>}
          <div className={'dock' + (free ? ' free' : '')}>
            <button className="btn soft" disabled={busy} onClick={() => { player.current?.pause(); setSheet({ pinAt: player.current?.time() ?? 0 }); }}>Reject</button>
            {free
              ? <button className="btn" disabled={busy} onClick={freeDownload}>Free · Download</button>
              : <button className="btn" disabled={busy} onClick={approve}>{busy ? 'Approving…' : 'Approve'}</button>}
          </div>
        </div>
      </div>
      {sheet && <RejectSheet data={data} pinAt={sheet.pinAt} first={first} onClose={() => setSheet(null)} onData={onData} />}
    </main>
  );
}

function RejectSheet({ data, pinAt, first, onClose, onData }: { data: BoothPublic; pinAt: number | null; first: string; onClose: () => void; onData: (d: BoothPublic) => void }) {
  const [text, setText] = useState('');
  const [pin, setPin] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const canPin = pinAt != null && pinAt >= 1;
  async function send() {
    const body = text.trim(); if (!body) return;
    setBusy(true); setError('');
    try { onData(await rejectBooth(data.slug, [{ t: canPin && pin ? Math.round((pinAt as number) * 10) / 10 : null, text: body }])); }
    catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <Sheet title="Reject with comments" onClose={onClose}>
      <p className="note" style={{ marginTop: 0 }}>Tell {first} what to change. They will send a new version, and nothing is charged.</p>
      <textarea className="field" style={{ marginTop: 12 }} value={text} onChange={(e) => setText(e.target.value)} placeholder="For example: tighten the intro and make the captions bigger." aria-label="Your comments" />
      <p className="sec">Quick adds</p>
      <div className="chips">
        {QUICK.map((q) => <button key={q} className="chip" onClick={() => setText((t) => (t ? t + '\n' : '') + q)}>{q}</button>)}
      </div>
      {canPin && (
        <div className="line" style={{ marginTop: 12 }}>
          <span>Pin to {fmtTime(pinAt as number)}</span>
          <button className="switch" role="switch" aria-checked={pin} aria-label="Pin to current time" onClick={() => setPin(!pin)}><i /></button>
        </div>
      )}
      {error && <p className="note" role="alert" style={{ color: '#b3261e' }}>{error}</p>}
      <button className="btn full" style={{ marginTop: 16 }} disabled={!text.trim() || busy} onClick={send}>{busy ? 'Sending…' : `Send to ${first}`}</button>
    </Sheet>
  );
}

// ---------- waiting ----------
function WaitingView({ data }: { data: BoothPublic }) {
  const first = firstName(data.creator.name);
  const open = data.comments.filter((c) => !c.resolved);
  return (
    <main id="v-waiting" className="view">
      <h1 className="large" style={{ marginTop: 14 }}>Sent to <em>{first}</em></h1>
      <p className="sub-p">{first} will revise the video and send Version {data.version.n + 1}. Nothing has been charged.</p>
      <div className="chain-wrap"><Chain h={44} accent="var(--a1)" dur={2.4} /></div>
      {open.length > 0 && (
        <>
          <p className="sec" style={{ marginTop: 6 }}>Your comments</p>
          <div className="group" style={{ marginTop: 0 }}>{open.map((c) => <CommentRow key={c.id} c={c} showResolved={false} />)}</div>
        </>
      )}
      <ol className="timeline">
        {data.timeline.map((s, i) => (
          <li key={i} className={s.state === 'todo' ? '' : s.state}>
            <i />
            <div><b>{s.label}</b>{s.at && <span>{fmtWhen(s.at)}</span>}</div>
          </li>
        ))}
      </ol>
      <p className="note" style={{ textAlign: 'center', margin: 'auto 0 0', padding: '24px 0 18px' }}>This page updates by itself when Version {data.version.n + 1} is ready.</p>
    </main>
  );
}

// ---------- done ----------
function DoneView({ data }: { data: BoothPublic }) {
  const r = data.receipt;
  const first = firstName(data.creator.name);
  return (
    <main id="v-done" className="view">
      <div style={{ marginTop: 18 }}><span className="tile-ic" style={{ ['--t' as string]: 'var(--a2)', width: 60, height: 60, borderRadius: '50%' }}>{Icon.check}</span></div>
      <h1 className="large" style={{ marginTop: 18 }}>Paid <em>in full</em></h1>
      <p className="sub-p">{first} has been paid and your review is live on their page. Your full quality video is unlocked.</p>
      {r ? (
        <div className="group">
          <div className="kv"><span>You paid</span><b className="num">{microToDecimal(r.paidMicro)} USDC</b></div>
          <div className="kv"><span>{first} received</span><b className="num">{microToDecimal(r.creatorReceivedMicro)} USDC</b></div>
          <div className="kv"><span>Your review</span><b><Stars n={r.rating} /></b></div>
          {r.comment && <div className="kv"><span>Your comment</span><b style={{ fontWeight: 500 }}>{r.comment}</b></div>}
          <div className="kv">
            <span>Transaction</span>
            <b><a href={r.explorerUrl} target="_blank" rel="noreferrer" style={{ fontFamily: 'var(--mono)', fontSize: 14, color: 'inherit' }}>{shortAddr(r.tx, 4, 4)} ↗</a></b>
          </div>
        </div>
      ) : (
        <p className="note">Your receipt is not available on this device. The payment is on Solana devnet.</p>
      )}
      <div className="actions">
        {r && <a className="btn" href={r.downloadUrl} download>Download MP4, full quality</a>}
        <a className="btn soft" href={`/r/${data.creator.handle}`} onClick={(e) => { e.preventDefault(); navigate(`/r/${data.creator.handle}`); }}>See {first}'s reviews</a>
      </div>
      <p className="note" style={{ textAlign: 'center', margin: '18px 0 28px' }}>Receipts and reviews live on Solana, so they can't be changed later.</p>
    </main>
  );
}

