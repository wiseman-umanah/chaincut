# ChainCut server

Express 5 + TypeScript (run with `tsx`), SQLite via Node's built-in `node:sqlite` (Postgres when `DATABASE_URL` is set),
local-disk or Supabase storage, an FFmpeg editing pipeline, and an in-process x402 facilitator on Solana devnet.
The API contract is `../docs/CONTRACT.md` and `../shared/types.ts`.

## Setup

```bash
cd server
npm install
cp .env.example .env      # optional: everything has a default; add keys for ElevenLabs / Groq / Resend
npm run dev               # tsx watch, http://localhost:4000
npm run seed              # optional demo creator "ada" with projects, shares and reviews
npm run smoke             # end-to-end test against the running server
```

Requirements: Node 26 (for `node:sqlite`), `ffmpeg` and `ffprobe` with libass, libx264 and libfreetype.

On first boot the server generates `data/keys/treasury.json` and `data/keys/facilitator.json` (64-byte secret as a JSON
array, mode 600, gitignored) and prints both addresses. `data/` is gitignored.

## Fund the keys (devnet)

| Key | Needs | Where |
|---|---|---|
| facilitator (pays every x402 tx fee, so payers need no SOL) | about 0.5 SOL | boot tries an RPC airdrop; if it fails use https://faucet.solana.com |
| treasury (welcome grants, receives edit and plan fees) | USDC (10 per new user) and about 0.1 SOL | USDC: https://faucet.circle.com (Solana Devnet); SOL: https://faucet.solana.com |

Without funding, everything works except `POST /api/wallet/welcome` (503 `treasury_unfunded`) and settling real x402
payments. 402 responses are produced either way.

## Environment

See `.env.example` for the full list. The main ones:

| Var | Default | Notes |
|---|---|---|
| `PORT` | 4000 | |
| `PUBLIC_URL` | empty | base for share links (`/b/<slug>`, `/r/<handle>`), e.g. your tunnel URL |
| `JWT_SECRET` | generated in `data/keys/secret` | signs JWTs and file URLs |
| `RPC_URL` | https://api.devnet.solana.com | |
| `EDIT_PRICE_USD` / `MONTHLY_PRICE_USD` / `API_EDIT_PRICE_USD` | 3.50 / 15 / = edit price | |
| `WELCOME_USDC` / `WELCOME_SOL` | 10 / 0.02 | |
| `ELEVENLABS_API_KEY` | | Scribe transcription (`ELEVENLABS_STT_MODEL`, default `scribe_v2`) and Music. Without it the pipeline uses ffmpeg `silencedetect` and no captions |
| `GROQ_API_KEY`, `GROQ_MODEL` | | LLM decisions. At boot `/models` is queried: a valid `GROQ_MODEL` is used, otherwise a sensible default is picked and logged. Without a key, rules only |
| `RESEND_API_KEY`, `EMAIL_FROM` | | email codes; always logged, and returned as `devCode` unless `NODE_ENV=production` |
| `DATABASE_URL` | empty | Postgres (Supabase); same SQL, `?` is rewritten to `$n` |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_BUCKET` | | Supabase Storage (bucket `chaincut`, created if missing). Files are proxied through `/files/*` with signed URLs |

## Public URL with a free Cloudflare quick tunnel

```bash
docker run --rm --network host cloudflare/cloudflared:latest tunnel --url http://localhost:4000
# copy the https://<random>.trycloudflare.com URL, then:
PUBLIC_URL=https://<random>.trycloudflare.com npm run dev
```

File URLs in API responses are absolute and follow the host of the incoming request, so phones on the LAN or the tunnel both work.

## x402

- Facilitator: `x402Facilitator` + `registerExactSvmScheme` inside the server, wired to the resource server through a local `FacilitatorClient`. Its keypair is the fee payer (`extra.feePayer`).
- Paid routes: `POST /api/projects/:id/render` (skipped on an active monthly plan), `POST /api/plan/monthly`, `POST /api/public/booth/:slug/pay` (price = share price, payTo = creator wallet, `extra.memo` = review memo `cc1|slug|rating|comment`, which the facilitator verifies is the memo in the paid transaction), `POST /api/x402/edit`.
- The 402 / verify / settle flow uses `x402ResourceServer` primitives directly (the Express middleware only supports static `extra`, and the memo must depend on the request body). Headers are standard v2: `PAYMENT-REQUIRED`, `PAYMENT-SIGNATURE`, `PAYMENT-RESPONSE`. Input is validated before a 402 is ever returned.
- Discovery: `GET /.well-known/x402`.

### Agent demo

```bash
# prints the agent's address; fund it with devnet USDC (https://faucet.circle.com), no SOL needed
AGENT_KEYPAIR=./data/keys/agent.json npm run agent -- https://example.com/talking-head.mp4
```

It raises the client's `spendControls.maxAmountPerPayment`, buys an edit through `@x402/fetch`, polls until done and prints the result URL.
`BASE_URL` (default http://localhost:4000) selects the server.

## Pipeline

`listening` (ffprobe, normalise to 1080x1920 30 fps, concat, Scribe or silencedetect) -> `deciding` (fillers and pauses
removed by rules, Groq picks sentences and emphasis words, EDL) -> `cutting` (one ffmpeg render with segment trim, zoom
punch-ins, grade or `.cube` LUT, burned ASS captions with lime emphasis, ducked music, then watermarked 480p preview,
thumbnail, SRT and VTT). One job runs at a time; unfinished jobs are re-queued on restart. Revisions reuse the stored
source, transcript and EDL.

Notes: segment audio uses 40 ms fade in/out at each cut (sync-safe click removal) instead of overlapping crossfades; the
emphasis box is drawn with a thick lime ASS outline behind black text.
