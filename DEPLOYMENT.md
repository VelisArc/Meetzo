# Meetzo Deployment Runbook

This release is prepared for a Cloudflare-first production setup:

- `meetzo-chat-edge.gamermanoj1432.workers.dev` (optional custom domain: `ws.meetzo.online`) -> Cloudflare Worker + Durable Object realtime service
- `meetzo.online` -> Next.js app on a Node-capable host behind Cloudflare

## Why not pure Cloudflare Pages for the whole app?

The app uses a Node-capable host for the Next.js server (API routes, billing
webhooks, push). Cloudflare Pages with the Node adapter can host the app; the
realtime layer runs on the Cloudflare chat edge.

## Files that matter for deployment

- realtime worker: [`cloudflare/chat-worker.mjs`](./cloudflare/chat-worker.mjs)
- worker config: [`wrangler.toml`](./wrangler.toml)
- main app env template: [`meetzo/.env.example`](./meetzo/.env.example)
- app deployment defaults: [`meetzo/README.md`](./meetzo/README.md)

## Prerequisites

1. Cloudflare account with your domain added.
2. `meetzo.online` managed in Cloudflare DNS. The chat worker also works on its default `*.workers.dev` URL; add a custom domain (`ws.meetzo.online`) only if you want one — see Step 4.
3. Node.js `22.x` available for the main app host.
4. A Node-capable host for the Next.js app.
5. Firebase and Razorpay production credentials ready.

## Step 1: Prepare the repo

From the app folder:

```powershell
cd meetzo
npm install
```

## Step 2: Login to Cloudflare

```powershell
npx wrangler login
```

After login, confirm you can access the correct account in the browser.

## Step 3: Deploy realtime worker

From the repo root:

```powershell
npx wrangler deploy
```

This deploys:

- Worker entrypoint from [`cloudflare/chat-worker.mjs`](/c:/Users/Mangal/Downloads/Meetzo/cloudflare/chat-worker.mjs)
- Durable Object binding from [`wrangler.toml`](/c:/Users/Mangal/Downloads/Meetzo/wrangler.toml)

## Step 4: Bind custom domain for realtime

Optional — the worker is already reachable at its default
`https://meetzo-chat-edge.gamermanoj1432.workers.dev` URL. To bind a custom
domain instead:

1. Open `Workers & Pages`.
2. Open worker `meetzo-chat-edge`.
3. Go to `Settings` -> `Domains & Routes`.
4. Add a custom domain (e.g. `ws.meetzo.online`).
5. Make sure requests to `/chat` (WebSocket) and `/health` reach the worker.

Expected health URLs:

```text
https://meetzo-chat-edge.gamermanoj1432.workers.dev/health
https://ws.meetzo.online/health            (only if the custom domain is bound)
```

## Step 5: Configure the main Next.js app environment

Set these values on your Node-capable app host:

```env
NEXT_PUBLIC_SITE_URL=https://meetzo.online
NEXT_PUBLIC_SOCKET_URL=wss://meetzo-chat-edge.gamermanoj1432.workers.dev/chat
NEXT_PUBLIC_API_URL=https://meetzo-api.gamermanoj1432.workers.dev
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=...
NEXT_PUBLIC_FIREBASE_PROJECT_ID=...
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=...
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...
NEXT_PUBLIC_RAZORPAY_KEY_ID=...
RAZORPAY_KEY_SECRET=...
INTERNAL_SECRET=...
```

For the complete list (OTP email, web push, admin UIDs, Telegram bot),
copy [`meetzo/.env.example`](./meetzo/.env.example).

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
- `meetzo-chat-edge.gamermanoj1432.workers.dev/health` returns JSON
- browser websocket connections go to `wss://meetzo-chat-edge.gamermanoj1432.workers.dev/chat` (or the custom domain if one is bound)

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

Realtime worker logs (from the repo root — uses the root `wrangler.toml`):

```powershell
npx wrangler tail
```

## Step 10: Configure Telegram chat bot

The bot is pure conversation (no Mini App). Two deploys are involved:

### 10a. Cloudflare worker — migration + redeploy

```powershell
cd cloudflare/api
npx wrangler d1 migrations apply meetzo-db --remote
npx wrangler deploy
```

This adds `telegram_id`, `telegram_username`, `telegram_visible` to
`profiles`, creates the `telegram_state` table, and enables the internal
`/api/internal/telegram-*` endpoints.

### 10b. Next.js host env (server-only)

```env
TELEGRAM_BOT_TOKEN=...
TELEGRAM_WEBHOOK_SECRET=...
```

The bot route also uses the existing `INTERNAL_SECRET` (must match the
worker), `NEXT_PUBLIC_API_URL`, `FIREBASE_SERVICE_ACCOUNT`,
`NEXT_PUBLIC_FIREBASE_API_KEY`, and `RESEND_API_KEY` (for `/login` emails).

### 10c. Register the webhook

Replace the token and secret with the exact values on the Next.js host:

```powershell
curl.exe -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" `
  -H "Content-Type: application/json" `
  -d '{"url":"https://www.meetzo.online/api/telegram/webhook","secret_token":"<TELEGRAM_WEBHOOK_SECRET>"}'
```

### 10d. BotFather command list

`/setcommands` with:

```
start - Start or open menu
browse - Suggest someone new
likes - Who liked you
matches - Your matches
views - Profile visitors
compliments - Compliments
referral - Referral stats or apply code
profile - Your profile
edit - Change details
filters - Suggestion filters
daily - Daily picks
settings - Settings
blocked - Blocked profiles
chat - Chat with matches inside Telegram
exit - Leave match chat
back - Previous onboarding step
premium - Plan, quotas, upgrade
location - Set location manually
login - Link web account
privacy - Privacy notes
appeal - Request account review
feedback - Send feedback
delete - Delete account permanently
help - All commands
```

Then open the bot and send `/start`. New users pick ✨ Create or 🔑 Log in;
returning users jump straight to the menu. Test the full loop: onboarding →
`/browse` → ❤️ Like → mutual match → both sides get the 🎉 message with
`t.me/...` links.

## Rollback

If realtime issues appear after deploy:

1. Re-deploy the previous worker version from Cloudflare dashboard or Wrangler history.
2. Keep `NEXT_PUBLIC_SOCKET_URL` pointed to the known good realtime endpoint.
3. Re-test the `/chat` WebSocket: messaging, typing, and call signaling.

## Release status

This repo is release-ready for:

- Cloudflare realtime
- Cloudflare DNS/TLS/proxy
- Node-hosted main app behind Cloudflare

It is not yet release-ready for:

- full app on Cloudflare Pages only
- full app on Workers only
