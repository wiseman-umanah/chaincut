import fs from 'node:fs';
import { config } from '../config.js';
import { ffmpeg, run } from './ff.js';

export interface Word { text: string; start: number; end: number }
export interface Range { start: number; end: number }
export interface ClipSpan { kind: 'video' | 'photo'; start: number; end: number; name: string }
export interface Transcript {
  source: 'scribe' | 'silencedetect';
  language?: string;
  duration: number;
  words: Word[];
  speech: Range[];
  clips: ClipSpan[];
}

export const sttEnabled = () => !!config.elevenKey;

export async function extractAudio(source: string, out: string, onProgress?: (t: number) => void) {
  await ffmpeg(['-i', source, '-vn', '-ac', '1', '-ar', '16000', '-c:a', 'pcm_s16le', out], { onProgress });
}

export async function scribe(audioPath: string): Promise<{ words: Word[]; language?: string }> {
  // ElevenLabs REST (same params as the SDK's speechToText.convert: model_id, file, timestamps_granularity, tag_audio_events)
  const form = new FormData();
  form.set('model_id', config.elevenSttModel);
  form.set('timestamps_granularity', 'word');
  form.set('tag_audio_events', 'false');
  form.set('diarize', 'false');
  form.set('file', await fs.openAsBlob(audioPath), 'audio.wav');
  const r = await fetch('https://api.elevenlabs.io/v1/speech-to-text', { method: 'POST', headers: { 'xi-api-key': config.elevenKey }, body: form, signal: AbortSignal.timeout(600_000) });
  if (!r.ok) throw new Error(`ElevenLabs STT ${r.status}: ${(await r.text()).slice(0, 200)}`);
  const res: any = await r.json();
  const raw: any[] = res.words ?? res.transcripts?.[0]?.words ?? [];
  const words: Word[] = raw
    .filter((w) => w.type === 'word' && typeof w.start === 'number' && typeof w.end === 'number' && String(w.text).trim())
    .map((w) => ({ text: String(w.text).trim(), start: w.start, end: w.end }));
  if (!words.length) throw new Error('Scribe returned no words');
  return { words, language: res.language_code };
}

/** Speech segments from ffmpeg silencedetect (fallback when no transcription). */
export async function detectSpeech(audioPath: string, duration: number): Promise<Range[]> {
  const { stderr } = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', audioPath, '-af', 'silencedetect=noise=-32dB:d=0.45', '-f', 'null', '-']);
  const sil: Range[] = [];
  let cur: number | null = null;
  for (const line of stderr.split('\n')) {
    const s = /silence_start: (-?[\d.]+)/.exec(line); if (s) cur = Math.max(0, parseFloat(s[1]));
    const e = /silence_end: (-?[\d.]+)/.exec(line); if (e && cur !== null) { sil.push({ start: cur, end: parseFloat(e[1]) }); cur = null; }
  }
  if (cur !== null) sil.push({ start: cur, end: duration });
  const speech: Range[] = [];
  let t = 0;
  for (const s of sil) { if (s.start - t > 0.3) speech.push({ start: t, end: s.start }); t = Math.max(t, s.end); }
  if (duration - t > 0.3) speech.push({ start: t, end: duration });
  return speech;
}
