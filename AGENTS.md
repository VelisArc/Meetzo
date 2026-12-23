# AGENTS.md — Architectural Guidelines for AI Assistants

This repository houses the Meetzo platform: **Web** (`meetzo-web/`), **native Android** (`meetzo-kotlin-android/`), and the **Hono/Node backend** (`meetzo-server/`) at `api.meetzo.online`.
As an AI Coding Assistant working on this codebase, you **MUST** strictly adhere to the following rules:

---

## 🗺️ Canonical project map (read this first)

| Directory | Status | What it is |
| --- | --- | --- |
| `meetzo-web/` | Active | Next.js web app, static export to Cloudflare Pages (`meetzo.online`). |
| `meetzo-kotlin-android/` | Active | **The Android app**: Kotlin + Jetpack Compose, built with Gradle. |
| `meetzo-server/` | Active | Hono/Node API, WebSocket chat, database migrations (`api.meetzo.online`). |
| `meetzo-mobile/` | **Retired / removed** | The old Next.js + Capacitor TypeScript app. It was rewritten as `meetzo-kotlin-android/` and no longer exists. |

**Never recreate `meetzo-mobile/`.** If a document, script, comment or audit still mentions `meetzo-mobile`, treat that reference as stale: fix it to point at `meetzo-kotlin-android/` when it concerns the Android app, or drop it when it only concerns the retired TypeScript client. Do not "upgrade" the web app while leaving the Android app behind: product changes that affect both clients must be considered for `meetzo-kotlin-android/` too. Legacy helper scripts that existed only for the old TypeScript app (for example `tools/localize-*.cjs`, `tools/ios-firebase-setup.cjs`, `tools/gen-android-icons.cjs`) are not part of the current product; do not run or extend them, and do not infer the app's structure from them.

---

## 🚫 CRITICAL: Keep client and server projects separate

1. **`meetzo-web/` is the Web Project:**
   - Ships as a **static export** (`npm run build:static`, i.e. `STATIC_EXPORT=true`) to **Cloudflare Pages** at `https://meetzo.online`.
   - Because it is a static export, `output: "export"` forbids `headers()`/`cookies()` during rendering and **`src/app/api/**` route handlers cannot run in production** — they answer 404 on `meetzo.online`. All API traffic goes to `https://api.meetzo.online` through `getApiUrl()` from `@/lib/api`.
   - `npm run build` (plain, SSR mode) is **not** the production build: it happily compiles route handlers and `headers()` usage that break the Pages deploy. Verify with `npm run web:build:static` before pushing web changes.
   - Never place Android/iOS native folders here.

2. **`meetzo-kotlin-android/` is the Android app:**
   - Native Kotlin + Jetpack Compose, Gradle build, package `online.meetzo.app`.
   - It talks to `meetzo-server/` over REST and the `/chat` WebSocket. Do not duplicate backend ownership inside the app.
   - Build from that directory with `./gradlew :app:assembleDebug` (PowerShell: `.\gradlew :app:assembleDebug`). APK: `meetzo-kotlin-android/app/build/outputs/apk/debug/app-debug.apk`.
   - Never add a second Android client, a Capacitor wrapper, or a TypeScript app inside this repository. There is exactly one Android app.

3. **`meetzo-server/` is the backend:**
   - Hono + Node 22, `better-sqlite3` (D1-compatible adapter), `ws` WebSocket server. Serves REST API + `/chat` WebSocket + internal server-to-server routes.
   - `npm run dev` for local dev; `npm run build` (esbuild → `dist/`) then `npm start` in production.
   - Migrations: `npm run migrate` (dev) / `node dist/migrate.mjs` (prod). `AUTO_MIGRATE=true` runs them on boot.
   - Internal routes require `INTERNAL_SECRET` via the `x-internal-secret` header.

---

## 📱 Android-specific development rules (`meetzo-kotlin-android/`)

1. **API endpoints are absolute.** The app runs on a phone, not next to a Node server. Use the Retrofit contracts in `app/src/main/java/online/meetzo/app/networking/apis/` and the configured `BuildConfig.API_URL` / socket URL. Never assume a relative `/api/...` path resolves.
2. **Authentication Flow on Android:**
   - Google sign-in uses Android Credential Manager in `app/src/main/java/online/meetzo/app/auth/GoogleSignInHelper.kt`, then sends Google's ID token to `POST /api/auth/google/native` (see `AuthApiService.googleNativeSignIn`).
   - Firebase may provide the web client ID resource, but Firebase Authentication must never create the Google login session or issue the token sent to Meetzo.
   - The web app's Google Cloud OAuth redirect is separate. `tools/auth-contract.cjs` guards the native flow in CI.
3. **GPS Location Status:**
   - Check both permissions and hardware status through the helpers in `app/src/main/java/online/meetzo/app/utils/` (`LocationHelper`, `GeoHelper`).
   - Distinguish between permission denied and device GPS toggled OFF.
4. **Building the APK:**
   ```bash
   cd meetzo-kotlin-android
   ./gradlew :app:assembleDebug
   ```

---

## 🌐 Web-specific development rules (`meetzo-web/`)

1. **Deployment:** `meetzo.online` is served by **Cloudflare Pages** from the static export in `meetzo-web/out`. Pushes to `main` touching `meetzo-web/**` trigger the `deploy-web` job in `.github/workflows/deploy.yml`, which runs `npm run typecheck` and `npm run build:static` (`eslint` + static export), verifies 200+ exported HTML pages, and uploads `meetzo-web/out` via Wrangler (the native Pages GitHub App integration is not relied upon). Similarly, pushes touching `meetzo-server/**` trigger `deploy-server` to run `tools/deploy-api.sh` on the Oracle VM.
2. **CORS:** Keep CORS consistent with the clients that call the API. The web origin is primary; `capacitor://localhost` only remains for old installed Capacitor builds until they are fully retired.

---

## Android CI

The GitHub Actions workflow compiles the debug Android app, runs `:app:testDebugUnitTest`, and packages an unsigned release bundle when Android sources or API contracts change. CI does not receive Firebase or release-signing credentials and does not publish an APK or AAB. Release signing and store delivery remain separate operations.

## Authentication ownership
Google sign-in always uses Google-issued credentials and Meetzo-owned sessions. The web app uses the Google Cloud OAuth redirect. Android uses Google Credential Manager through `GoogleSignInHelper.kt`, sends Google's ID token to `POST /api/auth/google/native`, and the backend validates it against Google's JWKS before creating a Meetzo session.

Firebase may provide the Google web-client ID resource through `google-services.json`, and Firebase may remain in separately approved verification features. **Firebase Authentication is never the Google login provider**: do not call `FirebaseAuthentication.signInWithGoogle`, create a Firebase user session, or replace Google's ID token with a Firebase ID token. The Android native login contract is enforced by `tools/auth-contract.cjs` in local audit and CI; update the contract and guard together only when the user intentionally changes authentication ownership.

## Chat content policy
New chat content, edits, media payloads and previews use plaintext application data carried over HTTPS. Do not add message encryption, device chat keys, key publication, or key-backup uploads. A narrowly scoped read-only legacy decoder may recover old ciphertext so the original sender can migrate their own history; it must not be used for new messages or shown as a lock/decryption feature. Keep the `content` database column canonical and mirror plaintext to `encrypted_content` only for rollback compatibility until the old-client rollout is retired. `tools/chat-contract.cjs` guards local outbox-before-send and server database-before-delivery ordering.
