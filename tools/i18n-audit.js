const fs = require("fs");
const path = require("path");

// Usage: node tools/i18n-audit.js [projectRoot] [msgDir]
// Defaults to ./meetzo-web. Pass meetzo-mobile as projectRoot to audit the app.
const root = process.argv[2] || path.join(__dirname, "..", "meetzo-web");
const msgDir = process.argv[3] || path.join(root, "messages");

const flat = (o, p = "") =>
  Object.entries(o).flatMap(([k, v]) =>
    v && typeof v === "object" && !Array.isArray(v) ? flat(v, p + k + ".") : [p + k]
  );

const messages = JSON.parse(fs.readFileSync(path.join(msgDir, "en.json"), "utf8"));
const all = new Set(flat(messages));
const files = [];
(function walk(d) {
  for (const f of fs.readdirSync(d)) {
    const p = path.join(d, f);
    const s = fs.statSync(p);
    if (s.isDirectory()) walk(p);
    else if (/\.(tsx?|jsx?)$/.test(f)) files.push(p);
  }
})(path.join(root, "src"));

const issues = [];
for (const f of files) {
  const src = fs.readFileSync(f, "utf8");
  const aliases = {};
  for (const m of src.matchAll(
    /(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:useTranslations|getTranslations)\(\s*["'`]([^"'`]+)["'`]\s*\)/g
  )) {
    aliases[m[1]] = m[2];
  }
  for (const [alias, ns] of Object.entries(aliases)) {
    const re = new RegExp(
      "\\b" + alias.replace(/[$]/g, "\\$") + "\\(\\s*[\"'`]([^\"'`]+)[\"'`]",
      "g"
    );
    for (const m of src.matchAll(re)) {
      // Template-interpolated keys (`appeal.reason.${r}`) cannot be resolved
      // statically; the runtime values are covered by the locale parity check.
      if (m[1].includes("${")) continue;
      const key = ns ? ns + "." + m[1] : m[1];
      if (!all.has(key)) issues.push({ file: path.relative(root, f), ns, key });
    }
  }
}
const byKey = {};
for (const i of issues) (byKey[i.key] = byKey[i.key] || []).push(i.file);
console.log("files", files.length, "issues", issues.length);
for (const [k, v] of Object.entries(byKey)) console.log(k, "=>", v.slice(0, 3).join(", "));
