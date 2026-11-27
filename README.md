# ChainCut

Edit once. Get paid anywhere.

Creators turn raw talking-head footage into a finished, captioned 9:16 video on their phone, send a link to a
client, and get paid in USDC on Solana. The client's rating is written into the same transaction as the payment,
so reviews can't be edited, hidden or bought.

| Folder | What |
|---|---|
| `app/` | Creator mobile app (Expo SDK 58, Android first for Solana Seeker). Wallet created on the device at sign-up. |
| `server/` | API, editing pipeline (FFmpeg + ElevenLabs Scribe + Groq), x402 paywalls and in-process facilitator. SQLite in dev, Supabase in prod. |
| `web/` | Client review page (`/b/:slug`) and public review page (`/r/:handle`), served by the server. |
| `shared/types.ts` | API types shared by all three. |
| `docs/CONTRACT.md` | The API and product contract. Start here. |
| `reference/` | Clickable HTML prototypes the UI is built from. |

## Where x402 is used

1. **Pay per edit:** starting an edit calls `POST /api/projects/:id/render`. The server answers 402, and the app pays $3.50 in USDC from the creator's in-app wallet.
2. **Client pays the creator:** `POST /api/public/booth/:slug/pay`. The x402 payment goes straight to the creator's wallet, and the star rating and comment are written in the memo of the same transaction.
3. **Edit API for agents:** `POST /api/x402/edit`. Any program with a Solana wallet can buy an edit. A demo script is in `server/scripts/agent-buy-edit.ts`.

The x402 facilitator runs inside our own server, and its keypair pays the network fees, so users never need SOL to pay.

## Network

Solana devnet only. The USDC mint is `4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`.

See `server/README.md`, `app/README.md` and `web/README.md` to run each part.
