# Meetzo
Meetzo is an account-based dating & chat platform with swiping, end-to-end encrypted
1:1 chat, WebRTC audio/video calls, photo/video verification, and Razorpay premium billing.

## Architecture & Tech Stack

| Layer | Technology |
|---|---|
| Web App | Next.js 16 (App Router, Turbopack), React 19, Tailwind v4 |
| Identity / Auth | Firebase Auth (Identity & Token Verification) |
| Database | **Cloudflare D1 Database** (`meetzo-db` ID: `e350751c-e5e5-4ae8-9ede-532674e66174`) |
| Media Storage | **Cloudflare R2 Storage** (`meetzo-photos`) |
| API & Business Logic | Cloudflare Workers (`cloudflare/api/worker.ts`) |
| Realtime Chat & Signals | Cloudflare Workers + Durable Objects (`ChatHub`), native WebSockets |
| Calls & Media | WebRTC |
| Payments | Razorpay (Subscriptions, Consumable Credits, Webhook) |
| E2EE | Web Crypto API — RSA-OAEP (key wrap) + AES-GCM (content) |

## Data Flow Overview

```
Browser ──Firebase Auth──> (uid)
   │
   ├──Cloudflare API Worker (https://meetzo-api.gamermanoj1432.workers.dev)
   │   ├──Cloudflare D1 (meetzo-db)──> profiles / matches / swipes / likes / compliments / views
   │   └──Cloudflare R2 (meetzo-photos)──> profile / verification photos
   │
   └──wss://meetzo-chat-edge.gamermanoj1432.workers.dev/chat (Cloudflare ChatHub DO)
       ├──Realtime E2E-encrypted message relay
       └──WebRTC signaling for 1:1 Voice/Video Calls
```

## Local Development

From `meetzo/`:

```powershell
npm install
npm run dev            # http://localhost:3000
```

For Cloudflare API Worker:

```powershell
cd ../cloudflare/api
npm install
npx wrangler dev
```

For Cloudflare Chat Worker:

```powershell
cd ../cloudflare
npx wrangler dev
```

## Database Migrations (Cloudflare D1)

All database schema definitions and migrations are stored in `cloudflare/api/migrations/`:

```powershell
cd cloudflare/api
npx wrangler d1 migrations apply meetzo-db --remote
```

## Deployment

- **Cloudflare API Worker:** `cd cloudflare/api && npx wrangler deploy`
- **Cloudflare Chat Worker:** `cd cloudflare && npx wrangler deploy`
- **Next.js Web App:** Deploy to Vercel or any Node-capable host with environment variables set from `.env`.

## Telegram Mini App

Meetzo includes a Telegram Bot + Mini App entry point:

- Mini App: `https://meetzo.online/en/telegram`
- Auth endpoint: `/api/telegram/auth`
- Bot webhook: `/api/telegram/webhook`
- Bot commands: `/start`, `/open`, `/meetzo`, and `/help`

The Mini App sends Telegram's signed `initData` to the server. The server verifies
the signature using `TELEGRAM_BOT_TOKEN`, creates or finds a Firebase user with a
stable `telegram_<id>` UID, and returns a Firebase custom token. Telegram
usernames are not used as identity because users can change them.

Set these server environment variables before enabling the bot:

```env
TELEGRAM_BOT_TOKEN=...
TELEGRAM_WEBHOOK_SECRET=...
TELEGRAM_MINI_APP_URL=https://meetzo.online/en/telegram
TELEGRAM_INIT_DATA_MAX_AGE_SECONDS=86400
```

Configure the webhook after deployment. The secret must be the same value as
`TELEGRAM_WEBHOOK_SECRET`:

```powershell
curl.exe -X POST "https://api.telegram.org/bot$env:TELEGRAM_BOT_TOKEN/setWebhook" `
  -H "Content-Type: application/json" `
  -d '{"url":"https://meetzo.online/api/telegram/webhook","secret_token":"replace-with-your-secret"}'
```

The bot only launches the Mini App and sends basic instructions. Profile,
discovery, matching, and E2EE chat stay in the Mini App and existing Meetzo
backend. Never expose the bot token in `NEXT_PUBLIC_*` variables.
