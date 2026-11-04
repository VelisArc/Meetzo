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

The bot runs on the API (`meetzo-server`), not on the web app. Point Telegram at
the API host — the web copy under `meetzo-web/src/lib/server/` is a stale
duplicate and its `ensureIdToken` call cannot work server-side (no user cookie):

```powershell
curl.exe -X POST "https://api.telegram.org/bot<TELEGRAM_BOT_TOKEN>/setWebhook" `
  -H "Content-Type: application/json" `
  -d '{"url":"https://api.meetzo.online/api/telegram/webhook","secret_token":"<TELEGRAM_WEBHOOK_SECRET>"}'
```

Verify with `curl.exe https://api.telegram.org/bot<TOKEN>/getWebhookInfo` —
`url` must be `api.meetzo.online` and `last_error_message` empty.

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

## Step 6: Firebase (native Google sign-in + Android/iOS push)

Two server features read `FIREBASE_SERVICE_ACCOUNT` on the VM:
`POST /api/auth/google/native` verifies the ID token the app gets from
`@capacitor-firebase/authentication`, and `handlePushSend` delivers to
`profiles.fcm_token` over FCM HTTP v1. A Capacitor WebView cannot create a Web
Push subscription, so FCM is the **only** push channel the apps have.

The service account must belong to the **same Firebase project as
`meetzo-mobile/android/app/google-services.json`** — the token the phone
registers is issued by that project, and sending from any other project fails.
Check both sides before touching anything:

```bash
node -e "console.log(require('./meetzo-mobile/android/app/google-services.json').project_info)"
ssh -i <key> ubuntu@<vm> 'cd /opt/meetzo/repo/meetzo-server && node -e "
require(\"dotenv/config\");const v=process.env.FIREBASE_SERVICE_ACCOUNT||\"\";
try{const j=v.trim().startsWith(\"{\")?JSON.parse(v):JSON.parse(Buffer.from(v,\"base64\").toString());
console.log(j.project_id, j.client_email)}catch(e){console.log(\"not set\")}"'
```

### Migrating the app to a different Firebase project

1. Firebase console → the new project → **Project settings → Your apps → Add
   Android app**, package name `online.meetzo.app` (must equal `appId` in
   `meetzo-mobile/capacitor.config.ts`).
2. Add **SHA-1 and SHA-256** of the *App signing key* — Play Console → your app
   → Release → Setup → **App integrity**. With Play App Signing these differ
   from your local keystore, and Google sign-in fails in release builds without
   them.
3. **Project settings → Cloud Messaging** → make sure it is enabled (free on the
   Spark plan).
4. **Authentication → Sign-in method → Google → Enable**, support email set.
5. Download the new `google-services.json` and replace
   `meetzo-mobile/android/app/google-services.json` (the gradle plugin is applied
   only when that file exists — `android/app/build.gradle` checks it).
6. Generate a service account key for the same project: **Project settings →
   Service accounts → Generate new private key**, then put it on the VM as
   base64 so it stays one line:
   ```bash
   base64 -w0 <project>-firebase-adminsdk-*.json
   # .env → FIREBASE_SERVICE_ACCOUNT=<that string>   (chmod 600 .env)
   ```
7. `cd meetzo-mobile && npm run build && npx cap sync android && cd android &&
   ./gradlew assembleRelease`, then bump `versionCode` before the Play upload.
8. Users on the previous build keep their old registration tokens, which belong
   to the previous project. To avoid losing their Google sign-in and push during
   the migration, put the **old** project's service account in
   `FIREBASE_SERVICE_ACCOUNT_EXTRA` as well — the API verifies ID tokens and
   sends FCM through every configured project in order, and only clears a
   registration token when no project recognises it:
   ```bash
   # one JSON object, a JSON array, or several base64 blobs
   FIREBASE_SERVICE_ACCOUNT_EXTRA=[{"project_id":"meetzo-21573","private_key":"-----BEGIN..."}]
   ```

iOS additionally needs `GoogleService-Info.plist` in
`meetzo-mobile/ios/App/App/` (not in the repo yet) and an APNs key uploaded
under Cloud Messaging → Apple app configuration.

## Rollback

If realtime issues appear after a deploy:

1. `sudo systemctl restart meetzo.service` after reverting the source, or
   `git -C /opt/meetzo/repo checkout <good-sha> && npm ci && npm run build`.
2. Keep `NEXT_PUBLIC_SOCKET_URL` pointed at the known good realtime endpoint.
3. Re-test the `/chat` WebSocket: messaging, typing, and call signaling.
4. A bad `.env` can now stop boot (missing `JWT_SECRET`, `REFRESH_SECRET`,
   `INTERNAL_SECRET` or `OTP_SECRET` in production) — the previous `.env` backup
   is written next to it as `meetzo.env.bak.<timestamp>`.

## Release status

Release-ready:

- Node-hosted API + WebSocket chat behind nginx/Cloudflare (`api.meetzo.online`)
- Web app on Vercel (`meetzo.online`)
- Android build via Capacitor 7 (`meetzo-mobile/android`)

Not release-ready:

- iOS (no `GoogleService-Info.plist`, no APNs key)
- Play Store billing: purchases are granted only by the Razorpay webhook; there
  is no RevenueCat endpoint on the API yet, so store purchases grant nothing
- Any Cloudflare Workers deployment — retired; `meetzo-server` is the backend
