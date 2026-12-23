# Meetzo Ecosystem

> Modern, real-time dating & social discovery platform across Web, native Kotlin Android, and the Meetzo backend.

---

## 🏛️ Repository Layout

The repository keeps the web, native Android, and backend projects separate. **Under no circumstances should these directories be merged, deleted, or conflated.**

```
meetzo-web/            # 🌐 Web Application (Next.js static export on Cloudflare Pages — meetzo.online)
meetzo-kotlin-android/ # 🤖 Android Application (Kotlin + Jetpack Compose, Gradle)
meetzo-server/         # ⚙️ Backend (Hono + Node 22, SQLite/D1-style, WS chat) — api.meetzo.online
├── tools/             # Repo-wide utility scripts (i18n audits, parity checks)
└── CHANGELOG.md       # Version history & release notes
```

> **Backend Architecture:** `meetzo-server/` (Hono + Node 22 at `api.meetzo.online`) is the unified production backend for REST API, WebSocket chat, and database migrations.

> **Android app:** `meetzo-kotlin-android/` is the current and only Android client. `meetzo-mobile/` was the old Next.js + Capacitor TypeScript app; it was rewritten in Kotlin and removed. Do not recreate it or treat it as the app.

---

## ⚠️ Critical AI Agent & Developer Rules

1. **Keep the projects separate:**
   - `meetzo-web` is designed specifically for Web deployment: it ships as a static export to Cloudflare Pages, so `src/app/api/**` route handlers and `headers()` rendering are dev-only.
   - `meetzo-kotlin-android` is the native Android app (Kotlin, Compose, Gradle). It is not a web wrapper and has no Capacitor layer.
   - Attempting to unify them breaks the static web export or the native Android build.

2. **API Routing (`meetzo-kotlin-android`):**
   - The app runs on a phone, so relative `/api/...` paths do not resolve to a local server.
   - Use the Retrofit contracts in `meetzo-kotlin-android/app/src/main/java/online/meetzo/app/networking/apis/` and the configured `BuildConfig.API_URL` / socket URL.

3. **Authentication Architecture:**
   - Unified authentication uses **JWT access/refresh tokens** with an httpOnly cookie session against the Hono backend (`meetzo-server`).
   - `meetzo-server` issues and verifies tokens; the web and Android clients only decode, never verify secrets.
   - Android Google sign-in uses Credential Manager and sends Google's ID token to `POST /api/auth/google/native`. Firebase Authentication must never own the Meetzo login session.

4. **Hardware GPS & Location Services:**
   - The Android app checks whether location permission is granted AND whether the device GPS/Location switch is ON, through `LocationHelper` / `GeoHelper` in `meetzo-kotlin-android/app/src/main/java/online/meetzo/app/utils/`.
   - If device GPS is disabled, users are prompted to turn ON Location in their phone's quick settings.

---

## 📦 Projects Breakdown

### 1. `meetzo-web` (Web Application)
* **Framework:** Next.js 15+ (App Router), React 19, Tailwind CSS
* **Internationalization:** `next-intl` (20 languages)
* **Deployment Target:** Cloudflare Pages (static export); any Node host also works
* **Development:**
  ```bash
  cd meetzo-web
  npm run dev
  ```
* **Production Build:**
  ```bash
  cd meetzo-web
  npm run build:static   # the deployable static export
  ```

### 2. `meetzo-kotlin-android` (Android Application)
* **Framework:** Kotlin, Jetpack Compose, AndroidX Navigation, Hilt, Retrofit, Room
* **Authentication:** Android Credential Manager returns Google's ID token to the Meetzo API; Firebase Authentication does not own the login session.
* **Features:** Discovery, matches, activity, moments, profiles, chat and calls, meetups, events, community, relationship tools, safety, billing, settings and notifications.
* **Development & Build:**
  ```bash
  cd meetzo-kotlin-android
  .\gradlew :app:assembleDebug   # PowerShell
  # ./gradlew :app:assembleDebug  # bash
  ```
* **Build configuration:** Optional Firebase messaging/analytics values come from `../../keys/android/google-services.json` or `MEETZO_FIREBASE_*` environment variables. Release signing uses `MEETZO_KEYSTORE_FILE`, `MEETZO_KEYSTORE_PASSWORD`, `MEETZO_KEY_ALIAS`, and `MEETZO_KEY_PASSWORD`.
* **Output APK:** `meetzo-kotlin-android/app/build/outputs/apk/debug/app-debug.apk`
* See [`meetzo-kotlin-android/README.md`](./meetzo-kotlin-android/README.md) for the native module architecture and setup details.

### 3. `meetzo-server` (Backend API + Realtime)
* **Stack:** Hono on Node 22, `better-sqlite3` (D1-compatible adapter), `ws` WebSocket server
* **Surface:** REST API (profiles, swipes, matches, billing, OTP), internal server-to-server routes, and the `/chat` WebSocket endpoint
* **Development & Build:**
  ```bash
  cd meetzo-server
  npm install
  npm run dev              # tsx watch
  npm run typecheck        # tsc --noEmit
  npm run build            # esbuild -> dist/
  npm start                # node dist/index.mjs
  ```
* **Env:** see `meetzo-server/.env.example` / your local `meetzo-server/.env`
* **Webhook events:** see [`meetzo-server/WEBHOOKS.md`](./meetzo-server/WEBHOOKS.md) for event schemas, signed delivery headers, retry behavior, test delivery and dead-letter replay.

---

## 🔑 Environment Configuration

Every project ships an `.env.example` — copy it to `.env` and fill in production values.
`.env` files are gitignored in each project (never committed).

Required highlights (see `meetzo-web/.env.example` for the full contract):
* `NEXT_PUBLIC_SITE_URL`: Production apex site URL (e.g. `https://www.meetzo.online`).
* `NEXT_PUBLIC_API_URL`: Backend API origin (e.g. `https://api.meetzo.online`).
* `NEXT_PUBLIC_SOCKET_URL`: WebSocket URL (e.g. `wss://api.meetzo.online/chat`).
* `JWT_SECRET` / `REFRESH_SECRET` / `INTERNAL_SECRET`: REQUIRED, and must match across `meetzo-web` and `meetzo-server`.

---

## 🏷️ Versioning
* Current Version: **v2.35.7**
* One number across the root and project `package.json` files, each web/server client's `src/lib/version.ts`, and `meetzo-kotlin-android/app/build.gradle` (`versionName`). They had drifted before, so `/api/health`, the Play listing and the settings sheet each reported a different release. `node tools/deps-check.cjs` fails CI on any disagreement; `tools/deploy-api.sh` additionally compares the deployed API's `/api/health` against `APP_VERSION` on the host.
* Refer to [`CHANGELOG.md`](./CHANGELOG.md) for full revision history. Historical entries may still mention `meetzo-mobile`; that project is retired.

---

## ✅ Verification

Run the whole ecosystem check from the repository root:

```bash
npm run verify
```

It chains the type checks, web lint, the full repository audit
(route/schema/contract/env/dependency/i18n parity), and the runtime harnesses.
The deployable artifacts are checked separately:

```bash
npm run web:build:static   # the static export that actually ships
npm run mobile:android     # Gradle debug APK for the Android app
npm run mobile:test        # Android unit tests
```

A passing SSR-only web build is not enough: the static export is what ships.

---

## 🚀 CI & Auto-Deploy

* **CI Checks (`.github/workflows/web-ci.yml`):** Runs dependency/contract audits (`tools/deps-check.cjs`, `auth-contract.cjs`, `chat-contract.cjs`, `env-drift.cjs`), web lint + static export checks, Android debug compilation and JVM unit tests, unsigned release-bundle packaging, server behaviour suites, boot/schema probes, and backup/restore drills. Android CI uses no Firebase or release-signing credentials and does not publish store artifacts.
* **Auto-Deploy (`.github/workflows/deploy.yml`):** On every push to `main` (or manual `workflow_dispatch`), `deploy-web` builds and deploys `meetzo-web/out` to **Cloudflare Pages** (`meetzo-web`), and `deploy-server` type-checks/builds `meetzo-server` then SSHs into the **Oracle VM** to run `tools/deploy-api.sh` and verify `https://api.meetzo.online/readyz`.
* **Android Builds:** Native Android APKs/AABs are built locally with Gradle (`cd meetzo-kotlin-android && .\gradlew :app:assembleDebug` or `:app:bundleRelease`).
