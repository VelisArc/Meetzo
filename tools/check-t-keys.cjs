const fs = require("fs");
const path = require("path");

function flatten(obj, prefix = "", out = new Set()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
    else out.add(key);
  }
  return out;
}

function walk(dir, files = []) {
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) walk(p, files);
    else if (/\.(tsx?|jsx?)$/.test(ent.name)) files.push(p);
  }
  return files;
}

const ROOTS = process.argv.slice(2);
if (ROOTS.length === 0) {
  console.log("usage: node tools/check-t-keys.cjs <project-root> [more roots ...]");
  console.log("       node tools/check-t-keys.cjs meetzo-web meetzo-mobile");
  process.exit(1);
}

let missing = 0;
for (const root of ROOTS) missing += checkProject(root);

console.log(missing ? `\n${missing} translation key(s) used but absent from en.json` : "\nEvery t() key resolves.");
// A check that prints findings and exits 0 is a check nobody has to read.
process.exit(missing ? 1 : 0);

function checkProject(root) {
  const en = flatten(JSON.parse(fs.readFileSync(path.join(root, "messages", "en.json"), "utf8")));

  let issues = 0;
  for (const file of walk(path.join(root, "src"))) {
    const src = fs.readFileSync(file, "utf8");
    const nsMatches = [...src.matchAll(/useTranslations\(\s*["'`]([^"'`]+)["'`]\s*\)/g)].map((m) => m[1]);
    const nss = [...new Set(nsMatches)];
    if (nss.length === 0) continue;
    const calls = [...src.matchAll(/\bt\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
    for (const key of calls) {
      if (key.includes("${")) continue;
      const ok = nss.some((ns) => en.has(ns ? `${ns}.${key}` : key));
      if (!ok) {
        console.log(`${path.relative(root, file)}: t("${key}") missing in [${nss.join(", ")}]`);
        issues++;
      }
    }
  }
  console.log(`${root}: ${issues} potential missing keys`);
  return issues;
}
