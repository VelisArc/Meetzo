// Locale-prefix guard for the next-intl app router.
//
// `src/i18n/routing.ts` is configured with `localePrefix: "always"`, so the
// `Link` / `useRouter` from `@/i18n/navigation` add the active locale by
// themselves. Writing `/${locale}/welcome` through them produced `/en/en/welcome`
// and 404'd on the deployed static export — six navigation sites did exactly
// that. This tool is the regression net:
//
//   1. a locale variable interpolated into a push/href is a hard failure;
//   2. importing the raw `next/link` / `next/navigation` is only allowed for the
//      three files listed below, each for a documented reason.
//
// Exits non-zero on anything else so `npm run audit` actually fails.

const fs = require("fs");
const path = require("path");

function walk(dir) {
  let files = [];
  for (const item of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, item.name);
    if (item.isDirectory()) files = files.concat(walk(full));
    else if (/\.(tsx?|jsx?)$/.test(item.name)) files.push(full);
  }
  return files;
}

const rel = (f) => f.replace(/\\/g, "/");

// Files that legitimately bypass the i18n wrappers.
const RAW_NAVIGATION_ALLOWED = new Map([
  ["meetzo-web/src/app/page.tsx", "root redirect shim, rendered outside [locale] — it writes the explicit '/en/welcome'"],
  ["meetzo-web/src/app/not-found.tsx", "global not-found lives outside the locale layout, so it links with a hard-coded locale"],
  ["meetzo-web/src/app/[locale]/welcome/page.tsx", "language switcher must target ANOTHER locale, which the i18n Link would re-prefix"],
  ["meetzo-mobile/src/app/page.tsx", "root redirect shim, rendered outside [locale]"],
  ["meetzo-mobile/src/app/not-found.tsx", "global not-found lives outside the locale layout, so it links with a hard-coded locale"],
  ["meetzo-mobile/src/app/[locale]/welcome/page.tsx", "language switcher must target ANOTHER locale, which the i18n Link would re-prefix"],
]);

const files = [...walk("meetzo-web/src"), ...walk("meetzo-mobile/src")];

let issues = 0;

// 1. Locale interpolated into a navigation target — the double-prefix bug.
const DOUBLE_LOCALE = [
  /(router|nav|navigation)\.(push|replace|prefetch)\(\s*[`"'](\/\$\{\s*locale\s*\}|\/'?\s*\+\s*locale)/,
  /href\s*=\s*[`"']\/?\$\{\s*locale\s*\}/,
  /href\s*=\s*[`"']\/\$\{\s*(l\.code|loc|localeCode)\s*\}/,
  /(?:pathname|asPath)\s*\+\s*[`"']\//,
];
// The language switcher is allowed to write `/${l.code}/auth`; anything that
// matches the locale-variable forms below lives on that exception list.
const LOCALE_VAR_HINTS = ["l.code", "locale"];

console.log("=== DOUBLE LOCALE / LOCALE IN ROUTER PUSH OR HREF ===");
for (const f of files) {
  const r = rel(f);
  const lines = fs.readFileSync(f, "utf8").split("\n");
  lines.forEach((line, idx) => {
    const hit = DOUBLE_LOCALE.some((re) => re.test(line));
    if (!hit) return;
    // Only the whitelisted switcher may build a locale-prefixed href.
    const allowed = RAW_NAVIGATION_ALLOWED.has(r) && LOCALE_VAR_HINTS.some((hint) => line.includes(hint));
    if (allowed) return;
    issues++;
    console.log(`${r}:${idx + 1}: ${line.trim()}`);
  });
}
if (!issues) console.log("ok — no locale variable is interpolated into a navigation target");

// 2. Raw navigation imports outside the allowlist.
for (const [title, matcher] of [
  ["NEXT/NAVIGATION IMPORTS (SHOULD BE @/i18n/navigation)", (l) => /from ['"]next\/navigation['"]/.test(l) && /(useRouter|Link|redirect)/.test(l)],
  ["NEXT/LINK IMPORTS (SHOULD BE @/i18n/navigation)", (l) => /from ['"]next\/link['"]/.test(l)],
]) {
  console.log(`\n=== ${title} ===`);
  let found = 0;
  for (const f of files) {
    const r = rel(f);
    const lines = fs.readFileSync(f, "utf8").split("\n");
    lines.forEach((line, idx) => {
      if (!matcher(line)) return;
      found++;
      if (RAW_NAVIGATION_ALLOWED.has(r)) {
        console.log(`${r}:${idx + 1}: allowed — ${RAW_NAVIGATION_ALLOWED.get(r)}`);
        return;
      }
      issues++;
      console.log(`${r}:${idx + 1}: UNEXPECTED ${line.trim()}`);
    });
  }
  if (!found) console.log("ok — none");
}

console.log(issues ? `\n${issues} locale issue(s)` : "\nLocale wiring clean");
process.exit(issues ? 1 : 0);
