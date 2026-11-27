# ChainCut — build contract

Single source of truth for `server/`, `app/` and `web/`. If you change an endpoint shape, update this file
and `shared/types.ts` in the same change.

## Product in one paragraph

A creator records raw talking-head footage on their phone. ChainCut transcribes it (ElevenLabs Scribe),
decides what stays (Groq LLM + rules), cuts, grades and captions it (FFmpeg) into a 9:16 video. The creator
sends a link to a client. The client watches a watermarked 480p preview, rejects with timestamped comments
(ChainCut re-edits → Version 2) or approves, rates, and pays in USDC on Solana via **x402**. The rating and
comment ride in the **memo of the same payment transaction**, so reviews can't be edited, hidden or bought.
The creator's public page lists those on-chain reviews.

UI source of truth: `reference/ChainCut (7).html` (creator app), `reference/ChainCut Client Review (1).html`
(client booth page), `reference/Ada Okafor Reviews.html` (public review page). Copy copy-text, layout,
spacing and colors from them.

## Decisions (fixed)

| Topic | Decision |
|---|---|
| Chain | Solana **devnet** only. CAIP-2 `solana:EtWTRABZaYq6iMfeYKouRu166VU2xqa1`. |
| Money | **USDC** (devnet mint `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`, 6 decimals) and **SOL**. No fiat, no other tokens. Prices are USD = USDC. Amounts on the wire are **atomic strings** (micro-USDC) plus a display number. |
| Wallets | Created **on the device** at sign-up (BIP39 12-word mnemonic → SLIP-0010 ed25519 path `m/44'/501'/0'/0'`, same as Phantom, so it can be imported elsewhere). Secret stays in `expo-secure-store`, unlocked by passcode / biometrics. No "connect wallet" path. |
| Auth | The wallet *is* the identity: sign-in-with-Solana challenge → JWT. Email is verified with a 6-digit code (dev: code is logged by the server and returned as `devCode`). |
| Fees | ChainCut's **facilitator keypair** pays all x402 transaction fees (users need no SOL for payments). A one-time **welcome grant** sends new wallets devnet USDC + a little SOL from the treasury. |
| x402 | Official SDK `@x402/core`, `@x402/svm`, `@x402/express`, `@x402/fetch` (v2.32). Exact scheme. Facilitator runs **in-process** in our server (`x402Facilitator` + `registerExactSvmScheme`), not a third party. |
| LLM | Groq (`GROQ_API_KEY`, model from `GROQ_MODEL`). Always fall back to rules if missing/failing. |
| Speech | ElevenLabs Scribe (`ELEVENLABS_API_KEY`), word timestamps. Fall back to FFmpeg `silencedetect` (no captions) if missing/failing. ElevenLabs Music / SFX for "let ChainCut score it" when available; fail soft. |
| DB | Dev: **SQLite** via Node 26 built-in `node:sqlite` (file `server/data/chaincut.db`). Prod: Postgres (Supabase) via `DATABASE_URL`. Same SQL; `?` placeholders are rewritten to `$n` for pg. |
| Files | Dev: local disk `server/data/files/`. Prod: Supabase Storage (`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, bucket `chaincut`). |
| Mobile | Expo SDK 58, expo-router, **expo-updates** (OTA), **expo-sqlite** (local cache + drafts), Android first (Solana Seeker), built with EAS (no local Android SDK on the dev machine). |
| Web | Vite + React in `web/`, built to `web/dist`, served by the server at `/b/:slug` and `/r/:handle`. |
| Limits | Up to 10:00 of footage in, ≤ 3:00 out. Target output = clamp(round(input × 0.38), 30, 180) s unless the note asks otherwise. |

## Ports and URLs

- Server: `http://localhost:4000` (`PORT`). Public base URL `PUBLIC_URL` (e.g. a Cloudflare quick tunnel) is used for
  share links: `${PUBLIC_URL}/b/<slug>` and `${PUBLIC_URL}/r/<handle>`.
- Web dev: Vite on 5173 proxying `/api` and `/files` to 4000.
- App: base URL from `EXPO_PUBLIC_API_URL`, overridable at runtime in a hidden dev setting (long-press the
  brand on Welcome) and persisted in expo-sqlite kv.

## Conventions

- JSON everywhere. Errors: HTTP 4xx/5xx with `{ "error": { "code": "snake_case", "message": "Human text" } }`.
- Auth: `Authorization: Bearer <jwt>` (HS256, `JWT_SECRET`, 30 days). `sub` = user id, `wal` = wallet address.
- IDs: short random strings (`nanoid`-style, 12 chars). Share slugs: 6 lowercase alphanumerics. Times: ISO strings.
- File URLs returned by the API are absolute or root-relative `/files/<key>?sig=<hmac>&exp=<unix>` (signed, 24 h).
  Full-quality client downloads are only signed after payment.
- x402 v2 headers: `PAYMENT-REQUIRED` (402 response), `PAYMENT-SIGNATURE` (retry), `PAYMENT-RESPONSE` (settled).
  Use `@x402/fetch` `wrapFetchWithPayment` on clients; it handles the dance.

## x402 — the three genuine uses

1. **Pay per video edit (creator → ChainCut).** `POST /api/projects/:id/render` is x402-protected
   (`EDIT_PRICE_USD`, default `3.50`, `payTo` = treasury) unless the user's monthly plan is active.
   The app pays automatically from the device wallet via `@x402/fetch` (spend cap raised to cover the price),
   after a passcode/biometric confirm. `POST /api/plan/monthly` is x402-protected for `MONTHLY_PRICE_USD` (15).
2. **Client pays creator and reviews (client → creator).** `POST /api/public/booth/:slug/pay` with body
   `{ rating, comment?, payerName? }` is x402-protected with a **per-request** requirement:
   price = share price, `payTo` = **creator's wallet**, `extra.memo` = review memo (below). The memo is built
   deterministically from the body so the 402 and the paid retry produce identical requirements. On settle the
   server records payment + review (tx signature) and returns the receipt + signed download URL.
3. **Edit API for agents (any machine → ChainCut).** `POST /api/x402/edit` is x402-protected; body
   `{ sources: string[] /* public video URLs */, note?: string, captions?: boolean }` → `{ jobId, statusUrl }`.
   `GET /api/x402/edit/:jobId` → `JobStatus & { resultUrl? }`. `server/scripts/agent-buy-edit.ts` demonstrates an
   autonomous agent buying an edit with `@x402/fetch`. Exposed in `GET /.well-known/x402` (list of paid resources).

### Review memo format (≤ 256 bytes, UTF-8)

```
cc1|<slug>|<rating 1-5>|<comment, trimmed so the whole memo fits 256 bytes, '|' replaced by '/'>
```

Reviews are read back from the DB (indexed at settle time) and every review links to
`https://explorer.solana.com/tx/<sig>?cluster=devnet`. `GET /api/public/creators/:handle?verify=1` may
re-check memos on-chain.

## Data model (portable SQL; money as INTEGER micro-USDC)

```
users(id PK, wallet UNIQUE, email, email_verified INT, name, handle UNIQUE, city, bio,
      plan TEXT 'per_video'|'monthly', plan_renews_at, welcome_granted INT, created_at)
auth_nonces(address, nonce, message, expires_at)
email_codes(email, code, expires_at)
projects(id PK, user_id, name, description, status 'draft'|'processing'|'done', extras JSON,
         input_sec REAL, created_at, updated_at)
clips(id PK, project_id, kind 'video'|'photo', storage_key, name, duration_sec, width, height, position)
assets(id PK, project_id, kind 'audio'|'lut'|'look_ref'|'sticker', storage_key, name)
jobs(id PK, project_id NULL, user_id NULL, kind 'render'|'revise'|'api', version_n, stage, progress,
     stage_progress JSON, error, input JSON, payment_tx, created_at, finished_at)
versions(id PK, project_id, n, video_key, preview_key, thumb_key, srt_key, edl JSON, transcript JSON,
         duration_sec, changes_summary, created_at)
shares(id PK, project_id UNIQUE, slug UNIQUE, price_micro INT, status, version_n, round, note,
       created_at, updated_at)
comments(id PK, share_id, version_n, t_sec REAL NULL, text, resolved INT, created_at)
payments(id PK, kind 'client'|'edit'|'plan'|'api'|'welcome', user_id, share_id, amount_micro INT,
         asset, payer, pay_to, tx UNIQUE, created_at)
reviews(id PK, share_id, creator_id, rating, text, payer_name, payer_address, project_name, tx UNIQUE, created_at)
briefs(id PK, creator_id, name, email, what, budget, created_at)
kv(key PK, value)
```

Share status: `reviewing` (sent, priced, waiting) · `changes` (client rejected) · `approved` · `paid` · `free` (price 0).

## Endpoints

Types are in `shared/types.ts`. `🔒` = Bearer auth. `💲` = x402.

### Config & auth
| Method | Path | Body → Response |
|---|---|---|
| GET | `/api/config` | → `AppConfig` |
| POST | `/api/auth/challenge` | `{address}` → `{message}` (sign UTF-8 bytes of `message` with ed25519) |
| POST | `/api/auth/verify` | `{address, message, signature /* base58 */}` → `{token, user: User \| null}` (`null` = needs profile) |
| POST | `/api/auth/email/start` 🔒 | `{email}` → `{ok:true, devCode?}` |
| POST | `/api/auth/email/verify` 🔒 | `{email, code}` → `{ok:true}` |
| GET | `/api/handles/:handle` | → `{available:boolean}` (reserved: ada, admin, chaincut, support, help) |
| POST | `/api/profile` 🔒 | `{name, handle, city?, bio?}` → `User` |
| GET | `/api/me` 🔒 | → `Me` |
| POST | `/api/wallet/welcome` 🔒 | → `{usdcMicro, solLamports, tx}` once per user (409 `already_granted` after) |

### Projects & editing
| Method | Path | Body → Response |
|---|---|---|
| GET | `/api/projects` 🔒 | → `ProjectSummary[]` |
| POST | `/api/projects` 🔒 | `{name, description?}` → `ProjectSummary` |
| GET | `/api/projects/:id` 🔒 | → `ProjectDetail` |
| PATCH | `/api/projects/:id` 🔒 | `{name?, description?, extras?: Extras}` → `ProjectSummary` |
| POST | `/api/projects/:id/clips` 🔒 | multipart `file`, `kind`, `position`, `name` → `Clip` |
| DELETE | `/api/projects/:id/clips/:clipId` 🔒 | → `{ok}` |
| POST | `/api/projects/:id/assets` 🔒 | multipart `file`, `kind` → `Asset` |
| DELETE | `/api/projects/:id/assets/:assetId` 🔒 | → `{ok}` |
| POST | `/api/projects/:id/render` 🔒💲 | `{}` → `{job: JobStatus}` (free if monthly plan active) |
| POST | `/api/projects/:id/revise` 🔒 | `{instructions: string}` → `{job: JobStatus}` (re-edit, free) |
| GET | `/api/jobs/:id` 🔒 | → `JobStatus` (poll ~1 s) |
| POST | `/api/projects/:id/share` 🔒 | `{priceUsd: number}` (0 = free) → `Share` |
| PATCH | `/api/comments/:id` 🔒 | `{resolved: boolean}` → `Comment` |
| POST | `/api/projects/:id/fixes/apply` 🔒 | `{}` → `{job: JobStatus}` (re-edit from unresolved client comments; on success marks them resolved) |
| POST | `/api/projects/:id/share/send-version` 🔒 | `{note?}` → `Share` (points share at latest version, round+1, status `reviewing`) |
| GET | `/api/booth` 🔒 | → `Booth` |

### Wallet, plan, finance, profile
| Method | Path | Body → Response |
|---|---|---|
| GET | `/api/wallet` 🔒 | → `WalletInfo` (balances from RPC + activity from DB) |
| POST | `/api/plan/monthly` 🔒💲 | → `User` |
| POST | `/api/plan/per-video` 🔒 | → `User` |
| GET | `/api/finance?period=m0\|m1\|m3` 🔒 | → `Finance` |
| GET | `/api/reviews` 🔒 | → `CreatorPage` for me |

Sending USDC/SOL out ("Cash out" → "Send") is built and signed on the device and submitted straight to devnet RPC.

### Public (no auth) — used by `web/`
| Method | Path | Body → Response |
|---|---|---|
| GET | `/api/public/booth/:slug` | → `BoothPublic` |
| POST | `/api/public/booth/:slug/reject` | `{comments: {t: number\|null, text}[]}` → `BoothPublic` |
| POST | `/api/public/booth/:slug/approve` | `{}` → `BoothPublic` |
| POST | `/api/public/booth/:slug/pay` 💲 | `{rating, comment?, payerName?}` → `PayReceipt` |
| GET | `/api/public/creators/:handle` | → `CreatorPage` |
| POST | `/api/public/creators/:handle/brief` | `{name, email, what, budget?}` → `{ok}` |
| GET | `/files/:key...` | signed file stream (Range support for video) |

### Agent API
| POST | `/api/x402/edit` 💲 | see above |
| GET | `/api/x402/edit/:jobId` | → `JobStatus & {resultUrl?}` |
| GET | `/.well-known/x402` | discovery list |

## Job stages (drive the "Working on it" screen)

`listening` (extract audio, transcribe) → `deciding` (pick segments, captions, emphasis) → `cutting` (FFmpeg render,
grade, captions, music, preview) → `done` | `error`. `stageProgress: [a,b,c]` each 0–100; `progress` = mean.
Stage labels in UI: "Listening to your footage", "Deciding what stays", "Cutting and grading", "Ready to review".

## Extras (from the "Add to this edit" sheet)

```
audio:    { mood: 'Uplifting'|'Calm'|'Cinematic'|'Punchy'|'None', sfx: boolean }  + uploaded 'audio' assets
look:     { strength: 0-100 } + optional 'lut' (.cube) / 'look_ref' (image) assets
effects:  { zoom, push, shake, dissolve, grain: boolean, density: 'Low'|'Medium'|'High' }
stickers: { auto: boolean, tags: string[] }   (render: tags become emphasised caption words; uploads ignored in v1)
note:     { text: string }
captions: { position: 'low'|'middle'|'high', size: 'normal'|'big' }   (set by fixes / revise)
music:    { volume: 0-1 }                                              (set by fixes / revise)
```

## Design tokens

ink `#0b0b0b`, bg `#ffffff`, fill2 `#ebebeb`, mute `#8a8a8a`, a1 (blue) `#cfd8ff`, a2 (lime) `#e1f2ae`.
Fonts: Inter 400–800; Instrument Serif italic for the `<em>` word in big titles ("Your *projects*").
Highlighted caption words use the lime `#e1f2ae` box behind black text. Animated chain = loading indicator.

## Server-side additions (optional fields, backwards compatible)

- `Review.seeded?: boolean` (demo reviews with fake tx strings; never verified) and `Review.verified?: boolean` (only with `?verify=1`).
- `BoothPublic.version.captionsVtt` is a **signed URL** to the .vtt file (not inline text).
- `BoothPublic.creatorNote?`, `BoothPublic.downloadUrl?`. For free shares (status `free`) `receipt` is present with `tx: ""`, `paidMicro: "0"` and a signed `downloadUrl`.
- DB: `shares.creator_note`, `shares.client_name`, `versions.vtt_key`, `reviews.seeded` columns added.
- Agent API price: `API_EDIT_PRICE_USD` (defaults to `EDIT_PRICE_USD`). Render/pay/plan/agent endpoints validate input before returning 402.
