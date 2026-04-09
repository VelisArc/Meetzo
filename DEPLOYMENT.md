# Meetzo Deployment Runbook

This release is prepared for a Cloudflare-first production setup:

- `ws.meetzo.online` -> Cloudflare Worker + Durable Object realtime service
- `meetzo.online` -> Next.js app on a Node-capable host behind Cloudflare

## Why not pure Cloudflare Pages for the whole app?

The current verification backend uses:

- `ffmpeg`
- `sharp`
- temporary filesystem writes

Those are used in [`verification-engine.ts`](/c:/Users/Mangal/Downloads/Meetzo/meetzo/src/lib/server/verification-engine.ts) and make the full app unsuitable for a pure Cloudflare Pages/Workers-only deployment right now.

## Files that matter for deployment

- realtime worker: [`cloudflare/realtime-worker.mjs`](/c:/Users/Mangal/Downloads/Meetzo/cloudflare/realtime-worker.mjs)
- worker config: [`wrangler.toml`](/c:/Users/Mangal/Downloads/Meetzo/wrangler.toml)
- main app env template: [`meetzo/.env.example`](/c:/Users/Mangal/Downloads/Meetzo/meetzo/.env.example)
- app deployment defaults: [`meetzo/README.md`](/c:/Users/Mangal/Downloads/Meetzo/meetzo/README.md)

## Prerequisites

1. Cloudflare account with your domain added.
2. `meetzo.online` and `ws.meetzo.online` managed in Cloudflare DNS.
3. Node.js `22.x` available for the main app host.
4. A Node-capable host for the Next.js app.
5. Firebase and Razorpay production credentials ready.

## Step 1: Prepare the repo

From the repo root:

```powershell
npm install
```

From the app folder:

```powershell
cd meetzo
npm install
cd ..
```

## Step 2: Login to Cloudflare

```powershell
npx wrangler login
```

After login, confirm you can access the correct account in the browser.

## Step 3: Deploy realtime worker

From the repo root:

```powershell
npm run deploy:realtime
```

This deploys:

- Worker entrypoint from [`cloudflare/realtime-worker.mjs`](/c:/Users/Mangal/Downloads/Meetzo/cloudflare/realtime-worker.mjs)
- Durable Object binding from [`wrangler.toml`](/c:/Users/Mangal/Downloads/Meetzo/wrangler.toml)

## Step 4: Bind custom domain for realtime

In Cloudflare dashboard:

1. Open `Workers & Pages`.
2. Open worker `meetzo-realtime-edge`.
3. Go to `Settings` -> `Domains & Routes`.
4. Add custom domain or route for `ws.meetzo.online`.
5. Make sure requests to `/realtime` and `/health` reach the worker.

Expected health URL:

```text
https://ws.meetzo.online/health
```

## Step 5: Configure the main Next.js app environment

Set these values on your Node-capable app host:

```env
NEXT_PUBLIC_SITE_URL=https://meetzo.online
NEXT_PUBLIC_SOCKET_URL=wss://ws.meetzo.online/realtime
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=...
NEXT_PUBLIC_FIREBASE_PROJECT_ID=...
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=...
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...
NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID=
NEXT_PUBLIC_RAZORPAY_KEY_ID=...
RAZORPAY_KEY_SECRET=...
FACE_VERIFICATION_PROVIDER=local_media_similarity
FACE_VERIFICATION_ENDPOINT=
FACE_VERIFICATION_API_KEY=
```

## Step 6: Deploy the main app

From [`meetzo/package.json`](/c:/Users/Mangal/Downloads/Meetzo/meetzo/package.json), the production commands are:

```powershell
cd meetzo
npm run build
npm start -- --hostname 0.0.0.0 --port 3000
```

Deploy these commands on your Node-capable host.

Point `meetzo.online` to that host through Cloudflare DNS.

## Step 7: DNS checks

Confirm:

- `meetzo.online` opens the app
- `ws.meetzo.online/health` returns JSON
- browser websocket connections go to `wss://ws.meetzo.online/realtime`

## Step 8: Release verification checklist

Run these checks after production deploy:

1. Open home page and account page.
2. Sign in with Firebase.
3. Open text chat and confirm search, match, next, and reconnect behavior.
4. Open video chat and confirm camera, match, disconnect recovery, and next flow.
5. Start identity verification and confirm face is fully visible in portrait preview.
6. Complete billing order creation and payment verification.
7. Confirm profile refresh after verification result.

## Step 9: Monitoring

Realtime worker logs:

```powershell
npm run tail:realtime
```

## Rollback

If realtime issues appear after deploy:

1. Re-deploy the previous worker version from Cloudflare dashboard or Wrangler history.
2. Keep `NEXT_PUBLIC_SOCKET_URL` pointed to the known good realtime endpoint.
3. Re-test `/chat/text` and `/chat/video`.

## Release status

This repo is release-ready for:

- Cloudflare realtime
- Cloudflare DNS/TLS/proxy
- Node-hosted main app behind Cloudflare

It is not yet release-ready for:

- full app on Cloudflare Pages only
- full app on Workers only
