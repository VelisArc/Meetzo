# Meetzo

Meetzo is a verified random chat platform built with Next.js, Firebase, Socket.IO, backend verification sessions, premium billing with Razorpay, and multi-user moderation thresholds.

## Stack

- `Next.js 16` app for landing pages, account flow, billing routes, and chat UI
- `Firebase Auth + Firestore` for user identity and profile storage
- `Socket.IO` realtime matcher for text and video chat
- `Razorpay` for `Rs 99 / month` and `Rs 999 / year` premium plans
- Backend media verification for photo-vs-live identity checks
- Optional external face-auth provider hook for self-hosted `InsightFace / ArcFace` style verification

## Local run

From `meetzo/`:

```powershell
npm install
npm run build
npm start -- --port 3002
```

From `meetzo/server/`:

```powershell
npm install
npm start
```

Local development can still use `localhost`, but deployment envs should point to your live domains.

## Required env vars

`meetzo/.env.local` or Render web env

```env
NEXT_PUBLIC_SITE_URL=https://meetzo.online
NEXT_PUBLIC_SOCKET_URL=https://meetzo-realtime.onrender.com
NEXT_PUBLIC_FIREBASE_API_KEY=AIzaSyDWewyycYSIXq7xJMr1i0k7bdMXiw5O0o0
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=meetzopro.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=meetzopro
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=meetzopro.firebasestorage.app
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=303771488687
NEXT_PUBLIC_FIREBASE_APP_ID=1:303771488687:web:fe374234d1b0e89b3d5f5a
NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID=
NEXT_PUBLIC_RAZORPAY_KEY_ID=rzp_live_SAOFP7UH9KHLNQ
RAZORPAY_KEY_SECRET=
FACE_VERIFICATION_PROVIDER=local_media_similarity
FACE_VERIFICATION_ENDPOINT=
FACE_VERIFICATION_API_KEY=
```

`FACE_VERIFICATION_PROVIDER=local_media_similarity` keeps the bundled server-side verifier active. For a stronger industry-style deployment, point `FACE_VERIFICATION_ENDPOINT` at your own backend service that exposes an `InsightFace / ArcFace` verification API.

## Render deployment

Render Blueprint support is prepared via the repo-root [`render.yaml`](/c:/Users/Mangal/Downloads/Meetzo/render.yaml).

Recommended topology:

1. `meetzo-web`
   - custom domain: `meetzo.online`
   - serves the Next.js app
2. `meetzo-realtime`
   - custom domain: `ws.meetzo.online`
   - serves Socket.IO matchmaking

### Render steps

1. Push this project to GitHub/GitLab/Bitbucket.
2. In Render, create a new Blueprint and point it to the repo root.
3. Fill the remaining secret-only `sync: false` environment variables in the Render dashboard.
4. Add custom domains:
   - `meetzo.online` on the web service
   - `ws.meetzo.online` on the realtime service
5. Update DNS as instructed by Render and verify both domains.

### Render env vars

For `meetzo-web`:

- `NODE_ENV=production`
- `NEXT_PUBLIC_SITE_URL=https://meetzo.online`
- `NEXT_PUBLIC_SOCKET_URL=https://meetzo-realtime.onrender.com`
- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID`
- `NEXT_PUBLIC_RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`
- `FACE_VERIFICATION_PROVIDER`
- `FACE_VERIFICATION_ENDPOINT`
- `FACE_VERIFICATION_API_KEY`

For `meetzo-realtime`:

- `NODE_ENV=production`
- `CLIENT_ORIGIN=https://meetzo.online,https://www.meetzo.online,https://meetzo-web.onrender.com`
- `SOCKET_PING_INTERVAL_MS=25000`
- `SOCKET_PING_TIMEOUT_MS=20000`
- `SOCKET_MAX_HTTP_BUFFER_SIZE=1000000`
- `QUEUE_LIMIT_PER_MODE=5000`

## Important production note

As of March 29, 2026, `https://meetzo-realtime.onrender.com/health` responds correctly, while `ws.meetzo.online` is not resolving yet. Keep `NEXT_PUBLIC_SOCKET_URL` pointed at the Render realtime URL until the custom websocket domain is fully configured in DNS and active on Render.

The current realtime service is tuned for a stronger single-instance deployment, but sustained 1000+ concurrent users still requires paid infrastructure, load testing, and usually a shared queue / sticky-session architecture instead of a free instance.
