# Meetzo Deployment Runbook

Meetzo production deployment is architected around:

- **Backend API & Realtime Chat (`meetzo-server`)**: Node 22 + Hono + WebSocket service deployed at `https://api.meetzo.online` (WebSocket endpoint: `wss://api.meetzo.online/chat`).
- **Web Application (`meetzo-web`)**: Next.js 15+ deployed on Vercel at `https://meetzo.online`.
- **Mobile Application (`meetzo-mobile`)**: Capacitor 7 native Android/iOS build connecting to `api.meetzo.online`.

---

## Files that matter for deployment

- Backend server: [`meetzo-server/`](./meetzo-server)
- Backend env template: [`meetzo-server/.env.example`](./meetzo-server/.env.example)
- Web app env template: [`meetzo-web/.env.example`](./meetzo-web/.env.example)
- Web app deployment defaults: [`meetzo-web/README.md`](./meetzo-web/README.md)

## Prerequisites

1. Node.js `22.x` available on backend and web hosts.
2. Domain `meetzo.online` and subdomain `api.meetzo.online`.
3. Firebase and Razorpay production credentials ready.

## Step 1: Deploy Backend Server (`meetzo-server`)

From `meetzo-server/`:

```powershell
cd meetzo-server
npm install
npm run migrate    # applies all sqlite migrations
npm run build      # esbuild bundle -> dist/
npm start          # node dist/index.mjs
```

Verify backend health:
```text
https://api.meetzo.online/health
```

## Step 2: Configure the main Next.js app environment

Set these values on your web host (e.g., Vercel):

```env
NEXT_PUBLIC_SITE_URL=https://meetzo.online
NEXT_PUBLIC_SOCKET_URL=wss://api.meetzo.online/chat
NEXT_PUBLIC_API_URL=https://api.meetzo.online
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

For the complete list (OTP email, web push, admin UIDs, Telegram bot), copy [`meetzo-web/.env.example`](./meetzo-web/.env.example).

## Step 3: Deploy the main app

From `meetzo-web/`:

```powershell
cd meetzo-web
npm run build
npm start
```

## Step 4: Verification checklist

Run these checks after production deploy:

1. Open home page and account page.
2. Sign in with Firebase/Email OTP.
3. Open text chat and confirm search, match, next, and reconnect behavior.
4. Open video chat and confirm camera, match, disconnect recovery, and next flow.
5. Start identity verification and confirm face is fully visible in portrait preview.
6. Complete billing order creation and payment verification.
7. Confirm profile refresh after verification result.

## Step 5: Configure Telegram chat bot

The bot is pure conversation (no Mini App).
Ensure `TELEGRAM_BOT_TOKEN` is set in `meetzo-server/.env` and `meetzo-web/.env`.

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
