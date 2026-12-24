#!/usr/bin/env node
// ---------------------------------------------------------------------------
// Dependency integrity check.
//
// Two failure classes this repo has actually hit:
//
//  1. A script imports a package the project never declared. It works locally
//     because some other project's install left it in a shared node_modules,
//     and the tool dies with ERR_MODULE_NOT_FOUND for everyone else. Found:
//     meetzo-mobile/scripts/cleanup-firebase-auth.mjs importing firebase-admin.
//
//  2. package.json's range and package-lock.json's pinned version disagree.
//     `npm ci` then refuses before running a single step — which is exactly how
//     "Web & Mobile CI" died 7 seconds in with
//     "Invalid: lock file's jose@4.15.9 does not satisfy jose@5.10.0", because
//     the bump was made in the manifest and nobody ran npm install again.
//
//  3. The release number, repeated in fourteen places, disagrees with itself.
//     Checked as well, because "/api/health says 2.20.0, the APK says 2.20.0 and
//     the settings sheet says 2.18.0" is three answers to one question.
//
// Usage: node tools/deps-check.cjs   (also `npm run audit:deps`)
//        Exits 1 on any undeclared import or lockfile mismatch.
// ---------------------------------------------------------------------------
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const PROJECTS = ["meetzo-web", "meetzo-server"];

const NODE_BUILTINS = new Set([
  "fs", "path", "url", "crypto", "os", "http", "https", "net", "tls", "dns",
  "child_process", "util", "stream", "zlib", "buffer", "events", "assert",
  "tty", "querystring", "module", "worker_threads", "readline", "string_decoder",
  "process", "perf_hooks", "timers", "v8", "vm",
]);

function stripComments(src) {
  return src.replace(/\/\*[\s\S]*?\*\//g, " ").replace(/^\s*\/\/.*$/gm, " ");
}

// Blank out template literals. Generated-code samples live inside them (the
// developer platform's JS/Go/Python SDK snippets in developerPlatform.ts,
// for instance): a Go sample's `import ("context" ...)` block or a JS
// sample's `from "@meetzo/sdk"` is text this server serves to clients, not
// an import this project makes. Scanning it verbatim reports phantom
// undeclared dependencies. Real imports never occur inside a template
// literal, so replacing the whole span (newlines kept, so line numbers in
// later diagnostics stay honest) cannot hide a genuine one. Regular '…'
// and "…" strings are copied verbatim — import specifiers live in those.
function stripTemplateLiterals(src) {
  let out = "";
  let i = 0;
  const blank = (ch) => (ch === "\n" ? "\n" : " ");
  // Consume a '…' or "…" string starting at i; returns it verbatim.
  const takeString = () => {
    const quote = src[i];
    let s = src[i++];
    while (i < src.length && src[i] !== quote) {
      if (src[i] === "\\") { s += src.slice(i, i + 2); i += 2; continue; }
      if (src[i] === "\n") break; // unterminated: bail, keep the newline for outer loop
      s += src[i++];
    }
    if (i < src.length && src[i] === quote) s += src[i++];
    return s;
  };
  while (i < src.length) {
    const ch = src[i];
    if (ch === "/" && src[i + 1] === "/") { // line comment: copy to newline
      const nl = src.indexOf("\n", i);
      const end = nl === -1 ? src.length : nl;
      out += src.slice(i, end); i = end; continue;
    }
    if (ch === "/" && src[i + 1] === "*") { // block comment: copy verbatim
      const end = src.indexOf("*/", i + 2);
      const stop = end === -1 ? src.length : end + 2;
      out += src.slice(i, stop); i = stop; continue;
    }
    if (ch === "'" || ch === '"') { out += takeString(); continue; }
    if (ch === "`") {
      // Template literal: blank until the closing backtick, tracking
      // ${ … } substitutions (which may nest strings/templates/braces).
      out += " "; i++;
      let depth = 0;
      while (i < src.length) {
        const c = src[i];
        if (depth === 0) {
          if (c === "\\") { out += blank(src[i]) + blank(src[i + 1] || ""); i += 2; continue; }
          if (c === "`") { out += " "; i++; break; }
          if (c === "$" && src[i + 1] === "{") { out += "  "; i += 2; depth = 1; continue; }
          out += blank(c); i++; continue;
        }
        // Inside ${ … }: only structure matters — find matching }.
        if (c === "'" || c === '"') { const s = takeString(); out += s.replace(/[^\n]/g, " "); continue; }
        if (c === "`") { // nested template: blank it recursively-ish
          out += " "; i++;
          while (i < src.length && src[i] !== "`") { if (src[i] === "\\") i++; out += blank(src[i] || ""); i++; }
          if (i < src.length) { out += " "; i++; }
          continue;
        }
        if (c === "{") depth++;
        else if (c === "}") depth--;
        out += blank(c); i++;
      }
      continue;
    }
    out += ch; i++;
  }
  return out;
}

function walkFiles(dir, out) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (["node_modules", ".next", "out", "dist", "data", "ios", "android"].includes(entry.name)) continue;
    const p = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(p, out);
    else if (/\.(mjs|cjs|js|jsx|ts|tsx)$/.test(entry.name) && !entry.name.endsWith(".d.ts")) out.push(p);
  }
}

function bareName(spec) {
  if (!spec || spec.startsWith(".") || spec.startsWith("@/") || spec.startsWith("node:")) return null;
  return spec.startsWith("@") ? spec.split("/").slice(0, 2).join("/") : spec.split("/")[0];
}

// "4.15.9" satisfies "^5.9.6"? Only the parts the range actually constrain.
function rangeSatisfied(range, version) {
  if (!range || !version) return false;
  if (/^(workspace|file|link|git|github|npm):/i.test(range)) return true;
  if (range === "*" || range === "latest") return true;
  // [0] is the whole match: the pattern has three capture groups, so [1] would
  // be just the major number and every comparison below would go to NaN.
  const want = (range.match(/\d+\.\d+\.\d+/) || [])[0];
  if (!want) return true;
  const [wMaj, wMin] = want.split(".").map((n) => Number(n));
  const [vMaj, vMin] = version.split(".").map((n) => Number(n));
  const numeric = [wMaj, wMin, vMaj, vMin];
  if (numeric.some((n) => !Number.isFinite(n))) return true;
  if (range.startsWith("^")) {
    if (vMaj !== wMaj) return false;
    // Caret on 0.x pins the minor the way a tilde does.
    return wMaj > 0 ? vMin >= wMin : vMin === wMin;
  }
  if (range.startsWith("~")) return vMaj === wMaj && vMin === wMin;
  if (/^\d/.test(range.trim())) return version === want;
  return true; // >=, x-ranges, || lists: not worth re-implementing here
}

let problems = 0;

for (const project of PROJECTS) {
  const base = path.join(ROOT, project);
  const pkgPath = path.join(base, "package.json");
  if (!fs.existsSync(pkgPath)) continue;
  const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
  const declared = { ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}), ...(pkg.optionalDependencies || {}) };

  const lockPath = path.join(base, "package-lock.json");
  const lock = fs.existsSync(lockPath)
    ? JSON.parse(fs.readFileSync(lockPath, "utf8")).packages || {}
    : null;

  console.log(`\n### ${project}`);
  if (!lock) {
    console.log("  NO package-lock.json — CI cannot run a reproducible npm ci");
    problems++;
  }

  // --- 1. imported but undeclared ------------------------------------------
  const files = [];
  for (const dir of ["src", "scripts"]) walkFiles(path.join(base, dir), files);
  const imports = new Map();
  for (const file of files) {
    const src = stripComments(stripTemplateLiterals(fs.readFileSync(file, "utf8")));
    const specs = [
      ...[...src.matchAll(/(?:from\s*|import\s*\(\s*)["']([^"']+)["']/g)].map((m) => m[1]),
      ...[...src.matchAll(/require\s*\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]),
      ...[...src.matchAll(/["']([a-z@][^"']*\/[a-z0-9-]+)["']\s*\)/g)].map((m) => m[1]).filter(() => false),
    ];
    for (const spec of specs) {
      const name = bareName(spec);
      if (!name || NODE_BUILTINS.has(name)) continue;
      // Only thing that looks like an npm package: an optional @scope, then a
      // lowercase name. Skips type import paths, URLs and stray string literals.
      if (!/^(@[a-z0-9-]+\/[a-z0-9._-]+|[a-z][a-z0-9._-]*)$/.test(name)) continue;
      if (declared[name]) continue;
      if (!imports.has(name)) imports.set(name, []);
      imports.get(name).push(path.relative(ROOT, file));
    }
  }
  for (const [name, where] of imports) {
    console.log(`  UNDECLARED IMPORT: ${name}`);
    console.log(`     used by ${[...new Set(where)].slice(0, 3).join(", ")}`);
    console.log(`     -> add it to ${project}/package.json, or move the code to the project that already depends on it`);
    problems++;
  }

  // --- 2. manifest vs lock --------------------------------------------------
  const mismatched = [];
  for (const [name, range] of Object.entries(declared)) {
    const entry = lock ? lock[`node_modules/${name}`] : null;
    if (!entry) { mismatched.push([name, range, "missing from lockfile"]); continue; }
    if (!rangeSatisfied(range, entry.version)) mismatched.push([name, range, entry.version]);
  }
  if (mismatched.length) {
    console.log(`  LOCKFILE OUT OF SYNC (${mismatched.length}) — npm ci will refuse to install:`);
    for (const [name, range, locked] of mismatched) console.log(`     ${name}: package.json wants ${range}, lock has ${locked}`);
    console.log(`     -> run: npm install --package-lock-only --legacy-peer-deps (in ${project})`);
    problems += mismatched.length;
  }

  if (!imports.size && !mismatched.length) {
    console.log(`  ${Object.keys(declared).length} declared deps: all imported packages declared, lockfile consistent`);
  }
}

console.log(`\n### Release version`);

// The release number is written down in more places than anyone remembers:
// the root, web and server package.json files, each package-lock.json root
// field and packages[""].version, the web client's src/lib/version.ts, the
// server's APP_VERSION template and Android's versionName. The root lockfile
// used to be omitted here, allowing npm install at the root to retain an old
// package version unnoticed. They had
// drifted to 2.18.0 (clients), 2.19.0 (manifests) and 2.20.0 (the APK and the
// API host) at the same time, so "which version is live" had three answers
// depending on where you looked. Everything inside the repository must carry
// one number; a host can still override what /api/health reports through
// APP_VERSION, which is the only reason that env key exists.
{
  const found = [];
  const readText = (rel) => {
    const abs = path.join(ROOT, rel);
    return fs.existsSync(abs) ? fs.readFileSync(abs, "utf8") : null;
  };
  const add = (rel, value) => { if (value) found.push([rel, value]); };

  for (const rel of ["package.json", ...PROJECTS.map((p) => `${p}/package.json`)]) {
    const src = readText(rel);
    if (src) add(rel, (JSON.parse(src).version || "").trim());
  }
  for (const rel of ["package-lock.json", ...PROJECTS.map((p) => `${p}/package-lock.json`)]) {
    const src = readText(rel);
    if (!src) continue;
    const lock = JSON.parse(src);
    add(`${rel} (root)`, lock.version);
    add(`${rel} (packages[""])`, lock.packages && lock.packages[""] && lock.packages[""].version);
  }
  for (const rel of PROJECTS.map((p) => `${p}/src/lib/version.ts`)) {
    const src = readText(rel);
    if (src) add(rel, (src.match(/APP_VERSION\s*=\s*["']([^"']+)["']/) || [])[1]);
  }
  // The operator template is copied to new hosts; a stale APP_VERSION there
  // makes /api/health advertise a version the build is not.
  const envExample = readText("meetzo-server/.env.example");
  if (envExample) add("meetzo-server/.env.example APP_VERSION", (envExample.match(/^APP_VERSION=([\d.]+)/m) || [])[1]);
  const gradle = readText("meetzo-kotlin-android/app/build.gradle");
  if (gradle) add("meetzo-kotlin-android/app/build.gradle", (gradle.match(/versionName\s+"([^"]+)"/) || [])[1]);

  const byVersion = new Map();
  for (const [where, value] of found) {
    if (!byVersion.has(value)) byVersion.set(value, []);
    byVersion.get(value).push(where);
  }
  if (byVersion.size === 1) {
    console.log(`  ${found.length} places, all ${found[0][1]}`);
  } else {
    // The majority number is the one to keep: a single stale file is usually
    // the accident, a single fresh file is the release that forgot the rest.
    const [keep, keepWhere] = [...byVersion.entries()].sort((a, b) => b[1].length - a[1].length)[0];
    console.log(`  VERSION DRIFT: ${byVersion.size} different release numbers in one repository`);
    for (const [value, where] of [...byVersion.entries()].sort((a, b) => b[1].length - a[1].length)) {
      console.log(`     ${value}${value === keep ? "  (majority)" : ""}  ${where.slice(0, 4).join(", ")}${where.length > 4 ? `, +${where.length - 4} more` : ""}`);
    }
    console.log(`     -> put every one of them on ${keep}, then set APP_VERSION=${keep} on the API host`);
    console.log(`     (checked by: ${keepWhere[0]})`);
    problems += byVersion.size - 1;
  }
}

console.log(`\n${"=".repeat(64)}`);
console.log(`deps-check: ${problems} problem(s)`);
if (problems) process.exit(1);
