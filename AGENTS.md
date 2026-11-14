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
   - Android Google sign-in uses the system browser and the existing Google Cloud Web OAuth client, then returns through Meetzo's registered Android URI scheme and exchanges a one-time handoff code for the backend session.
   - Do not require a Google Cloud Android OAuth client/signing SHA for this flow, and never call FirebaseAuthentication for Google sign-in.
   - Do not open Google OAuth inside the Android WebView (causes 403 `disallowed_useragent`).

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
Google sign-in uses Google Cloud OAuth and the Meetzo backend owns account sessions. Android uses the system browser with the GCP Web OAuth client and a short-lived one-time handoff; it does not use Firebase Authentication or require a GCP Android OAuth fingerprint. Firebase verification and other Firebase features are separate from account authentication.
