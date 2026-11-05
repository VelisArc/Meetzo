// Landing-page copy is one text, in twenty languages, in two projects.
//
// The `welcome` namespace is authored and translated in meetzo-web/messages,
// because that is where the marketing copy is written. meetzo-mobile renders
// the same page for a logged-out user, and the drift this repo has been burned
// by is exactly this: a page that exists in the web app and never reaches the
// app. So the mobile copy is *copied*, not retyped — same language, same words,
// same keys — and locale-parity then proves both projects resolve every key.
//
//   node tools/localize-welcome.cjs            # sync web -> mobile, all locales
//   node tools/localize-welcome.cjs --check    # report drift, change nothing
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const WEB_DIR = path.join(ROOT, "meetzo-web", "messages");
const MOBILE_DIR = path.join(ROOT, "meetzo-mobile", "messages");
const CHECK = process.argv.includes("--check");

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

function writeJson(file, data) {
  fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`, "utf8");
}

function locales() {
  return fs.readdirSync(WEB_DIR).filter((f) => f.endsWith(".json")).map((f) => f.replace(/\.json$/, "")).sort();
}

let problems = 0;

for (const locale of locales()) {
  const webFile = path.join(WEB_DIR, `${locale}.json`);
  const mobileFile = path.join(MOBILE_DIR, `${locale}.json`);

  if (!fs.existsSync(mobileFile)) {
    console.log(`MISSING  ${locale} — meetzo-mobile/messages/${locale}.json does not exist`);
    problems++;
    continue;
  }

  const web = readJson(webFile);
  const mobile = readJson(mobileFile);
  const source = web.welcome;

  if (!source || typeof source !== "object") {
    console.log(`NO SOURCE ${locale} — meetzo-web/messages/${locale}.json has no welcome namespace yet`);
    problems++;
    continue;
  }

  const sourceKeys = Object.keys(source);
  const same = mobile.welcome
    && sourceKeys.length === Object.keys(mobile.welcome).length
    && sourceKeys.every((k) => mobile.welcome[k] === source[k]);

  if (same) {
    console.log(`OK       ${locale} — welcome ${sourceKeys.length} keys already in step`);
    continue;
  }

  if (CHECK) {
    console.log(`DRIFT    ${locale} — mobile welcome differs from web (${sourceKeys.length} keys to write)`);
    problems++;
    continue;
  }

  // `welcome` first, everything else untouched and in its original order.
  const merged = { welcome: source };
  for (const [key, value] of Object.entries(mobile)) {
    if (key === "welcome") continue;
    merged[key] = value;
  }
  writeJson(mobileFile, merged);
  console.log(`WROTE    ${locale} — welcome ${sourceKeys.length} keys into meetzo-mobile`);
}

if (problems > 0) {
  console.log(`\nlocalize-welcome: ${problems} locale(s) still out of step`);
  process.exit(1);
}
console.log("\nlocalize-welcome: both projects carry the same landing copy");
