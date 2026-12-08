# Google sign-in contract

Meetzo owns application accounts and sessions. Google only verifies the identity used to start a Meetzo session.

## Android

1. `meetzo-kotlin-android/.../auth/GoogleSignInHelper.kt` uses Android Credential Manager and returns the ID token signed by Google.
2. `meetzo-kotlin-android/.../repository/AuthRepository.kt` sends that token through `AuthApiService.googleNativeSignIn` to `POST /api/auth/google/native`.
3. `handleGoogleNative` verifies the Google signature and accepted OAuth audience with Google's JWKS, then issues a Meetzo access/refresh token pair.

Firebase configuration may supply `default_web_client_id`, but Firebase Authentication must not be used for this sign-in. Do not create Firebase Auth sessions or send Firebase ID tokens to the native Google endpoint. Firebase-backed verification features are separate.

## Web

The web sign-in flow remains Google Cloud OAuth through the Meetzo backend. Do not route it through Firebase Authentication.

## Change control

The source policy is duplicated in the root `AGENTS.md` and the Android project conventions. `tools/auth-contract.cjs` checks the required native flow and rejects common Firebase Auth substitutions. It runs in the root `audit` command and the shared CI dependency job. Update implementation, this contract, the root `AGENTS.md` and the guard together only when authentication ownership is intentionally changed.
