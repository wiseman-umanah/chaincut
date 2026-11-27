import { Router } from 'express';
import { config, toMicro } from '../config.js';
import { db } from '../db.js';
import { enqueue, toJobStatus } from '../jobs.js';
import { treasury } from '../keys.js';
import { fileUrl } from '../storage.js';
import { ApiErr, bad, currentBase, nid, nowIso, parseJson, str } from '../util.js';
import { gate } from '../x402.js';

export const agent = Router();

agent.post('/api/x402/edit', async (req, res) => {
  const sources: unknown = req.body?.sources;
  if (!Array.isArray(sources) || !sources.length || sources.length > 5) throw bad('bad_sources', 'sources must be 1-5 public video URLs');
  const urls: string[] = [];
  for (const s of sources) {
    try { const u = new URL(String(s)); if (!/^https?:$/.test(u.protocol)) throw 0; urls.push(u.toString()); } catch { throw bad('bad_sources', `Not a valid http(s) URL: ${String(s).slice(0, 80)}`); }
  }
  const note = str(req.body?.note, 1000); const captions = req.body?.captions !== false;
  const g = await gate(req, res, { usd: config.apiEditPriceUsd, payTo: treasury.address, description: 'ChainCut edit API: send public video URLs, get back a captioned 9:16 edit' });
  if (!g) return;
  const pid = nid(); const now = nowIso();
  await db.run('INSERT INTO projects(id, user_id, name, description, status, extras, input_sec, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?)', [pid, 'api', 'API edit', null, 'draft', JSON.stringify(note ? { note: { text: note } } : {}), 0, now, now]);
  await db.run('INSERT INTO payments(id, kind, user_id, amount_micro, asset, payer, pay_to, tx, created_at) VALUES(?,?,?,?,?,?,?,?,?)', [nid(), 'api', null, toMicro(config.apiEditPriceUsd), 'USDC', g.payer, treasury.address, g.settle.transaction, now]);
  const job = await enqueue({ projectId: pid, userId: null, kind: 'api', input: { sources: urls, captions }, paymentTx: g.settle.transaction });
  res.status(202).json({ jobId: job.id, statusUrl: `${currentBase()}/api/x402/edit/${job.id}` });
});

agent.get('/api/x402/edit/:jobId', async (req, res) => {
  const j = await db.get("SELECT * FROM jobs WHERE id = ? AND kind = 'api'", [req.params.jobId]);
  if (!j) throw new ApiErr(404, 'not_found', 'Job not found');
  const out: any = toJobStatus(j);
  if (j.stage === 'done') {
    const v = await db.get('SELECT video_key, thumb_key FROM versions WHERE project_id = ? ORDER BY n DESC LIMIT 1', [j.project_id]);
    if (v) { out.resultUrl = fileUrl(v.video_key, 7 * 86400) + '&download=1'; out.thumbUrl = fileUrl(v.thumb_key, 7 * 86400); }
  }
  res.json(out);
});

agent.get('/.well-known/x402', (_req, res) => {
  const base = currentBase();
  const common = { scheme: 'exact', network: config.caip2, asset: config.usdcMint };
  res.json({
    x402Version: 2,
    name: 'ChainCut',
    description: 'Automatic video editing paid per request in USDC on Solana devnet.',
    facilitator: 'in-process (fee payer is ChainCut; payers need no SOL)',
    resources: [
      {
        resource: `${base}/api/x402/edit`, method: 'POST', description: 'Edit public video URLs into a captioned 9:16 video', ...common, payTo: treasury.address,
        amount: String(toMicro(config.apiEditPriceUsd)), priceUsd: config.apiEditPriceUsd, input: { body: { sources: 'string[]', note: 'string?', captions: 'boolean?' } },
        output: { jobId: 'string', statusUrl: 'string' }, status: `${base}/api/x402/edit/{jobId}`,
      },
      { resource: `${base}/api/projects/{id}/render`, method: 'POST', description: 'Render a creator project (requires creator auth)', ...common, payTo: treasury.address, amount: String(toMicro(config.editPriceUsd)), priceUsd: config.editPriceUsd },
      { resource: `${base}/api/plan/monthly`, method: 'POST', description: 'Monthly plan (requires creator auth)', ...common, payTo: treasury.address, amount: String(toMicro(config.monthlyPriceUsd)), priceUsd: config.monthlyPriceUsd },
      { resource: `${base}/api/public/booth/{slug}/pay`, method: 'POST', description: 'Pay a creator and leave a review in the tx memo (dynamic price and payTo)', ...common, payTo: 'creator wallet (dynamic)', amount: 'share price (dynamic)', memoFormat: 'cc1|<slug>|<rating 1-5>|<comment>' },
    ],
  });
});

void parseJson;
