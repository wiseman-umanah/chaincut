import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import type { Extras } from '../../../shared/types.js';
import type { Edl, Seg } from './decide.js';
import { edlDuration } from './decide.js';
import { ffmpeg } from './ff.js';

export interface OutWord { text: string; emph: boolean; start: number; end: number }
export interface OutCaption { start: number; end: number; words: OutWord[] }

export interface RenderIn {
  sourcePath: string;
  edl: Edl;
  extras: Extras;
  outDir: string;
  captions: boolean;
  musicPath?: string | null;
  lutPath?: string | null;
  onProgress?: (pct: number) => void;
}
export interface RenderOut { final: string; preview: string; thumb: string; srt: string; vtt: string; duration: number; outCaptions: OutCaption[] }

let fontName: string | null = null;
export function captionFont(): string {
  if (fontName) return fontName;
  const list = spawnSync('fc-list', [':', 'family'], { encoding: 'utf8' }).stdout ?? '';
  for (const f of ['Inter', 'Inter Display', 'Liberation Sans', 'DejaVu Sans', 'Noto Sans', 'Arial']) {
    if (list.split('\n').some((l) => l.split(',').some((n) => n.trim() === f))) { fontName = f; break; }
  }
  fontName ??= 'Sans';
  return fontName;
}

/** Map source-time captions to output time through the kept segments; words outside segments are dropped. */
export function mapCaptions(edl: Edl): OutCaption[] {
  const starts: number[] = []; let o = 0;
  for (const s of edl.segments) { starts.push(o); o += s.end - s.start; }
  const find = (t: number) => edl.segments.findIndex((s) => t >= s.start && t < s.end);
  const out: OutCaption[] = [];
  for (const c of edl.captions) {
    const ws: OutWord[] = [];
    for (const w of c.words) {
      const i = find((w.start + w.end) / 2);
      if (i < 0) continue;
      const s = edl.segments[i];
      const st = starts[i] + Math.max(0, w.start - s.start);
      const en = starts[i] + Math.min(s.end - s.start, w.end - s.start);
      ws.push({ text: w.text, emph: w.emph, start: st, end: Math.max(en, st + 0.05) });
    }
    if (ws.length) out.push({ start: ws[0].start, end: ws[ws.length - 1].end, words: ws });
  }
  out.sort((a, b) => a.start - b.start);
  for (let i = 0; i < out.length; i++) {
    const next = out[i + 1]?.start ?? Infinity;
    out[i].end = Math.min(out[i].end + 0.25, next - 0.01);
    if (out[i].end <= out[i].start) out[i].end = out[i].start + 0.2;
  }
  return out;
}

const ts = (t: number, sep: string) => {
  const ms = Math.round(t * 1000); const h = Math.floor(ms / 3600000); const m = Math.floor(ms / 60000) % 60; const s = Math.floor(ms / 1000) % 60; const x = ms % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}${sep}${String(x).padStart(3, '0')}`;
};
const text = (c: OutCaption) => c.words.map((w) => w.text).join(' ');
export const toSrt = (cs: OutCaption[]) => cs.map((c, i) => `${i + 1}\n${ts(c.start, ',')} --> ${ts(c.end, ',')}\n${text(c)}\n`).join('\n');
export const toVtt = (cs: OutCaption[]) => 'WEBVTT\n\n' + cs.map((c) => `${ts(c.start, '.')} --> ${ts(c.end, '.')}\n${text(c)}\n`).join('\n');

const assTs = (t: number) => { const cs = Math.round(t * 100); return `${Math.floor(cs / 360000)}:${String(Math.floor(cs / 6000) % 60).padStart(2, '0')}:${String(Math.floor(cs / 100) % 60).padStart(2, '0')}.${String(cs % 100).padStart(2, '0')}`; };
const esc = (s: string) => s.replace(/[{}\\]/g, '');

export function buildAss(cs: OutCaption[], pos: 'low' | 'middle' | 'high', size: 'normal' | 'big'): string {
  const fs_ = size === 'big' ? 96 : 76;
  const align = pos === 'middle' ? 5 : pos === 'high' ? 8 : 2;
  const marginV = pos === 'middle' ? 0 : pos === 'high' ? 360 : 380;
  const lines = cs.map((c) => {
    const body = c.words.map((w) => (w.emph ? `{\\1c&H000000&\\3c&HAEF2E1&\\bord15\\shad0}${esc(w.text)}{\\r}` : esc(w.text))).join(' ');
    return `Dialogue: 0,${assTs(c.start)},${assTs(c.end)},Default,,0,0,0,,${body}`;
  });
  return `[Script Info]
ScriptType: v4.00+
PlayResX: 1080
PlayResY: 1920
WrapStyle: 2
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: Default,${captionFont()},${fs_},&H00FFFFFF,&H00FFFFFF,&H00000000,&H64000000,-1,0,0,0,100,100,0,0,1,7,0,${align},80,80,${marginV},1

[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
${lines.join('\n')}
`;
}

export function buildWatermarkAss(w = 480, h = 854): string {
  const lines: string[] = [];
  let row = 0;
  for (let y = 40; y < h + 120; y += 150, row++) {
    for (let x = (row % 2) * 120 - 40; x < w + 120; x += 240) {
      lines.push(`Dialogue: 0,0:00:00.00,9:59:59.00,WM,,0,0,0,,{\\an5\\pos(${x},${y})\\frz28}chaincut · preview`);
    }
  }
  return `[Script Info]
ScriptType: v4.00+
PlayResX: ${w}
PlayResY: ${h}
WrapStyle: 2

[V4+ Styles]
Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding
Style: WM,${captionFont()},26,&H80FFFFFF,&H80FFFFFF,&HA0000000,&H00000000,-1,0,0,0,100,100,0,0,1,1.5,0,5,0,0,0,1

[Events]
Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text
${lines.join('\n')}
`;
}

function zoomPlan(n: number, extras: Extras): number[] {
  const z = new Array(n).fill(1);
  if (!extras.effects?.zoom) return z;
  const d = extras.effects.density ?? 'Medium';
  const [every, amt] = d === 'Low' ? [3, 1.08] : d === 'High' ? [2, 1.16] : [2, 1.11];
  for (let i = 1; i < n; i++) if (i % every === 1) z[i] = amt;
  return z;
}

/**
 * Mix a .cube 3D LUT toward the identity LUT: out = id + strength * (lut - id).
 * Doing this once on the table replaces a per-frame split + blend. Only plain 0..1 domains are rewritten;
 * anything unusual (1D LUTs, custom DOMAIN) is returned unchanged.
 */
export function blendCube(text: string, strength: number): string {
  if (strength >= 0.999) return text;
  const lines = text.split(/\r?\n/);
  const sizeLine = lines.find((l) => /^\s*LUT_3D_SIZE\s+\d+/.test(l));
  if (!sizeLine || lines.some((l) => /^\s*(LUT_1D_SIZE|DOMAIN_MIN\s+(?!0+(\.0+)?\s+0+(\.0+)?\s+0+(\.0+)?\s*$)|DOMAIN_MAX\s+(?!1+(\.0+)?\s+1+(\.0+)?\s+1+(\.0+)?\s*$))/.test(l))) return text;
  const n = parseInt(sizeLine.trim().split(/\s+/)[1], 10);
  let idx = 0;
  const out = lines.map((l) => {
    const m = /^\s*(-?[\d.eE+-]+)\s+(-?[\d.eE+-]+)\s+(-?[\d.eE+-]+)\s*$/.exec(l);
    if (!m) return l;
    const id = [idx % n, Math.floor(idx / n) % n, Math.floor(idx / (n * n))].map((k) => k / (n - 1));
    idx++;
    return [1, 2, 3].map((k, c) => (id[c] + strength * (parseFloat(m[k]) - id[c])).toFixed(6)).join(' ');
  });
  return idx === n * n * n ? out.join('\n') : text;
}

export function buildFilter(segs: Seg[], opts: { extras: Extras; edl: Edl; hasCaptions: boolean; hasMusic: boolean; hasLut: boolean; duration: number }): string {
  const { extras, edl } = opts;
  const zooms = zoomPlan(segs.length, extras);
  const f: string[] = [];
  const fade = 0.04;
  segs.forEach((s, i) => {
    const d = s.end - s.start;
    // Each segment is its own input (`-ss start -t dur -i source`), so ffmpeg seeks straight to it
    // instead of decoding the whole source once per segment.
    let v = `[${i}:v]setpts=PTS-STARTPTS`;
    if (zooms[i] > 1) {
      const cw = Math.floor(1080 / zooms[i] / 2) * 2; const ch = Math.floor(1920 / zooms[i] / 2) * 2;
      v += `,crop=${cw}:${ch}:${(1080 - cw) / 2}:${(1920 - ch) / 2},scale=1080:1920:flags=bicubic`;
    }
    f.push(`${v},setsar=1[v${i}]`);
    const fd = Math.min(fade, d / 3);
    f.push(`[${i}:a]asetpts=PTS-STARTPTS,afade=t=in:st=0:d=${fd.toFixed(3)},afade=t=out:st=${(d - fd).toFixed(3)}:d=${fd.toFixed(3)}[a${i}]`);
  });
  f.push(`${segs.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${segs.length}:v=1:a=1[vc][ac]`);

  const strength = Math.max(0, Math.min(100, edl.params.grade.strength)) / 100;
  let vlabel = 'vc';
  if (opts.hasLut && strength > 0) {
    // grade.cube is already blended toward identity by `strength` (see blendCube), so one lut3d pass is enough.
    f.push(`[${vlabel}]lut3d=file=grade.cube[vg]`);
    vlabel = 'vg';
  } else {
    f.push(`[${vlabel}]eq=contrast=${(1 + 0.16 * strength).toFixed(3)}:saturation=${(1 + 0.24 * strength).toFixed(3)}[vg]`);
    vlabel = 'vg';
  }
  let post = '';
  if (extras.effects?.grain) post += 'noise=alls=5:allf=t,vignette=PI/6,';
  if (opts.hasCaptions) post += 'subtitles=captions.ass,';
  f.push(`[${vlabel}]${post}format=yuv420p[vout]`);

  f.push(`[ac]loudnorm=I=-16:TP=-1.5:LRA=11,aresample=48000,aformat=channel_layouts=stereo[voice]`);
  if (opts.hasMusic) {
    const D = opts.duration;
    f.push(`[${segs.length}:a]aresample=48000,aformat=channel_layouts=stereo,atrim=0:${D.toFixed(3)},asetpts=PTS-STARTPTS,volume=${edl.params.musicVolume.toFixed(3)},afade=t=in:st=0:d=1,afade=t=out:st=${Math.max(0, D - 2).toFixed(3)}:d=2[m]`);
    f.push(`[voice]asplit=2[vo][sc]`, `[m][sc]sidechaincompress=threshold=0.03:ratio=10:attack=15:release=350[md]`, `[vo][md]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[aout]`);
  } else f.push(`[voice]anull[aout]`);
  return f.join(';\n');
}

export async function render(inp: RenderIn): Promise<RenderOut> {
  const { edl, extras, outDir } = inp;
  await fsp.mkdir(outDir, { recursive: true });
  const duration = edlDuration(edl.segments);
  const outCaptions = inp.captions ? mapCaptions(edl) : [];
  const hasCaptions = outCaptions.length > 0;
  await fsp.writeFile(path.join(outDir, 'captions.ass'), buildAss(outCaptions, edl.params.captionPosition, edl.params.captionSize));
  await fsp.writeFile(path.join(outDir, 'captions.srt'), toSrt(outCaptions));
  await fsp.writeFile(path.join(outDir, 'captions.vtt'), toVtt(outCaptions));
  const hasLut = !!inp.lutPath;
  if (inp.lutPath) {
    const strength = Math.max(0, Math.min(100, edl.params.grade.strength)) / 100;
    await fsp.writeFile(path.join(outDir, 'grade.cube'), blendCube(await fsp.readFile(inp.lutPath, 'utf8'), strength));
  }
  const hasMusic = !!inp.musicPath && edl.params.musicVolume > 0.001;
  await fsp.writeFile(path.join(outDir, 'filter.txt'), buildFilter(edl.segments, { extras, edl, hasCaptions, hasMusic, hasLut, duration }));

  const args: string[] = [];
  for (const s of edl.segments) args.push('-ss', s.start.toFixed(3), '-t', (s.end - s.start).toFixed(3), '-i', inp.sourcePath);
  if (hasMusic) args.push('-stream_loop', '-1', '-i', inp.musicPath!);
  args.push('-/filter_complex', 'filter.txt', '-map', '[vout]', '-map', '[aout]', '-t', duration.toFixed(3),
    '-c:v', 'libx264', '-profile:v', 'high', '-crf', '20', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-r', '30',
    '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', 'final.mp4');
  await ffmpeg(args, { cwd: outDir, onProgress: (t) => inp.onProgress?.(Math.min(85, (t / duration) * 85)) });

  await fsp.writeFile(path.join(outDir, 'wm.ass'), buildWatermarkAss());
  await ffmpeg(['-i', 'final.mp4', '-vf', 'scale=480:-2,subtitles=wm.ass,format=yuv420p', '-c:v', 'libx264', '-crf', '28', '-preset', 'veryfast', '-c:a', 'aac', '-b:a', '96k', '-movflags', '+faststart', 'preview.mp4'],
    { cwd: outDir, onProgress: (t) => inp.onProgress?.(85 + Math.min(13, (t / duration) * 13)) });
  await ffmpeg(['-ss', String(Math.min(1, duration / 2)), '-i', 'final.mp4', '-frames:v', '1', '-vf', 'scale=540:-2', '-q:v', '3', 'thumb.jpg'], { cwd: outDir });
  inp.onProgress?.(100);
  const p = (n: string) => path.join(outDir, n);
  void fs;
  return { final: p('final.mp4'), preview: p('preview.mp4'), thumb: p('thumb.jpg'), srt: p('captions.srt'), vtt: p('captions.vtt'), duration, outCaptions };
}
