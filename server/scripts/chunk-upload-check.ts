// Checks the chunked clip upload: normal chunks, a retried chunk, a wrong offset, early completion, then completion.
// Usage: BASE=http://localhost:4100 npx tsx scripts/chunk-upload-check.ts
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { Api, newKeypair } from './lib.js';

const BASE = process.env.BASE ?? 'http://localhost:4100';
let fails = 0;
const ok = (c: boolean, m: string, x = '') => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}${x ? '  ' + x : ''}`); if (!c) fails++; };
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cc-chunk-'));
const file = path.join(dir, 'big.mp4');
// ~25 MB of hard-to-compress video so it spans several chunks
spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=size=720x1280:rate=30:duration=12', '-f', 'lavfi', '-i', 'anoisesrc=d=12',
  '-vf', 'noise=alls=60:allf=t', '-c:v', 'libx264', '-preset', 'ultrafast', '-b:v', '16M', '-c:a', 'aac', '-shortest', file]);
const buf = fs.readFileSync(file);
console.log(`test file ${(buf.length / 1048576).toFixed(1)} MB`);

const api = new Api(BASE); const kp = newKeypair();
await api.login(kp);
await api.call('POST', '/api/profile', { name: 'Chunk', handle: `chunk${Date.now().toString(36).slice(-6)}` });
const proj = (await api.call('POST', '/api/projects', { name: 'Chunked' })).json;
const start = await api.call('POST', `/api/projects/${proj.id}/uploads`, { size: buf.length, name: 'big.mp4', mimeType: 'video/mp4' });
ok(start.status === 201 && !!start.json.uploadId, 'start upload', JSON.stringify(start.json));
const uid = start.json.uploadId; const CH = start.json.chunkSize;
const put = (offset: number, bytes: Buffer) => api.call('PUT', `/api/projects/${proj.id}/uploads/${uid}?offset=${offset}`, undefined,
  { body: bytes, headers: { 'content-type': 'application/octet-stream' } } as any);

const early = await api.call('POST', `/api/projects/${proj.id}/uploads/${uid}/complete`, { kind: 'video', position: 0 });
ok(early.status === 409 && early.json.error.code === 'incomplete', 'completing before all bytes arrive is refused');
const first = await put(0, buf.subarray(0, CH));
ok(first.status === 200 && first.json.received === Math.min(CH, buf.length), 'chunk 1 stored', JSON.stringify(first.json));
const retry = await put(0, buf.subarray(0, CH));
ok(retry.status === 200 && retry.json.received === Math.min(CH, buf.length), 'retrying chunk 1 is harmless (no duplicate bytes)');
const skip = await put(CH * 2, buf.subarray(CH * 2, CH * 3));
ok(skip.status === 409 && /Expected offset/.test(skip.json.error.message), 'a chunk at the wrong offset is refused with the expected offset', skip.json.error?.message);
for (let off = CH; off < buf.length; off += CH) {
  const r = await put(off, buf.subarray(off, off + CH));
  if (r.status !== 200) { ok(false, `chunk at ${off}`, r.text); break; }
}
const status = await api.call('GET', `/api/projects/${proj.id}/uploads/${uid}`);
ok(status.json.received === buf.length, 'server has every byte', `${status.json.received}/${buf.length}`);
const done = await api.call('POST', `/api/projects/${proj.id}/uploads/${uid}/complete`, { kind: 'video', position: 0, name: 'Big clip' });
ok(done.status === 201 && done.json.durationSec > 11, 'complete → clip created and probed', JSON.stringify(done.json).slice(0, 160));
const detail = (await api.call('GET', `/api/projects/${proj.id}`)).json;
ok(detail.clips.length === 1 && Math.abs(detail.inputSec - done.json.durationSec) < 0.01, 'project lists the clip with its duration');
const other = new Api(BASE); await other.login(newKeypair()); await other.call('POST', '/api/profile', { name: 'Other', handle: `oth${Date.now().toString(36).slice(-6)}` });
const steal = await other.call('GET', `/api/projects/${proj.id}/uploads/${uid}`);
ok(steal.status === 404, "another user can't touch the upload");
fs.rmSync(dir, { recursive: true, force: true });
console.log(fails ? `${fails} FAILED` : 'ALL PASSED');
process.exitCode = fails ? 1 : 0;
