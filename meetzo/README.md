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
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=
NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID=
NEXT_PUBLIC_RAZORPAY_KEY_ID=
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
3. Fill all `sync: false` environment variables in the Render dashboard.
4. Add custom domains:
   - `meetzo.online` on the web service
   - `ws.meetzo.online` on the realtime service
5. Update DNS as instructed by Render and verify both domains.

### Render env vars

For `meetzo-web`:

- `NEXT_PUBLIC_SITE_URL=https://meetzo.online`
- `NEXT_PUBLIC_SOCKET_URL=https://ws.meetzo.online`
- `NEXT_PUBLIC_FIREBASE_API_KEY`
- `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN`
- `NEXT_PUBLIC_FIREBASE_PROJECT_ID`
- `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET`
- `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID`
- `NEXT_PUBLIC_FIREBASE_APP_ID`
- `NEXT_PUBLIC_FIREBASE_MEASUREMENT_ID`
- `NEXT_PUBLIC_RAZORPAY_KEY_ID`
- `RAZORPAY_KEY_SECRET`

For `meetzo-realtime`:

- `CLIENT_ORIGIN=https://meetzo.online,https://www.meetzo.online`

## Important production note

The current Firebase Web API key still returns `API_KEY_INVALID` from Google Identity Toolkit, so live sign-in will remain blocked until that Firebase key is replaced with a valid one in both local and Render envs.
