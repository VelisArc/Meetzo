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
