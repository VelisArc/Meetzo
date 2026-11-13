#!/usr/bin/env node
/**
 * localize-leaked.cjs — finish the job tools/untranslated-copy.cjs cannot:
 * keys that EXIST in every bundle but hold the English sentence everywhere.
 *
 * `untranslated-copy.cjs` only calls out 4+ word prose; these short labels are
 * what a Hindi or Bengali user actually reads first — Settings, Privacy,
 * Terms, Block. The English is what shipped, and it is what `check-t-keys`
 * sees resolving fine, so nothing else flags it.
 *
 * Only *used* keys are translated: nothing is paid for that no screen renders.
 * Brand names, language names (which must stay in their own language) and the
 * legal pages (which need a professional translator) are excluded by name.
 *
 * Quality warning, verified empirically (2026-11): anonymous MyMemory output
 * for these short UI strings is NOT reliably shippable. "Block" came back as
 * "Bloque"/"Bloc"/"Block"/"Блок" — a noun, not a verb, in four major languages.
 * Short imperatives need a human translator or at minimum a review pass. Use
 * this to shortlist and pre-fill, never to blind-ship; the diff it produces is
 * exactly what a reviewer must read before merge.
 *
 * The result is written per key, per locale, per bundle, so a quota
 * interruption keeps whatever was fetched:
 *
 *   node tools/localize-leaked.cjs                # dry run
 *   node tools/localize-leaked.cjs --write       # write the bundles
 *   node tools/localize-leaked.cjs --write --only hi,bn
 *   node tools/localize-leaked.cjs --write --include-admin
 */
const fs = require("fs");
const path = require("path");
const https = require("https");

const WRITE = process.argv.includes("--write");
const INCLUDE_ADMIN = process.argv.includes("--include-admin");
const onlyArg = process.argv.find((a) => a.startsWith("--only"));
const ONLY = onlyArg ? onlyArg.split("=")[1]?.split(",").map((s) => s.trim()).filter(Boolean) : null;

const PROJECTS = [
  { project: "meetzo-web", messages: "meetzo-web/messages", source: "meetzo-web/src" },
  { project: "meetzo-mobile", messages: "meetzo-mobile/messages", source: "meetzo-mobile/src" },
];

const LOCALES = ["en", "hi", "es", "fr", "de", "pt", "it", "ru", "ar", "zh", "ja", "ko", "tr", "id", "vi", "th", "bn", "ta", "te", "ur"];
const NON_EN = LOCALES.filter((l) => l !== "en");

// Language names are native by design; brand names are not translatable.
const SKIP_KEYS = new Set([
  "welcome.platformAndroidName",
  "welcome.platformIosName",
  "welcome.platformWebName",
  "welcome.platformCapacitorName",
]);

// Kept because a wrong MT result here is worse than an honest English string:
/** Crude language-name detector: "English", "Español", … */
const looksLikeLanguageName = (value) =>
  /^(English|Español|Français|Deutsch|Português|Italiano|Русский|العربية|中文|日本語|한국어|Türkçe|Bahasa Indonesia|Tiếng Việt|ภาษาไทย|বাংলা|தமிழ்|తెలుగు|اردو|Bahasa Malaysia|Kiswahili|Nederlands|Polski|Svenska|Suomi|Dansk|Norsk|Čeština|Ελληνικά|Română|Magyar|Hrvatski|Български)$/.test(value);

const QUOTA = /quota.*(finished|limit)|MYMEMORY/i;
const SENTINEL = /\u3000\d+\u3000|^\s*(MYMEMORY|QUOTA)/i;

function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
  }
  return out;
}

function walkSource(dir, out = []) {
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    if (/node_modules|\.next|out/.test(item.name)) continue;
    const full = path.join(dir, item.name);
    if (item.isDirectory()) walkSource(full, out);
    else if (/\.tsx?$/.test(item.name)) out.push(full);
  }
  return out;
}

function collectUsedKeys(files) {
  const used = new Set();
  const re = /\b[A-Za-z][A-Za-z0-9]*\(\s*"([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*)"/g;
  for (const file of files) {
    const text = fs.readFileSync(file, "utf8");
    for (const m of text.matchAll(re)) used.add(m[1]);
  }
  return used;
}

function protect(value) {
  const tokens = [];
  const guarded = String(value).replace(/\{[^{}]+\}|<\/?[a-z][a-z0-9]*>/gi, (token) => {
    tokens.push(token);
    return `\u3000${tokens.length - 1}\u3000`;
  });
  return { guarded, tokens };
}

function restore(translated, tokens) {
  return translated.replace(/\u3000(\d+)\u3000/g, (_, i) => tokens[Number(i)] ?? "");
}

function translateOne(text, target) {
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=en|${encodeURIComponent(target)}`;
  return new Promise((resolve, reject) => {
    https
      .get(url, { headers: { "User-Agent": "Mozilla/5.0" } }, (res) => {
        let body = "";
        res.on("data", (chunk) => (body += chunk));
        res.on("end", () => {
          if (res.statusCode !== 200) return reject(new Error(`HTTP ${res.statusCode}`));
          try {
            const data = JSON.parse(body);
            const value = data?.responseData?.translatedText;
            if (typeof value !== "string" || !value) return reject(new Error("no translation"));
            if (QUOTA.test(value)) return reject(new Error("translation quota finished"));
            resolve(value);
          } catch (err) {
            reject(err);
          }
        });
      })
      .on("error", reject);
  });
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function setNested(bundle, key, value) {
  const parts = key.split(".");
  let node = bundle;
  for (let i = 0; i < parts.length - 1; i++) {
    if (!node[parts[i]] || typeof node[parts[i]] !== "object") node[parts[i]] = {};
    node = node[parts[i]];
  }
  node[parts[parts.length - 1]] = value;
}

async function main() {
  let total = 0;
  let written = 0;
  for (const { project, messages, source } of PROJECTS) {
    if (!fs.existsSync(messages)) continue;
    const english = flatten(JSON.parse(fs.readFileSync(path.join(messages, "en.json"), "utf8")));
    const used = collectUsedKeys(walkSource(source));

    for (const fileName of fs.readdirSync(messages).filter((f) => f.endsWith(".json"))) {
      if (fileName === "en.json") continue;
      const locale = fileName.replace(/\.json$/, "");
      if (ONLY && !ONLY.includes(locale)) continue;
      const bundlePath = path.join(messages, fileName);
      const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8"));
      const present = flatten(bundle);

      const leaked = Object.keys(english).filter((key) => {
        const value = english[key];
        if (typeof value !== "string") return false;
        if (!/[A-Za-z]{3}/.test(value)) return false;
        if (SKIP_KEYS.has(key)) return false;
        if (looksLikeLanguageName(value)) return false;
        if (key.startsWith("nav.languages.")) return false;
        if (!INCLUDE_ADMIN && key.startsWith("admin.")) return false;
        if (key.startsWith("legal.")) return false;
        const bare = key.split(".").slice(1).join(".");
        // A key that no screen calls is not translated here.
        if (!used.has(key) && !used.has(bare)) return false;
        return present[key] === value;
      });

      if (!leaked.length) continue;
      console.log(`${project}/${fileName}: ${leaked.length} English string(s) in a translated bundle`);

      if (!WRITE) {
        for (const key of leaked) {
          console.log(`  - ${key} (en: ${english[key]})`);
          total++;
        }
        continue;
      }

      let addedHere = 0;
      for (const key of leaked) {
        const { guarded, tokens } = protect(english[key]);
        let value;
        try {
          // The anonymous endpoint allows roughly one request per second.
          await sleep(1100);
          value = restore(await translateOne(guarded, locale), tokens);
        } catch (err) {
          console.log(`  ! ${key}: ${err.message} — bundle left as is`);
          if (err.message.includes("quota")) {
            if (addedHere) fs.writeFileSync(bundlePath, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
            console.log("\nstopping: daily quota reached, rerun later for the rest");
            return;
          }
          continue;
        }
        if (!value || SENTINEL.test(value)) {
          console.log(`  ! ${key}: suspicious result, left out`);
          continue;
        }
        if (value === english[key]) continue; // MT gave back English — not a translation
        setNested(bundle, key, value);
        // Persist per key: a rerun can then skip what is already written, so
        // an interrupted run never loses fetched work.
        fs.writeFileSync(bundlePath, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
        addedHere++;
        total++;
        written++;
        console.log(`  + ${key}: ${value}`);
      }
      if (addedHere) fs.writeFileSync(bundlePath, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
    }
  }
  console.log(WRITE ? `\ntracked ${total} value(s), wrote ${written}` : `\n${total} English string(s) still shipped untranslated — rerun with --write`);
}

main().catch((err) => {
  console.error(err);
process.exit(1);
});
