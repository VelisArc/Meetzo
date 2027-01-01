// Generate keys for initial setup or a coordinated rotation; never print secrets.
import webpush from "web-push";
import { writeFileSync } from "node:fs";
import { isAbsolute, basename } from "node:path";
const output = process.argv[2];
if (!output || !isAbsolute(output) || basename(output) !== ".env.vapid.local") {
  console.error("Provide an absolute path ending in .env.vapid.local in a private directory.");
  process.exitCode = 1;
} else {
  try {
    const keys = webpush.generateVAPIDKeys();
    const content = [
      'NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY="' + keys.publicKey + '"',
      'WEB_PUSH_PRIVATE_KEY="' + keys.privateKey + '"',
      'VAPID_SUBJECT="mailto:no-reply@meetzo.online"',
      "",
    ].join("\n");
    writeFileSync(output, content, { flag: "wx", mode: 0o600 });
    console.log("Created private VAPID environment file; never commit or upload it.");
  } catch {
    console.error("Could not create private key file. Check the path and whether it already exists.");
    process.exitCode = 1;
  }
}
