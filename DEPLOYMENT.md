# Meetzo Deployment Runbook

Meetzo production deployment is architected around:

- **Backend API & Realtime Chat (`meetzo-server`)**: Node 22 + Hono + WebSocket service deployed at `https://api.meetzo.online` (WebSocket endpoint: `wss://api.meetzo.online/chat`).
- **Web Application (`meetzo-web`)**: Next.js 15 built as a **static export** (`npm run build:static`) and served by **Cloudflare Pages** at `https://meetzo.online`. There is no Node runtime behind `meetzo.online`: every request the browser makes goes to `api.meetzo.online` through `getApiUrl()`.
- **Android Application (`meetzo-kotlin-android`)**: native Kotlin + Jetpack Compose app connecting to `api.meetzo.online`.

> **⚠️ Android status:** `meetzo-kotlin-android/` is the current Android app. `meetzo-mobile/` (Next.js + Capacitor) was retired and removed. Sections below that mention Capacitor, `meetzo-mobile/...`, iOS, or old E2EE key handling describe the retired app — do **not** follow them for the current Android client. Use [`meetzo-kotlin-android/README.md`](./meetzo-kotlin-android/README.md) and [`.github/workflows/android-build.yml`](./.github/workflows/android-build.yml) instead.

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
4. Install FFmpeg with H.264 encoding support on the API VM. Story video edits use the host ffmpeg and ffprobe binaries.

## Step 1: Deploy Backend Server (`meetzo-server`)

The API runs on the VM as the `meetzo.service` systemd unit, from
`/opt/meetzo/repo/meetzo-server`, with `dist/index.mjs` as its entry point. To
ship a new build, run the deploy script **on the VM**:

```bash
ssh -i <key> ubuntu@<vm>
bash tools/deploy-api.sh                 # deploy origin/main
REF=<sha> bash tools/deploy-api.sh       # deploy one exact commit
DRY_RUN=1 bash tools/deploy-api.sh       # check the host, change nothing
```

It verifies Node 22 and `meetzo-server/.env`, refuses a dirty checkout (so an
unreviewed hotfix on the box is reported instead of overwritten), snapshots both
SQLite databases plus `.env` into `/opt/meetzo/deploy-backups`, then
`npm ci → npm run build → node dist/migrate.mjs → systemctl restart`, and only
declares success when `http://127.0.0.1:8080/api/health` answers. On failure it
prints the last journal lines and the rollback command.

`tools/deploy-vm.sh` is a different thing: it only provisions nginx and the SSL
certificate. Nothing in it ships application code, which is how a branch can be
many commits ahead of production while `/health` keeps answering 200.

### Repository access on the VM

The checkout fetches over SSH with a **read-only deploy key**, never a personal
access token embedded in the remote URL:

- private key: `~/.ssh/meetzo_deploy` (`0600`)
- host alias: `~/.ssh/config` maps `github-meetzo` to `github.com`
- remote: `git@github-meetzo:VelisArc/Meetzo.git`

A read-only key can fetch but not push, so a compromised VM cannot rewrite a
branch or a workflow file. To rotate it, add a new read-only deploy key under
GitHub → Settings → Deploy keys, replace the private key, then confirm:

```bash
ssh -T git@github-meetzo          # "successfully authenticated" (no shell)
git -C /opt/meetzo/repo fetch --prune origin
```

Never put a token back in the remote URL: it is written to `.git/config`, shown
by `git remote -v`, and inherited by every process that runs git on the host.

The manual equivalent, for a first-time host:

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

`JWT_SECRET`, `REFRESH_SECRET`, `INTERNAL_SECRET` and `OTP_SECRET` must be set on
this API. In a production environment it refuses to boot rather than fall back to
the development secrets, which are published in this repository.

### Reliable audio/video calling (TURN)

Calls use public STUN by default. For reliable connections through restrictive
NATs and firewalls, run a TURN service such as coturn and configure its REST
authentication shared secret on the API:

```env
TURN_SERVER_URLS=turn:turn.meetzo.online:3478?transport=udp,turn:turn.meetzo.online:3478?transport=tcp,turns:turn.meetzo.online:5349?transport=tcp
TURN_SHARED_SECRET=<same secret configured on coturn>
TURN_CREDENTIAL_TTL_SECONDS=600
```

For coturn, enable REST authentication (`use-auth-secret`) and set
`static-auth-secret` to the same private value. Open the configured listener
ports and the coturn relay port range in the host firewall. The API returns
user-bound HMAC credentials that expire after the configured interval; the
secret itself never leaves the server. Both clients request credentials when a
call starts and fall back to STUN if TURN is not configured or temporarily
unavailable. `/internal/config` reports whether TURN is configured without
exposing the secret.

The same four names also appear in `meetzo-web/.env.example`, because the web app
used to issue its own sessions through Next.js route handlers. On Cloudflare
Pages those handlers have no runtime: `meetzo-web/src/app/api/**` is dead in
production and `api.meetzo.online` is the only thing that signs tokens, reads
OTPs and stores push subscriptions. Keep the web copies only if you still run
`next dev` (or `next start`) against a Node runtime — otherwise the shared value
that matters is the one in `meetzo-server/.env`.

## Step 2: Configure the main Next.js app environment

Set these values on the web host (Cloudflare Pages → Settings → Environment variables, or the shell that runs `wrangler pages deploy`):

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

## Step 3: Deploy the web app (Cloudflare Pages)

`meetzo.online` is a Cloudflare Pages site serving the static export. Build and
deploy the export, not the SSR bundle:

```bash
bash tools/deploy-web.sh        # build + upload + deploy
```

**The GitHub integration is not a deploy.** The Pages project is connected to
`VelisArc/Meetzo` on `main`, and while that connection works it builds the
site on every push. It is also the quietest failure in this runbook: when the
Pages GitHub App is uninstalled, the repository is transferred, or a webhook
expires, **nothing fails**. `git push` succeeds, the CI badges go green, and
`meetzo.online` keeps serving the build from weeks ago. There is no error
anywhere, because the deploy never started.

So the deploy does not depend on that integration. `tools/deploy-web.sh`:

1. builds the export that actually ships (`npm run build:static`, which runs
   `eslint` first — a tree with a lint error never reaches the deploy),
2. checks that the export still holds 200+ pages across the locale roots,
3. uploads it to the deploy host,
4. runs `wrangler pages deploy` there, and
5. prints the deployment it made.

The build and the upload are deliberately on different hosts. A Pages static
export needs about 2 GB of RAM to build, which the API VM does not have; and
a single large upload from a workstation can stall on a filtered network and
time out the Pages API — which is what happened here, 1,500 files in and then
nothing. Building on the workstation and uploading from the VM keeps both
steps on a host that can do them.

The Cloudflare token is copied to the host once, mode 600, at
`/opt/meetzo/webdeploy/.cf-token`, and reused from there. The script also
accepts `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` in the environment,
and `SSH_KEY` / `SSH_TARGET` for the host.

Pages project settings, if you use the Git integration instead of deploying from
a terminal:

| field | value |
| --- | --- |
| Framework preset | Next.js |
| Build command | `npm --prefix meetzo-web run build:static` |
| Build output directory | `meetzo-web/out` |
| `NEXT_PUBLIC_API_URL` | `https://api.meetzo.online` |
| `NEXT_PUBLIC_SOCKET_URL` | `wss://api.meetzo.online/chat` |
| `NEXT_PUBLIC_SITE_URL` | `https://www.meetzo.online` |

**A failed export does not take the site down — it freezes it.** Pages keeps
serving the last successful build, so a broken commit looks like "nothing
happened" while production quietly stays weeks behind. Two cases found here:
`/support` used `headers()` through next-intl's `<Link>`, which
`output: "export"` forbids, and the old CI ran the SSR build — green pipeline,
dead deploy. `.github/workflows/web-ci.yml` now runs `build:static` and asserts
that `out/` holds 200+ HTML pages plus the expected locale roots, so a
prerender error fails the pipeline instead of the deploy. The same build is
also the production build, and `npm run build:static` runs `eslint
--max-warnings=0` before it, so a broken lint fails the pipeline *and* the
deploy.

## Step 4: Verification checklist

Run these checks after production deploy:

1. Open home page and account page.
2. Sign in with Firebase/Email OTP.
3. Open text chat and confirm search, match, next, and reconnect behavior.
4. Open video chat and confirm camera, match, disconnect recovery, and next flow.
5. Start identity verification and confirm face is fully visible in portrait preview.
6. Complete billing order creation and payment verification.
7. Confirm profile refresh after verification result.

## Checks that run from the repository

`npm run audit` is the gate to run before every deploy. It checks three things
that have each silently broken this platform before:

| command | what it proves |
| --- | --- |
| `npm run audit` | every `/api/...` the apps call exists on the server with the right method, every SQL statement matches a migrated table/column, and every env var the code reads is documented |
| `npm run audit:i18n` | each `t("…")` key resolves in all 20 locale files, and locale links use `@/i18n/navigation` instead of `next/link` |
| `npm run audit:contract` | the `UserProfile` the clients declare versus the columns the API actually reads and writes |
| `npm run test:quota` | the like/super-like/compliment quotas reset the way the plans say |

`npm run audit:env` alone prints the drift report (`tools/env-drift.cjs`). It
exits non-zero when a variable is read by code but missing from a project's
`.env.example` — that check exists because `scripts/generate-vapid.mjs` used to
tell operators to set `WEB_PUSH_SUBJECT` while every code path reads
`VAPID_SUBJECT`, so the VAPID contact stayed on its default forever, and because
the mobile template advertised roughly twenty server secrets that a native build
would have compiled into the shipped APK.

Maintenance commands (each needs the secrets from the matching `.env`):

```bash
npm run ops:scan-bots        # list accounts that look automated
npm run ops:cleanup-bots     # delete MEETZO_CLEANUP_UIDS (dry run without --confirm)
npm run ops:cleanup-storage  # drop R2 photos no profile references
npm run ops:cleanup-auth     # purge Firebase Auth users for a clean release
npm run ops:vapid            # mint a new Web Push key pair
```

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

### Building the signed release APK and AAB

```bash
cd meetzo-mobile
npm run build                      # the static export that actually ships
npx cap sync android
cd android
./gradlew assembleRelease bundleRelease
```

Signing material is read through `MEETZO_KEYSTORE_FILE`, `MEETZO_KEYSTORE_PASSWORD`,
`MEETZO_KEY_ALIAS` and `MEETZO_KEY_PASSWORD` (`android/app/build.gradle`): keep them
in `~/.gradle/gradle.properties` on the build machine — never in a file inside the
repository, which is why `android/.gitignore` now ignores `keystore.properties`,
`*.jks` and `*.keystore`.

The store is **PKCS12**, and Java's PKCS12 protects the private key with the *store*
password (`-keypasswd` is not even supported). A separate `-keypass` given at
creation time is silently ignored, so Gradle then dies on `:app:packageRelease` with
"Given final block not properly padded". Use the same value for
`MEETZO_KEY_PASSWORD` as for `MEETZO_KEYSTORE_PASSWORD`, locally and as a GitHub
Actions secret.

Outputs: `android/app/build/outputs/apk/release/app-release.apk` (installs directly)
and `android/app/build/outputs/bundle/release/app-release.aab` (what Play accepts).
The launcher icons come from `node tools/gen-android-icons.cjs`, which rebuilds every
density plus `meetzo-mobile/store/play-icon-512.png` from `meetzo-mobile/public/icon.png`
— run it whenever the brand mark changes, then rebuild. The store icon on the Play
listing is uploaded separately (Grow → Store presence → Main store listing →
High-resolution icon); the one inside the bundle is what the home screen uses.
A release build cannot replace a debug build — different signing certificate — so
`adb uninstall online.meetzo.app` first. Both files carry `versionCode`, which must
increase before any Play upload; `tools/deps-check.cjs` keeps `versionName` and the
rest of the release number in lockstep.

**Uninstalling is destructive in a way that is easy to miss.** Chat is end-to-end
encrypted with an RSA key pair whose private half lives in that install's
`localStorage`. `adb uninstall` (or Clear data) deletes it, and every message
wrapped for the old key was permanently unreadable on that device — the
conversation stayed readable on the other side, but the padlock bubbles never
opened. The thread now says "This message can't be opened on this device" instead
of pretending that is a privacy feature, and updates must go in with
`adb install -r <apk>`; the uninstall above is a one-time, explained step when
switching from a debug signature to the release one.

**The recovery path is `PUT/GET/DELETE /api/profile/e2ee-key-backup`.** The client
wraps its private key with AES-GCM under a PBKDF2-SHA-256 key derived from the
account password (210k iterations) and stores that envelope on the profile; the
password itself is never sent or stored, so the server holds something it cannot
open. Sync runs right after `ensureE2EEKeys` on any session that authenticated
with a password — sign-in, sign-up, reset, or a password change re-wraps it — and
restores when the device has no key but the account has a backup. Consequences to
keep in mind: an account with no password (Google/OTP only) has no backup until it
sets one, and a forgotten password recovered on a *different* device cannot open
the old envelope — that history stays locked, because the wrap key was the
password itself. Recovering on the device that still holds its key works, and the
next sync re-wraps it under the new password. `meetzo-server/scripts/test-e2ee-backup.ts`
(`npm run test:e2ee-backup`) covers the validator; the endpoints, the round trip
and the "generic profile write cannot touch this column" guard were proven against
a scratch database.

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

### Current state of the Meetzo-Exclusive project

Already done through the Firebase Management API (no console click needed):

- Android app registered: package `online.meetzo.app`,
  app id `1:167471672911:android:8a0d508c04d01ef0e8043a`
- `meetzo-mobile/android/app/google-services.json` replaced with the config that
  project generated (the previous `meetzo-21573` file is in git history)
- VM `FIREBASE_SERVICE_ACCOUNT` points at the same project, and the API logs
  `Firebase projects: meetzo-exclusive` on boot (`GET /internal/config` with
  `x-internal-secret` reports it too)

Two steps had to happen in the console, and both are now done:

1. **Authentication → Sign-in method → Google → Enable.** No service account can
   do this: the Identity Platform API answers 404 for it. The provider now reads
   as enabled, and its web client id is the same `default_web_client_id` the app
   uses.
2. **Project settings → Your Android app → SHA-1 and SHA-256.** Three SHA-1
   certificates and their SHA-256 pairs are registered against
   `online.meetzo.app`; a release built with a key that is not in that list still
   fails with `DEVELOPER_ERROR`/`NoCredentialException`.

`google-services.json` was re-downloaded after the fingerprints were added — the
previously committed copy still contained only the web client, without the
Android OAuth clients Credential Manager needs.

Existing installs keep `meetzo-21573` tokens until they update; put that project's
service account into `FIREBASE_SERVICE_ACCOUNT_EXTRA` so their Google sign-in and
notifications keep working in the meantime.

## Step 7: RevenueCat (Play Store / App Store purchases)

Without this, a store purchase moves money and grants nothing.

1. RevenueCat dashboard → **Integrations → Webhooks** → create a webhook:
   URL `https://api.meetzo.online/api/billing/revenuecat/webhook` (the `/webhook`
   suffix is part of the route — `/api/billing/revenuecat` is not registered),
   events **All events**, environment **Both** (sandbox events are what let a
   Play test purchase grant anything), and the secret in **Authorization header
   value**. Saving makes RevenueCat deliver a `PING`; the API answers it `200`
   when the two secrets agree, which is the fastest end-to-end proof.
2. On the VM `.env`:
   ```bash
   REVENUECAT_WEBHOOK_SECRET=<that secret>
   REVENUECAT_PLANS={"premium_weekly":"premium_weekly","premium_monthly":"premium_monthly","premium_yearly":"premium_yearly"}
   REVENUECAT_ALLOW_SANDBOX=true    # only while testing; false once real purchases exist
   ```
   Keys are RevenueCat product identifiers, values are plan ids from
   `meetzo-server/src/shared/billingPlans.ts`. **Keep the key identical to the
   plan id**: the app picks its package with `product.identifier === planId`
   (`meetzo-mobile/src/lib/iap.ts`), so a store id like `meetzo_premium_monthly`
   would show "This plan is not available in the store yet" while still being
   mapped server-side. An unmapped product is acknowledged and logged, never
   retried forever.
   The endpoint accepts either authentication RevenueCat can send: the HMAC
   header `X-RevenueCat-Webhook-Signature: v1=<hex>` or the legacy
   `Authorization: Bearer <secret>`.
2b. There is a second implementation of this webhook in
   `meetzo-web/src/app/api/billing/revenuecat`. It is dead in production: the web
   deploy is a Cloudflare Pages static export, so that route handler is never
   invoked. It reaches the same grants through `POST /api/internal/user/premium`
   when run under `next dev`. Configure **one** delivery
   URL in RevenueCat — pointing both at the same project would double-process
   events against two different ledgers. The API endpoint is preferred: it owns
   the database, needs no `INTERNAL_SECRET` hop, and dedupes on event id.
3. The app must set the RevenueCat `appUserID` to the Meetzo uid, or events
   arrive for a user the API cannot find (they are logged and skipped).
4. `curl -X POST https://api.meetzo.online/api/billing/revenuecat/webhook` with
   no signature returns `503` when unconfigured and `401` when configured —
   either way it proves the route is reachable without a session.

### Current state of Play Billing (2026-11-04)

**Done and verified:** RevenueCat project `Meetzo` with app `Meetzo Android`
(bundle `online.meetzo.app`), the Google service account linked (all three store
checks green after granting *View financial data, orders, and cancellation
survey responses* + *Manage orders and subscriptions* in Play Console), the
webhook created, and its `PING` delivery answered `200` by production — so the
server secret and RevenueCat's agree. `REVENUECAT_WEBHOOK_SECRET`,
`REVENUECAT_PLANS` and `REVENUECAT_ALLOW_SANDBOX=true` are in the VM `.env`
(secret generated on the box, never in chat or git).

**Pending, in order — nothing else can move until the first one finishes:**

1. **BillDesk / payments profile verification** (Google's payout + KYC partner
   for India). Personal info and bank details are submitted; the Video KYC call
   is the last step. Until the profile is verified, Play Console will not let a
   subscription product be created or activated, and the account banner says
   plainly that selling is blocked — this gates revenue, not just payouts.
2. **Base plans** in *Monetize → Products → Subscriptions*: product
   `meetzo_premium`, base plans `premium_weekly` ₹89 / `premium_monthly` ₹297 /
   `premium_yearly` ₹2970, available on the testing track so they read
   "In active testing". IDs must equal the plan ids (see item 2 above).
3. **RevenueCat product sync** (Products → Sync devices / automatic within
   minutes), then the `default` offering's packages must carry those same ids.
4. **Licence testing**: add the test Gmail to *Manage account → Licence
   testing*, install the internal/closed-track build that was compiled with
   `NEXT_PUBLIC_REVENUECAT_ANDROID_KEY`, buy the weekly plan, and confirm the
   webhook granted it (`plan_tier`, `premium_status`, `premium_expires_at`).
5. Only then: `REVENUECAT_ALLOW_SANDBOX=false` and a redeploy, so sandbox
   events stop granting real access.

The app also now has the **Manage subscription** entry
(`openStoreSubscriptionManagement` in `meetzo-mobile/src/lib/iap.ts`, shown on
the premium screen when the store is active). Google requires a paying user to
review and cancel a Play-billed subscription from inside the app, and the cancel
control only exists on Play's own page — the app must not build its own.

"Alternative billing" and "Billing choice" are deliberately **not** enrolled:
both need a registered business, extra declarations and the billing-choice API,
and neither is required to sell subscriptions through Play.

## Step 8: Payments — Razorpay, done (PayU removed)

PayU hosted checkout was removed on 2026-11-12. The web and mobile clients
checkout through **Razorpay** (web + webhook at `POST /api/billing/webhook`)
and **RevenueCat** (Play Store / App Store billing). There is no other
web gateway.

Historical purchases made over PayU are preserved: `payu_orders` and the
`provider='payu'` rows in `payments` remain in the ledger so refunds and
auditing of old transactions still work, and the admin screens still label
them as PayU.

The Razorpay flow is unchanged: create-order → checkout.js → verify-payment
+ the signature-verified webhook; fulfilment is idempotent per payment and
recorded in `payment_fulfillments`.

## Backups, restore drill and monitoring

The VM keeps three independent safety nets:

| Job | Schedule (UTC) | What it proves |
| --- | --- | --- |
| `meetzo-backup.timer` | daily 01:40 + up to 15 min | DB snapshot (online backup API), photo archive and `.env` copy, each re-opened and hashed by `scripts/backup.cjs` |
| `meetzo-verify-backup.timer` | Sunday 02:25 | copies the newest set to a temp dir, checks it against the manifest (SHA-256 + row counts + age), extracts photos and boots the real API against the restored DB |
| `meetzo-backup-check.timer` | daily 09:10 | notices a *missed* run or a deleted/corrupted artefact before retention prunes the last good copy |

All three have `OnFailure=meetzo-alert@…`, so a failure reaches
`OPS_ALERT_EMAIL` (or the `ADMIN_UIDS` mailboxes) instead of sitting in a
journal nobody reads. The units are versioned in
`meetzo-server/deploy/systemd/`; reinstall them on a rebuilt host with:

```bash
sudo bash tools/install-systemd.sh
RESTART_SERVICE=1 sudo bash tools/install-systemd.sh   # also restart the API
```

Manual checks:

```bash
cd /opt/meetzo/repo/meetzo-server
node scripts/check-backup.cjs     # freshness + hashes, no restore
node scripts/verify-backup.cjs    # full restore drill
node scripts/backup.cjs           # take a verified set now
```

`scripts/backup.cjs` retains 14 days but always keeps the three newest complete
sets (DB + photos + env). Set `BACKUP_OFFSITE_DIR=/mnt/…` to write and re-hash a
second copy on an attached volume; a copy on the same disk survives a bad
migration but not a lost VM.

To restore by hand, stop the service, copy the newest
`/opt/meetzo/backups/meetzo-<stamp>.db` to `DB_PATH`, restore the matching
`photos-<stamp>.tar.gz` and `env-<stamp>.env`, then start the service and run
`npm run smoke`.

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
- Web app as a Cloudflare Pages static export (`meetzo.online`)
- Android build via Capacitor 7 (`meetzo-mobile/android`)

Not release-ready:

- iOS (no `GoogleService-Info.plist`, no APNs key)
- Store billing end-to-end: the RevenueCat webhook exists and is verified, but no
  `REVENUECAT_PLANS` mapping or webhook secret is configured yet, so Play
  purchases are still acknowledged and ignored
- Google sign-in on a Meetzo-Exclusive build: the Android app is registered, but
  the provider is not enabled and no signing-certificate SHA keys are added
- Any Cloudflare Workers deployment — retired; `meetzo-server` is the backend
