#!/usr/bin/env node
/*
 * Client drift audit.
 *
 * meetzo-web and meetzo-mobile are two hand-written copies of one product. The
 * same screens, the same stores, the same request layer — so a fix that lands in
 * one of them is a bug in the other until it is ported. This happened with the
 * loading system (web grew skeletons, mobile kept a bare spinner) and with the
 * filter store. The existing audits compare each client against the SERVER;
 * nothing compared the two clients against each other.
 *
 * Reports, per paired directory:
 *   identical   — the same file in both apps
 *   drift       — same path, different content (the interesting one)
 *   web-only / mobile-only — a feature one app has and the other never got
 *
 * Usage: node tools/client-drift.cjs [--list] [--strict] [--dirs=components,lib]
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");

// meetzo-mobile was rewritten as the Kotlin app; comparing the old TypeScript
// client against the web app is no longer meaningful.
if (!fs.existsSync(path.join(ROOT, "meetzo-mobile"))) {
  console.log("client-drift: retired — the Android app is meetzo-kotlin-android (Kotlin), not the old meetzo-mobile TypeScript client.");
  process.exit(0);
}

const args = process.argv.slice(2);
const LIST = args.includes("--list");
const STRICT = args.includes("--strict");
const dirsFlag = args.find((a) => a.startsWith("--dirs="));
// Pages legitimately differ (web ships metadata and route shims, mobile ships
// the Capacitor shell), so the default scope is the shared logic and UI layer.
const DIRS = (dirsFlag ? dirsFlag.slice(7) : "components,lib,types,messages").split(",").filter(Boolean);

function walk(dir, base = "") {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(abs, rel));
    else out.push(rel);
  }
  return out;
}

// src/<dir> for most groups; messages/ lives at the project root, not under src.
function projectDir(project, dir) {
  return dir === "messages"
    ? path.join(ROOT, project, "messages")
    : path.join(ROOT, project, "src", dir);
}

// Trailing whitespace and a BOM are not drift.
const normalize = (text) => text.replace(/^/, "").replace(/[ \t]+/g, " ").trim();

function diffStats(a, b) {
  const la = a.split("\n");
  const lb = b.split("\n");
  const setB = new Set(lb.map(normalize));
  const setA = new Set(la.map(normalize));
  let onlyA = 0;
  let onlyB = 0;
  for (const line of la) if (!setB.has(normalize(line))) onlyA++;
  for (const line of lb) if (!setA.has(normalize(line))) onlyB++;
  return { onlyA, onlyB, lines: Math.max(la.length, lb.length) };
}

// Two message bundles are never byte-equal (a key the other app does not have is
// normal), so compare them by meaning: the same leaf holding different text is
// the bug, a leaf missing on one side is a note.
function flatten(node, prefix, out) {
  for (const key of Object.keys(node)) {
    const value = node[key];
    const pathKey = prefix ? `${prefix}.${key}` : key;
    if (Array.isArray(value)) out[pathKey] = JSON.stringify(value);
    else if (value && typeof value === "object") flatten(value, pathKey, out);
    else out[pathKey] = JSON.stringify(value);
  }
  return out;
}

function jsonStats(a, b) {
  let left;
  let right;
  try {
    left = flatten(JSON.parse(a), "", {});
    right = flatten(JSON.parse(b), "", {});
  } catch {
    return null; // unparsable: fall back to the line comparison
  }
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  let valueMismatch = 0;
  const examples = [];
  for (const k of leftKeys) {
    if (!(k in right)) continue;
    if (left[k] === right[k]) continue;
    valueMismatch++;
    if (examples.length < 3) examples.push(k);
  }
  return {
    onlyA: leftKeys.filter((k) => !(k in right)).length,
    onlyB: rightKeys.filter((k) => !(k in left)).length,
    lines: leftKeys.length,
    valueMismatch,
    examples,
  };
}

const describe = (d) =>
  d.json
    ? `drift  ${d.rel}  ${d.valueMismatch} key(s) hold different text, web-only ${d.onlyA}, mobile-only ${d.onlyB}` +
      (d.examples.length ? ` e.g. ${d.examples.join(", ")}` : "")
    : `drift  ${d.rel}  (+${d.onlyB} / -${d.onlyA} lines)`;

const report = [];
let identical = 0;

for (const dir of DIRS) {
  const webRoot = projectDir("meetzo-web", dir);
  const mobRoot = projectDir("meetzo-mobile", dir);
  const webFiles = new Set(walk(webRoot));
  const mobFiles = new Set(walk(mobRoot));
  const shared = [...webFiles].filter((f) => mobFiles.has(f));
  const webOnly = [...webFiles].filter((f) => !mobFiles.has(f));
  const mobOnly = [...mobFiles].filter((f) => !webFiles.has(f));

  const drifted = [];
  for (const rel of shared) {
    const a = fs.readFileSync(path.join(webRoot, rel), "utf8");
    const b = fs.readFileSync(path.join(mobRoot, rel), "utf8");
    if (normalize(a) === normalize(b)) { identical++; continue; }
    const json = rel.endsWith(".json") ? jsonStats(a, b) : null;
    drifted.push(json ? { rel, ...json, json: true } : { rel, ...diffStats(a, b), json: false });
  }
  drifted.sort((x, y) => (y.valueMismatch ?? 0) * 1000 + y.onlyA + y.onlyB - ((x.valueMismatch ?? 0) * 1000 + x.onlyA + x.onlyB));
  report.push({ dir, shared: shared.length, drifted, webOnly, mobOnly });
}

let driftCount = 0;
let orphanCount = 0;
let copyDivergence = 0;

for (const r of report) {
  driftCount += r.drifted.length;
  orphanCount += r.webOnly.length + r.mobOnly.length;
  copyDivergence += r.drifted.reduce((n, d) => n + (d.valueMismatch || 0), 0);
  console.log(`\n### ${r.dir}: ${r.shared} shared file(s), ${r.drifted.length} drifted`);
  if (LIST) {
    for (const d of r.drifted) console.log(`    ${describe(d)}`);
    for (const f of r.webOnly) console.log(`    web-only    ${f}`);
    for (const f of r.mobOnly) console.log(`    mobile-only ${f}`);
  } else {
    for (const d of r.drifted.slice(0, 8)) console.log(`    ${describe(d)}`);
    if (r.webOnly.length) console.log(`    web-only: ${r.webOnly.length} file(s) — ${r.webOnly.slice(0, 6).join(", ")}${r.webOnly.length > 6 ? " …" : ""}`);
    if (r.mobOnly.length) console.log(`    mobile-only: ${r.mobOnly.length} file(s) — ${r.mobOnly.slice(0, 6).join(", ")}${r.mobOnly.length > 6 ? " …" : ""}`);
    if (r.drifted.length > 8) console.log(`    … ${r.drifted.length - 8} more (re-run with --list)`);
  }
}

console.log(`\nidentical in both clients: ${identical}`);
console.log(`drifted: ${driftCount}   single-client files: ${orphanCount}   copy divergences: ${copyDivergence}`);
if (STRICT && (driftCount || orphanCount || copyDivergence)) {
  console.log("\nclient-drift: " + driftCount + " file(s) differ and " + orphanCount + " exist in only one client");
  process.exit(1);
}
