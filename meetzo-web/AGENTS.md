# meetzo-web — AI Guidelines for Web Development

`meetzo-web/` is the dedicated web codebase for Meetzo (Next.js App Router, shipped as a **static export to Cloudflare Pages**).

## Essential Rules:
1. **Never copy native mobile folders (`android/`, `ios/`) into this directory.** The Android app is `meetzo-kotlin-android/`; it is a separate Gradle project. `meetzo-mobile/` is retired and must not be recreated.
2. **API Routes:** `src/app/api/**` cannot run on the Pages deploy — it answers 404 in production. Put new server logic in `meetzo-server`, and call it from the client through `getApiUrl()`. Keep CORS compatible with the clients that call the API (`capacitor://localhost` only for old Capacitor installs until they are retired).
3. **Build Commands:** `npm run build:static` is the deployable build (`STATIC_EXPORT=true`); plain `npm run build` only proves the SSR graph compiles.
   ```bash
   npm run build
   ```
