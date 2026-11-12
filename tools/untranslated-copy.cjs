#!/usr/bin/env node
/**
 * untranslated-copy.cjs — find message strings that are still the English text
 * in a locale that is not English.
 *
 * Why this exists and `check-t-keys.cjs` does not cover it: a missing key breaks
 * the build, so the tooling already catches it. A key that EXISTS but holds the
 * English sentence renders perfectly, ships green audits, and shows a Hindi or
 * Bengali user an English document. That is what this looks for.
 *
 * It only reports values long enough to be prose (4+ words) and skips the
 * `*.id` anchor slugs, which are meant to be identical everywhere. Two words or
 * fewer can legitimately match — German writes "November 2026" the same way — so
 * a short coincidence is not called a bug here.
 *
 * Usage:
 *   node tools/untranslated-copy.cjs                 count per namespace
 *   node tools/untranslated-copy.cjs --list          list the actual paths
 *   node tools/untranslated-copy.cjs --strict        exit 1 if anything is found
 */
const fs = require("fs");
const path = require("path");

/**
 * Paths whose English text is a product name and stays identical in every
 * locale. "Meetzo VIP / Premium" is a tier name, not prose: translating it
 * would invent a name the product does not have.
 */
const BRAND_NAMES = new Set(["nav.likesMenu.vip", "nav.likesMenu.premiumActive"]);

/**
 * The legal pages. These are documents somebody has to stand behind in that
 * language, so they are reported separately: they are a translation job, not
 * a bug, and a machine translation of a refund policy is worse than an honest
 * English one.
 */
const isLegal = (p) => p.startsWith("legal.");

const LIST = process.argv.includes("--list");
const STRICT = process.argv.includes("--strict");
const MIN_WORDS = 4;

const explicit = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const projects = explicit.length
  ? explicit
  : ["meetzo-web", "meetzo-mobile"].filter((p) => fs.existsSync(p + "/messages"));

let total = 0;
let legalTotal = 0;
const legalDetail = [];

for (const project of projects) {
  const dir = path.join(project, "messages");
  if (!fs.existsSync(dir)) continue;
  const enFile = path.join(dir, "en.json");
  if (!fs.existsSync(enFile)) continue;
  const en = JSON.parse(fs.readFileSync(enFile, "utf8"));

  /** Every leaf path -> its English value. */
  const paths = [];
  const collect = (node, prefix) => {
    for (const [key, value] of Object.entries(node)) {
      const p = prefix ? `${prefix}.${key}` : key;
      if (typeof value === "string") paths.push(p);
      else if (value && typeof value === "object") collect(value, p);
    }
  };
  collect(en, "");
  const at = (obj, p) =>
    p.split(".").reduce((acc, seg) => (acc === undefined ? undefined : /^\d+$/.test(seg) ? acc[+seg] : acc[seg]), obj);

  const byNamespace = new Map();
  const detail = [];

  for (const file of fs.readdirSync(dir)) {
    const locale = file.replace(".json", "");
    if (locale === "en" || !file.endsWith(".json")) continue;
    const json = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"));
    const hits = [];
    const legalHits = [];
    for (const p of paths) {
      if (/\.id$/.test(p) || /\.(alt|src|url|href|icon)$/.test(p)) continue;
      if (BRAND_NAMES.has(p)) continue;
      const english = at(en, p);
      const value = at(json, p);
      if (typeof english !== "string" || typeof value !== "string") continue;
      if (value !== english) continue;
      if (english.trim().split(/\s+/).length < MIN_WORDS) continue;
      if (isLegal(p)) legalHits.push(p);
      else hits.push(p);
    }
    if (!hits.length && !legalHits.length) continue;
    total += hits.length;
    legalTotal += legalHits.length;
    for (const p of hits) {
      const ns = p.split(".")[0] + "." + (p.split(".")[1] || "");
      byNamespace.set(ns, (byNamespace.get(ns) || 0) + 1);
      if (LIST) detail.push(`${project}/${locale}  ${p}`);
    }
    if (LIST) for (const p of legalHits) legalDetail.push(`${project}/${locale}  ${p}`);
  }

  const rows = [...byNamespace.entries()].sort((a, b) => b[1] - a[1]);
  if (!rows.length) {
    console.log(`${project}: every product string is translated`);
  } else {
    console.log(`### ${project}: prose strings still in English, by namespace`);
    for (const [ns, count] of rows) console.log(`  ${String(count).padStart(5)}  ${ns}`);
    console.log(`  ${String([...byNamespace.values()].reduce((a, b) => a + b, 0)).padStart(5)}  total (locales × strings)`);
  }
  if (LIST) console.log(detail.join("\n"));
  console.log();
}

if (legalTotal) {
  console.log(
    `${legalTotal} further locale-string(s) are the legal pages (guidelines, cookies,\n` +
      `data deletion, refund policy). Those are documents somebody has to stand\n` +
      `behind in that language — they need a professional translator, not a\n` +
      `script. Re-run with --list to see the exact paths.`,
  );
}
if (LIST && legalDetail.length) console.log(legalDetail.join("\n"));

console.log(
  total === 0
    ? "untranslated-copy: clean"
    : `untranslated-copy: ${total} locale-string(s) are English text under a non-English locale`
);
process.exit(STRICT && total > 0 ? 1 : 0);
