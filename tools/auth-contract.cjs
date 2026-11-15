#!/usr/bin/env node
"use strict";

/**
 * Protects Google login ownership from accidental Firebase Auth regressions.
 * Native Android must exchange a Google Credential Manager ID token with the
 * Meetzo API; Firebase remains available only for unrelated verification.
 */
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");
const failures = [];
const requireText = (file, text, label = text) => {
  if (!read(file).includes(text)) failures.push(`${file}: missing ${label}`);
};

const mobileAuthPath = "meetzo-mobile/src/components/AuthProvider.tsx";
const nativePluginPath = "meetzo-mobile/android/app/src/main/java/online/meetzo/app/GoogleCloudAuthPlugin.java";
const mainActivityPath = "meetzo-mobile/android/app/src/main/java/online/meetzo/app/MainActivity.java";
const serverAuthPath = "meetzo-server/src/server/auth.ts";
const googleVerifierPath = "meetzo-server/src/firebase/googleIdToken.ts";

const mobileAuth = read(mobileAuthPath);
for (const text of [
  'registerPlugin<NativeGoogleAuthPlugin>("GoogleCloudAuth")',
  "NativeGoogleAuth.signIn()",
  'getApiUrl("/api/auth/google/native")',
]) requireText(mobileAuthPath, text);

for (const pattern of [
  /FirebaseAuthentication/i,
  /GoogleAuthProvider/i,
  /signInWithPopup\s*\(/,
  /signInWithRedirect\s*\(/,
  /signInWithCredential\s*\(/,
]) {
  if (pattern.test(mobileAuth)) failures.push(`${mobileAuthPath}: forbidden Firebase/web Google sign-in path ${pattern}`);
}

for (const text of [
  "androidx.credentials.CredentialManager",
  "GetSignInWithGoogleOption",
  "GoogleIdTokenCredential",
  '"default_web_client_id"',
  'result.put("idToken", idToken)',
]) requireText(nativePluginPath, text);
requireText(mainActivityPath, "registerPlugin(GoogleCloudAuthPlugin.class)");

const serverAuth = read(serverAuthPath);
const nativeHandlerStart = serverAuth.indexOf("export async function handleGoogleNative(");
const nativeHandlerEnd = serverAuth.indexOf("\nexport ", nativeHandlerStart + 1);
const nativeHandler = nativeHandlerStart >= 0
  ? serverAuth.slice(nativeHandlerStart, nativeHandlerEnd < 0 ? undefined : nativeHandlerEnd)
  : "";
if (!nativeHandler.includes("verifyGoogleIssuedIdToken")) {
  failures.push(`${serverAuthPath}: native login must verify Google's issued ID token`);
}
if (/verifyIdToken\s*\(|FirebaseAuthentication|firebase-admin/i.test(nativeHandler)) {
  failures.push(`${serverAuthPath}: native Google handler must not authenticate through Firebase`);
}
requireText(googleVerifierPath, "https://www.googleapis.com/oauth2/v3/certs", "Google's JWKS certificate endpoint");

if (failures.length) {
  console.error("Google authentication contract failed:");
  for (const failure of failures) console.error(`- ${failure}`);
  process.exitCode = 1;
} else {
  console.log("Google authentication contract OK: Android uses Credential Manager + Google's ID token; Meetzo owns the session.");
}
