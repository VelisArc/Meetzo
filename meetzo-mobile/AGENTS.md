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
   - `@capacitor/geolocation`
   - `@capacitor/push-notifications`
   - `@capacitor/keyboard`
   - `@capacitor/app`

## Authentication ownership
Google sign-in uses Google Cloud OAuth and the Meetzo backend owns account sessions. Never use Firebase ID tokens or create Firebase Authentication sessions for Google sign-in. Firebase verification is separate from account authentication.

Android Google login uses the native Google Credential Manager chooser via `GoogleCloudAuthPlugin`; it sends Google's ID token to `POST /api/auth/google/native`, where Google JWKS verification precedes Meetzo session creation. Firebase configuration may provide the web OAuth client ID resource, but Google login must never call FirebaseAuthentication, create a Firebase Auth session, or send a Firebase ID token. The web browser redirect remains a separate web-only flow. `tools/auth-contract.cjs` enforces this invariant in CI.

## Chat content policy
All new chat messages and edits use plaintext application content over HTTPS. Do not add message encryption, generate chat keys, publish profile keys, or upload key backups. Old encrypted rows may use the read-only recovery bridge to migrate a recoverable message authored by the signed-in sender; no lock or decrypt UI may be shown. The server's `content` column is canonical and `encrypted_content` is a temporary plaintext compatibility mirror.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
