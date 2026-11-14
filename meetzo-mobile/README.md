# Meetzo Mobile

Meetzo is an account-based dating & chat platform with swiping, end-to-end encrypted
1:1 chat, WebRTC audio/video calls, photo/video verification, and Razorpay premium billing.

This is the **native mobile application** (Android & iOS) for Meetzo. The web app lives in [`../meetzo-web`](../meetzo-web); the backend in [`../meetzo-server`](../meetzo-server).

## Architecture & Tech Stack

| Layer | Technology |
|---|---|
| Shell | Next.js 16 (static export `out/`) + Capacitor 7 |
| Native Platforms | Android (Gradle), iOS (CocoaPods) |
| Identity / Auth | Google Cloud OAuth + Meetzo backend custom JWT sessions; Firebase Auth is not used for Google sign-in |
| Backend | Hono + Node 22 (`meetzo-server/`, served at `https://api.meetzo.online`) |
| Realtime Chat & Signals | Native WebSockets (`wss://api.meetzo.online/chat`) |
| Calls & Media | WebRTC |
| Payments | Razorpay (subscriptions, consumable credits) + RevenueCat (native store IAP) |
| E2EE | Web Crypto API — RSA-OAEP (key wrap) + AES-GCM (content) |

## Local Development

```powershell
npm install
npm run dev            # http://localhost:3000 (browser preview)
```

## Building the Native App

```powershell
npm run build          # static export into out/
npx cap sync android   # sync web assets & plugins into android/
cd android
./gradlew assembleDebug
```

Output: `android/app/build/outputs/apk/debug/app-debug.apk`

## Deployment

The Android build is automated via GitHub Actions (`.github/workflows/android-build.yml`).
Set `NEXT_PUBLIC_API_URL` (and VAPID/Razorpay public keys) in `.env` before building — see `.env.example`.
