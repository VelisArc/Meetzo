#!/usr/bin/env node
// Fill the message-bundle gaps this repo actually has: a key the source calls
// for, that en.json has, but a translated bundle is missing. The app already
// falls back to English for such a key, so the UI never shows a raw
// "namespace.someKey" path — but a translated screen with English sentences
// mixed into it is still a defect, and this closes those gaps.
//
// Only missing keys are written: an existing translation is never overwritten,
// so human review always wins. Bundles are written per locale, so a quota
// interruption keeps whatever was already fetched. Placeholders ({count}) and
// HTML tags are swapped for sentinels before the request and restored after,
// because machine translation happily "translates" a curly brace.
//
//   node tools/localize-missing.cjs                # dry run
//   node tools/localize-missing.cjs --write        # write the bundles
//   node tools/localize-missing.cjs --write --only hi,fr
const fs = require("fs");
const path = require("path");
const https = require("https");

const WRITE = process.argv.includes("--write");
const onlyIdx = process.argv.indexOf("--only");
const ONLY = onlyIdx > -1 ? process.argv[onlyIdx + 1].split(",").map((s) => s.trim()) : null;

const PROJECTS = [
  { project: "meetzo-web", messages: "meetzo-web/messages", source: "meetzo-web/src" },
  { project: "meetzo-mobile", messages: "meetzo-mobile/messages", source: "meetzo-mobile/src" },
];

// Anonymous translation quota is per day per IP; the endpoint answers with this
// instead of a translation once it is gone.
const QUOTA = /MYMEMORY WARNING|QUERY LENGTH LIMIT|INVALID|HAS REACHED/u;
const SENTINEL = /[\u3000\u3001]/;

function flatten(obj, prefix = "", out = {}) {
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === "object" && !Array.isArray(v)) flatten(v, key, out);
    else out[key] = v;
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

// Same resolution rules as tools/locale-parity.cjs: the namespace comes from the
// useTranslations/getTranslations declaration in the same file, so a dotless
// t("title") is checked against the section it belongs to.
function collectUsedKeys(files) {
  const used = new Set();
  for (const file of files) {
    const source = fs.readFileSync(file, "utf8");
    const helpers = new Map();
    for (const m of source.matchAll(
      /\b(?:const|let)\s+(?:\{[^}]*\bt\s*\}|([a-zA-Z_$][\w$]*))\s*=\s*(?:await\s+)?(?:use|get)Translations\s*\(\s*(?:"|'|`)([^"'`]+)(?:"|'|`)/g
    )) {
      helpers.set(m[1] || "t", m[2]);
    }
    for (const m of source.matchAll(/(?:use|get)Translations\s*\(\s*\{[^}]*namespace:\s*(?:"|'|`)([^"'`]+)(?:"|'|`)/g)) {
      helpers.set("t", m[1]);
    }
    for (const m of source.matchAll(/\b([a-zA-Z_$][\w$]*)\s*\(\s*(["'`])([a-zA-Z][a-zA-Z0-9_.]*)\2/g)) {
      const namespace = helpers.get(m[1]);
      if (!namespace) continue;
      used.add(`${namespace}.${m[3].replace(/\.(raw|rich|markup|html|elements)$/, "")}`);
    }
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
    if (!fs.existsSync(messages) || !fs.existsSync(source)) continue;
    const english = flatten(JSON.parse(fs.readFileSync(path.join(messages, "en.json"), "utf8")));
    const used = collectUsedKeys(walkSource(source));

    for (const fileName of fs.readdirSync(messages).filter((f) => f.endsWith(".json"))) {
      if (fileName === "en.json") continue;
      const locale = fileName.replace(/\.json$/, "");
      if (ONLY && !ONLY.includes(locale)) continue;
      const bundlePath = path.join(messages, fileName);
      const bundle = JSON.parse(fs.readFileSync(bundlePath, "utf8"));
      const present = flatten(bundle);
      const missing = [...used].filter((key) => key in english && !(key in present));
      if (!missing.length) continue;

      console.log(`${project}/${fileName}: ${missing.length} key(s)`);
      if (!WRITE) {
        for (const key of missing) console.log(`  - ${key} (en: ${english[key]})`);
        total += missing.length;
        continue;
      }

      let addedHere = 0;
      for (const key of missing) {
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
        setNested(bundle, key, value);
        addedHere++;
        total++;
        written++;
        console.log(`  + ${key}: ${value}`);
      }
      if (addedHere) {
        fs.writeFileSync(bundlePath, `${JSON.stringify(bundle, null, 2)}\n`, "utf8");
      }
    }
  }
  console.log(WRITE ? `\ntracked ${total} value(s), wrote ${written}` : `\n${total} value(s) pending — rerun with --write`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
