# AGENTS.md — Architectural Guidelines for AI Assistants

This repository houses the entire Meetzo Dating Platform across Web, Mobile, and Cloudflare Serverless Edge.
As an AI Coding Assistant working on this codebase, you **MUST** strictly adhere to the following rules:

---

## 🚫 CRITICAL: DO NOT MERGE OR DELETE `meetzo` OR `MeetzoApp`

1. **`meetzo/` is the Web Project:**
   - Runs with dynamic SSR and Next.js server features.
   - Deploys to Vercel at `https://meetzo.online`.
   - Never place Capacitor Android/iOS folders here.

2. **`MeetzoApp/` is the Native Mobile Project:**
   - Runs as a hybrid native application powered by Capacitor 7.
   - Uses static export (`output: "export"` into `out/`).
   - Generates native Android APK/AAB (`MeetzoApp/android`) and iOS app (`MeetzoApp/ios`).
   - Must never be deleted or treated as "duplicate" or "outdated" code.

---

## 📱 Mobile-Specific Development Rules (`MeetzoApp/`)

1. **API Endpoints Must Be Absolute:**
   - Because `MeetzoApp` executes from `capacitor://localhost`, relative fetch calls like `fetch('/api/otp/send')` will fail.
   - ALWAYS use `getApiUrl(path)` from `@/lib/api` for any `/api/...` route so that the request resolves to `https://meetzo.online/api/...` or `NEXT_PUBLIC_API_URL`.

2. **Authentication Flow on Native:**
   - Use `@capacitor-firebase/authentication` (`FirebaseAuthentication.signInWithGoogle`) for native Google sign-in.
   - Always extract the ID token and pass it to Firebase Web SDK via `signInWithCredential` so that the client SDK auth listener maintains state.
   - Do not open web popups on Android WebViews (causes `auth/popup-blocked` or 403 `disallowed_useragent`).

3. **GPS Location Status:**
   - Always check both permissions and hardware status via `getAccuratePosition` in `@/lib/geo`.
   - Distinguish between permission denied and device GPS toggled OFF (`code === "gps_off"`).

4. **Building Android APK:**
   ```bash
   cd MeetzoApp
   npm run build
   npx cap sync android
   cd android
   ./gradlew assembleDebug
   ```

---

## 🌐 Web-Specific Development Rules (`meetzo/`)

1. **Deployment:** Vercel automatically deploys commits to `main`.
2. **CORS:** Ensure Next.js API routes permit cross-origin requests from `capacitor://localhost` and `http://localhost`.

---

## ⚡ Cloudflare Workers (`cloudflare/`)

1. `cloudflare/api`: Deployed via `npx wrangler deploy` from `cloudflare/api`. Interacts with Cloudflare D1 Database and R2 storage.
2. `cloudflare/chat-worker.mjs` (config: root `wrangler.toml`): Deployed via `npx wrangler deploy` from the repo root. Manages real-time WebSocket connections and presence via Durable Objects.
