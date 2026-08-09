# Meetzo

Meetzo is an account-based random chat platform with verified and pending chat lanes, Firebase-backed profiles, premium billing with Razorpay, and media-based identity verification.

## Release 1.0.0

- default realtime deployment moved from Render to Cloudflare Workers + Durable Objects
- chat clients now use a reconnecting native WebSocket transport
- verification photo and clip previews now keep portrait faces visible instead of cropping top/bottom

## Stack

- `Next.js 16` for landing pages, account flow, billing routes, and verification UI
- `Firebase Auth + Firestore` for identity and profile storage
- `Cloudflare Workers + Durable Objects` for realtime text/video matchmaking
- `Razorpay` for premium billing
- Node-based media verification using `ffmpeg` and `sharp`

## Local run

From [`meetzo/package.json`](/c:/Users/Mangal/Downloads/Meetzo/meetzo/package.json):

```powershell
npm install
npm run build
npm start -- --port 3002
```

From the repo root for realtime edge:

```powershell
npm install -g wrangler
wrangler dev
```

## Required env vars

Use [`meetzo/.env.example`](/c:/Users/Mangal/Downloads/Meetzo/meetzo/.env.example) as the base:

```env
NEXT_PUBLIC_SITE_URL=https://meetzo.online
NEXT_PUBLIC_SOCKET_URL=wss://ws.meetzo.online/realtime
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=
NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID=
NEXT_PUBLIC_RAZORPAY_KEY_ID=
RAZORPAY_KEY_SECRET=
FACE_VERIFICATION_PROVIDER=local_media_similarity
FACE_VERIFICATION_ENDPOINT=
FACE_VERIFICATION_API_KEY=
```

If you want the bundled verifier, keep `FACE_VERIFICATION_PROVIDER=local_media_similarity`.
If you want a fully edge-friendly verification pipeline later, replace it with your own external verification API and point `FACE_VERIFICATION_ENDPOINT` to that service.

## Cloudflare deployment design

### 1. Realtime edge

Deploy [`wrangler.toml`](/c:/Users/Mangal/Downloads/Meetzo/wrangler.toml) and [`cloudflare/realtime-worker.mjs`](/c:/Users/Mangal/Downloads/Meetzo/cloudflare/realtime-worker.mjs):

```powershell
wrangler deploy
```

Bind your custom websocket hostname:

- `ws.meetzo.online` -> Cloudflare Worker route

### 2. Main app

The current verification backend uses `ffmpeg`, `sharp`, and temporary filesystem writes inside [`verification-engine.ts`](/c:/Users/Mangal/Downloads/Meetzo/meetzo/src/lib/server/verification-engine.ts), so it is not yet a pure Cloudflare Worker workload.

Release 1.0.0 is designed for this production split:

- `meetzo.online` -> Next.js app on a Node-capable host behind Cloudflare
- `ws.meetzo.online` -> Cloudflare Worker realtime edge
- Cloudflare DNS / TLS / caching / WAF in front of both

This removes Render from the release path while keeping identity verification stable.

## Recommended release checklist

1. Deploy realtime edge with `wrangler deploy`.
2. Set `NEXT_PUBLIC_SOCKET_URL=wss://ws.meetzo.online/realtime` in the app environment.
3. Deploy the Next.js app on your preferred Node-capable host behind Cloudflare.
4. Verify [`/chat/text`](/c:/Users/Mangal/Downloads/Meetzo/meetzo/src/app/chat/text/page.tsx), [`/chat/video`](/c:/Users/Mangal/Downloads/Meetzo/meetzo/src/app/chat/video/page.tsx), and the verification flow from [`verification-journey.tsx`](/c:/Users/Mangal/Downloads/Meetzo/meetzo/src/components/verification-journey.tsx).
5. Check [`/health`](https://ws.meetzo.online/health) after the worker is live.

## Notes

- The legacy Socket.IO server in [`server/index.js`](/c:/Users/Mangal/Downloads/Meetzo/meetzo/server/index.js) is left in the repo as a fallback reference, but the frontend defaults now target Cloudflare realtime.
- Sustained high concurrency still needs load testing and, if your moderation rules grow, a shared persistent data layer for realtime policy enforcement.
