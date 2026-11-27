// Seeds a demo creator "ada" with projects, shares and reviews. Run: npm run seed  (server need not be running)
// Seeded reviews use fake tx strings, are flagged seeded=1 and are never shown as verified on-chain.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { migrate, db } from '../src/db.js';
import { storage } from '../src/storage.js';
import { signToken } from '../src/auth.js';
import { DATA_DIR } from '../src/config.js';
import { nid, nowIso } from '../src/util.js';
import { newKeypair, loadKeypairFile } from './lib.js';

const day = 86400_000;
const ago = (d: number) => new Date(Date.now() - d * day).toISOString();

function makeVideo(file: string, color: string, secs = 8) {
  const r = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `color=c=${color}:size=720x1280:rate=30:duration=${secs}`, '-f', 'lavfi', '-i', `sine=frequency=220:duration=${secs}`,
    '-vf', `drawtext=text='ChainCut demo':fontcolor=white:fontsize=64:x=(w-text_w)/2:y=(h-text_h)/2`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-preset', 'veryfast', '-c:a', 'aac', '-shortest', file], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
}

async function main() {
  await migrate();
  if (await db.get("SELECT 1 AS x FROM users WHERE handle = 'ada'")) { console.log('Demo creator "ada" already exists. Delete data/chaincut.db to re-seed.'); return; }
  const keyFile = path.join(DATA_DIR, 'keys', 'ada-demo.json');
  const kp = fs.existsSync(keyFile) ? loadKeypairFile(keyFile) : newKeypair();
  if (!fs.existsSync(keyFile)) fs.writeFileSync(keyFile, JSON.stringify(Array.from(kp.secret)), { mode: 0o600 });
  const uid = nid();
  await db.run('INSERT INTO users(id, wallet, email, email_verified, name, handle, city, bio, plan, plan_renews_at, welcome_granted, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
    [uid, kp.address, 'ada@example.com', 1, 'Ada Okafor', 'ada', 'Lagos', 'Video editor for founders, salons and small brands. Fast, clean, captioned.', 'monthly', new Date(Date.now() + 20 * day).toISOString(), 1, ago(60)]);

  const tmp = path.join(DATA_DIR, 'tmp', 'seed'); fs.mkdirSync(tmp, { recursive: true });
  const specs = [
    { name: 'Founder story', color: '0x3b5bdb', status: 'paid', price: 12, age: 25 },
    { name: 'Salon promo', color: '0xc2255c', status: 'paid', price: 8, age: 18 },
    { name: 'Real estate tour', color: '0x2b8a3e', status: 'paid', price: 15, age: 40 },
    { name: 'Product teaser', color: '0xe67700', status: 'reviewing', price: 10, age: 2 },
    { name: 'Podcast clip', color: '0x5f3dc4', status: 'changes', price: 6, age: 1 },
  ];
  const payers = ['Chidi O.', 'Amaka N.', 'Kemi S.', 'Tunde B.', 'Ife A.'];
  let tick = 0;
  for (const sp of specs) {
    const pid = nid(); const created = ago(sp.age + 2); const done = ago(sp.age);
    await db.run('INSERT INTO projects(id, user_id, name, description, status, extras, input_sec, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)', [pid, uid, sp.name, null, 'done', '{}', 60, created, done]);
    const f = path.join(tmp, `${pid}.mp4`); makeVideo(f, sp.color);
    const th = path.join(tmp, `${pid}.jpg`);
    spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-ss', '1', '-i', f, '-frames:v', '1', '-vf', 'scale=540:-2', th]);
    const base = `projects/${pid}/v1`;
    await storage.putFile(`${base}/final.mp4`, f); await storage.putFile(`${base}/preview.mp4`, f); await storage.putFile(`${base}/thumb.jpg`, th);
    await db.run('INSERT INTO versions(id, project_id, n, video_key, preview_key, thumb_key, srt_key, vtt_key, edl, transcript, duration_sec, changes_summary, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
      [nid(), pid, 1, `${base}/final.mp4`, `${base}/preview.mp4`, `${base}/thumb.jpg`, null, null, '{"segments":[],"captions":[],"params":{}}', '{"source":"silencedetect","duration":8,"words":[],"speech":[],"clips":[]}', 8, null, done]);
    const status = sp.status === 'reviewing' ? 'reviewing' : sp.status;
    const sid = nid(); const slug = (sp.name.replace(/[^a-z]/gi, '').slice(0, 3) + 'x' + tick).toLowerCase().padEnd(6, 'z').slice(0, 6);
    await db.run('INSERT INTO shares(id, project_id, slug, price_micro, status, version_n, round, note, client_name, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',
      [sid, pid, slug, sp.price * 1e6, status, 1, 1, sp.status === 'changes' ? 'Love the energy, a few fixes please.' : null, sp.status === 'paid' || sp.status === 'changes' ? payers[tick] : null, done, done]);
    if (sp.status === 'paid') {
      const tx = `seeded-${nid(24)}`;
      await db.run('INSERT INTO payments(id, kind, user_id, share_id, amount_micro, asset, payer, pay_to, tx, created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', [nid(), 'client', uid, sid, sp.price * 1e6, 'USDC', 'SeededPayer' + tick, kp.address, tx, done]);
      const texts = ['Fast turnaround and the captions were exactly right.', 'Clean cut, great pacing. Will hire again.', 'Delivered on time and zero revisions.'];
      await db.run('INSERT INTO reviews(id, share_id, creator_id, rating, text, payer_name, payer_address, project_name, tx, seeded, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)', [nid(), sid, uid, tick === 1 ? 4 : 5, texts[tick] ?? '', payers[tick], 'SeededPayer' + tick, sp.name, tx, 1, done]);
    }
    if (sp.status === 'changes') {
      for (const [t, text] of [[4.2, 'The captions sit on top of my logo. Move them up a little.'], [6.5, 'Cut the long pause at 0:06.'], [null, 'Music is too loud under my voice.']] as const)
        await db.run('INSERT INTO comments(id, share_id, version_n, t_sec, text, resolved, created_at) VALUES(?,?,?,?,?,?,?)', [nid(), sid, 1, t, text, 0, done]);
    }
    tick++;
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  const token = await signToken(uid, kp.address);
  console.log(`Seeded creator "ada" (wallet ${kp.address}). Key file: ${keyFile}\nPublic page: /r/ada\nDemo JWT (30 days, for curl):\n${token}`);
  console.log('Shares:', (await db.all('SELECT slug, status FROM shares')).map((s: any) => `${s.slug}=${s.status}`).join(', '));
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); process.exit(1); });
