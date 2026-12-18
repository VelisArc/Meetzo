// Cloudflare Pages redirect guard.
//
// `meetzo-web` is a static export with
// `localePrefix: "always"`, so the only HTML file that exists for a route is
// `/{locale}/route/index.html`. A bare `https://meetzo.online/referral` has no
// file and answers 404 unless `public/_redirects` sends it to a locale. That is
// exactly how /referral and /purchases shipped broken.
//
// This tool fails the build when:
//   1. a page under src/app/[locale] — nested ones included — has no bare-route
//      redirect;
//   2. a redirect points at a page that does not exist;
//   3. a redirect source is a page that was removed (dead rule);
//   4. the same source is declared twice.
//
// Run from the repository root (`npm run audit:redirects`).

const fs = require("fs");
const path = require("path");

const PROJECTS = ["meetzo-web"];

// Legacy URLs that intentionally have no page of their own.
const LEGACY_SOURCES = new Map([
  ["/forgot-password", "legacy reset link, rewritten to /auth?reset=1"],
  ["/reset-password", "legacy reset link, rewritten to /auth?reset=1"],
]);

const PAGE_FILES = ["page.tsx", "page.ts", "page.jsx", "page.js"];

function walkRoutes(localeDir) {
  const routes = new Map();
  const visit = (dir, prefix) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      // Route groups `(name)`, dynamic segments `[param]` and private `_name`
      // folders are not addressable URLs of their own.
      if (entry.name.startsWith("(") || entry.name.startsWith("[") || entry.name.startsWith("_")) continue;
      const child = path.join(dir, entry.name);
      const route = `${prefix}/${entry.name}`;
      if (PAGE_FILES.some((file) => fs.existsSync(path.join(child, file)))) {
        routes.set(route, child);
      }
      // Nested pages are real URLs too: `/admin/users` has no file of its own
      // in a static export, so it needs its own bare-route redirect.
      visit(child, route);
    }
  };
  visit(localeDir, "");
  return routes;
}

function parseRedirects(file) {
  const rules = [];
  if (!fs.existsSync(file)) return rules;
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
  lines.forEach((raw, index) => {
    const line = raw.trim();
    if (!line || line.startsWith("#")) return;
    const parts = line.split(/\s+/);
    if (parts.length < 2) {
      rules.push({ source: parts[0], target: "", status: "", line: index + 1, invalid: true });
      return;
    }
    rules.push({ source: parts[0], target: parts[1], status: parts[2] || "302", line: index + 1 });
  });
  return rules;
}

function normalizeTarget(target) {
  const pathname = target.split(/[?#]/)[0];
  return pathname.replace(/\/+$/, "") || "/";
}

function findLocaleDirs(appDir) {
  const out = [];
  const direct = path.join(appDir, "[locale]");
  if (fs.existsSync(direct)) out.push(direct);
  for (const entry of fs.readdirSync(appDir, { withFileTypes: true })) {
    if (!entry.isDirectory() || !entry.name.startsWith("(")) continue;
    const grouped = path.join(appDir, entry.name, "[locale]");
    if (fs.existsSync(grouped)) out.push(grouped);
  }
  return out;
}

let issues = 0;

for (const project of PROJECTS) {
  const root = path.join(process.cwd(), project);
  const appDir = path.join(root, "src", "app");
  const localeDirs = fs.existsSync(appDir) ? findLocaleDirs(appDir) : [];
  const redirectsFile = path.join(root, "public", "_redirects");

  console.log(`\n=== ${project} ===`);

  if (!localeDirs.length) {
    console.log(`  skip — ${path.relative(process.cwd(), path.join(appDir, "[locale]"))} not found`);
    continue;
  }

  const routes = new Map();
  for (const dir of localeDirs) {
    if (PAGE_FILES.some((file) => fs.existsSync(path.join(dir, file)))) {
      routes.set("/", dir);
    }
    for (const [route, child] of walkRoutes(dir).entries()) {
      routes.set(route, child);
    }
  }
  const rules = parseRedirects(redirectsFile);

  if (!fs.existsSync(redirectsFile)) {
    console.log(`  MISSING ${path.relative(process.cwd(), redirectsFile)}`);
    issues++;
    continue;
  }

  const bySource = new Map();
  for (const rule of rules) {
    if (rule.invalid) {
      console.log(`  line ${rule.line}: malformed rule "${rule.source}"`);
      issues++;
      continue;
    }
    if (bySource.has(rule.source)) {
      console.log(`  line ${rule.line}: duplicate source ${rule.source}`);
      issues++;
      continue;
    }
    bySource.set(rule.source, rule);
  }

  // 1. Every page must be reachable without a locale prefix.
  let missing = 0;
  for (const route of routes.keys()) {
    if (bySource.has(route)) continue;
    missing++;
    console.log(`  MISSING redirect for ${route} (page exists, bare URL 404s)`);
  }
  if (!missing) console.log(`  ok — all ${routes.size} routes have a bare-route redirect`);

  // 2. Redirect destinations must resolve to a real page.
  let dangling = 0;
  for (const rule of bySource.values()) {
    const destination = normalizeTarget(rule.target);
    const segments = destination.split("/").filter(Boolean);
    // Locale-prefixed target: /{locale} or /{locale}/{route...}
    if (segments.length < 1) {
      dangling++;
      console.log(`  line ${rule.line}: ${rule.source} -> ${rule.target} (empty target)`);
      continue;
    }
    const exists = localeDirs.some((dir) => {
      const targetDir = segments.length === 1 ? dir : path.join(dir, ...segments.slice(1));
      return PAGE_FILES.some((file) => fs.existsSync(path.join(targetDir, file)));
    });
    if (!exists) {
      dangling++;
      console.log(`  line ${rule.line}: ${rule.source} -> ${rule.target} (no page for ${destination})`);
    }
  }
  if (!dangling) console.log("  ok — every redirect target resolves to a page");

  // 3. Redirect sources must still exist (or be a documented legacy URL).
  let dead = 0;
  for (const source of bySource.keys()) {
    if (routes.has(source) || LEGACY_SOURCES.has(source)) continue;
    dead++;
    console.log(`  line ${bySource.get(source).line}: dead rule for ${source} (page was removed)`);
  }
  if (!dead) console.log("  ok — no dead redirect sources");

  issues += missing + dangling + dead;
}

console.log(issues ? `\n${issues} redirect issue(s)` : "\nRedirect map clean");
process.exit(issues ? 1 : 0);
