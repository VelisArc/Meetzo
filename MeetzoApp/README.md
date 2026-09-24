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
