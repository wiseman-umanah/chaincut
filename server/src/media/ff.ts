import { spawn } from 'node:child_process';

export interface RunOpts { onProgress?: (outTimeSec: number) => void; cwd?: string; captureStderr?: boolean }

/** Run a binary; resolves with stderr tail. Parses `-progress pipe:1` out_time when onProgress is given. */
export function run(bin: string, args: string[], opts: RunOpts = {}): Promise<{ stderr: string; stdout: string }> {
  return new Promise((resolve, reject) => {
    const full = opts.onProgress ? ['-progress', 'pipe:1', '-nostats', ...args] : args;
    const p = spawn(bin, full, { cwd: opts.cwd, stdio: ['ignore', 'pipe', 'pipe'] });
    let err = ''; let out = '';
    p.stderr.on('data', (d) => { err += d.toString(); if (err.length > 400_000) err = err.slice(-200_000); });
    p.stdout.on('data', (d) => {
      const s = d.toString();
      if (opts.onProgress) {
        const m = [...s.matchAll(/out_time_us=(\d+)/g)];
        if (m.length) opts.onProgress(Number(m[m.length - 1][1]) / 1e6);
      } else { out += s; if (out.length > 4_000_000) out = out.slice(-2_000_000); }
    });
    p.on('error', (e) => reject(new Error(`${bin} failed to start: ${e.message}`)));
    p.on('close', (code) => {
      if (code === 0) resolve({ stderr: err, stdout: out });
      else reject(new Error(`${bin} exited ${code}: ${err.split('\n').filter(Boolean).slice(-6).join(' | ').slice(0, 800)}`));
    });
  });
}
export const ffmpeg = (args: string[], o?: RunOpts) => run('ffmpeg', ['-hide_banner', '-y', '-loglevel', 'error', ...args], o);

export interface Probe { duration: number; width: number; height: number; hasAudio: boolean; hasVideo: boolean }
export async function probe(file: string): Promise<Probe> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  const j = JSON.parse(stdout);
  const v = (j.streams ?? []).find((s: any) => s.codec_type === 'video');
  const a = (j.streams ?? []).find((s: any) => s.codec_type === 'audio');
  let w = Number(v?.width ?? 0); let h = Number(v?.height ?? 0);
  const rot = Math.abs(Number(v?.tags?.rotate ?? v?.side_data_list?.find((x: any) => x.rotation !== undefined)?.rotation ?? 0)) % 180;
  if (rot === 90) [w, h] = [h, w];
  let duration = Number(j.format?.duration ?? v?.duration ?? a?.duration ?? 0);
  if (!Number.isFinite(duration)) duration = 0;
  return { duration, width: w, height: h, hasAudio: !!a, hasVideo: !!v };
}
