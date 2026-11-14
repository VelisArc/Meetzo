# Meetzo Mobile — AI Guidelines for Mobile Development

`meetzo-mobile/` is the dedicated native mobile codebase for Meetzo (Android & iOS).

## Essential Rules:
1. **Never delete or merge this directory** into `meetzo-web/`.
2. **Always route API calls via `getApiUrl(path)`** from `@/lib/api`. Relative `/api/...` calls fail in WebView.
3. **Environment:** Keep `.env` present in `meetzo-mobile/` so that `NEXT_PUBLIC_*` variables are embedded at build time.
4. **Build Sequence:**
   ```bash
   npm run build
   npx cap sync android
   cd android && ./gradlew assembleDebug
   ```
5. **Native Plugins Installed:**
   - `@capacitor-firebase/authentication`
   - `@capacitor/geolocation`
   - `@capacitor/push-notifications`
   - `@capacitor/keyboard`
   - `@capacitor/app`

## Authentication ownership
Google sign-in uses Google Cloud OAuth and the Meetzo backend owns account sessions. Never use Firebase ID tokens or create Firebase Authentication sessions for Google sign-in. Firebase verification is separate from account authentication.

Android Google login uses the system browser with the existing Google Cloud Web OAuth client and backend callback, then returns through the registered Android URI scheme and exchanges a short-lived one-time handoff code plus a PKCE verifier for the Meetzo session. Do not require an Android OAuth client or signing SHA in Google Cloud for this flow. Never route Google login/signout through FirebaseAuthentication. Firebase plugins and Firebase SHA fingerprints may remain only for separately required verification features.
