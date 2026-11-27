# ChainCut web

Client-facing pages for ChainCut. Vite + React + TypeScript.

| Route | Page | Data |
|---|---|---|
| `/b/:slug` | Client booth: review, reject, wait, approve, pay (x402, USDC on Solana devnet), receipt | `GET /api/public/booth/:slug` |
| `/r/:handle` | Public review page of a creator | `GET /api/public/creators/:handle` |

The API contract is `../docs/CONTRACT.md`; types come from `../shared/types.ts` through the `@shared` alias
(`vite.config.ts` + `tsconfig.json`), so there is a single copy.

## Develop

```sh
cd web
npm install
npm run dev          # http://localhost:5173, proxies /api /files /.well-known to http://localhost:4000
API_URL=http://host:4000 npm run dev   # point the proxy somewhere else
```

## Mock mode (no server needed)

Add `?mock=1` to any URL (remembered for the tab; `?mock=0` turns it off), or start with `VITE_MOCK=1 npm run dev`.
Fixtures live in `src/mock.ts`.

| URL | State |
|---|---|
| `/b/demo?mock=1` | Reviewing, version 1. Reject it: waiting view, and Version 2 arrives after 3 polls (about 15 s) |
| `/b/changes?mock=1` | Waiting for the creator (timeline + your comments) |
| `/b/v2?mock=1` | Version 2 ready (banner, earlier comments resolved) |
| `/b/approved?mock=1` | Pay step. Pick "Mock wallet" to walk the whole flow without a real wallet |
| `/b/paid?mock=1` | Loaded later, already paid: receipt |
| `/b/free?mock=1` | Free share: "Free · Download" |
| `/b/missing?mock=1`, `/b/offline?mock=1` | 404 and network error |
| `/r/ada?mock=1`, `/r/empty?mock=1`, `/r/missing?mock=1`, `/r/offline?mock=1` | Full page (incl. 3 demo reviews), no reviews, 404, network error |

Pay step flags: `&fail=reject|insufficient|settle|network`, `&bal=0` (wallet has no USDC), `&wallet=none`
(hide the mock wallet to see the install / "Open in Phantom" panel), `&delay=ms` (speed up the mock latency).
The mock video is `public/mock/preview.mp4` (generated test pattern); it is only used in mock mode.

## Payment (x402)

`src/x402.ts` wires `@x402/fetch` `wrapFetchWithPayment` + `@x402/core` `x402Client` + `@x402/svm` `ExactSvmScheme`
(message version 0, which wallets can sign) around a signer from the visitor's Wallet Standard wallet
(`@wallet-standard/react` `useWallets`/`useConnect`, `@solana/react` `useWalletAccountTransactionSigner` on
`solana:devnet`). `spendControls.maxAmountPerPayment` is set to the share price and a policy only accepts a
requirement whose `payTo`, asset, network and amount equal the booth's `pay` block. The review memo is built
by the server (`extra.memo`); `src/memo.ts` only drives the live byte counter.

## Test

```sh
npm test       # node --test: memo counter, and the x402 path against a fake 402 server + fake devnet RPC
npx tsc --noEmit
```

## Build

```sh
npm run build   # tsc --noEmit + vite build -> web/dist
```

The server serves `web/dist` with an SPA fallback for `/b/*` and `/r/*`.

## Notes

- "Create yours" links to `#` (`CREATE_YOURS_URL` in `src/reviews/Reviews.tsx`) until the app has a public link.
- A review with `seeded: true` is labelled "Demo review" and is not shown as verified.
- `BoothPublic.version.captionsVtt` may be the WebVTT text or a URL; both work.
