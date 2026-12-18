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
  voiceIntroUrl: "managed by multipart POST/DELETE /api/profile/voice-intro; clients cannot set storage URLs",
  voiceIntroMime: "detected from the uploaded voice/video intro; clients cannot choose the stored MIME type",
  planId: "billing payload, not a profile column",
  razorpay_order_id: "billing verification payload, posted to /api/billing/verify",
  razorpay_payment_id: "billing verification payload, posted to /api/billing/verify",
  razorpay_signature: "billing verification payload, posted to /api/billing/verify",
  deletionRequestedAt: "server-owned deletion grace-window timestamp",
  deletionScheduledAt: "server-owned deletion scheduled erasure timestamp",
  // A derived field the mapper emits, not a profile column. Prompt answers are
  // written through PUT /api/profile/prompts (which owns its own validation,
  // limits and moderation), so a profile save that carries the old cached list
  // must not be able to resurrect an answer the member already removed.
  promptAnswers: "read-only: answers live in profile_prompt_answers, written via PUT /api/profile/prompts",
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
for (const app of ["meetzo-web"]) {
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

// Which keys does the UI actually send when it saves a profile? Answered by
// reading the save call sites, not by pattern-matching any object that looks
// like a payload: the previous collector grabbed `data = { … }` anywhere in a
// file that mentioned /api/profile, so a chat notification's `url` was reported
// as a profile field the API drops. A false failure in the audit chain is worse
// than a missing key, because then the whole chain gets ignored.
console.log("\n--- payload keys built by profile save call sites ---");

const SAVE_CALLS = /\b(?:updateProfile|updateProfileDb|saveProfile|createProfile)\s*\(/g;

function argumentsOf(src, open) {
  const args = [];
  let current = "";
  let depth = 0;
  for (let i = open + 1; i < src.length; i++) {
    const ch = src[i];
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") {
      if (depth === 0) { args.push(current); return args; }
      depth--;
    } else if (ch === "," && depth === 0) {
      args.push(current);
      current = "";
      continue;
    }
    current += ch;
  }
  args.push(current);
  return args;
}

function objectLiteralStartingAt(src, index) {
  let depth = 0;
  for (let i = index; i < src.length; i++) {
    const ch = src[i];
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) return src.slice(index, i + 1);
    }
  }
  return null;
}

// Keys written as `key: value`, plus shorthand `{ age, bio }`, one level deep.
function topLevelKeys(literal) {
  const keys = new Set();
  let depth = 0;
  let prev = "{";
  for (let i = 0; i < literal.length; i++) {
    const ch = literal[i];
    if (ch === "{" || ch === "[" || ch === "(") { depth++; prev = ch; continue; }
    if (ch === "}" || ch === "]" || ch === ")") { depth--; prev = ch; continue; }
    if (ch === "," || ch === ":") { prev = ch; continue; }
    if (/\s/.test(ch)) continue;
    if (ch === "/" && (literal[i + 1] === "/" || literal[i + 1] === "*")) {
      const nl = literal.indexOf("\n", i);
      i = nl === -1 ? literal.length : nl;
      continue;
    }
    if (ch === "`") {
      // A template literal can contain anything, including braces and colons.
      const end = literal.indexOf("`", i + 1);
      i = end === -1 ? literal.length : end;
      prev = "$";
      continue;
    }
    if (ch === "\"" || ch === "'") {
      const end = literal.indexOf(ch, i + 1);
      i = end === -1 ? literal.length : end;
      prev = "$";
      continue;
    }
    if (depth !== 1 || !/[A-Za-z_$]/.test(ch)) { prev = ch; continue; }
    const word = literal.slice(i).match(/^[A-Za-z_$][A-Za-z0-9_$]*/)[0];
    const rest = literal.slice(i + word.length);
    const asKey = /^\s*:/.test(rest) && prev !== "$";
    const shorthand = (prev === "{" || prev === ",") && !/^\s*[=!]/.test(rest);
    if (asKey || shorthand) keys.add(word);
    i += word.length - 1;
    prev = asKey ? ":" : "$";
  }
  return keys;
}

const seen = new Set();
for (const app of ["meetzo-web/src"]) {
  for (const f of walk(app)) {
    const src = fs.readFileSync(f, "utf8").replace(/^[ \t]*\/\/.*$/gm, "");
    for (const call of src.matchAll(SAVE_CALLS)) {
      const open = call.index + call[0].length - 1;
      const args = argumentsOf(src, open);
      const payload = (args[args.length - 1] || "").trim();
      if (payload.startsWith("{")) {
        const literal = objectLiteralStartingAt(payload, 0);
        if (literal) for (const k of topLevelKeys(literal)) seen.add(k);
        continue;
      }
      // Passed by name: `const updates = { … }; updateProfile(uid, updates)`.
      const name = payload.match(/^[A-Za-z_$][A-Za-z0-9_$]*$/)?.[0];
      if (!name) continue;
      const decl = new RegExp(`\\b(?:const|let|var)\\s+${name}\\s*(?::[^=]+)?=\\s*\\{`).exec(src);
      if (!decl) continue;
      const literal = objectLiteralStartingAt(src, decl.index + decl[0].length - 1);
      if (literal) for (const k of topLevelKeys(literal)) seen.add(k);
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
