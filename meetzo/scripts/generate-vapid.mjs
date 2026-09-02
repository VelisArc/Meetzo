// Generates VAPID keys for the self-hosted Web Push notifications.
// Usage: node scripts/generate-vapid.mjs
import webpush from "web-push";

const keys = webpush.generateVAPIDKeys();

console.log("Add these to your environment (Vercel/`.env.local`):\n");
console.log(`NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY="${keys.publicKey}"`);
console.log(`WEB_PUSH_PRIVATE_KEY="${keys.privateKey}"`);
console.log(`WEB_PUSH_SUBJECT="mailto:no-reply@meetzo.online"`);
