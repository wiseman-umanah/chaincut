import type { Extras } from '../../../shared/types.js';
import { clamp } from '../util.js';
import { chatJson, llmEnabled } from './llm.js';
import type { Range, Transcript, Word } from './stt.js';

export type Seg = Range;
export interface CapWord { text: string; emph: boolean; start: number; end: number }
export interface Caption { start: number; end: number; words: CapWord[] }
export interface EdlParams {
  captionPosition: 'low' | 'middle' | 'high';
  captionSize: 'normal' | 'big';
  musicVolume: number;
  grade: { strength: number };
  zoomPunchIns: { enabled: boolean; density: 'Low' | 'Medium' | 'High' };
}
/** Captions are stored in SOURCE time; the renderer maps them to output time through `segments`. */
export interface Edl { segments: Seg[]; captions: Caption[]; params: EdlParams }

export const PAD = 0.12;
export const MAX_GAP = 0.6;
const FILLERS = new Set(['um', 'umm', 'uh', 'uhh', 'uhm', 'erm', 'er', 'hmm', 'hm', 'hmmm', 'ah', 'ahh']);
const STOP = new Set('the a an and or but so to of in on at for with is are was were be been it this that these those you your i me my we our they them their he she his her as by from have has had do does did not no yes just very really like then than there here what when where which who how can could would should will about into out up down over more some any all'.split(' '));

const norm = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
const isFiller = (t: string) => FILLERS.has(norm(t));
const endsSentence = (t: string) => /[.?!…]["')\]]*$/.test(t.trim());

export function targetFor(inputSec: number, note?: string): number {
  let t = clamp(Math.round(inputSec * 0.38), 30, 180);
  const n = (note ?? '').toLowerCase();
  const m = /(\d+(?:\.\d+)?)\s*(seconds?|secs?|s\b)/.exec(n); const mm = /(\d+(?:\.\d+)?)\s*(minutes?|mins?)/.exec(n);
  if (mm) t = Math.round(parseFloat(mm[1]) * 60);
  else if (m) t = Math.round(parseFloat(m[1]));
  else if (/(under|within|less than|about|around)\s+(a|one)\s+minute/.test(n) || /\b1\s*min/.test(n)) t = 60;
  else if (/\b(short|quick|punchy|tight)\b/.test(n)) t = Math.round(t * 0.7);
  else if (/\b(long|full|detailed|keep everything)\b/.test(n)) t = Math.round(t * 1.4);
  return clamp(t, 10, 180);
}

export function defaultParams(extras: Extras): EdlParams {
  return {
    captionPosition: extras.captions?.position ?? 'low',
    captionSize: extras.captions?.size ?? 'normal',
    musicVolume: extras.music?.volume ?? 0.22,
    grade: { strength: extras.look?.strength ?? 50 },
    zoomPunchIns: { enabled: !!extras.effects?.zoom, density: extras.effects?.density ?? 'Medium' },
  };
}

interface Sentence { id: number; idx: number[]; start: number; end: number; text: string; dur: number }

function buildSentences(words: Word[]): Sentence[] {
  const out: Sentence[] = [];
  let cur: number[] = [];
  const flush = () => {
    if (!cur.length) return;
    const ws = cur.map((i) => words[i]);
    out.push({ id: out.length, idx: cur, start: ws[0].start, end: ws[ws.length - 1].end, text: ws.map((w) => w.text).join(' '), dur: ws[ws.length - 1].end - ws[0].start });
    cur = [];
  };
  for (let i = 0; i < words.length; i++) {
    const prev = cur.length ? words[cur[cur.length - 1]] : null;
    if (prev && (words[i].start - prev.end > 1.0 || cur.length >= 28)) flush();
    cur.push(i);
    if (endsSentence(words[i].text)) flush();
  }
  flush();
  return out;
}

function scoreSentence(s: Sentence, tags: string[]): number {
  const n = s.idx.length;
  let sc = Math.min(n, 18) / 6;
  if (/\d/.test(s.text)) sc += 0.7;
  if (/[?!]/.test(s.text)) sc += 0.4;
  if (tags.some((t) => norm(s.text).includes(t))) sc += 2;
  if (n < 4) sc -= 1;
  return sc;
}

function spokenIntervals(words: Word[], keep: boolean[], duration: number): Range[] {
  const out: Range[] = [];
  let i = 0;
  while (i < words.length) {
    if (!keep[i]) { i++; continue; }
    let j = i;
    while (j + 1 < words.length && keep[j + 1] && words[j + 1].start - words[j].end <= MAX_GAP) j++;
    const prev = i > 0 ? words[i - 1] : null; const next = j + 1 < words.length ? words[j + 1] : null;
    let s = words[i].start - PAD; let e = words[j].end + PAD;
    if (prev) s = Math.max(s, (prev.end + words[i].start) / 2);
    if (next) e = Math.min(e, (words[j].end + next.start) / 2);
    out.push({ start: Math.max(0, s), end: Math.min(duration, e) });
    i = j + 1;
  }
  return out;
}

export function mergeRanges(rs: Range[], gap = 0.04): Range[] {
  const s = rs.filter((r) => r.end - r.start > 0.05).sort((a, b) => a.start - b.start);
  const out: Range[] = [];
  for (const r of s) {
    const l = out[out.length - 1];
    if (l && r.start <= l.end + gap) l.end = Math.max(l.end, r.end); else out.push({ ...r });
  }
  return out;
}

function chunkWords(kept: Word[], emphSets: Map<Word, Set<string>>, tags: string[]): Caption[] {
  const chunks: Word[][] = [];
  let cur: Word[] = [];
  for (const w of kept) {
    const prev = cur[cur.length - 1];
    const brk = prev && (w.start - prev.end > 0.45 || cur.length >= 4 || (cur.length >= 2 && /[,.;:?!]$/.test(prev.text)) || (cur.length >= 3));
    if (brk) { chunks.push(cur); cur = []; }
    cur.push(w);
  }
  if (cur.length) chunks.push(cur);
  for (let i = chunks.length - 1; i > 0; i--) {
    const c = chunks[i]; const p = chunks[i - 1];
    if (c.length === 1 && p.length < 4 && c[0].start - p[p.length - 1].end <= 0.45) { p.push(c[0]); chunks.splice(i, 1); }
  }
  return chunks.map((ws) => {
    const cand = ws.map((w, i) => ({ w, i, n: norm(w.text) }));
    const pri = cand.filter((c) => tags.includes(c.n) || emphSets.get(c.w)?.has(c.n));
    let picks = pri.slice(0, 2);
    if (!picks.length) {
      const best = cand.filter((c) => c.n.length >= 4 && !STOP.has(c.n)).sort((a, b) => b.n.length - a.n.length)[0];
      picks = best ? [best] : [cand[cand.length - 1]];
    }
    const idx = new Set(picks.map((p) => p.i));
    return { start: ws[0].start, end: ws[ws.length - 1].end, words: ws.map((w, i) => ({ text: w.text.replace(/[.,;:!?]+$/, ''), emph: idx.has(i), start: w.start, end: w.end })) };
  });
}

interface LlmPick { keep: number[]; emphasis: Record<string, string[]> }

async function llmSelect(sentences: Sentence[], target: number, note: string, tags: string[], needCut: boolean): Promise<LlmPick> {
  const system = `You are the editor of a short vertical talking-head video. You receive numbered sentences from a transcript (with durations in seconds) and must return JSON only:
{"keep":[sentence ids in original order],"emphasis":{"<id>":["1-3 key words copied exactly from that sentence"]}}
Rules: keep the story coherent (hook first, payoff last); remove repetition, false starts, rambling and off-topic tangents; total duration of kept sentences should land close to targetSec and never above targetSec*1.1 ${needCut ? '' : '(all sentences already fit, so keep all unless the note says otherwise)'}; follow the creator's note if present; prefer emphasis words from preferredEmphasis when they occur. Emphasis words are the punchy nouns, numbers or verbs a viewer should see highlighted.`;
  const user = JSON.stringify({ targetSec: target, note, preferredEmphasis: tags, sentences: sentences.map((s) => ({ id: s.id, dur: Math.round(s.dur * 10) / 10, text: s.text })) });
  const r = await chatJson<LlmPick>(system, user);
  const keep = [...new Set((r.keep ?? []).map(Number))].filter((i) => Number.isInteger(i) && i >= 0 && i < sentences.length).sort((a, b) => a - b);
  if (!keep.length) throw new Error('LLM returned empty keep list');
  return { keep, emphasis: r.emphasis ?? {} };
}

export interface DecideResult { edl: Edl; summary: string; usedLlm: boolean }

export async function decide(tr: Transcript, extras: Extras, inputSec: number, opts: { captions?: boolean } = {}): Promise<DecideResult> {
  const params = defaultParams(extras);
  const note = extras.note?.text?.trim() ?? '';
  const target = targetFor(inputSec, note);
  const tags = (extras.stickers?.tags ?? []).flatMap((t) => t.split(/\s+/)).map(norm).filter(Boolean);
  const photos = tr.clips.filter((c) => c.kind === 'photo').map((c) => ({ start: c.start, end: c.end }));
  const photoDur = photos.reduce((a, r) => a + (r.end - r.start), 0);
  const spokenTarget = Math.max(5, target - photoDur);

  if (tr.source !== 'scribe' || !tr.words.length) {
    let segs = mergeRanges(tr.speech.map((r) => ({ start: Math.max(0, r.start - PAD), end: Math.min(tr.duration, r.end + PAD) })));
    if (!segs.length) segs = [{ start: 0, end: tr.duration }];
    let total = segs.reduce((a, r) => a + r.end - r.start, 0);
    const ranked = [...segs].sort((a, b) => (a.end - a.start) - (b.end - b.start));
    const drop = new Set<Range>();
    for (const r of ranked) { if (total <= spokenTarget * 1.1 || segs.length - drop.size <= 1) break; drop.add(r); total -= r.end - r.start; }
    segs = mergeRanges([...segs.filter((r) => !drop.has(r)), ...photos]);
    return { edl: { segments: segs, captions: [], params }, summary: 'Cut the silences and kept the speech', usedLlm: false };
  }

  const words = tr.words;
  const fillerIdx = new Set(words.map((w, i) => (isFiller(w.text) ? i : -1)).filter((i) => i >= 0));
  const sentences = buildSentences(words).map((s) => {
    const idx = s.idx.filter((i) => !fillerIdx.has(i));
    return idx.length ? { ...s, idx, start: words[idx[0]].start, end: words[idx[idx.length - 1]].end } : null;
  }).filter((s): s is Sentence => !!s).map((s, id) => ({ ...s, id, text: s.idx.map((i) => words[i].text).join(' '), dur: s.end - s.start }));

  const total = sentences.reduce((a, s) => a + s.dur, 0);
  const needCut = total > spokenTarget * 1.1;
  let keepIds = new Set(sentences.map((s) => s.id));
  let emphasis: Record<string, string[]> = {};
  let usedLlm = false;
  if (llmEnabled()) {
    try {
      const pick = await llmSelect(sentences, spokenTarget, note, tags, needCut);
      const dur = pick.keep.reduce((a, i) => a + sentences[i].dur, 0);
      if (needCut || note) {
        if (dur <= spokenTarget * 1.25 && dur >= Math.min(total, spokenTarget) * 0.5) { keepIds = new Set(pick.keep); usedLlm = true; }
        else console.warn(`[decide] LLM selection ${dur.toFixed(0)}s vs target ${spokenTarget}s rejected, using rules`);
      }
      emphasis = pick.emphasis; usedLlm = true;
    } catch (e) { console.warn('[decide] Groq failed, using rules:', (e as Error).message.slice(0, 160)); }
  }
  if (needCut && keepIds.size === sentences.length) {
    // rules-based selection
    let dur = total;
    const order = sentences.map((s) => ({ s, sc: scoreSentence(s, tags) + (s.id === 0 ? 4 : 0) + (s.id === sentences.length - 1 ? 3 : 0) })).sort((a, b) => a.sc / Math.max(a.s.dur, 1) - b.sc / Math.max(b.s.dur, 1));
    for (const o of order) { if (dur <= spokenTarget * 1.05) break; keepIds.delete(o.s.id); dur -= o.s.dur; }
  }

  const keepWord = words.map(() => false);
  const emphSets = new Map<Word, Set<string>>();
  for (const s of sentences) {
    if (!keepIds.has(s.id)) continue;
    const em = new Set((emphasis[String(s.id)] ?? []).map(norm));
    for (const i of s.idx) { keepWord[i] = true; emphSets.set(words[i], em); }
  }
  const spoken = spokenIntervals(words, keepWord, tr.duration);
  const segments = mergeRanges([...spoken, ...photos]);
  const captions = opts.captions === false ? [] : chunkWords(words.filter((_, i) => keepWord[i]), emphSets, tags);

  const removedFillers = fillerIdx.size;
  const parts: string[] = [];
  if (removedFillers) parts.push(`removed ${removedFillers} filler word${removedFillers > 1 ? 's' : ''}`);
  if (keepIds.size < sentences.length) parts.push(`cut ${sentences.length - keepIds.size} of ${sentences.length} sentences`);
  parts.push('tightened pauses');
  return { edl: { segments, captions, params }, summary: parts.join(', '), usedLlm };
}

// ---------------------------------------------------------------------------------------------
// Revisions
// ---------------------------------------------------------------------------------------------

export const edlDuration = (segs: Seg[]) => segs.reduce((a, r) => a + r.end - r.start, 0);

export function outToSource(segs: Seg[], t: number): number {
  let o = 0;
  for (const s of segs) { const d = s.end - s.start; if (t <= o + d) return s.start + Math.max(0, t - o); o += d; }
  return segs.length ? segs[segs.length - 1].end : 0;
}

/** Remove an output-time range from the segment list. */
export function removeOutputRange(segs: Seg[], a: number, b: number): Seg[] {
  const out: Seg[] = [];
  let o = 0;
  for (const s of segs) {
    const d = s.end - s.start; const os = o; const oe = o + d; o = oe;
    const ra = Math.max(a, os); const rb = Math.min(b, oe);
    if (rb <= ra) { out.push(s); continue; }
    const sa = s.start + (ra - os); const sb = s.start + (rb - os);
    if (sa - s.start > 0.15) out.push({ start: s.start, end: sa });
    if (s.end - sb > 0.15) out.push({ start: sb, end: s.end });
  }
  return out;
}

export interface ReviseOps {
  removeRanges: Range[];   // output time (of the version being revised)
  captionPosition?: 'low' | 'middle' | 'high';
  captionSize?: 'normal' | 'big';
  musicVolume?: number;
  summary: string;
}
export interface ClientNote { t: number | null; text: string }

const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
function parseTime(text: string): number | null {
  const m = /(\d{1,2}):(\d{2})/.exec(text);
  if (m) return parseInt(m[1]) * 60 + parseInt(m[2]);
  const s = /(?:at|around|@)\s*(\d+(?:\.\d+)?)\s*(?:s|sec|seconds)\b/i.exec(text) ?? /(\d+(?:\.\d+)?)\s*(?:s|sec|seconds)\b/i.exec(text);
  return s ? parseFloat(s[1]) : null;
}

function outputWords(edl: Edl, tr: Transcript): { w: Word; o: number }[] {
  const out: { w: Word; o: number }[] = []; let o = 0;
  for (const s of edl.segments) {
    for (const w of tr.words) { const m = (w.start + w.end) / 2; if (m >= s.start && m < s.end) out.push({ w, o: o + (w.start - s.start) }); }
    o += s.end - s.start;
  }
  return out;
}

const normWord = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{N}']/gu, '');
/** Find a quoted phrase in the output words (punctuation/case-insensitive) and return its output-time range. */
function findPhrase(ow: { w: Word; o: number }[], phrase: string): Range | null {
  const want = phrase.split(/\s+/).map(normWord).filter(Boolean);
  if (!want.length) return null;
  for (let i = 0; i + want.length <= ow.length; i++) {
    if (want.every((t, k) => normWord(ow[i + k].w.text) === t)) {
      const last = ow[i + want.length - 1];
      return { start: ow[i].o - 0.04, end: last.o + (last.w.end - last.w.start) + 0.04 };
    }
  }
  return null;
}

export function rulesRevision(edl: Edl, tr: Transcript, instructions: string, notes: ClientNote[]): ReviseOps {
  const ops: ReviseOps = { removeRanges: [], summary: '' };
  const done: string[] = [];
  const items: ClientNote[] = [...notes];
  for (const line of instructions.split(/\n|;|\. /).map((s) => s.trim()).filter(Boolean)) items.push({ t: parseTime(line), text: line });
  const ow = tr.words.length ? outputWords(edl, tr) : [];
  const total = edlDuration(edl.segments);
  let vol = edl.params.musicVolume;
  for (const it of items) {
    const x = it.text.toLowerCase();
    const t = it.t ?? parseTime(x);
    // A quoted phrase is unambiguous, so it's cut even when the same sentence also mentions captions or music.
    const quoted = /["\u201c']([^"\u201d']{3,80})["\u201d']/.exec(it.text);
    const qr = quoted && ow.length && /\b(cut|remove|trim|delete|drop|get rid|skip)\b/.test(x) ? findPhrase(ow, quoted[1]) : null;
    if (qr || (/\b(cut|remove|trim|delete|drop|shorten|get rid|skip)\b/.test(x) && !/\b(music|caption|subtitle)/.test(x))) {
      if (qr) { ops.removeRanges.push(qr); done.push(`cut "${quoted![1]}"`); }
      else if (t !== null && t <= total + 1) {
        if (/pause|silence|gap|dead air|breath|awkward/.test(x)) {
          // find the largest gap between output words around t
          let best: Range | null = null;
          for (let i = 1; i < ow.length; i++) {
            const g0 = ow[i - 1].o + (ow[i - 1].w.end - ow[i - 1].w.start); const g1 = ow[i].o;
            if (g1 - g0 > 0.12 && Math.abs((g0 + g1) / 2 - t) < 3 && (!best || g1 - g0 > best.end - best.start)) best = { start: g0 + 0.05, end: g1 - 0.05 };
          }
          ops.removeRanges.push(best && best.end > best.start ? best : { start: Math.max(0, t - 0.4), end: Math.min(total, t + 0.4) });
          done.push(`cut the pause at ${fmt(t)}`);
        } else {
          const range = /(\d{1,2}):(\d{2})\s*(?:-|to|–)\s*(\d{1,2}):(\d{2})/.exec(x);
          if (range) { ops.removeRanges.push({ start: parseInt(range[1]) * 60 + parseInt(range[2]), end: parseInt(range[3]) * 60 + parseInt(range[4]) }); done.push(`cut ${range[0]}`); }
          else if (ow.length) {
            let i = ow.findIndex((x2) => x2.o + (x2.w.end - x2.w.start) >= t);
            if (i < 0) i = ow.length - 1;
            let a = i; let b = i;
            while (a > 0 && ow[a].o - (ow[a - 1].o + (ow[a - 1].w.end - ow[a - 1].w.start)) < 0.4 && !/[.?!]$/.test(ow[a - 1].w.text)) a--;
            while (b < ow.length - 1 && ow[b + 1].o - (ow[b].o + (ow[b].w.end - ow[b].w.start)) < 0.4 && !/[.?!]$/.test(ow[b].w.text)) b++;
            ops.removeRanges.push({ start: ow[a].o - 0.05, end: ow[b].o + (ow[b].w.end - ow[b].w.start) + 0.05 });
            done.push(`cut the line at ${fmt(t)}`);
          } else { ops.removeRanges.push({ start: Math.max(0, t - 1), end: Math.min(total, t + 1.5) }); done.push(`cut the part at ${fmt(t)}`); }
        }
      }
    }
    if (/caption|subtitle|text/.test(x)) {
      const cur = ops.captionPosition ?? edl.params.captionPosition;
      if (/logo|cover|block|overlap|sit on|hide|behind|\bup\b|higher|top|raise/.test(x)) {
        const next = cur === 'low' ? 'middle' : 'high'; if (next !== cur) { ops.captionPosition = next; done.push('moved captions up'); }
      } else if (/\bdown\b|lower|bottom|drop/.test(x)) {
        const next = cur === 'high' ? 'middle' : 'low'; if (next !== cur) { ops.captionPosition = next; done.push('moved captions down'); }
      }
      if (/bigger|larger|too small|increase|big\b/.test(x)) { ops.captionSize = 'big'; done.push('made captions bigger'); }
      else if (/smaller|too big|too large|decrease/.test(x)) { ops.captionSize = 'normal'; done.push('made captions smaller'); }
    }
    if (/music|score|background|track|beat/.test(x)) {
      if (/no music|remove (the )?music|turn off|mute|without music|take out/.test(x)) { vol = 0; done.push('removed the music'); }
      else if (/loud|drown|overpower|too much|quiet(er)? (it|the music)|lower|down|softer|reduce|can't hear (me|the voice)|cover/.test(x)) { vol = Math.max(0.03, vol * 0.6); done.push('turned the music down'); }
      else if (/quiet|louder|turn (it )?up|can't hear (the )?music|more music|increase/.test(x)) { vol = Math.min(0.8, Math.max(0.1, vol * 1.5)); done.push('turned the music up'); }
    }
  }
  if (vol !== edl.params.musicVolume) ops.musicVolume = vol;
  ops.summary = done.length ? [...new Set(done)].join(', ') : 'Re-edited with your notes';
  return ops;
}

/** Shrink a removal range to whole words (those whose midpoint is inside it), so a cut never clips a kept word. */
function snapToWords(r: Range, ow: { w: Word; o: number }[]): Range {
  const inside = ow.filter((x) => { const m = x.o + (x.w.end - x.w.start) / 2; return m >= r.start && m <= r.end; });
  if (!inside.length) return r; // a pause with no words: keep as given
  const first = inside[0]; const lastW = inside[inside.length - 1];
  const before = ow[ow.indexOf(first) - 1]; const after = ow[ow.indexOf(lastW) + 1];
  const start = Math.max(first.o - 0.04, before ? before.o + (before.w.end - before.w.start) + 0.01 : 0);
  const end = Math.min(lastW.o + (lastW.w.end - lastW.w.start) + 0.04, after ? after.o - 0.01 : Infinity);
  return { start, end: Number.isFinite(end) ? end : r.end };
}

export async function planRevision(edl: Edl, tr: Transcript, instructions: string, notes: ClientNote[]): Promise<ReviseOps> {
  const rules = rulesRevision(edl, tr, instructions, notes);
  if (!llmEnabled()) return rules;
  try {
    const lines = outputWords(edl, tr);
    // One line per sentence (or short phrase) with start AND end times, so the model can remove exactly one
    // sentence. Coarser lines made it cut neighbouring sentences along with the one asked for.
    const text: string[] = []; let cur = ''; let t0 = 0; let last = -9; let prevText = '';
    const flush = () => { if (cur) text.push(`[${t0.toFixed(2)}-${last.toFixed(2)}] ${cur}`); cur = ''; };
    for (const x of lines) {
      if (cur && (x.o - last > 0.35 || /[.?!]$/.test(prevText) || cur.length > 70)) flush();
      if (!cur) t0 = x.o;
      cur += (cur ? ' ' : '') + x.w.text; last = x.o + (x.w.end - x.w.start); prevText = x.w.text;
    }
    flush();
    const system = `You turn a creator's or client's revision requests for a short vertical video into JSON edit operations. Reply with JSON only:
{"removeRanges":[{"start":sec,"end":sec}],"captionPosition":"low|middle|high"|null,"captionSize":"normal|big"|null,"musicVolume":number 0..0.8|null,"summary":"short lowercase phrase of what changed, no title, max 110 chars"}
All times are seconds on the CURRENT OUTPUT timeline. Each transcript line is "[start-end] words". To cut a sentence, use exactly that line's start and end. Only remove what the requests ask for; never remove neighbouring lines. "captions sit on my logo" means move captions up. "music too loud" means lower musicVolume (currently ${edl.params.musicVolume}). Captions are currently ${edl.params.captionPosition}, size ${edl.params.captionSize}. Video length ${edlDuration(edl.segments).toFixed(1)}s.`;
    const user = JSON.stringify({ instructions, clientComments: notes.map((n) => ({ at: n.t, text: n.text })), transcript: text.join('\n').slice(0, 9000) });
    const r: any = await chatJson(system, user);
    if (process.env.DEBUG_REVISE) console.log('[revise] transcript\n' + text.join('\n') + '\n[revise] model said ' + JSON.stringify(r));
    const ops: ReviseOps = { removeRanges: [], summary: String(r.summary ?? '').slice(0, 140) };
    for (const x of r.removeRanges ?? []) { const a = Number(x.start); const b = Number(x.end); if (Number.isFinite(a) && Number.isFinite(b) && b > a && b - a < 60) ops.removeRanges.push(snapToWords({ start: a, end: b }, lines)); }
    if (['low', 'middle', 'high'].includes(r.captionPosition)) ops.captionPosition = r.captionPosition;
    if (['normal', 'big'].includes(r.captionSize)) ops.captionSize = r.captionSize;
    if (typeof r.musicVolume === 'number') ops.musicVolume = clamp(r.musicVolume, 0, 0.8);
    const empty = !ops.removeRanges.length && !ops.captionPosition && !ops.captionSize && ops.musicVolume === undefined;
    if (empty) return rules;
    if (!ops.summary) ops.summary = rules.summary;
    return ops;
  } catch (e) { console.warn('[revise] Groq failed, using rules:', (e as Error).message.slice(0, 160)); return rules; }
}

export function applyOps(edl: Edl, ops: ReviseOps): Edl {
  let segments = edl.segments.map((s) => ({ ...s }));
  // remove from the latest range backwards so earlier output times stay valid
  for (const r of [...ops.removeRanges].sort((a, b) => b.start - a.start)) segments = removeOutputRange(segments, r.start, r.end);
  if (!segments.length) segments = edl.segments;
  const params = { ...edl.params };
  if (ops.captionPosition) params.captionPosition = ops.captionPosition;
  if (ops.captionSize) params.captionSize = ops.captionSize;
  if (ops.musicVolume !== undefined) params.musicVolume = ops.musicVolume;
  return { segments, captions: edl.captions, params };
}
