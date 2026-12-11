# Meetzo Native Android

This is Meetzo's native Android client, written in Kotlin with Jetpack Compose. It is the current Android app (the retired `meetzo-mobile/` Next.js + Capacitor app was rewritten into this project), and it uses the existing `meetzo-server/` API and WebSocket service.

## Build

Requirements: JDK 17, Android SDK Platform 36, and network access for Gradle dependencies.

From this directory:

```powershell
.\gradlew :app:assembleDebug
```

The debug APK is written to `app/build/outputs/apk/debug/app-debug.apk`. The app targets `https://api.meetzo.online` and `wss://api.meetzo.online/chat` by default.

## Firebase and release signing

Firebase Messaging and Analytics are optional. The Gradle build reads the Android Firebase values from `../../keys/android/google-services.json` when that file exists. The values can also be provided through `MEETZO_FIREBASE_API_KEY`, `MEETZO_FIREBASE_APP_ID`, `MEETZO_FIREBASE_PROJECT_ID`, and `MEETZO_FIREBASE_SENDER_ID`. Do not commit Firebase configuration or release credentials to this module.

Release signing is enabled with `MEETZO_KEYSTORE_FILE`, `MEETZO_KEYSTORE_PASSWORD`, `MEETZO_KEY_ALIAS`, and `MEETZO_KEY_PASSWORD`.

With those variables set, run `.\gradlew :app:bundleRelease` to build the signed bundle at `app/build/outputs/bundle/release/app-release.aab`.

## Authentication ownership

Google sign-in uses Android Credential Manager to obtain a Google-issued ID token. The client sends that token to `POST /api/auth/google/native`; the Meetzo backend validates it and issues the Meetzo session. Firebase Authentication must not be used to create the login session or replace Google's token.

## App structure

- `ui/`: Compose navigation, screens, shared components, and theme.
- `viewmodel/`: lifecycle-aware screen state and actions.
- `repository/`: API access, local caching, and application-level flows.
- `networking/apis/`: typed REST contracts for the existing Meetzo API.
- `data/`: Room database entities, DAOs, and offline chat outbox.
- `socket/`: authenticated real-time chat and WebRTC signaling.
- `utils/`: secure storage, deep links, media, location, accessibility, and preferences.

The native client includes account access and onboarding, discovery and matching, activity and moments, profiles, chat and calls, meetups, events and check-in, community and mentorship, relationship and wellness tools, safety and trusted contacts, premium and purchases, referrals and gifts, privacy and data controls, notifications, and support/legal surfaces.

## Repository boundaries

The Kotlin client does not replace the web app or backend. Shared product behavior continues to use the existing Meetzo API. Keep the authentication and plaintext chat contracts in `../AGENTS.md` when changing native flows.
