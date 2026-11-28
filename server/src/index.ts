import fs from 'node:fs';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import cors from 'cors';
import { config, ROOT } from './config.js';
import { migrate } from './db.js';
import { initKeys } from './keys.js';
import { initStorage, serveFile } from './storage.js';
import { bootReport } from './solana.js';
import { initX402 } from './x402.js';
import { initLlm } from './media/llm.js';
import { startRunner } from './jobs.js';
import { ApiErr, ctxMiddleware } from './util.js';
import { account } from './routes/account.js';
import { projects } from './routes/projects.js';
import { pub } from './routes/public.js';
import { agent } from './routes/agent.js';

async function main() {
  await migrate();
  await initKeys();
  await initStorage();
  await bootReport();
  await initLlm();
  await initX402();
  await startRunner();

  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');

  const allowed = [/^https?:\/\/localhost(:\d+)?$/, /^https?:\/\/127\.0\.0\.1(:\d+)?$/, /^https?:\/\/192\.168\.\d+\.\d+(:\d+)?$/, /^https:\/\/[a-z0-9-]+\.trycloudflare\.com$/];
  app.use(cors({
    origin: (origin, cb) => cb(null, !origin || allowed.some((r) => r.test(origin)) || config.corsOrigins.includes(origin) || origin === config.publicUrl),
    allowedHeaders: ['Authorization', 'Content-Type', 'PAYMENT-SIGNATURE', 'X-PAYMENT', 'Range'],
    exposedHeaders: ['PAYMENT-REQUIRED', 'PAYMENT-RESPONSE', 'X-PAYMENT-RESPONSE', 'Content-Range', 'Accept-Ranges', 'Content-Length'],
  }));
  app.use((req, res, next) => {
    const t = Date.now();
    res.on('finish', () => { if (!req.path.startsWith('/files/') || res.statusCode >= 400) console.log(`${req.method} ${req.path.slice(0, 80)} ${res.statusCode} ${Date.now() - t}ms`); });
    next();
  });
  app.use(ctxMiddleware);
  app.get('/files/*splat', serveFile);
  app.head('/files/*splat', serveFile);
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => { res.json({ ok: true }); });
  app.use(account, projects, pub, agent);

  const dist = path.resolve(ROOT, '../web/dist');
  if (fs.existsSync(path.join(dist, 'index.html'))) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    const spa = (_req: Request, res: Response) => { res.sendFile(path.join(dist, 'index.html')); };
    app.get('/b/*splat', spa); app.get('/r/*splat', spa); app.get('/', spa);
    console.log(`[web] serving ${dist}`);
  }

  app.use('/api', (_req, _res, next) => next(new ApiErr(404, 'not_found', 'No such endpoint')));
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    if (res.headersSent) { res.destroy(); return; }
    if (err instanceof ApiErr) { res.status(err.status).json({ error: { code: err.code, message: err.message } }); return; }
    if (err?.code === 'LIMIT_FILE_SIZE') { res.status(413).json({ error: { code: 'file_too_large', message: 'That file is too large' } }); return; }
    if (err?.type === 'entity.parse.failed') { res.status(400).json({ error: { code: 'bad_json', message: 'Request body is not valid JSON' } }); return; }
    console.error('[error]', err);
    res.status(500).json({ error: { code: 'internal', message: 'Something went wrong on our side' } });
  });

  const server = app.listen(config.port, () => {
    console.log(`\nChainCut server on http://localhost:${config.port}  (public: ${config.publicUrl || 'set PUBLIC_URL for share links'})`);
    if (config.otpAutofill) console.warn('[email] OTP auto-fill is ON: verification codes are returned to the app (set RESEND_API_KEY, or OTP_AUTOFILL=0, to send them by email instead)');
  });
  server.requestTimeout = 0; // allow large uploads
  server.headersTimeout = 65_000;
}

main().catch((e) => { console.error(e); process.exit(1); });
