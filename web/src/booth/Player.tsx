import { useEffect, useImperativeHandle, useRef, useState, type Ref } from 'react';
import { fmtTime } from '../format';
import { Icon } from '../ui';

export interface PlayerHandle { pause: () => void; time: () => number }

/** captionsVtt may be the VTT text itself or a URL to it. */
function useCaptionsUrl(vtt: string | null): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!vtt) { setUrl(null); return; }
    if (!/^\s*WEBVTT/.test(vtt)) { setUrl(vtt); return; }
    const u = URL.createObjectURL(new Blob([vtt], { type: 'text/vtt' }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [vtt]);
  return url;
}

/** Escape cue text, keeping <b>/<c.*> emphasis as the prototype's lime highlight. */
function cueHtml(t: string): string {
  const esc = t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return esc
    .replace(/&lt;(b|c(?:\.[\w.-]+)?)&gt;([\s\S]*?)&lt;\/(?:b|c)&gt;/g, '<mark>$2</mark>')
    .replace(/&lt;\/?[^&]*?&gt;/g, '')
    .replace(/\n/g, '<br>');
}

/** The prototype's player chrome around a real <video> (the preview is already watermarked server-side). */
export function Player({ src, poster, vtt, version, fallbackDuration, ref }: {
  src: string; poster?: string; vtt: string | null; version: number; fallbackDuration: number; ref?: Ref<PlayerHandle>;
}) {
  const v = useRef<HTMLVideoElement>(null);
  const scrub = useRef<HTMLDivElement>(null);
  const [t, setT] = useState(0);
  const [dur, setDur] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ended, setEnded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [cc, setCc] = useState(true);
  const [cue, setCue] = useState('');
  const capUrl = useCaptionsUrl(vtt);
  const D = dur || fallbackDuration;

  useImperativeHandle(ref, () => ({
    pause: () => v.current?.pause(),
    time: () => v.current?.currentTime ?? 0,
  }));

  useEffect(() => { setFailed(false); setT(0); setEnded(false); setPlaying(false); }, [src]);
  // Cues are rendered by us (prototype caption style) instead of the browser, so they sit above the controls.
  useEffect(() => {
    const el = v.current;
    const tr = el?.textTracks[0];
    if (!el || !tr) { setCue(''); return; }
    tr.mode = 'hidden';
    const read = () => setCue(Array.from(tr.activeCues ?? []).map((c) => (c as VTTCue).text).join('\n'));
    tr.addEventListener('cuechange', read);
    read();
    return () => tr.removeEventListener('cuechange', read);
  }, [capUrl, src]);

  const toggle = () => {
    const el = v.current; if (!el) return;
    if (el.paused || el.ended) { if (el.ended) el.currentTime = 0; void el.play().catch(() => setPlaying(false)); }
    else el.pause();
  };
  const seek = (s: number) => { const el = v.current; if (el && D) { el.currentTime = Math.max(0, Math.min(D, s)); setT(el.currentTime); } };
  const seekAt = (clientX: number) => {
    const r = scrub.current!.getBoundingClientRect();
    seek(((clientX - r.left) / r.width) * D);
  };

  return (
    <div className="player" id="player" tabIndex={-1}>
      <video
        ref={v} key={src} className="pv" src={src} poster={poster} playsInline preload="metadata"
        onClick={toggle}
        onTimeUpdate={(e) => setT(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => { setDur(e.currentTarget.duration || 0); const tr = e.currentTarget.textTracks[0]; if (tr) tr.mode = 'hidden'; }}
        onPlay={() => { setPlaying(true); setEnded(false); }}
        onPause={() => setPlaying(false)}
        onEnded={() => { setPlaying(false); setEnded(true); }}
        onError={() => setFailed(true)}
      >
        {capUrl && <track kind="captions" srcLang="en" label="Captions" src={capUrl} default />}
      </video>
      <div className="p-chips">
        <span className="tag" style={{ ['--t' as string]: 'var(--glass)' }}>480p preview</span>
        <span className="tag" style={{ ['--t' as string]: 'var(--glass)' }}>Version {version}</span>
      </div>
      {cc && cue && <div className="cap-live" aria-live="off" dangerouslySetInnerHTML={{ __html: cueHtml(cue) }} />}
      {failed && (
        <div className="pv-fail" role="alert">
          <b>Preview unavailable</b>
          <span>The video could not be loaded.</span>
          <button className="btn soft" onClick={() => { setFailed(false); v.current?.load(); }}>Try again</button>
        </div>
      )}
      {!playing && !failed && (
        <button className="big-play" onClick={toggle} aria-label={ended ? 'Replay preview' : 'Play preview'}>{ended ? Icon.replay : Icon.play}</button>
      )}
      <div className="ctrl">
        <button className="pp" onClick={toggle} aria-label={playing ? 'Pause' : 'Play'}>{playing ? Icon.pause : ended ? Icon.replay : Icon.play}</button>
        <div
          className="scrub" ref={scrub} role="slider" tabIndex={0} aria-label="Seek" aria-valuemin={0} aria-valuemax={Math.floor(D)} aria-valuenow={Math.floor(t)}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); seekAt(e.clientX); }}
          onPointerMove={(e) => { if (e.buttons) seekAt(e.clientX); }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') { seek(t + 5); e.preventDefault(); }
            if (e.key === 'ArrowLeft') { seek(t - 5); e.preventDefault(); }
          }}
        ><i style={{ width: `${D ? Math.min(100, (t / D) * 100) : 0}%` }} /></div>
        <span className="time num">{fmtTime(t)} / {fmtTime(D)}</span>
        {capUrl && <button className="cc" aria-pressed={cc} onClick={() => setCc(!cc)} aria-label="Toggle captions">CC</button>}
      </div>
    </div>
  );
}
