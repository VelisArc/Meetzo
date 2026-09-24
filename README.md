# Meetzo Ecosystem

> Modern, real-time dating & social discovery platform across Web, Android, iOS, and Cloudflare Edge.

---

## 🏛️ System Architecture Overview

The repository is intentionally architected as two distinct client applications and a serverless edge backend. **Under no circumstances should these directories be merged, deleted, or conflated.**

```
Meetzo/
├── meetzo/             # 🌐 Web Application (Next.js SSR, Vercel deployment)
├── MeetzoApp/          # 📱 Native Mobile Application (Capacitor Android & iOS)
├── cloudflare/         # ⚡ Edge Backend (Cloudflare D1, R2, and Workers)
│   ├── api/            # REST API Worker (meetzo-api)
│   └── chat-worker.mjs # Real-time WebSocket Worker (meetzo-chat-edge, Durable Objects)
├── wrangler.toml       # Chat worker deploy config (used from repo root)
└── CHANGELOG.md        # Version history & release notes
```

---

## ⚠️ Critical AI Agent & Developer Rules

1. **NEVER Merge or Delete `meetzo` or `MeetzoApp`:**
   - `meetzo` is designed specifically for Web deployment (SSR, dynamic routes, Vercel).
   - `MeetzoApp` is designed specifically for Native Mobile deployment (Capacitor 7, Android Studio Gradle, iOS Xcode, static `output: "export"`).
   - Attempting to unify them breaks native mobile plugins or breaks server-side dynamic rendering.

2. **Mobile API Routing (`MeetzoApp`):**
   - In `MeetzoApp`, the frontend runs inside a local WebView (`capacitor://localhost`).
   - Relative fetch paths like `fetch("/api/otp/send")` will fail because there is no local Node.js server inside the phone.
   - Always route API requests via `getApiUrl("/api/...")` (from `@/lib/api`) so mobile requests resolve to `https://meetzo.online` or `NEXT_PUBLIC_API_URL`.

3. **Authentication Architecture:**
   - **Native Android / iOS:** Uses `@capacitor-firebase/authentication` for native Google and Phone authentication, exchanging tokens with the Firebase Web SDK.
   - **Web Browser:** Uses Firebase Web SDK (`signInWithPopup` / `signInWithEmailAndPassword`).
   - **Backend API:** Authenticates incoming requests via Firebase ID tokens verified against Cloudflare D1 profiles.

4. **Hardware GPS & Location Services:**
   - `MeetzoApp` utilizes `@capacitor/geolocation` to check if location permissions are granted AND if the device GPS / Location switch is turned ON.
   - If device GPS is disabled, users are prompted to turn ON Location in their phone's quick settings.

---

## 📦 Projects Breakdown

### 1. `meetzo` (Web Application)
* **Framework:** Next.js 15+ (App Router), React 19, Tailwind CSS
* **Internationalization:** `next-intl` (20+ languages)
* **Deployment Target:** Vercel / Node.js
* **Development:**
  ```bash
  cd meetzo
  npm run dev
  ```
* **Production Build:**
  ```bash
  cd meetzo
  npm run build
  ```

### 2. `MeetzoApp` (Native Mobile Application)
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
  cd MeetzoApp
  npm run build          # Builds static export into out/
  npx cap sync android   # Syncs web assets & plugins to Android
  cd android
  ./gradlew assembleDebug # Builds Android Debug APK
  ```
* **Output APK:** `MeetzoApp/android/app/build/outputs/apk/debug/app-debug.apk`

### 3. `cloudflare` (Serverless Edge Backend)
* **Workers:**
  * `meetzo-api` (`cloudflare/api/worker.ts`): REST API handling profiles, swipes, matches, photos (Cloudflare R2), and D1 SQLite.
  * `meetzo-chat-edge` (`cloudflare/chat-worker.mjs`, configured by the root `wrangler.toml`): Cloudflare Durable Objects WebSocket worker for real-time instant messaging, typing indicators, and presence.
* **Deployment:**
  ```bash
  # Deploy REST API Worker
  cd cloudflare/api
  npx wrangler deploy

  # Deploy Chat WebSocket Worker (back to repo root — uses the root wrangler.toml)
  cd ../..
  npx wrangler deploy
  ```

---

## 🔑 Environment Configuration

Both `meetzo` and `MeetzoApp` require a `.env` file containing:
* `NEXT_PUBLIC_SITE_URL`: Production apex site URL (e.g. `https://meetzo.online`).
* `NEXT_PUBLIC_API_URL`: Cloudflare API Worker URL (`https://meetzo-api.gamermanoj1432.workers.dev`).
* `NEXT_PUBLIC_SOCKET_URL`: WebSocket Worker URL (`wss://meetzo-chat-edge.gamermanoj1432.workers.dev/chat`).
* `NEXT_PUBLIC_FIREBASE_*`: Firebase Client configuration keys.

---

## 🏷️ Versioning
* Current Version: **v2.11.2**
* Refer to [`CHANGELOG.md`](./CHANGELOG.md) for full revision history.
