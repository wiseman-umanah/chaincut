import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';

// ---------- icons (paths copied from the prototypes) ----------
const STAR = 'M12 2.8l2.9 6 6.6.9-4.8 4.6 1.2 6.5L12 17.6 6.1 20.8l1.2-6.5L2.5 9.7l6.6-.9z';
export const Icon = {
  check: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>,
  play: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l13-7.5z" /></svg>,
  pause: <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M6.5 4.5h4v15h-4zM13.5 4.5h4v15h-4z" /></svg>,
  replay: <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12a8 8 0 1 0 3-6.2M4 4v4.5h4.5" /></svg>,
};

export function Stars({ n, lg }: { n: number; lg?: boolean }) {
  return (
    <span className={'stars' + (lg ? ' lg' : '')} role="img" aria-label={`${n} out of 5`}>
      {[0, 1, 2, 3, 4].map((i) => (
        <svg key={i} viewBox="0 0 24 24" fill="currentColor" style={{ opacity: i < Math.round(n) ? 1 : 0.18 }} aria-hidden="true"><path d={STAR} /></svg>
      ))}
    </span>
  );
}

export function StarPicker({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  return (
    <div className="rate-stars" role="radiogroup" aria-label="Rating">
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} role="radio" aria-checked={value === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => onChange(n)}>
          <svg viewBox="0 0 24 24" fill={n <= value ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden="true"><path d={STAR} /></svg>
        </button>
      ))}
    </div>
  );
}

// ---------- animated chain (loading indicator) ----------
export function Chain({ h, accent, dur }: { h: number; accent: string; dur: number }) {
  const s = h * 0.1, W = h * 1.45, P = h * 2.1, b = h * 0.3;
  const links = [];
  for (let i = -1; i < 9; i++) {
    const x = i * P;
    links.push(
      <g key={i}>
        <rect x={x + W - h * 0.325} y={(h - b) / 2} width={h * 1.3} height={b} rx={b / 2} style={{ fill: accent }} stroke="currentColor" strokeWidth={s * 0.7} />
        <rect x={x + s / 2} y={s / 2} width={W - s} height={h - s} rx={(h - s) / 2} fill="none" stroke="currentColor" strokeWidth={s} />
      </g>,
    );
  }
  return (
    <svg height={h} aria-hidden="true">
      <g className="track" style={{ ['--p' as string]: `${P}px`, animationDuration: `${dur}s` }}>{links}</g>
    </svg>
  );
}

// ---------- generated placeholder art (prototype `art()`), used when a thumbnail is missing ----------
function rng(seed: number) {
  let a = seed + 0x6d2b79f5;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const hex = (n: number) => { const v = Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0'); return `#${v}${v}${v}`; };
export function Art({ seed }: { seed: number }) {
  const gid = useId();
  const r = rng(seed * 13 + 7);
  const t1 = 60 + r() * 150, t2 = t1 + (r() < 0.5 ? -1 : 1) * (30 + r() * 50);
  const fig = t1 > 120 ? t1 - 70 : t1 + 70, cx = 50 + (r() - 0.5) * 24;
  return (
    <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs><linearGradient id={gid} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={hex(t1)} /><stop offset="1" stopColor={hex(t2)} /></linearGradient></defs>
      <rect width="100" height="100" fill={`url(#${gid})`} />
      <ellipse cx={cx} cy="92" rx="32" ry="26" fill={hex(fig)} />
      <circle cx={cx} cy="44" r="14" fill={hex(fig + 14)} />
    </svg>
  );
}
export function Thumb({ src, seed }: { src?: string | null; seed: number }) {
  const [bad, setBad] = useState(false);
  if (!src || bad) return <Art seed={seed} />;
  return <img src={src} alt="" loading="lazy" onError={() => setBad(true)} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }} />;
}

// ---------- toast ----------
const ToastCtx = createContext<(m: string) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastProvider({ children }: { children: ReactNode }) {
  const [msg, setMsg] = useState('');
  const [on, setOn] = useState(false);
  const t = useRef<number | undefined>(undefined);
  const show = useCallback((m: string) => {
    setMsg(m); setOn(true);
    window.clearTimeout(t.current);
    t.current = window.setTimeout(() => setOn(false), 2100);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className={'toast' + (on ? ' on' : '')} role="status">{msg}</div>
    </ToastCtx.Provider>
  );
}

export async function copyText(v: string, toast: (m: string) => void, m = 'Copied') {
  try { await navigator.clipboard.writeText(v); toast(m); } catch { toast('Select and copy: ' + v); }
}

// ---------- sheet + pop ----------
export function Sheet({ title, onClose, children, closeLabel = 'Cancel' }: { title: string; onClose: () => void; children: ReactNode; closeLabel?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useEffect(() => {
    ref.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="sheet-wrap">
      <div className="scrim" onClick={onClose} />
      <div className="sheet" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} ref={ref}>
        <div className="grab" />
        <div className="sheet-head"><h2 id={titleId}>{title}</h2><button className="text-btn" onClick={onClose}>{closeLabel}</button></div>
        <div>{children}</div>
      </div>
    </div>
  );
}

export function Pop({ children, onClose, label }: { children: ReactNode; onClose?: () => void; label?: string }) {
  useEffect(() => {
    if (!onClose) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <div className="pop-wrap">
      <div className="scrim" onClick={onClose} />
      <div className="pop" role="dialog" aria-modal="true" aria-label={label}>{children}</div>
    </div>
  );
}

// ---------- layout ----------
export function Header({ right }: { right: ReactNode }) {
  return <header className="top"><a className="brand" href="/" onClick={(e) => e.preventDefault()} style={{ color: 'inherit', textDecoration: 'none' }}><img className="brand-mark" src="/mark.svg" alt="" width="28" height="28" />chain<em>cut</em></a>{right}</header>;
}

/** "Founder story" -> Founder <em>story</em> */
export function EmTitle({ text }: { text: string }) {
  const i = text.trim().lastIndexOf(' ');
  if (i < 0) return <em>{text}</em>;
  return <>{text.slice(0, i)} <em>{text.slice(i + 1)}</em></>;
}

export function useDocTitle(t: string) {
  useEffect(() => { document.title = t; }, [t]);
}

// ---------- navigation ----------
export function navigate(path: string) {
  history.pushState({}, '', path + (location.search.includes('mock=1') && !path.includes('?') ? location.search : ''));
  window.dispatchEvent(new PopStateEvent('popstate'));
  window.scrollTo(0, 0);
}
export function useRoute(): string {
  const [p, setP] = useState(location.pathname);
  useEffect(() => {
    const f = () => setP(location.pathname);
    window.addEventListener('popstate', f);
    return () => window.removeEventListener('popstate', f);
  }, []);
  return p;
}

// ---------- states ----------
export function StateScreen({ kind, title, em, text, action }: { kind: 'notfound' | 'offline' | 'error'; title: string; em: string; text: string; action?: ReactNode }) {
  return (
    <main className="view" style={{ alignItems: 'flex-start' }}>
      <div style={{ marginTop: 28 }}>
        <span className="tile-ic" style={{ ['--t' as string]: kind === 'notfound' ? 'var(--a1)' : 'var(--fill2)', width: 60, height: 60, borderRadius: '50%' }}>
          {kind === 'notfound' ? '?' : '!'}
        </span>
      </div>
      <h1 className="large" style={{ marginTop: 18 }}>{title} <em>{em}</em></h1>
      <p className="sub-p">{text}</p>
      {action && <div className="actions" style={{ width: '100%', maxWidth: 360 }}>{action}</div>}
    </main>
  );
}
