# Changelog

All notable changes to the Meetzo platform across Web, Mobile, and Edge are documented here.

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

## [1.5.0] - 2026-09-02
- Comprehensive backend and frontend upgrades across Cloudflare D1 and Razorpay billing.

## [1.0.0] - 2026-04-09
- Migrated default realtime deployment target from Render to Cloudflare Workers + Durable Objects.
- Added resilient browser websocket client with heartbeat and reconnect handling.
- Improved text and video chat recovery after transient realtime disconnects.
