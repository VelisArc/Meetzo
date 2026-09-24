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

For Cloudflare Chat Worker (run from the repo root — uses the root `wrangler.toml`):

```powershell
cd ../..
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
- **Cloudflare Chat Worker (run from repo root):** `npx wrangler deploy`
- **Next.js Web App:** Deploy to Vercel or any Node-capable host with environment variables set from `.env`.

## Telegram chat bot

Meetzo includes a pure chat-based Telegram bot — no Mini App, no swipe deck:

- Webhook: `/api/telegram/webhook` (secret-token gated)
- Engine: `meetzo/src/lib/server/telegramEngine.ts` (state machine)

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

The bot also needs `INTERNAL_SECRET` (must match the worker),
`NEXT_PUBLIC_API_URL` (worker base URL), `FIREBASE_SERVICE_ACCOUNT`,
`NEXT_PUBLIC_FIREBASE_API_KEY`, and `RESEND_API_KEY` (for `/login` emails).

Backend changes for the bot (Cloudflare worker + D1):

- Migration `cloudflare/api/migrations/0011_telegram.sql` adds
  `telegram_id`, `telegram_username`, `telegram_visible` to `profiles` plus a
  `telegram_state` table for conversation state. Apply with:
  `npx wrangler d1 migrations apply meetzo-db --remote`, then redeploy.
- Internal endpoints (guarded by `x-internal-secret`):
  `/api/internal/telegram-profile`, `/api/internal/telegram-contact`,
  `/api/internal/telegram-state` (GET/POST).
- The Worker stores `TELEGRAM_BOT_TOKEN` as a secret and sends best-effort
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

## Telegram Group Manager

The same bot doubles as a group moderator — fully separate from dating.

**Connect (bot DM only, never in-group):** add the bot to any group, then
open the bot DM → tap *Connect & manage groups* (or /groups) → tap the
group → Connect. All settings live in the DM so spammers can never read
filter rules. In-group setup commands only redirect to the DM.

- Anti-spam: strict link firewall with allowlist, shortener block,
  forwarded-message block, executable block, scam patterns, custom words
- Flood guard with auto-mute, captcha gate for newcomers (cron kicks
  on timeout), warn ladder (mute at N, ban at M)
- Admin tools: warn/warns/pardon, mute/unmute, ban/unban, purge,
  slowmode, lock/unlock, pin, stats, night auto-lock
- Member tools: report (with admin action buttons), rules, id, info,
  auto-reply filters, giveaways, appeals
- Per-group config via `/gsetup`, `/gsettings`, `/gset <key> <value>`;
  action log mirrored to an optional log channel

Backend: migration `0013_telegram_groups.sql`, internal
`/api/internal/telegram-*` endpoints, and a 2-minute cron on the API
worker (captcha kicks + night locks; needs `TELEGRAM_BOT_TOKEN` secret,
already set). Group updates arrive on the same webhook and route to
`meetzo/src/lib/server/telegramGroupEngine.ts`.
