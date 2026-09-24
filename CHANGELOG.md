# Changelog

All notable changes to the Meetzo platform across Web, Mobile, and Edge are documented here.

## [2.11.2] - 2026-09-24

### Telegram Group Manager
- Bot-side group setup and config center, secure by design (admin-only DM flow).
- Announcement on add with admin-rights check.
- Universal group manager: moderation, captcha kicks, night-mode locks — dating-independent.

### Maintenance (metadata sync)
- Synchronized all version metadata to v2.11.2: root/`meetzo`/`MeetzoApp` `package.json` + lockfiles, Android `versionName`, iOS `MARKETING_VERSION`, SettingsSheet footer, README.
- Fixed MeetzoApp npm peer-dependency conflict (`firebase@12` vs `@capacitor-firebase/authentication@7` optional peer) via `MeetzoApp/.npmrc` (`legacy-peer-deps=true`).
- Removed stale duplicate chat-worker config `wrangler-chat.toml`; the root `wrangler.toml` is canonical.
- Updated `DEPLOYMENT.md` and READMEs to the real chat worker (`meetzo-chat-edge`, `/chat`, `/health`, repo-root deploy flow).
- Added missing `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` to both `.env.example` files (comment said "six" but only five were listed).
- Cleaned dead code flagged by ESLint in `telegramEngine.ts` / `telegramGroupEngine.ts` (lint is now warning-free).

## [2.11.1] - 2026-09-24
- fix(groups): announce on add with admin-rights check.

## [2.11.0] - 2026-09-24
- feat(groups): universal Telegram Group Manager (dating-independent).

## [2.10.1] - 2026-09-24
- fix(chat): Telegram notify carries message content on every offline message.

## [2.10.0] - 2026-09-23
- feat(chat): unified web / app / bot into one shared conversation.

## [2.9.12] - 2026-09-23
- feat(telegram): offline chat queue with auto-delivery on bot open.

## [2.9.11] - 2026-09-23
- feat(telegram): full A-Z country list with paged keyboard.

## [2.9.10] - 2026-09-23
- feat(telegram): country suggestions, GPS-country check, mandatory match filters.

## [2.9.9] - 2026-09-23
- feat(web): parity limits and premium gates.

## [2.9.8] - 2026-09-22
- feat(profile): language parity, age range, lifestyle tags, captions.

## [2.9.7] - 2026-09-22
- feat(telegram): link recovery, language onboarding step, reachability UX.

## [2.9.6] - 2026-09-22
- fix(chat): relay hardening, presence, onboarding checklist, PWA fix.

## [2.9.5] - 2026-09-22
- feat(telegram): in-bot match chat, back navigation, email registration.

## [2.9.4] - 2026-09-22
- feat(location): map-pin location selection.

## [2.9.3] - 2026-09-22
- feat(location): location choice UX improvements.

## [2.9.2] - 2026-09-22
- feat: manual location, premium ecosystem, mandatory onboarding parity.

## [2.9.1] - 2026-09-22
- fix(telegram): lifecycle fixes, matched UX, GPS accuracy.

## [2.9.0] - 2026-09-22
- feat(telegram): complete chat ecosystem inside the bot.

## [2.8.2] - 2026-09-22
- fix(worker): firebase-admin ESM crash (pin v12).

## [2.8.1] - 2026-09-22
- feat(telegram): bot backend live (D1 migration 0011 + worker deploy).

## [2.8.0] - 2026-09-22
- feat(telegram): pure chat bot (no Mini App).

## [2.7.0] - 2026-09-22
- feat(telegram): Bot + Mini App release.

## [2.6.1] - 2026-09-05
- fix(chat): use Zustand `activeMatch` to close the chat gap; fix OTP redirect (`www.meetzo.online`).

## [2.6.0] - 2026-09-05
- fix: chat UI gap, Connection Error grace period, Delete Account CORS, OTP CORS.

## [2.3.2] - 2026-09-03

### Security and reliability
- Enforced Firebase authentication on billing order creation and payment verification.
- Premium activation now requires a matching captured Razorpay payment and uses the verified order.
- Removed fallback secrets, hardcoded release-signing credentials, and arbitrary CORS origins.
- Protected public profile responses from exposing private coordinates and account fields.
- Added authenticated match authorization for realtime chat and made R2/account cleanup explicit and auditable.

### Mobile and platform
- Refined the native mobile visual system with touch-safe controls, app-style surfaces, rounded sheets, and safe-area-aware navigation.
- Fixed Capacitor API routing for admin and premium flows.
- Synchronized Web, Mobile, Android, iOS, and package metadata to version 2.3.2.

## [1.6.0] - 2026-09-03

### 📱 MeetzoApp (Native Mobile)
- **Recovered & Separated Native App Architecture:** Preserved `MeetzoApp/` as the dedicated native mobile codebase for Android and iOS.
- **Fixed Authentication & Relative API Routing:** Integrated `getApiUrl()` helper across `auth/page.tsx`, `SettingsSheet.tsx`, and `page.tsx` to ensure API calls from WebView (`capacitor://localhost`) route properly to `https://meetzo.online/api/...`.
- **Environment Bundling:** Embedded full `.env` configuration during static export (`NEXT_PUBLIC_FIREBASE_*`, `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SOCKET_URL`) to eliminate "Auth not configured" runtime errors.
- **Native Google Sign-In Hardening:** Implemented fallback ID token extraction via `FirebaseAuthentication.getIdToken()` and handled user cancellation gracefully without unhandled exceptions.
- **Onboarding Fixes:** Resolved "Looking For" and "Get Started" submission hang, added fallback language preferences, and handled blob image upload conversions for Cloudflare R2 storage.
- **GPS Permissions & Hardware Status Check:** Integrated `@capacitor/geolocation`, adding real-time detection of whether hardware GPS/Location services are toggled OFF on the device (`gps_off`), with automatic reverse geocoding to city and country.
- **Android Native Sync:** Synced all 5 native plugins: `@capacitor-firebase/authentication`, `@capacitor/geolocation`, `@capacitor/push-notifications`, `@capacitor/keyboard`, `@capacitor/app`.

### 🌐 meetzo (Web Application)
- **CORS Support for Mobile:** Added CORS headers (`Access-Control-Allow-Origin: *`, allowed headers and methods) and `OPTIONS` preflight handlers for `/api/otp/send` and `/api/otp/verify`.
- **Web App Decoupling:** Removed mobile native folders from `meetzo/` to maintain clean SSR and Vercel compatibility.

### 📚 Documentation & Architecture
- **Root `README.md` & `AGENTS.md`:** Created comprehensive architecture documentation and strict AI agent guidelines preventing future merges or deletions of `meetzo` and `MeetzoApp`.

---

## [1.7.0] - 2026-09-03
- Release v1.7.0 — complete D1 profile persistence and production Android build.

## [1.5.0] - 2026-09-02
- Comprehensive backend and frontend upgrades across Cloudflare D1 and Razorpay billing.

## [1.0.0] - 2026-04-09
- Migrated default realtime deployment target from Render to Cloudflare Workers + Durable Objects.
- Added resilient browser websocket client with heartbeat and reconnect handling.
- Improved text and video chat recovery after transient realtime disconnects.
