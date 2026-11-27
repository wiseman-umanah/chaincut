# ChainCut creator app

Expo SDK 58 + expo-router, Android first (Solana Seeker). Wallet is created on the device at sign-up
(BIP39 → SLIP-0010 ed25519 `m/44'/501'/0'/0'`, same address as Phantom). Contract: `../docs/CONTRACT.md`.

## Run

```bash
cd app
npm install                      # .npmrc sets legacy-peer-deps (Expo/React 19 peer ranges)
EXPO_PUBLIC_MOCK=1 npx expo start   # whole app on seed data, no server (OTP code is 123456)
EXPO_PUBLIC_API_URL=http://<lan-ip>:4000 npx expo start   # against the real server
```

Native modules (secure-store, sqlite, compressor, local-auth, camera) need a **dev client or an EAS build**; Expo Go
is not enough. There is no local Android SDK requirement for the commands below: builds run on EAS.

Env (public, build-time): `EXPO_PUBLIC_API_URL` (default `http://localhost:4000`), `EXPO_PUBLIC_MOCK=1`.
The API URL can also be changed at runtime and is remembered in SQLite: long-press the **chaincut** wordmark on
Welcome, or Profile → Settings → Server URL.

## Checks

```bash
npx tsc --noEmit
npm run check:wallet                       # derivation vectors, SIWS, USDC tx signing, x402 payload (stub RPC)
EXPO_PUBLIC_MOCK=1 npx expo export --platform android   # proves Metro bundles kit / x402 / noble
npx expo-doctor
```

## Ship it (needs your Expo account)

```bash
npm i -g eas-cli
eas login
eas init                                  # writes extra.eas.projectId into app.json
# app.json -> expo.updates.url = https://u.expo.dev/<that project id>   (placeholder REPLACE_WITH_EAS_PROJECT_ID)
# eas.json -> build.preview.env.EXPO_PUBLIC_API_URL = your tunnel / server URL
eas build -p android --profile preview    # installable .apk for testers / Appetize / Seeker
eas update --channel preview --message "..."   # OTA JS update (runtimeVersion policy: appVersion)
```

OTA: the app checks for an update on launch (non-blocking, applied next cold start) and Profile → Settings →
"Check for updates" fetches and restarts immediately. Bump `expo.version` in app.json whenever native deps change.

## Where things are

- `src/app/*` – routes (one file per prototype screen), `src/ui/*` – design system (tokens from the prototype), `src/state/*` – store + actions
- `src/wallet/*` – derive, kit-compatible noble signer, keystore (secure-store + passcode/biometrics), device-signed transfers, x402 client
- `src/lib/db.ts` – expo-sqlite: kv, projects cache, new-project draft
- `src/api/*` – client, copied contract types (`types.ts`), in-app mock server (`mock.ts`)
