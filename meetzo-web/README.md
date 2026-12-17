# Meetzo Web
Meetzo is an account-based dating and chat platform with discovery, plaintext 1:1 chat,
WebRTC audio/video calls, photo/video verification, and Razorpay premium billing.
This is the **web application**. The Android app lives in [`../meetzo-kotlin-android`](../meetzo-kotlin-android); the backend in [`../meetzo-server`](../meetzo-server).

The production web app is a static export deployed to Cloudflare Pages. API requests
go to the Hono backend; Next.js route handlers are not part of the production API.

## Architecture & Tech Stack

| Layer | Technology |
|---|---|
| Web App | Next.js 15.5 (App Router), React 19, Tailwind v4 |
| Identity / Auth | Google OAuth with Meetzo-owned JWT and httpOnly session |
| Database | SQLite (`better-sqlite3`, D1-compatible schema in `meetzo-server`) |
| Media Storage | Local static / S3 compatible (`meetzo-server/photos`) |
| API & Business Logic | Node 22 + Hono (`meetzo-server`) at `api.meetzo.online` |
| Realtime Chat & Signals | WebSocket server (`meetzo-server` at `/chat`) |
| Calls & Media | WebRTC |
| Payments | Razorpay (Subscriptions, Consumable Credits, Webhook) |
| Chat content | Plaintext application data over HTTPS/WSS, persisted by the Meetzo API |

## Data Flow Overview

```
Browser ──Google OAuth / Meetzo session──> Hono API
   │
   ├──Hono API Server (https://api.meetzo.online)
   │   ├──SQLite Database──> profiles / matches / swipes / likes / compliments / views
   │   └──Photos Storage──> profile / verification photos
   │
   └──wss://api.meetzo.online/chat (WebSocket Server)
       ├──Persisted plaintext chat with realtime delivery
       └──WebRTC signaling for 1:1 calls
```

New messages and edits are not end-to-end encrypted: message content is stored by
the backend and delivered over HTTPS/WebSocket transport. A read-only decoder is
retained only for legacy messages created by an older encrypted client. Telegram
bot conversations also use plaintext server relay and are labeled accordingly.

## Local Development

From `meetzo-web/`:

```powershell
npm install
npm run dev            # http://localhost:3000
```

For Backend Server (`meetzo-server`):

```powershell
cd ../meetzo-server
npm install
npm run dev            # runs Hono API + WebSocket server
```

## Database Migrations

All database schema definitions and migrations are stored in `meetzo-server/migrations/`:

```powershell
cd ../meetzo-server
npm run migrate
```

## Deployment

- **Automatic (GitHub Actions):** Pushes to `main` touching `meetzo-web/**` run `.github/workflows/deploy.yml` (`deploy-web`), which type-checks, lints, builds `npm run build:static`, verifies 200+ exported HTML pages, and deploys `out/` to Cloudflare Pages (`meetzo-web`).
- **Manual fallback:** Run `bash tools/deploy-web.sh` from the repo root (or `npm run build:static` and deploy `out/` with Wrangler).
- **Backend API & Chat Server:** Auto-deployed via `.github/workflows/deploy.yml` (`deploy-server` -> `tools/deploy-api.sh` on the VM), or manually via `cd meetzo-server && npm run build && npm start`.

## Telegram chat bot

Meetzo includes a pure chat-based Telegram bot — no Mini App, no swipe deck:

- Webhook: `/api/telegram/webhook` (secret-token gated)
- Production engine: `meetzo-server/src/telegram/telegramEngine.ts` (state machine)

Everything happens in chat: onboarding Q&A, profile suggestions with
❤️/👎/⭐ buttons, match celebrations, `/matches`, `/likes`, `/views`,
`/compliments`, `/profile`, `/edit`, `/filters`, `/daily`, `/settings`,
`/blocked`, and `/login` (email-OTP link to an existing web/app account, so
all surfaces share ONE account and data store).

Privacy model:

- Strangers never see your Telegram username (the worker hides it from
  non-owners). On mutual match the bot reveals `t.me/...` links — only with
  opt-in (`telegramVisible`).
- Bot chat is NOT end-to-end encrypted. Messages sent in the bot are also
  written to the shared conversation, so web/app and Telegram stay in sync
  (one chat everywhere).

Match chat inside Telegram (`/chat`): messages relay both ways with match
verification, anti-spam cooldown, 👍 delivery receipts, and online/last-seen
presence (bot activity + profile heartbeat). Typing indicators are not
faked — Telegram bots cannot observe keystrokes.

Registration is email-first: Gmail → password → email OTP → profile details.
Creating an account shows the full requirements checklist first.

Server environment variables (never `NEXT_PUBLIC_*`):

```env
TELEGRAM_BOT_TOKEN=...
TELEGRAM_WEBHOOK_SECRET=...
```

The bot also needs `INTERNAL_SECRET` (must match the server),
`NEXT_PUBLIC_API_URL` (server base URL, e.g. `https://api.meetzo.online`), `FIREBASE_SERVICE_ACCOUNT`,
`NEXT_PUBLIC_FIREBASE_API_KEY`, and `RESEND_API_KEY` (for `/login` emails).

Backend changes for the bot:

- Migration `meetzo-server/migrations/0011_telegram.sql` adds
  `telegram_id`, `telegram_username`, `telegram_visible` to `profiles` plus a
  `telegram_state` table for conversation state.
- Internal endpoints (guarded by `x-internal-secret`):
  `/api/internal/telegram-profile`, `/api/internal/telegram-contact`,
  `/api/internal/telegram-state` (GET/POST).
- The Server stores `TELEGRAM_BOT_TOKEN` in `.env` and sends best-effort
  Telegram notifications when a mutual match is created from web/app too.

Configure the webhook after deployment (secret must equal
`TELEGRAM_WEBHOOK_SECRET`):

```powershell
curl.exe -X POST "https://api.telegram.org/bot$env:TELEGRAM_BOT_TOKEN/setWebhook" `
  -H "Content-Type: application/json" `
  -d '{"url":"https://www.meetzo.online/api/telegram/webhook","secret_token":"replace-with-your-secret"}'
```

BotFather command list (`/setcommands`):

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
location - Set location via map
login - Link web account
privacy - Privacy notes
appeal - Request account review
feedback - Send feedback
delete - Delete account permanently
help - All commands
```

Location: the bot asks for Telegram's `request_location` button. The user
moves Telegram's map pin to the exact place and sends that point — typed
locations are not accepted. Map-pin points carry no accuracy value and are
accepted as exact; live GPS shares must be within 1 km (same rule as the
website). Coordinates are used only for distance. Only the typed city is
shown to others.

## Telegram Group Manager (removed)

Group management was removed — the bot is dating-only now. `/groups`,
`Connect & manage groups`, spam shield, captcha gate, warn ladder, admin
tools, night auto-lock, group migrations (`0013`/`0014`), group internal
`/api/internal/telegram-*` endpoints, and the 2-minute cron were all deleted.
