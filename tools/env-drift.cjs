#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Environment drift check.
//
// Every variable the code reads should appear in that project's .env.example,
// and every key an example advertises should actually be read. Both directions
// have bitten this repo: `node scripts/generate-vapid.mjs` told the operator to
// set WEB_PUSH_SUBJECT while the only name any code reads is VAPID_SUBJECT, so
// the VAPID contact silently stayed on its default; and meetzo-mobile/.env.example
// listed ~20 server secrets (JWT_SECRET, RAZORPAY_KEY_SECRET, TELEGRAM_BOT_TOKEN…)
// that the native app never reads — inviting someone to paste real credentials
// into a file that gets compiled into the shipped APK.
//
// Usage: node tools/env-drift.cjs   (also `npm run audit:env`)
//        Exits 1 when a variable the code reads is missing from its project
//        template; keys a template advertises but nothing reads are warnings.
// ---------------------------------------------------------------------------
const { execSync } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

const PROJECTS = ["meetzo-web", "meetzo-server"];

// Signal names and other UPPER_SNAKE literals that are never environment
// variables — the dynamic-access heuristic would otherwise call them
// undocumented.
const NOT_ENV_VARS = new Set([
  "SIGINT", "SIGTERM", "SIGHUP", "SIGUSR1", "SIGUSR2", "SIGBREAK",
  "HTTP", "HTTPS", "UTF8", "UTF8VN", "SHA256", "SHA1", "MD5", "GET", "POST", "PUT",
  "PATCH", "DELETE", "HEAD", "OPTIONS", "NONE", "DENY", "INFO", "WARN", "ERROR", "DEBUG",
  "TRACE", "FATAL", "OK", "TRUE", "FALSE", "NULL", "JSON", "BASE64", "HEX",
]);

// A key an operator would actually set:  `NAME=`
const SETTABLE_RE = /^\s*([A-Z][A-Z0-9_]{1,})\s*=/gm;
// A key the file only mentions (explained as belonging elsewhere): `# NAME=`
const MENTIONED_RE = /^\s*#\s*([A-Z][A-Z0-9_]{1,})\s*=/gm;

// Provided by the platform or the runtime, never something we should document.
const RUNTIME_VARS = new Set([
  "NODE_ENV", "CI", "VERCEL", "VERCEL_ENV", "VERCEL_URL", "VERCEL_REGION",
  "PORT", "PATH", "HOME", "SHELL", "PWD", "LANG", "TZ", "NODE_OPTIONS",
]);

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
}

function trackedFiles() {
  // Walk the working tree instead of git ls-files: new expansion modules are
  // untracked but their env reads are live.
  const out = [];
  const SKIP = new Set(["node_modules", ".git", ".next", "out", "dist", ".wrangler"]);
  (function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (SKIP.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      const rel = path.relative(ROOT, abs).replace(/\\/g, "/");
      if (entry.isDirectory()) walk(abs);
      else if (/\.(ts|tsx|js|mjs|cjs)$/.test(entry.name)) out.push(rel);
    }
  })(ROOT);
  return out;
}

const files = trackedFiles();
let undocumented = 0;
let stale = 0;

for (const project of PROJECTS) {
  const read = new Map();
  for (const file of files.filter((f) => f.startsWith(project + "/"))) {
    if (!/\.(ts|tsx|js|mjs|cjs)$/.test(file)) continue;
    if (/node_modules|next-env|\.next|\/out\/|\/dist\//.test(file)) continue;
    const abs = path.join(ROOT, file);
    if (!fs.existsSync(abs)) continue;
    let src;
    try { src = stripComments(fs.readFileSync(abs, "utf8")); } catch { continue; }
    for (const m of src.matchAll(/process\.env\.([A-Z0-9_]+)/g)) {
      if (!read.has(m[1])) read.set(m[1], []);
      read.get(m[1]).push(file);
    }
    for (const m of src.matchAll(/process\.env\s*\[\s*[A-Za-z_$][\w$]*\s*\]/g)) {
      // The file resolves names dynamically (config.ts `intEnv("PORT")`,
      // jwt.ts signing secrets), so treat every UPPER_SNAKE string literal in
      // it as a variable the project can read. Otherwise the checker reports
      // those documented keys as dead.
      for (const lit of src.matchAll(/["'`]([A-Z][A-Z0-9_]{2,})["'`]/g)) {
        if (!read.has(lit[1])) read.set(lit[1], []);
        read.get(lit[1]).push(file + " (dynamic)");
      }
      break;
    }
  }

  const exampleRel = path.join(project, ".env.example");
  const examplePath = path.join(ROOT, exampleRel);
  // Raw text, deliberately: a `# NAME=` line is the file saying "this belongs to
  // another project", which is documentation without being something to set.
  const exampleRaw = fs.existsSync(examplePath) ? fs.readFileSync(examplePath, "utf8") : "";
  const settable = [...exampleRaw.matchAll(SETTABLE_RE)].map((m) => m[1]);
  const mentioned = new Set([...settable, ...[...exampleRaw.matchAll(MENTIONED_RE)].map((m) => m[1])]);
  const settableSet = new Set(settable);

  for (const key of [...read.keys()]) if (NOT_ENV_VARS.has(key)) read.delete(key);

  const missing = [...read.keys()].filter((k) => !mentioned.has(k) && !RUNTIME_VARS.has(k)).sort();
  const unread = settable.filter((k) => !read.has(k));

  console.log(`\n### ${project}: ${read.size} vars read, ${settable.length} settable keys documented`);
  if (missing.length === 0) {
    console.log("  undocumented: none");
  } else {
    for (const key of missing) {
      const where = [...new Set(read.get(key).map((f) => f.slice(project.length + 1)))].slice(0, 2).join(", ");
      console.log(`  UNDOCUMENTED  ${key.padEnd(34)} read by ${where}`);
    }
    undocumented += missing.length;
  }
  if (unread.length === 0) {
    console.log("  documented-but-unread: none");
  } else {
    for (const key of unread) {
      console.log(`  stale?        ${key.padEnd(34)} in ${exampleRel} but this project never reads it`);
    }
    stale += unread.length;
  }
}

console.log(`\n${"=".repeat(68)}`);
console.log(`env-drift: ${undocumented} undocumented var(s), ${stale} stale example key(s)`);
if (undocumented > 0) {
  console.log("Add each missing key to its project .env.example (with a comment saying");
  console.log("what breaks when it is absent). Stale keys are reported as warnings only");
  console.log("because some are intentional aliases or optional overrides.");
  process.exit(1);
}
