# Meetzo

Meetzo is a verified random chat platform built with Next.js, Firebase, Socket.IO, local face matching, premium billing with Razorpay, and multi-user moderation thresholds.

## Stack

- `Next.js 16` app for landing pages, account flow, billing routes, and chat UI
- `Firebase Auth + Firestore + Storage` for user identity and profile storage
- `Socket.IO` realtime matcher for text and video chat
- `Razorpay` for `Rs 99 / month` and `Rs 999 / year` premium plans
- Local `face-api.js` verification for photo-vs-live identity checks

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

`meetzo/.env.local`

```env
NEXT_PUBLIC_SITE_URL=https://meetzo.online
NEXT_PUBLIC_SOCKET_URL=https://ws.meetzo.online
NEXT_PUBLIC_FIREBASE_API_KEY=AIzaSyDWewyycYSIXq7xJMr1i0k7bdMXiw5O0o0
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=meetzopro.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=meetzopro
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=meetzopro.firebasestorage.app
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=303771488687
NEXT_PUBLIC_FIREBASE_APP_ID=1:303771488687:web:fe374234d1b0e89b3d5f5a
NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID=
NEXT_PUBLIC_RAZORPAY_KEY_ID=rzp_live_SAOFP7UH9KHLNQ
RAZORPAY_KEY_SECRET=
```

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

- `RAZORPAY_KEY_SECRET`

For `meetzo-realtime`:

- `CLIENT_ORIGIN=https://meetzo.online,https://www.meetzo.online`

## Important production note

The Render Blueprint now ships with the live public Firebase web config for the `meetzopro` project. Email/password sign-in should work as long as Authentication, Firestore, and Storage are enabled in Firebase and the Render secret `RAZORPAY_KEY_SECRET` is set.
