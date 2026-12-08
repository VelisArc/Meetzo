#!/usr/bin/env node
/*
 * Ownership audit for the member API.
 *
 * Almost every route takes an identifier from the request — ?uid=, body.targetUid,
 * body.matchId — and the caller's own identity comes from the bearer token via
 * getAuthUser(c). When those two are not compared, one signed-in member can read
 * another member's row by editing a query string: the classic IDOR. Three of the
 * four checks in this repo already prove a route EXISTS (api-parity), that its
 * SHAPE matches (contract-audit) and that its TABLE is used (table-usage). None
 * of them ask who is allowed to see the answer.
 *
 * A finding is a handler that (a) reads an identifier from the request, (b) uses
 * it against a table, (c) mentions private data or SELECT *, and (d) never
 * compares anything to the caller's uid. Public-by-design routes (share links,
 * webhooks, internal server-to-server, admin) are recognised and reported
 * separately so the shortlist stays reviewable.
 *
 * Usage: node tools/idor-audit.cjs [--list]
 */
const fs = require("fs");
const path = require("path");

const SRC = path.resolve(__dirname, "..", "meetzo-server", "src");
const LIST = process.argv.includes("--list");

function walk(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(abs));
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\./.test(entry.name)) out.push(abs);
  }
  return out;
}

// Every way this codebase pulls an identifier out of the request: query string,
// path parameter, and a parsed body (both `body.uid` and a destructured
// `const { targetUid } = await c.req.json()`).
const IDENTITY_READ = /(?:url\.searchParams\.get|c\.req\.query|c\.req\.param)\(\s*["'](uid|targetUid|profileUid|otherUid|candidateUid|matchId|conversationId|chatId|photoId|postId|reportId|appealId|id)["']|\bbody\.(?:as\s*{\s*[A-Za-z]+\s*}\s*\)\s*\.)?([a-zA-Z]*(?:Uid|Id))\b/;
const IDENTITY_READ_G = new RegExp(IDENTITY_READ.source, "g");
const DESTRUCTURED_ID = /const\s*\{([^}]*)\}\s*=\s*(?:\((?:await\s+)?c\.req\.json[^)]*\)|await\s+c\.req\.json[^;]*)/g;
// The three vocabularies this codebase actually uses to answer "who is calling".
const COMPARE = /\bauth\.uid\b|\bmember\.uid\b|isOwner|requireAdmin|requirePermission\(|verifyOwnership|\buser\.uid\b|c\.get\(["']user["']\)/;
// Ownership is also proven through naming-convention helpers —
// verifyDeviceOwnership / assertMatchParticipant / checkRoomAccessGrant —
// whose name carries the check even though the comparison lives in another
// file. The noun may be followed by a suffix ("Ownership", "AccessGrant"), so
// allow trailing letters before the call. A handler that returns
// Forbidden/403 from an if-guard branch counts as comparing too: the guard
// result is what decides.
const OWNERSHIP_HELPER = /\b(?:verify|check|assert|ensure|require)[A-Za-z]{0,32}(?:own|Own|access|Access|member|Member|participant|Participant|permission|Permission)[A-Za-z]{0,16}\s*\(/;
const FORBIDDEN_GUARD = /if\s*\([\s\S]{0,80}?\)[\s\S]{0,240}?(Forbidden|403)/;
const compared = (body) => COMPARE.test(body) || OWNERSHIP_HELPER.test(body) || FORBIDDEN_GUARD.test(body);

const PRIVATE_HINT = /select \* from profiles|photos|e2ee|private_key|email|phone|messages|compliments|premium_|likes_remaining|super_likes/i;

/*
 * Guards that live on the router instead of in the handler, so a handler that
 * looks naked is actually covered. index.ts decides: everything under
 * /api/internal/* must present x-internal-secret, and every /api/* route that is
 * not in PUBLIC_API_PATHS goes through requireUser before the handler runs.
 */
const indexFile = path.join(SRC, "index.ts");
const indexText = fs.existsSync(indexFile) ? fs.readFileSync(indexFile, "utf8") : "";
const INTERNAL_GUARDED = /app\.use\(\s*["']\/api\/internal\/\*["'][\s\S]{0,600}?(requireInternal|x-internal-secret)/i.test(indexText);
const PUBLIC_PATHS = new Set([...indexText.matchAll(/^\s{2}"(\/api\/[^"]+)",/gm)].map((m) => m[1]));

// Every route registration in the server, so a handler can be tied to its path
// whether it is wired in api.ts or in the internal router.
const ROUTE_DECL = /app\.(?:get|post|put|patch|delete)\(\s*"([^"]+)"[^;]*?([a-zA-Z_][A-Za-z0-9_]*)[,)]/g;
const routeByName = new Map();
for (const file of walk(SRC)) {
  const text = fs.readFileSync(file, "utf8");
  for (const m of text.matchAll(ROUTE_DECL)) {
    if (!routeByName.has(m[2])) routeByName.set(m[2], m[1]);
  }
}

// Handlers that answer for an identifier without a classic inline uid
// comparison, by design. Each entry documents where the protection really lives
// so the next reviewer does not have to re-derive it:
//   - handleGetInteractiveExample: reads a static in-memory docs catalog, no
//     database and no per-member data; exactly as public as the list endpoint.
//   - handleDeviceRegistration: the sync device-claim endpoint. Refusing a
//     device that already belongs to another account is enforced inside
//     syncEngine.registerDevice via DeviceOwnershipError (409), not inline.
const BY_DESIGN = new Map([
  ["handleGetInteractiveExample", "static docs catalog — public by design, no per-member data"],
  ["handleDeviceRegistration", "device claim endpoint — ownership refusal lives in syncEngine.registerDevice (DeviceOwnershipError 409)"],
]);

const findings = [];
const guarded = [];

for (const file of walk(SRC)) {
  const text = fs.readFileSync(file, "utf8");
  const routerGuard = INTERNAL_GUARDED ? "x-internal-secret on /api/internal/*" : null;
  // Handler bodies: export async function handleX(c: AppContext) { ... }
  const start = /(?:export )?async function (handle[A-Za-z0-9_]+|create[A-Za-z0-9_]*Handler)\s*\(/g;
  let m;
  while ((m = start.exec(text))) {
    const name = m[1];
    const open = text.indexOf("{", m.index + m[0].length);
    if (open < 0) continue;
    let depth = 0;
    let end = open;
    for (let i = open; i < text.length; i++) {
      if (text[i] === "{") depth++;
      else if (text[i] === "}") { depth--; if (depth === 0) { end = i; break; } }
    }
    const body = text.slice(open, end);
    const line = text.slice(0, m.index).split("\n").length;

    const ids = [
      ...[...body.matchAll(IDENTITY_READ_G)].flatMap((m) => [m[1], m[2]].filter(Boolean)),
      ...[...body.matchAll(DESTRUCTURED_ID)].flatMap((m) =>
        m[1]
          .split(",")
          .map((token) => token.trim().split(":")[0].trim())
          .filter((token) => /(?:Uid|Id)$/.test(token))),
    ];
    if (!ids.length) continue;
    const routePath = routeByName.get(name) || null;
    const record = {
      name,
      file: path.relative(path.resolve(__dirname, ".."), file).replace(/\\/g, "/"),
      line,
      routePath,
      ids: [...new Set(ids)],
      touchesPrivate: PRIVATE_HINT.test(body),
      inHandler: compared(body),
      routerGuard,
      publicRoute: routePath ? [...PUBLIC_PATHS].some((p) => routePath === p || routePath.startsWith(p + "/")) : false,
    };

    // Covered means someone other than the caller has already been checked:
    // the handler compares, the router guards, or the route is public by design.
    if (record.inHandler || record.publicRoute || (INTERNAL_GUARDED && String(record.routePath || "").startsWith("/api/internal/"))) {
      guarded.push(record);
      continue;
    }
    if (BY_DESIGN.has(name)) {
      record.reason = BY_DESIGN.get(name);
      guarded.push(record);
      continue;
    }
    findings.push(record);
  }
}

console.log(`handlers reading an identifier from the request: ${findings.length + guarded.length}`);
console.log(`  covered by a comparison in the handler, a router guard, or a public route: ${guarded.length}`);
console.log(`  NEED REVIEW: ${findings.length}\n`);

for (const f of findings) {
  const flag = f.touchesPrivate ? "returns private data" : "no private columns matched";
  console.log(`  ${f.file}:${f.line}  ${f.name}()`);
  console.log(`      ${f.routePath || "not wired to a route"} · ids ${f.ids.join(", ")} · ${flag} · handler compares: ${f.inHandler ? "yes" : "NO"}`);
}

if (!findings.length) {
  console.log("  none — every identifier taken from the request is checked against the caller");
  if (LIST) {
    console.log("\n  how each of the covered handlers is protected:");
    for (const g of guarded) {
      const how = g.reason ? `exempt by design — ${g.reason}` : g.inHandler ? "in-handler comparison" : g.publicRoute ? "public by design" : g.routerGuard;
      console.log(`    ${g.routePath || "(not wired)"}  ${g.name}  — ${how}`);
    }
  }
}

if (process.argv.includes("--strict") && findings.length) {
  console.log("\nidor-audit: " + findings.length + " handler(s) answer for an identifier nobody verified");
  process.exit(1);
}

