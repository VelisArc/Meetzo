// Compare message-bundle key sets against English for every locale, but only
// for keys the project's source actually asks for. An unused legacy key missing
// from a translation is not a user-visible problem; a *used* one is.
const fs = require("fs");
const path = require("path");

const PROJECTS = [
  { project: "meetzo-web", messages: "meetzo-web/messages", source: "meetzo-web/src" },
];

function flatten(obj, prefix = "", out = new Set()) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
    else out.add(key);
  }
  return out;
}

function walkSource(dir, files = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (e.name === "node_modules" || e.name.startsWith(".")) continue;
      walkSource(full, files);
    } else if (/\.(ts|tsx)$/.test(e.name)) {
      files.push(full);
    }
  }
  return files;
}

// The namespace a translation call uses comes from the declaration in the same
// file: `const t = useTranslations("settings")` / `const { t } = await
// getTranslations("settings")`. Without it a dotless `t("title")` cannot be
// resolved, and skipping those hides real gaps (the previous version of this
// tool only looked at dotted keys, so a section heading like
// `t("subNotifications")` never got checked at all).
//
// Components in one file often declare several `t`s with different namespaces
// (one per sub-component). Attributing every call to the LAST declaration in
// the file reported keys like `coach.chat.actions` that no one ever asked
// for. Instead each call is attributed to the nearest declaration that
// precedes it, falling back to the last declaration in the file.
function collectUsedKeys(files) {
  const used = new Set();
  const unresolved = new Set();

  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");

    const declarations = [];
    const declare = /\b(?:const|let)\s+(?:\{[^}]*\bt\s*\}|[a-zA-Z_$][\w$]*)\s*=\s*(?:await\s+)?(?:use|get)Translations\s*\(\s*(?:"|'|`)([^"'`]+)(?:"|'|`)/g;
    for (const m of source.matchAll(declare)) {
      const match = m[0].match(/\b(?:const|let)\s+(?:\{[^}]*\bt\s*\}|([a-zA-Z_$][\w$]*))/);
      const helper = match && match[1] ? match[1] : "t";
      declarations.push({ index: m.index, helper, namespace: m[1] });
    }

    // Namespace passed as an object: getTranslations({ locale, namespace: "x" })
    for (const m of source.matchAll(/(?:use|get)Translations\s*\(\s*\{[^}]*namespace:\s*(?:"|'|`)([^"'`]+)(?:"|'|`)/g)) {
      declarations.push({ index: m.index, helper: "t", namespace: m[1] });
    }
    declarations.sort((a, b) => a.index - b.index);

    const namespaceAt = (index, helper) => {
      let best = null;
      for (const d of declarations) {
        if (d.helper !== helper) continue;
        if (d.index <= index) best = d.namespace;
        else break;
      }
      if (!best) {
        const same = declarations.filter((d) => d.helper === helper);
        if (same.length) best = same[same.length - 1].namespace;
      }
      return best;
    };

    const calls = /\b([a-zA-Z_$][\w$]*)\s*\(\s*(?:"|'|`)([a-zA-Z][a-zA-Z0-9_.]*)\1/g;
    for (const m of source.matchAll(/\b([a-zA-Z_$][\w$]*)\s*\(\s*(["'`])([a-zA-Z][a-zA-Z0-9_.]*)\2/g)) {
      const helper = m[1];
      // Exclude known translation function names from being treated as helpers
      if (["useTranslations", "getTranslations", "createTranslations", "tCommon", "tx", "tm"].includes(helper)) {
        continue;
      }
      const key = m[3].replace(/\.(raw|rich|markup|html|elements)$/, "");
      const namespace = namespaceAt(m.index, helper);
      if (!namespace) {
        if (/^(t|tx|tm|tCommon)$/.test(helper)) unresolved.add(key);
        continue;
      }
      used.add(`${namespace}.${key}`);
    }

    // Full keys used directly (getMessage / t with no namespace)
    for (const m of source.matchAll(/\bgetMessage\s*\(\s*(["'`])([a-zA-Z][a-zA-Z0-9_.]*)\1/g)) {
      used.add(m[2]);
    }
  }
  return { used, unresolved };
}

let totalIssues = 0;
for (const { project, messages, source } of PROJECTS) {
  if (!fs.existsSync(messages) || !fs.existsSync(source)) continue;
  const en = flatten(JSON.parse(fs.readFileSync(path.join(messages, "en.json"), "utf8")));
  const { used, unresolved } = collectUsedKeys(walkSource(source));

  const notInEnglish = [...used].filter((key) => !en.has(key)).sort();
  const dotlessUnresolved = [...unresolved].filter((key) => !key.includes(".") && !en.has(`common.${key}`));

  if (notInEnglish.length) {
    totalIssues += notInEnglish.length;
    console.log(`\n${project}: ${notInEnglish.length} key(s) the source uses but en.json has:`);
    for (const key of notInEnglish.slice(0, 60)) console.log(`  ${key}`);
    if (notInEnglish.length > 60) console.log(`  … +${notInEnglish.length - 60} more`);
  }

  let badLocales = 0;
  const localeFiles = fs.readdirSync(messages).filter((f) => f.endsWith(".json"));
  for (const file of localeFiles) {
    if (file === "en.json") continue;
    const keys = flatten(JSON.parse(fs.readFileSync(path.join(messages, file), "utf8")));
    const missing = [...used].filter((key) => !keys.has(key)).sort();
    if (missing.length) {
      badLocales++;
      totalIssues++;
      console.log(`${project}/${file}: missing ${missing.length} used key(s)`);
      console.log(`  ${missing.slice(0, 40).join(", ")}${missing.length > 40 ? ` … +${missing.length - 40}` : ""}`);
    }
  }
  if (!badLocales && !notInEnglish.length) {
    console.log(`${project}: every used key resolves in all ${localeFiles.length} locales (${used.size} keys tracked)`);
  }
  if (dotlessUnresolved.length) {
    console.log(`${project}: note — ${dotlessUnresolved.length} dotless key(s) seen outside a namespaced helper (verify by hand)`);
  }
}

console.log(totalIssues ? `\n${totalIssues} issue(s)` : "\nNo issues");
process.exit(totalIssues ? 1 : 0);
