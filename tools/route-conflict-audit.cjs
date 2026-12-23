#!/usr/bin/env node
// Route conflict audit.
//
// Hono matches the FIRST registered pattern, so when two modules register the
// same method+path the later handler is unreachable even though it type-checks
// and its tests (which mount it alone) pass. This has bitten the project before:
// whole feature modules were implemented but shadowed by an older route with the
// same path.
//
// Usage:
//   node tools/route-conflict-audit.cjs           report, exit 0
//   node tools/route-conflict-audit.cjs --strict  exit 1 when conflicts exist
//
// A conflict is not always a bug (an intentional alias, or a newer module that
// is deliberately mounted first), so the default is advisory. CI can pass
// --strict once the allowlist below is empty.

const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const SERVER_DIR = path.join(ROOT, "meetzo-server", "src", "server");
const ENTRYPOINT = path.join(ROOT, "meetzo-server", "src", "index.ts");
const STRICT = process.argv.includes("--strict");

// Exact duplicates that are intentional today: the mounted handler is the
// canonical one and the other module is kept for its unique routes only.
const ALLOWED = new Set([
  // "GET /api/example", // <module-a>.ts vs <module-b>.ts
]);

function walkRoutes(dir, files = []) {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkRoutes(full, files);
    else if (entry.name.endsWith(".ts")) files.push(full);
  }
  return files;
}

const entrypoint = fs.readFileSync(ENTRYPOINT, "utf8");
const registrarFiles = new Map();
for (const match of entrypoint.matchAll(/import\s*\{([^}]+)\}\s*from\s*["']\.\/server\/([^"']+)\.js["']/g)) {
  const moduleFile = `${match[2]}.ts`;
  for (const item of match[1].split(",")) {
    const names = item.trim().match(/^(\w+)(?:\s+as\s+(\w+))?$/);
    if (names) registrarFiles.set(names[2] || names[1], moduleFile);
  }
}

const mountedAt = new Map();
const duplicateRegistrations = new Map();
let registrationOrder = 0;
for (const match of entrypoint.matchAll(/\b(register\w+)\s*\(\s*app\s*\)/g)) {
  const name = match[1];
  const moduleFile = registrarFiles.get(name);
  if (!moduleFile) continue;
  if (!mountedAt.has(moduleFile)) mountedAt.set(moduleFile, registrationOrder++);
  duplicateRegistrations.set(name, (duplicateRegistrations.get(name) || 0) + 1);
}

const owners = new Map();

function normalizeRoutePath(route) {
  const normalized = route.replace(/:[^/]+/g, "*").replace(/\/+/g, "/").replace(/\/$/, "");
  return normalized || "/";
}

for (const file of walkRoutes(SERVER_DIR)) {
  const source = fs.readFileSync(file, "utf8");
  const relative = path.relative(SERVER_DIR, file);
  if (!mountedAt.has(relative)) continue;
  for (const match of source.matchAll(/app\.(get|post|put|patch|delete)\(\s*["'`]([^"'`]+)["'`]/g)) {
    const key = `${match[1].toUpperCase()} ${normalizeRoutePath(match[2])}`;
    if (!owners.has(key)) owners.set(key, []);
    owners.get(key).push({ file: relative, order: mountedAt.get(relative) });
  }
}

const conflicts = [...owners.entries()]
  .map(([route, files]) => [route, [...new Map(files.map((owner) => [owner.file, owner])).values()].sort((a, b) => a.order - b.order)])
  .filter(([route, files]) => files.length > 1 && !ALLOWED.has(route))
  .sort(([a], [b]) => a.localeCompare(b));

const repeatedRegistrars = [...duplicateRegistrations.entries()].filter(([, count]) => count > 1);
for (const [name, count] of repeatedRegistrars) {
  console.log(`Duplicate route registrar: ${name} mounted ${count} times`);
}

if (conflicts.length === 0) {
  console.log("Mounted route conflicts: none");
  process.exit(STRICT && repeatedRegistrars.length > 0 ? 1 : 0);
}

console.log(`Mounted route conflicts: ${conflicts.length} (first registered handler wins)\n`);
for (const [route, files] of conflicts) {
  console.log(`  ${route}`);
  for (const owner of files) console.log(`    - ${owner.file} (mount ${owner.order + 1})`);
}
console.log("\nReview each pair: either the duplicate is intentional (add it to ALLOWED),");
console.log("or the shadowed module's routes are unreachable and need merging/reordering.");

process.exit(STRICT && (conflicts.length > 0 || repeatedRegistrars.length > 0) ? 1 : 0);
