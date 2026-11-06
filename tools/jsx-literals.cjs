#!/usr/bin/env node
/*
 * Hard-coded UI copy audit.
 *
 * locale-parity and check-t-keys prove that every TRANSLATED key resolves in all
 * 20 locales. They say nothing about the strings that never became keys: English
 * typed straight into JSX. Those are invisible to every existing audit and they
 * show up to a Hindi or Japanese member as English — the public profile loader
 * ("Loading Meetzo Profile…") lived like this for months.
 *
 * What counts as a finding:
 *   • a JSX text node with two or more English words:  <p>Nothing to show yet</p>
 *   • a user-facing string prop that is a plain literal:
 *     placeholder="Search by name", aria-label="Close sheet", title="No matches"
 * What is skipped: classNames, style objects, URLs, code-ish values (enum keys,
 * event names, storage keys), the admin console (internal tooling, English by
 * design), and anything already inside t()/tc()/tn()/.map().
 *
 * Usage: node tools/jsx-literals.cjs [--list] [--strict] [project ...]
 */
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const PROJECTS = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const LIST = process.argv.includes("--list");
const TARGETS = (PROJECTS.length ? PROJECTS : ["meetzo-web", "meetzo-mobile"]).map((p) => path.join(ROOT, p, "src"));

const USER_PROPS = ["placeholder", "aria-label", "title", "alt", "label", "confirmLabel", "emptyText", "hint"];
const STOP_WORDS = new Set(["ok", "yes", "no", "id", "api", "url", "uid", "pdf", "otp", "gps", "wifi", "png", "jpg", "svg", "the"]);

function walk(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(abs));
    else if (entry.name.endsWith(".tsx")) out.push(abs);
  }
  return out;
}

function looksLikeCopy(text) {
  const words = text.split(/[^A-Za-z']+/).filter(Boolean);
  if (words.length < 2) return false;
  if (!/[a-z]/.test(text)) return false;                     // SCREAMING_SNAKE, ACRONYMS
  if (/^[a-z]+([A-Z][a-z]+)+$/.test(text.trim())) return false; // camelCase identifier
  if (/^[a-z0-9_-]+$/.test(text.trim()) && text.includes("_")) return false;
  if (/^https?:\/\//.test(text.trim())) return false;
  if (words.every((w) => STOP_WORDS.has(w.toLowerCase()))) return false;
  // Real prose: at least two ordinary words and a space between them.
  return /\S\s+\S/.test(text.trim());
}

const findings = [];

for (const srcDir of TARGETS) {
  for (const file of walk(srcDir)) {
    const rel = path.relative(ROOT, file).replace(/\\/g, "/");
    if (rel.includes("/admin/")) continue;                    // console is English by design
    const lines = fs.readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("/*")) return;

      // 1. bare JSX text nodes
      const text = trimmed.match(/>\s*([A-Z][^<>{}"]{6,})\s*<\/[a-zA-Z]/);
      if (text && looksLikeCopy(text[1]) && !/`|\$\{/.test(text[1])) {
        findings.push({ rel, line: i + 1, kind: "text", value: text[1].trim().slice(0, 72) });
        return;
      }

      // 2. user-facing string props
      for (const prop of USER_PROPS) {
        const m = trimmed.match(new RegExp(`\\b${prop}="([^"{}]+)"`));
        if (m && looksLikeCopy(m[1])) {
          findings.push({ rel, line: i + 1, kind: prop, value: m[1].trim().slice(0, 72) });
        }
      }
    });
  }
}

const byFile = new Map();
for (const f of findings) byFile.set(f.rel, (byFile.get(f.rel) || 0) + 1);

if (LIST) {
  for (const f of findings.sort((a, b) => a.rel.localeCompare(b.rel) || a.line - b.line)) {
    console.log(`${f.rel}:${f.line}  [${f.kind}]  ${f.value}`);
  }
  console.log("");
}
for (const [rel, count] of [...byFile].sort((a, b) => b[1] - a[1]).slice(0, LIST ? 0 : 25)) {
  console.log(`${String(count).padStart(3)}  ${rel}`);
}
console.log(`\n${findings.length} hard-coded UI string(s) across ${byFile.size} file(s), both clients`);
if (process.argv.includes("--strict") && findings.length) {
  console.log("jsx-literals: member-facing copy is still typed straight into JSX");
  process.exit(1);
}

