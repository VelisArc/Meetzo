# AGENTS.md — Architectural Guidelines for AI Assistants

This repository houses the entire Meetzo platform: **Web**, **Mobile**, and the **Hono/Node backend** at `api.meetzo.online`.
As an AI Coding Assistant working on this codebase, you **MUST** strictly adhere to the following rules:

---

## 🚫 CRITICAL: DO NOT MERGE OR DELETE `meetzo-web` OR `meetzo-mobile`

1. **`meetzo-web/` is the Web Project:**
   - Ships as a **static export** (`npm run build:static`, i.e. `STATIC_EXPORT=true`) to **Cloudflare Pages** at `https://meetzo.online`.
   - Because it is a static export, `output: "export"` forbids `headers()`/`cookies()` during rendering and **`src/app/api/**` route handlers cannot run in production** — they answer 404 on `meetzo.online`. All API traffic goes to `https://api.meetzo.online` through `getApiUrl()` from `@/lib/api`.
   - `npm run build` (plain, SSR mode) is **not** the production build: it happily compiles route handlers and `headers()` usage that break the Pages deploy. Verify with `npm run web:build:static` before pushing web changes.
   - Never place Capacitor Android/iOS folders here.

2. **`meetzo-mobile/` is the Native Mobile Project:**
   - Runs as a hybrid native application powered by Capacitor 7.
   - Uses static export (`output: "export"` into `out/`).
   - Generates native Android APK/AAB (`meetzo-mobile/android`) and iOS app (`meetzo-mobile/ios`).
   - Must never be deleted or treated as "duplicate" or "outdated" code.

---

## 📱 Mobile-Specific Development Rules (`meetzo-mobile/`)

1. **API Endpoints Must Be Absolute:**
   - Because `meetzo-mobile` executes from `capacitor://localhost`, relative fetch calls like `fetch('/api/otp/send')` will fail.
   - ALWAYS use `getApiUrl(path)` from `@/lib/api` for any `/api/...` route so that the request resolves to `https://api.meetzo.online/api/...` or `NEXT_PUBLIC_API_URL`.

2. **Authentication Flow on Native:**
   - Android Google sign-in uses the native Credential Manager chooser in `GoogleCloudAuthPlugin`, then posts Google's ID token to `/api/auth/google/native` for Google-JWKS verification and a Meetzo session.
   - Firebase may provide the web client ID resource, but Firebase Authentication must never create the Google login session or issue the token sent to Meetzo.
   - The web app's Google Cloud OAuth redirect is separate. `tools/auth-contract.cjs` guards the native flow in CI.

3. **GPS Location Status:**
   - Always check both permissions and hardware status via `getAccuratePosition` in `@/lib/geo`.
   - Distinguish between permission denied and device GPS toggled OFF (`code === "gps_off"`).

4. **Building Android APK:**
   ```bash
   cd meetzo-mobile
   npm run build
   npx cap sync android
   cd android
   ./gradlew assembleDebug
   ```

---

## 🌐 Web-Specific Development Rules (`meetzo-web/`)

1. **Deployment:** `meetzo.online` is served by **Cloudflare Pages** from the static export in `meetzo-web/out`. A push to `main` does not upload it by itself — the Pages build has to succeed (`npm run web:build:static`) and the deploy comes from Pages; if that build throws a prerender error the site silently keeps serving the last good build.
2. **CORS:** Ensure the web app serves CORS consistently with the mobile app (visitors/`capacitor://localhost` call the same API).

---

## ⚙️ Backend (`meetzo-server/`)

1. Hono + Node 22, `better-sqlite3` (D1-compatible adapter), `ws` WebSocket server. Serves REST API + `/chat` WebSocket + internal server-to-server routes.
2. `npm run dev` for local dev; `npm run build` (esbuild → `dist/`) then `npm start` in production.
3. Migrations: `npm run migrate` (dev) / `node dist/migrate.mjs` (prod). `AUTO_MIGRATE=true` runs them on boot.
4. Internal routes require `INTERNAL_SECRET` via the `x-internal-secret` header.

## Authentication ownership
Google sign-in always uses Google-issued credentials and Meetzo-owned sessions. The web app uses the Google Cloud OAuth redirect. Android uses Google Credential Manager through `GoogleCloudAuthPlugin`, sends Google's ID token to `POST /api/auth/google/native`, and the backend validates it against Google's JWKS before creating a Meetzo session.

Firebase may provide the Google web-client ID resource through `google-services.json`, and Firebase may remain in separately approved verification features. **Firebase Authentication is never the Google login provider**: do not call `FirebaseAuthentication.signInWithGoogle`, create a Firebase user session, or replace Google's ID token with a Firebase ID token. The Android native login contract is enforced by `tools/auth-contract.cjs` in local audit and CI; update the contract and guard together only when the user intentionally changes authentication ownership.

## Chat content policy
New chat content, edits, media payloads and previews use plaintext application data carried over HTTPS. Do not add message encryption, device chat keys, key publication, or key-backup uploads. A narrowly scoped read-only legacy decoder may recover old ciphertext so the original sender can migrate their own history; it must not be used for new messages or shown as a lock/decryption feature. Keep the `content` database column canonical and mirror plaintext to `encrypted_content` only for rollback compatibility until the old-client rollout is retired. `tools/chat-contract.cjs` guards local outbox-before-send and server database-before-delivery ordering.
