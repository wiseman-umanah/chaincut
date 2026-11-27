import { useCallback, useEffect, useState } from 'react';
import { ApiFail, getCreator, sendBrief } from '../api';
import type { CreatorPage, ReviewWithSeed } from '../types';
import { explorerTx, fmtDate, fmtTime, firstName, shortAddr } from '../format';
import { Header, Icon, Pop, Sheet, StateScreen, Stars, Thumb, copyText, useDocTitle, useToast, Chain } from '../ui';

/** Placeholder: the creator app has no web sign-up yet. Point this at the app's store/landing link later. */
const CREATE_YOURS_URL = '#';

export function Reviews({ handle }: { handle: string }) {
  const [data, setData] = useState<CreatorPage | null>(null);
  const [err, setErr] = useState<ApiFail | null>(null);
  const load = useCallback(async () => {
    setErr(null);
    try { setData(await getCreator(handle)); } catch (e) { setErr(e instanceof ApiFail ? e : new ApiFail(String((e as Error)?.message ?? e))); }
  }, [handle]);
  useEffect(() => { void load(); }, [load]);
  useDocTitle(data ? `${data.creator.name} Reviews · ChainCut` : 'ChainCut');

  if (err) {
    const nf = err.status === 404 || err.code === 'not_found';
    return (
      <div className="app revpage">
        <Header right={<a className="pill" href={CREATE_YOURS_URL}>Create yours</a>} />
        <StateScreen
          kind={nf ? 'notfound' : 'offline'} title={nf ? 'Creator not' : 'No'} em={nf ? 'found' : 'connection'}
          text={nf ? `There is no ChainCut page for "${handle}". Check the link and try again.` : err.message}
          action={nf ? undefined : <button className="btn" onClick={() => void load()}>Try again</button>}
        />
      </div>
    );
  }
  if (!data) {
    return (
      <div className="app revpage">
        <Header right={<span className="tag">Loading</span>} />
        <main className="view" aria-busy="true"><div className="chain-wrap" style={{ marginTop: 60 }}><Chain h={44} accent="var(--a1)" dur={2.4} /></div></main>
      </div>
    );
  }
  return <Page d={data} />;
}

type Sheeted = null | 'hire' | 'how';

function Page({ d }: { d: CreatorPage }) {
  const toast = useToast();
  const { creator, stats } = d;
  const first = firstName(creator.name);
  const [filter, setFilter] = useState<'all' | '5' | '4'>('all');
  const [shown, setShown] = useState(5);
  const [sheet, setSheet] = useState<Sheeted>(null);
  const [playing, setPlaying] = useState<CreatorPage['work'][number] | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const list = (d.reviews as ReviewWithSeed[]).filter((r) => filter === 'all' || String(r.rating) === filter);
  const vis = list.slice(0, shown);
  const total = Math.max(1, Object.values(stats.dist).reduce((a, b) => a + b, 0));

  return (
    <div className="app revpage">
      <Header right={<a className="pill" href={CREATE_YOURS_URL} onClick={(e) => { if (CREATE_YOURS_URL === '#') { e.preventDefault(); toast('Creator sign up lives in the ChainCut app'); } }}>Create yours</a>} />
      <div className="pg">
        <aside className="pf">
          <div className="prof-head">
            <span className="avatar xl">{creator.initial}</span>
            <div style={{ minWidth: 0 }}>
              <h1>{creator.name}</h1>
              <p className="cap" style={{ marginTop: 6, fontSize: 15 }}>Video editor{creator.city ? ` · ${creator.city}` : ''}</p>
              <span className="tag" style={{ ['--t' as string]: 'var(--a2)', marginTop: 8 }}>
                <span style={{ width: 12, height: 12, marginRight: 5, display: 'inline-flex' }}>{Icon.check}</span>Wallet verified
              </span>
            </div>
          </div>
          {creator.bio && <p className="bio">{creator.bio}</p>}
          <div className="hero-rate">
            <div className="top2">
              <span className="big num">{stats.rating != null ? stats.rating.toFixed(1) : '–'}</span>
              <div style={{ textAlign: 'right' }}>
                <Stars n={stats.rating ?? 0} lg />
                <p className="cap" style={{ marginTop: 6, fontSize: 14 }}>{stats.reviews} review{stats.reviews === 1 ? '' : 's'}</p>
              </div>
            </div>
            <div className="dist">
              {([5, 4, 3, 2, 1] as const).map((n) => (
                <div key={n}><span>{n}</span><div className="meter"><i style={{ ['--w' as string]: `${(stats.dist[String(n) as '1'] / total) * 100}%` }} /></div><b className="num">{stats.dist[String(n) as '1']}</b></div>
              ))}
            </div>
          </div>
          <div className="facts">
            <div><b className="num">{stats.videosThisMonth}</b><span>videos this month</span></div>
            <div><b className="num">{Math.round(stats.paidOnSolanaPct)}%</b><span>paid on Solana</span></div>
            <div><b className="num">{stats.turnaroundDays != null ? `${stats.turnaroundDays}d` : '–'}</b><span>typical turnaround</span></div>
          </div>
          <div className="cta">
            <button className="btn full" onClick={() => setSheet('hire')}>Work with {first}</button>
            <button className="btn soft full" onClick={() => void copyText(d.pageUrl || location.href, toast, 'Link copied')}>Copy link</button>
          </div>
        </aside>

        <main className="mn">
          <p className="sec" style={{ marginTop: 6 }}>Recent work</p>
          {d.work.length ? (
            <div className="work">
              {d.work.map((w, i) => (
                <button key={i} className="wk" onClick={() => setPlaying(w)}>
                  <span className="thumb"><Thumb src={w.thumbUrl} seed={40 + i * 5} /><span className="tag wm">preview</span><span className="dur num">{fmtTime(w.durationSec)}</span></span>
                  <b>{w.title}</b>
                </button>
              ))}
            </div>
          ) : <p className="note" style={{ marginTop: 0 }}>No videos shared yet.</p>}

          <div className="rv-head2"><p className="sec" style={{ margin: 0 }}>What clients wrote</p></div>
          <div className="seg" style={{ marginTop: 10 }} role="group" aria-label="Filter reviews">
            {([['all', 'All'], ['5', '5 stars'], ['4', '4 stars']] as const).map(([f, l]) => (
              <button key={f} aria-pressed={filter === f} onClick={() => { setFilter(f); setShown(5); }}>{l}</button>
            ))}
          </div>
          <div className="group" style={{ marginTop: 0 }}>
            {vis.length ? vis.map((r) => <ReviewRow key={r.tx} r={r} />) : (
              <div className="rev"><p>{d.reviews.length ? 'No reviews with this rating.' : 'No reviews yet. They appear here after a client pays.'}</p></div>
            )}
          </div>
          {list.length > vis.length && (
            <button className="btn soft full" style={{ marginTop: 12 }} onClick={() => setShown(shown + 5)}>Show {Math.min(5, list.length - vis.length)} more reviews</button>
          )}

          <div className="verify">
            <b>Why you can trust these</b>
            <p>Only clients who paid can leave a review. It is written to Solana in the same transaction as the payment, so it cannot be edited, hidden or bought.</p>
            <button className="text-btn" style={{ padding: 0, minHeight: 36, textDecoration: 'underline' }} onClick={() => setSheet('how')}>How verification works</button>
          </div>
          <p className="foot">Made with <span className="brand" style={{ fontSize: 15 }}>chain<em>cut</em></span></p>
        </main>
      </div>

      {sheet === 'hire' && <HireSheet handle={creator.handle} first={first} onClose={() => setSheet(null)} onSent={(email) => { setSheet(null); setSent(email); }} />}
      {sheet === 'how' && (
        <Sheet title="How verification works" onClose={() => setSheet(null)} closeLabel="Close">
          <ol className="how">
            <li><i>1</i><div><b>Client pays</b><span>They watch a preview, approve, then pay in USDC on Solana.</span></div></li>
            <li><i>2</i><div><b>Review is written with it</b><span>Rating and comment are saved in the same Solana transaction as the payment.</span></div></li>
            <li><i>3</i><div><b>Nobody can change it</b><span>Not {first}, not ChainCut. Each review links to its transaction.</span></div></li>
          </ol>
        </Sheet>
      )}
      {sent && (
        <Pop onClose={() => setSent(null)} label="Brief sent">
          <span className="tile-ic" style={{ ['--t' as string]: 'var(--a2)' }}>{Icon.check}</span>
          <h2 className="large" style={{ fontSize: 36 }}>Brief <em>sent</em></h2>
          <p className="cap" style={{ fontSize: 15 }}>{first} will reply to {sent} with a quote. You pay only after you approve a preview.</p>
          <button className="btn full" onClick={() => setSent(null)}>Done</button>
        </Pop>
      )}
      {playing && (
        <Pop onClose={() => setPlaying(null)} label={playing.title}>
          <div className="wk-modal">
            <video src={playing.previewUrl} controls autoPlay playsInline />
          </div>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
            <b style={{ fontSize: 17 }}>{playing.title}</b>
            <button className="btn soft" style={{ minHeight: 40, padding: '0 18px' }} onClick={() => setPlaying(null)}>Close</button>
          </div>
        </Pop>
      )}
    </div>
  );
}

function ReviewRow({ r }: { r: ReviewWithSeed }) {
  const by = [r.payerName || 'Anonymous client', r.projectName].filter(Boolean).join(' · ');
  return (
    <div className="rev">
      <div className="rv-head"><Stars n={r.rating} /><span className="cap">{fmtDate(r.at)}</span></div>
      {r.text && <p>{r.text}</p>}
      <span className="by">{by}</span>
      {r.seeded ? (
        <span className="vtag demo" title="Sample data, not an on-chain review">Demo review</span>
      ) : (
        <a className="vtag" href={r.explorerUrl || explorerTx(r.tx)} target="_blank" rel="noreferrer" aria-label={`Verified on Solana, transaction ${r.tx}. Opens the explorer.`}>
          <span className="vi">{Icon.check}</span>Verified on Solana · tx {shortAddr(r.tx, 4, 4)}
        </a>
      )}
    </div>
  );
}

function HireSheet({ handle, first, onClose, onSent }: { handle: string; first: string; onClose: () => void; onSent: (email: string) => void }) {
  const [f, setF] = useState({ name: '', email: '', what: '', budget: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const ok = f.name.trim() && /\S+@\S+\.\S+/.test(f.email) && f.what.trim();
  async function send() {
    setBusy(true); setError('');
    try {
      await sendBrief(handle, { name: f.name.trim(), email: f.email.trim(), what: f.what.trim(), budget: f.budget || undefined });
      onSent(f.email.trim());
    } catch (e) { setError((e as Error).message); setBusy(false); }
  }
  return (
    <Sheet title={`Work with ${first}`} onClose={onClose}>
      <p className="note" style={{ marginTop: 0 }}>Tell {first} about your video. They usually reply within a day.</p>
      <p className="sec">Your name</p>
      <input className="field" autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Your name" />
      <p className="sec">Email</p>
      <input className="field" type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} placeholder="you@company.com" />
      <p className="sec">What do you need?</p>
      <textarea className="field" value={f.what} onChange={(e) => setF({ ...f, what: e.target.value })} placeholder="A 90 second founder story from one 8 minute recording." />
      <p className="sec">Budget in USD</p>
      <div className="chips">
        {['50', '100', '250', '500+'].map((b) => <button key={b} className="chip" aria-pressed={f.budget === b} onClick={() => setF({ ...f, budget: b })}>${b}</button>)}
      </div>
      <p className="note">You pay only after you have watched a preview and approved it.</p>
      {error && <p className="note" role="alert" style={{ color: '#b3261e' }}>{error}</p>}
      <button className="btn full" style={{ marginTop: 14 }} disabled={!ok || busy} onClick={send}>{busy ? 'Sending…' : 'Send brief'}</button>
    </Sheet>
  );
}
