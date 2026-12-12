// Compiles the app's two metadata routes into the crawler files a static
// export can actually ship.
//
// meetzo.online is `output: "export"`: a directory of files Cloudflare Pages
// serves verbatim. `pageExtensions: ["tsx", "jsx"]` in that mode is what drops
// these two — it is the deliberate trick that keeps the 22 `src/app/api/**`
// route handlers (all `.ts`) from failing a build that cannot run them, and it
// also unregisters every other `.ts` route, including robots.ts and sitemap.ts.
// They compile, emit nothing, and https://meetzo.online/robots.txt and
// /sitemap.xml answered 404 in production while the source still said they
// existed. Search engines got no crawl rules, no URL list, no hreflang map.
//
// So the two files under src/app stay the single source of truth (they are what
// `next dev` serves and what a person edits), and this script *reads them* to
// produce the real public/robots.txt and public/sitemap.xml before the export
// runs. Nothing is duplicated, so nothing can drift:
//   locales       <- src/i18n/routing.ts
//   URLs + base    <- src/app/sitemap.ts
//   blocked routes <- src/app/robots.ts
// It then proves every page on disk is either listed for indexing or explicitly
// refused, and fails the build if a new route is neither.
//
// Usage: node scripts/gen-seo-files.mjs   (wired into `npm run build:static`)
//
// public/robots.txt and public/sitemap.xml are committed as the fallback for a
// deploy that skips this script, but a real build overwrites them with its own
// NEXT_PUBLIC_SITE_URL — Cloudflare Pages sets the apex host, so the committed
// files can name a different host than the one in production.

import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WEB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function die(msg) {
  console.error(`gen-seo-files: ${msg}`);
  process.exit(1);
}

function read(rel) {
  const p = path.join(WEB_ROOT, rel);
  if (!existsSync(p)) die(`${rel} is missing — this script reads the site structure from it.`);
  return readFileSync(p, "utf8");
}

// --- locales: the next-intl routing config is the only authority -----------
const localesBlock = read("src/i18n/routing.ts").match(/locales:\s*\[([\s\S]*?)\]/)?.[1];
if (!localesBlock) die("no `locales: [...]` array in src/i18n/routing.ts");
const locales = [...localesBlock.matchAll(/"([a-z-]+)"/g)].map((m) => m[1]);
if (locales.length < 2) die(`only ${locales.length} locale(s) parsed from src/i18n/routing.ts`);
for (const locale of locales) {
  if (!existsSync(path.join(WEB_ROOT, "messages", `${locale}.json`))) {
    die(`locale "${locale}" is routed but messages/${locale}.json does not exist`);
  }
}

// --- sitemap.ts: the public URLs, their base host and their metadata -------
const sitemapSrc = read("src/app/sitemap.ts");
const baseFromSource = sitemapSrc.match(/NEXT_PUBLIC_SITE_URL\s*\|\|\s*"(https:\/\/[^"]+)"/)?.[1];
// Deploy sets NEXT_PUBLIC_SITE_URL, and Next reads meetzo-web/.env locally; the
// generated files have to use the same host the <head> metadata uses, or the
// sitemap points crawlers at a mirror of the canonical URLs.
const envFile = existsSync(path.join(WEB_ROOT, ".env")) ? read(".env") : "";
const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ||
  envFile.match(/^NEXT_PUBLIC_SITE_URL=(.+)$/m)?.[1]?.trim() ||
  baseFromSource;
if (!siteUrl) die("no base URL: set NEXT_PUBLIC_SITE_URL or give src/app/sitemap.ts a fallback host");

// sitemap.ts keeps its own LOCALES list for the dev-mode route. If it drifts
// from the routing config, dev and production would describe different sites.
const sitemapLocales = [
  ...(sitemapSrc.match(/LOCALES\s*=\s*\[([\s\S]*?)\]/)?.[1] || "").matchAll(/"([a-z-]+)"/g),
].map((m) => m[1]);
if (sitemapLocales.length && sitemapLocales.join(",") !== locales.join(",")) {
  die(
    `src/app/sitemap.ts LOCALES [${sitemapLocales.join(", ")}] does not match ` +
      `src/i18n/routing.ts [${locales.join(", ")}]`
  );
}

const routes = [
  ...sitemapSrc.matchAll(
    /\{\s*path:\s*"([^"]*)"[^{}]*?changeFrequency:\s*"([a-z]+)"[^{}]*?priority:\s*([\d.]+)/g
  ),
].map((m) => ({ path: m[1], freq: m[2], pri: Number(m[3]) }));
if (routes.length === 0) die("no PUBLIC_ROUTES entries parsed from src/app/sitemap.ts");
const declared = (sitemapSrc.match(/\{\s*path:\s*"/g) || []).length;
if (declared !== routes.length) {
  die(
    `src/app/sitemap.ts declares ${declared} route object(s) but only ${routes.length} parsed — ` +
      `each needs path, changeFrequency and priority in that order`
  );
}
if (!routes.some((r) => r.path === "")) die("src/app/sitemap.ts does not list the homepage (path: \"\")");

// --- robots.ts: which routes a crawler must never be sent to ---------------
const robotsSrc = read("src/app/robots.ts");
const disallowBlock = robotsSrc.match(/disallow:\s*\[([\s\S]*?)\]/)?.[1];
if (!disallowBlock) die("no `disallow: [...]` array in src/app/robots.ts");
// Comment lines quote route names to explain the rule; they are not entries.
const patterns = [
  ...new Set(
    disallowBlock
      .split("\n")
      .filter((line) => !/^\s*(\/\/|\*|\/\*|--)/.test(line))
      .join("\n")
      .match(/"[^"]+"/g)
      .map((s) => s.slice(1, -1))
  ),
];
if (patterns.length === 0) die("src/app/robots.ts blocks nothing — that is almost certainly wrong");
// "/*/chat" is how robots.ts says "the chat screen in every locale".
const blocked = patterns.filter((p) => /^\*?\//.test(p) && p.includes("/*")).map((p) => p.slice(2));
const blockedFlat = patterns.filter((p) => !p.includes("/*"));

// --- prove the matrix covers the app ---------------------------------------
const pagesOnDisk = new Set();
for (const root of ["src/app/[locale]", "src/app/(public)/[locale]"]) {
  const localeApp = path.join(WEB_ROOT, root);
  if (!existsSync(localeApp)) die(`${root} does not exist`);
  if (existsSync(path.join(localeApp, "page.tsx"))) pagesOnDisk.add("");
  for (const entry of readdirSync(localeApp, { withFileTypes: true })) {
    if (entry.isDirectory() && existsSync(path.join(localeApp, entry.name, "page.tsx"))) {
      pagesOnDisk.add(`/${entry.name}`);
    }
  }
}

const publicPaths = new Set(routes.map((r) => r.path));
for (const route of routes) {
  if (!pagesOnDisk.has(route.path)) {
    die(`${route.path} is in src/app/sitemap.ts but has no localized page`);
  }
}
// localePrefix is "always", so "/admin" is reached as "/en/admin": a page is
// covered when its locale-prefixed form appears in the robots patterns.
const unaccounted = [...pagesOnDisk].filter(
  (p) => p !== "" && !publicPaths.has(p) && !blocked.some(() => patterns.includes(`/*${p}`)) && !blockedFlat.includes(p)
);
if (unaccounted.length) {
  die(
    `page(s) neither listed for indexing nor blocked: ${unaccounted.join(", ")} — ` +
      `add each to PUBLIC_ROUTES in src/app/sitemap.ts or to disallow in src/app/robots.ts`
  );
}

// --- public/robots.txt ------------------------------------------------------
const robots = [
  "User-agent: *",
  "Allow: /",
  ...patterns.map((p) => `Disallow: ${p}`),
  "",
  `Sitemap: ${siteUrl}/sitemap.xml`,
  "",
].join("\n");

// --- public/sitemap.xml ----------------------------------------------------
// One <url> per locale per public route, each carrying the full hreflang set,
// which is how a crawler learns the 20 versions of /hi/premium and /de/premium
// are one page and not duplicate content.
const today = new Date().toISOString().slice(0, 10);
const href = (locale, routePath) => `${siteUrl}/${locale}${routePath}`;
const urlBlocks = routes.flatMap((route) =>
  locales.map((locale) => {
    // x-default points a crawler at the default locale when no language
    // matches the searcher; Next's metadata route could not express it here.
    const alternates = [
      ...locales.map((l) => [l, href(l, route.path)]),
      ["x-default", href("en", route.path)],
    ]
      .map(([l, url]) => `    <xhtml:link rel="alternate" hreflang="${l}" href="${url}"/>`)
      .join("\n");
    return [
      "  <url>",
      `    <loc>${href(locale, route.path)}</loc>`,
      `    <lastmod>${today}</lastmod>`,
      `    <changefreq>${route.freq}</changefreq>`,
      `    <priority>${route.pri.toFixed(1)}</priority>`,
      alternates,
      "  </url>",
    ].join("\n");
  })
);
const sitemap = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">',
  ...urlBlocks,
  "</urlset>",
  "",
].join("\n");

writeFileSync(path.join(WEB_ROOT, "public/robots.txt"), robots);
writeFileSync(path.join(WEB_ROOT, "public/sitemap.xml"), sitemap);

console.log(
  `public/robots.txt (${patterns.length} rules) + public/sitemap.xml (${urlBlocks.length} URLs: ` +
    `${locales.length} locales × ${routes.length} routes) for ${siteUrl}`
);
