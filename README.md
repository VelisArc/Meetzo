# Meetzo Ecosystem

> Modern, real-time dating & social discovery platform across Web, Android, iOS, and the Meetzo backend.

---

## 🏛️ Repository Layout

The repository is intentionally architected as **three distinct projects**. **Under no circumstances should these directories be merged, deleted, or conflated.**

```
meetzo-web/          # 🌐 Web Application (Next.js static export on Cloudflare Pages — meetzo.online)
meetzo-mobile/       # 📱 Native Mobile Application (Next.js static export + Capacitor 7)
meetzo-server/       # ⚙️ Backend (Hono + Node 22, SQLite/D1-style, WS chat) — api.meetzo.online
├── tools/           # Repo-wide utility scripts (i18n audits, parity checks)
└── CHANGELOG.md     # Version history & release notes
```

> **Backend Architecture:** `meetzo-server/` (Hono + Node 22 at `api.meetzo.online`) is the unified production backend for REST API, WebSocket chat, and database migrations.

---

## ⚠️ Critical AI Agent & Developer Rules

1. **NEVER Merge or Delete `meetzo-web` or `meetzo-mobile`:**
   - `meetzo-web` is designed specifically for Web deployment: it ships as a static export to Cloudflare Pages, so `src/app/api/**` route handlers and `headers()` rendering are dev-only.
   - `meetzo-mobile` is designed specifically for Native Mobile deployment (Capacitor 7, Android Studio Gradle, iOS Xcode, static `output: "export"`).
   - Attempting to unify them breaks native mobile plugins or breaks server-side dynamic rendering.

2. **Mobile API Routing (`meetzo-mobile`):**
   - In `meetzo-mobile`, the frontend runs inside a local WebView (`capacitor://localhost`).
   - Relative fetch paths like `fetch("/api/otp/send")` will fail because there is no local Node.js server inside the phone.
   - Always route API requests via `getApiUrl("/api/...")` (from `@/lib/api`) so mobile requests resolve to `https://api.meetzo.online` or `NEXT_PUBLIC_API_URL`.

3. **Authentication Architecture:**
   - Unified authentication uses **JWT access/refresh tokens** with an httpOnly cookie session against the Hono backend (`meetzo-server`).
   - `meetzo-server` issues and verifies tokens; the web & mobile clients only decode, never verify secrets.

4. **Hardware GPS & Location Services:**
   - `meetzo-mobile` utilizes `@capacitor/geolocation` to check if location permissions are granted AND if the device GPS / Location switch is turned ON.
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
  npm run build
  ```

### 2. `meetzo-mobile` (Native Mobile Application)
* **Framework:** Next.js (Static Export `out/`) + Capacitor 7
* **Native Platforms:** Android (Java/Kotlin, Gradle), iOS (Swift, CocoaPods)
* **Plugins:**
  * `@capacitor-firebase/authentication` (Native Google Auth)
  * `@capacitor/geolocation` (Pinpoint GPS & hardware status)
  * `@capacitor/push-notifications` (FCM push notifications)
  * `@capacitor/keyboard`
  * `@capacitor/app`
* **Development & Build:**
  ```bash
  cd meetzo-mobile
  npm run build          # Builds static export into out/
  npx cap sync android   # Syncs web assets & plugins to Android
  cd android
  ./gradlew assembleDebug # Builds Android Debug APK
  ```
* **Output APK:** `meetzo-mobile/android/app/build/outputs/apk/debug/app-debug.apk`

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
* `JWT_SECRET` / `REFRESH_SECRET` / `INTERNAL_SECRET`: REQUIRED, and must match across `meetzo-web`, `meetzo-mobile`, and `meetzo-server`.

---

## 🏷️ Versioning
* Current Version: **v2.32.1**
* One number, fifteen places: each `package.json` (and its lockfile), each client's `src/lib/version.ts`, `android/app/build.gradle` (`versionName`), and the iOS `MARKETING_VERSION`. They had drifted to 2.18.0 / 2.19.0 / 2.20.0 at the same time, so `/api/health`, the Play listing and the settings sheet each reported a different release. `node tools/deps-check.cjs` fails CI on any disagreement; `tools/deploy-api.sh` additionally compares the deployed API's `/api/health` against `APP_VERSION` on the host.
* Refer to [`CHANGELOG.md`](./CHANGELOG.md) for full revision history.

---

## ✅ Verification

Run the whole ecosystem check from the repository root:

```bash
npm run verify
```

It chains the three type checks, both linters, the full repository audit
(route/schema/contract/env/dependency/i18n parity), and all runtime harnesses
(`test:profile-location`, `test:quota`, `test:ecosystem`). The deployable
artifacts are checked separately with `npm run web:build:static` and
`npm run mobile:build` — the static export is what actually ships, so a
passing SSR-only build is not enough.
