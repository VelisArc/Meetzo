// Generates VAPID keys for the self-hosted Web Push notifications.
// Usage: node scripts/generate-vapid.mjs
import webpush from "web-push";

const keys = webpush.generateVAPIDKeys();

console.log("Add these to your environment (Vercel/`.env.local`):\n");
console.log(`NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY="${keys.publicKey}"`);
console.log(`WEB_PUSH_PRIVATE_KEY="${keys.privateKey}"`);
// VAPID_SUBJECT is the only name the push code reads (see
// meetzo-web/src/app/api/push/route.ts and meetzo-server/src/server/internal.ts).
// This used to print WEB_PUSH_SUBJECT, which nothing reads: whoever followed
// these instructions ended up with the hardcoded default contact address.
console.log(`VAPID_SUBJECT="mailto:no-reply@meetzo.online"`);
