# meetzo-web — AI Guidelines for Web Development

`meetzo-web/` is the dedicated web codebase for Meetzo (SSR & Next.js App Router for Vercel).

## Essential Rules:
1. **Never copy native mobile folders (`android/`, `ios/`) into this directory.** Native builds belong in `meetzo-mobile/`.
2. **API Routes:** Keep CORS open for `capacitor://localhost` so the mobile app can reach `/api/otp/*` endpoints.
3. **Build Command:**
   ```bash
   npm run build
   ```
