// Static parity check: client /api calls vs meetzo-server routes + Next API routes.
const fs = require("fs");
const path = require("path");

function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (["node_modules", ".next", "out", "android", "ios", ".git"].includes(e.name)) continue;
      walk(p, out);
    } else if (/\.(ts|tsx|mjs|js)$/.test(e.name)) out.push(p);
  }
  return out;
}

const serverPaths = new Set();
for (const serverFile of [
  "meetzo-server/src/server/api.ts",
  "meetzo-server/src/server/internal.ts",
  "meetzo-server/src/index.ts"
]) {
  if (fs.existsSync(serverFile)) {
    const content = fs.readFileSync(serverFile, "utf8");
    for (const m of content.matchAll(/app\.(?:get|post|put|patch|delete|use)\(\s*["'`]([^"'`]+)["'`]/g)) {
      serverPaths.add(m[1].replace(/:[^/]+/g, "*"));
    }
  }
}

const nextRoutes = new Set();
for (const f of walk("meetzo-web/src/app/api")) {
  const rel = f.replace(/\\/g, "/").replace("meetzo-web/src/app/api", "/api")
    .replace(/\/route\.ts$/, "").replace(/\[([^\]]+)\]/g, ":$1");
  nextRoutes.add(rel);
}

const calls = new Map();
for (const dir of ["meetzo-web/src", "meetzo-mobile/src"]) {
  for (const f of walk(dir)) {
    const s = fs.readFileSync(f, "utf8");
    for (const m of s.matchAll(/getApiUrl\(\s*[`"]([^`"]+)[`"]/g)) calls.set(m[1], f);
    for (const m of s.matchAll(/fetch\(\s*`\$\{[^}]*API_URL\}\s*([^`?]+)/g)) calls.set(m[1], f);
    for (const m of s.matchAll(/fetch\(\s*[`"]([^`"]*\/api\/[^`"?]+)/g)) {
      calls.set(m[1].replace(/^.*?(\/api\/)/, "$1"), f);
    }
  }
}

const missing = [];
for (const [raw, file] of calls) {
  const clean = raw.split("?")[0].replace(/\$\{[^}]+\}/g, "*");
  if (!clean.startsWith("/api")) continue;
  const serverHit = [...serverPaths].some((w) =>
    w.endsWith("*") ? clean.startsWith(w.slice(0, -1)) : w === clean
  );
  const nextHit = [...nextRoutes].some((r) => {
    const norm = (x) => x.replace(/:[^/]+/g, "*");
    return norm(r) === norm(clean);
  });
  if (!serverHit && !nextHit) missing.push(`${clean}  (${file})`);
}

console.log(`client calls: ${calls.size} | server paths: ${serverPaths.size} | next routes: ${nextRoutes.size}`);
console.log(missing.length ? `MISSING:\n${missing.sort().join("\n")}` : "No missing endpoints.");
