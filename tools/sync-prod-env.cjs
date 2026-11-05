// Copies the VM's production .env values into the local project .env files.
//
//   node tools/sync-prod-env.cjs <path-to-vm-server.env> [--dry-run]
//
// The VM only carries meetzo-server/.env — web builds on Cloudflare Pages and
// mobile builds on this machine — so this is how a local release build gets the
// same secrets the API is actually running with.
//
// Deliberate rules:
//  * Values are never printed. Only key names and actions are reported.
//  * Each target is backed up to <file>.pre-vm-sync before the first write.
//  * Server filesystem keys (DATA_DIR, DB_PATH, PHOTOS_DIR, MIGRATIONS_DIR) are
//    left alone: they point at /opt/meetzo on the VM and copying them here
//    breaks `npm run dev` on Windows without fixing anything.
//  * Client-only names are mapped from their server equivalents instead of
//    being skipped (PUBLIC_API_URL → NEXT_PUBLIC_API_URL, ADMIN_UIDS →
//    NEXT_PUBLIC_ADMIN_UIDS), because a release build embeds whatever these say.
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const src = process.argv[2];
const dryRun = process.argv.includes("--dry-run");
if (!src || !fs.existsSync(src)) {
  console.error("usage: node tools/sync-prod-env.cjs <vm-server.env> [--dry-run]");
  process.exit(1);
}

const SERVER_PATH_KEYS = new Set(["DATA_DIR", "DB_PATH", "PHOTOS_DIR", "MIGRATIONS_DIR"]);

// Keys a client build embeds or uses, taken straight from the server file.
const CLIENT_DIRECT = [
  "NEXT_PUBLIC_SITE_URL",
  "NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY",
  "NEXT_PUBLIC_RAZORPAY_KEY_ID",
  "WEB_PUSH_PRIVATE_KEY",
  "WEB_PUSH_SUBJECT",
  "VAPID_SUBJECT",
  "RAZORPAY_KEY_SECRET",
  "RAZORPAY_WEBHOOK_SECRET",
  "REVENUECAT_WEBHOOK_SECRET",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "GOOGLE_REDIRECT_URI",
  "RESEND_API_KEY",
  "RESEND_FROM",
  "OTP_FROM_EMAIL",
  "OTP_SECRET",
  "TELEGRAM_BOT_TOKEN",
  "TELEGRAM_WEBHOOK_SECRET",
  "INTERNAL_SECRET",
  "JWT_SECRET",
  "REFRESH_SECRET",
  "ADMIN_UIDS",
];

// Client name → server name, for keys the clients call something else.
const CLIENT_MAPPED = {
  NEXT_PUBLIC_API_URL: "PUBLIC_API_URL",
  NEXT_PUBLIC_SOCKET_URL: "PUBLIC_SOCKET_URL",
  NEXT_PUBLIC_ADMIN_UIDS: "ADMIN_UIDS",
};

// The server's GOOGLE_CLIENT_ID is the *web* OAuth client. meetzo-mobile reads
// no GOOGLE_* key at all — native Google sign-in is configured by
// google-services.json and verified server-side — so writing the web client id
// into the mobile file would only plant a value that looks like it matters and
// is wrong for Android.
const CLIENT_SKIP = {
  "meetzo-mobile": ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_REDIRECT_URI"],
};

function parse(text) {
  const map = new Map();
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (m) map.set(m[1], m[2]);
  }
  return map;
}

// Rewrite in place, keeping comments, blank lines and key order; new keys are
// appended at the end so the diff stays readable next time.
function applyTo(file, wanted) {
  const before = fs.readFileSync(file, "utf8");
  const existing = parse(before);
  const changed = [];
  const added = [];
  const skipped = [];

  const lines = before.split(/\r?\n/);
  const out = lines.map((line) => {
    const m = line.match(/^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/);
    if (!m) return line;
    const [, key, value] = m;
    if (!wanted.has(key)) return line;
    const next = wanted.get(key);
    if (value === next) return line;
    changed.push(key);
    return `${key}=${next}`;
  });

  for (const [key, value] of wanted) {
    if (existing.has(key)) continue;
    added.push(key);
    out.push(`${key}=${value}`);
  }
  for (const key of wanted.keys()) if (!existing.has(key) && !added.includes(key)) skipped.push(key);

  const report = { file: path.relative(ROOT, file), changed, added, skipped };
  if (!dryRun && (changed.length || added.length)) {
    const backup = `${file}.pre-vm-sync`;
    if (!fs.existsSync(backup)) fs.writeFileSync(backup, before);
    fs.writeFileSync(file, out.join("\n"));
  }
  return report;
}

const prod = parse(fs.readFileSync(src, "utf8"));
console.log(`production env read: ${prod.size} keys (values not shown)`);

const reports = [];

const serverWanted = new Map();
for (const [key, value] of prod) {
  if (SERVER_PATH_KEYS.has(key)) continue;
  serverWanted.set(key, value);
}
const serverFile = path.join(ROOT, "meetzo-server", ".env");
if (fs.existsSync(serverFile)) reports.push(applyTo(serverFile, serverWanted));

for (const project of ["meetzo-web", "meetzo-mobile"]) {
  const file = path.join(ROOT, project, ".env");
  if (!fs.existsSync(file)) continue;
  const skip = new Set(CLIENT_SKIP[project] || []);
  const wanted = new Map();
  for (const key of CLIENT_DIRECT) {
    if (prod.has(key) && !skip.has(key)) wanted.set(key, prod.get(key));
  }
  for (const [clientKey, serverKey] of Object.entries(CLIENT_MAPPED)) {
    if (prod.has(serverKey) && !skip.has(clientKey)) wanted.set(clientKey, prod.get(serverKey));
  }
  reports.push(applyTo(file, wanted));
  if (skip.size) console.log(`\n${project}: skipped ${[...skip].join(", ")} — see CLIENT_SKIP`);
}

let touched = 0;
for (const r of reports) {
  console.log(`\n${r.file}`);
  console.log(`  updated  ${r.changed.length ? r.changed.join(", ") : "— none —"}`);
  console.log(`  added    ${r.added.length ? r.added.join(", ") : "— none —"}`);
  if (r.skipped.length) console.log(`  skipped  ${r.skipped.join(", ")} (not in production file)`);
  touched += r.changed.length + r.added.length;
}
console.log(`\n${dryRun ? "[dry run] would write" : "written"}: ${touched} key updates across ${reports.length} files`);
console.log("filesystem keys left as-is on purpose: " + [...SERVER_PATH_KEYS].join(", "));
