// Type-contract audit: what the clients declare/send vs what the API emits/accepts.
//
// TypeScript on the frontends cannot see the JSON the server actually returns —
// every response is `as`-cast — so a field renamed or dropped server-side
// compiles cleanly and shows up as an empty profile section or an undefined in
// the UI. Same story in reverse: a field the profile editor sends that is not
// in the server's allow-list is silently discarded on save.
//
// This checks both directions for the profile contract, the largest one.

const fs = require("fs");
const path = require("path");

const camelToSnake = (s) => s.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);

function readSetFrom(file, name) {
  const src = fs.readFileSync(file, "utf8");
  const re = new RegExp(`const ${name} = new Set\\(\\[([\\s\\S]*?)\\]\\)`, "m");
  const m = src.match(re);
  if (!m) return null;
  // Column lists in these Sets carry explanatory comments that quote names the
  // set deliberately excludes, so drop comment lines before parsing.
  const body = m[1]
    .split("\n")
    .filter((line) => !/^\s*(\/\/|\*|\/\*|--)/.test(line))
    .join("\n");
  return new Set([...body.matchAll(/["'`]([a-z_][a-z0-9_]*)["'`]/g)].map((x) => x[1]));
}

function readInterface(file, name) {
  const src = fs.readFileSync(file, "utf8");
  const start = src.search(new RegExp(`export interface ${name}\\b`));
  if (start === -1) return null;
  const open = src.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}") {
      depth--;
      if (depth === 0) {
        const body = src.slice(open + 1, i);
        const fields = [];
        for (const line of body.split("\n")) {
          const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\??\s*:/);
          if (m) fields.push(m[1]);
        }
        return { fields, text: body };
      }
    }
  }
  return null;
}

const COMMON = "meetzo-server/src/shared/common.ts";
const API = "meetzo-server/src/server/api.ts";

const writable = readSetFrom(COMMON, "PROFILE_COLUMNS");
const forbidden = readSetFrom(COMMON, "FORBIDDEN_PROFILE_WRITE_COLUMNS");

// Fields a client may carry or post that the profile write route is *supposed*
// to ignore. Without this list the audit cried wolf on every intentional case,
// so a genuine "the UI saves it and the server drops it" bug hid in the noise.
const SERVER_OWNED = new Map(Object.entries({
  email: "identity column, never client-writable",
  planTier: "billing owns it (POST /api/billing, revenuecat webhook)",
  premiumStatus: "billing owns it",
  premiumExpiresAt: "billing owns it",
  boostActive: "admin/billing owns it",
  boostExpiresAt: "admin/billing owns it",
  moderationStatus: "admin owns it",
  likesRemaining: "server-side quota — clients must not be able to top themselves up",
  dailyLikesReset: "server-side quota clock",
  superLikesRemaining: "server-side quota",
  superLikesReset: "server-side quota clock",
  complimentsRemaining: "server-side quota",
  updatedAt: "server timestamp",
  country: "no such column; the country lives inside `location`, which handleProfile validates",
  referredBy: "applied through POST /api/referral/apply, not a free-form write",
  verifiedPhoto: "set by the selfie upload + the guarded `verified` rule",
  telegramId: "written by the Telegram bot's internal route",
  telegramUsername: "written by the Telegram bot's internal route",
  telegramVisible: "toggled in the Telegram bot",
  planId: "billing payload, not a profile column",
  razorpay_order_id: "billing verification payload, posted to /api/billing/verify",
  razorpay_payment_id: "billing verification payload, posted to /api/billing/verify",
  razorpay_signature: "billing verification payload, posted to /api/billing/verify",
}));

let findings = 0;

// --- server-emitted profile keys -------------------------------------------
const apiSrc = fs.readFileSync(API, "utf8");
const mapperStart = apiSrc.indexOf("function mapProfileRow");
const mapperBody = apiSrc.slice(mapperStart, apiSrc.indexOf("// ---", mapperStart));
const emitted = new Set([
  ...mapperBody.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*:/gm).map((m) => m[1]),
  // Shorthand object keys — `notificationPrefs,` is emitted under exactly that
  // name, and missing it made the tool claim the API never returns it.
  ...mapperBody.matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*,\s*$/gm).map((m) => m[1]),
]);
const jsonFieldsMatch = apiSrc.match(/PROFILE_JSON_FIELDS\s*=\s*(?:new\s+Set\(\s*)?\[([^\]]*)\]/);
const jsonFields = jsonFieldsMatch
  ? [...jsonFieldsMatch[1].matchAll(/["'`]([A-Za-z_][A-Za-z0-9_]*)["'`]/g)].map((m) => m[1])
  : [];
jsonFields.forEach((f) => emitted.add(f));
// keys added after the base literal
for (const m of mapperBody.matchAll(/base\.([A-Za-z_][A-Za-z0-9_]*)\s*=/g)) emitted.add(m[1]);

const ownerOnly = new Set(
  [...mapperBody.matchAll(/if \(isOwnerOrAdmin\) base\.([A-Za-z_][A-Za-z0-9_]*)/g)].map((m) => m[1]),
);
// …and the same gate applied through a loop over a literal field list:
//   for (const field of ["email", …]) if (isOwnerOrAdmin) base[field] = …
for (const m of mapperBody.matchAll(/for \(const field of \[([^\]]*)\][^)]*\)\s*\{?\s*if \(isOwnerOrAdmin\) base\[field\]/g)) {
  for (const name of m[1].matchAll(/["'`]([A-Za-z_][A-Za-z0-9_]*)["'`]/g)) {
    emitted.add(name[1]);
    ownerOnly.add(name[1]);
  }
}

console.log(`server emits ${emitted.size} profile keys | writable columns ${writable ? writable.size : 0}`);

// --- client contract -------------------------------------------------------
for (const app of ["meetzo-web", "meetzo-mobile"]) {
  const iface = readInterface(`${app}/src/types/profile.ts`, "UserProfile");
  if (!iface) {
    console.log(`\n${app}: UserProfile interface not found`);
    continue;
  }
  const clientFields = iface.fields.filter((f) => f !== "uid");

  const notEmitted = clientFields.filter((f) => !emitted.has(f) && !ownerOnly.has(f));
  const extraEmitted = [...emitted].filter((k) => !clientFields.includes(k) && !["incognitoRaw", "updatedAt", "uid"].includes(k));
  findings += notEmitted.length + extraEmitted.length;

  console.log(`\n--- ${app} (UserProfile: ${clientFields.length} fields) ---`);
  console.log(
    notEmitted.length
      ? `READ MISMATCH — client declares fields the API never returns:\n  ${notEmitted.join(", ")}`
      : "Read contract OK: every UserProfile field is emitted by the API.",
  );
  console.log(
    extraEmitted.length
      ? `API returns fields the client type does not declare (unused or untyped):\n  ${extraEmitted.join(", ")}`
      : "No undeclared server fields.",
  );

  // Write direction: fields the profile editors can set.
  const editable = clientFields.filter(
    (f) => !["createdAt", "lastSeenAt", "distanceKm", "premiumExpiresAt", "boostExpiresAt"].includes(f),
  );
  const notWritable = editable.filter((f) => {
    const sk = camelToSnake(f);
    if (SERVER_OWNED.has(f)) return false;
    return !writable.has(sk) || forbidden.has(sk);
  });
  findings += notWritable.length;
  console.log(
    notWritable.length
      ? `WRITE MISMATCH — client sends fields the API drops with no documented reason:\n  ${notWritable.join(", ")}`
      : "Write contract OK: every unexplainable drop is accounted for.",
  );
}

// --- profile editors: the payload actually built in the UI ------------------
function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (["node_modules", ".next", "out", "android", "ios", ".git"].includes(e.name)) continue;
      walk(p, out);
    } else if (/\.(ts|tsx)$/.test(e.name)) out.push(p);
  }
  return out;
}

console.log("\n--- payload keys built by profile save call sites ---");
const seen = new Set();
for (const app of ["meetzo-web/src", "meetzo-mobile/src"]) {
  for (const f of walk(app)) {
    const src = fs.readFileSync(f, "utf8");
    if (!/saveProfile|\/api\/profile/.test(src)) continue;
    for (const m of src.matchAll(/\b(?:payload|data|body|updates)\s*[:=]\s*\{([\s\S]{0,900}?)\}/g)) {
      for (const k of m[1].matchAll(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*[,:]/gm)) seen.add(k[1]);
    }
  }
}
const dropped = [...seen].filter((f) => {
  const sk = camelToSnake(f);
  if (SERVER_OWNED.has(f)) return false;
  return !writable.has(sk) || forbidden.has(sk);
});
findings += dropped.length;
console.log(`collected ${seen.size} payload keys`);
console.log(
  dropped.length
    ? `DROPPED by the API with no documented reason:\n  ${dropped.sort().join(", ")}`
    : "Every payload key is either writable or a documented server-owned field.",
);

console.log(findings ? `\n${findings} contract issue(s)` : "\nContract clean");
process.exit(findings ? 1 : 0);
