// Static parity check: every /api call site vs the routes that actually exist.
//
// Scope (the previous version only looked at browser-side calls in the two
// frontends, which hid a whole class of breakage — the Telegram bot's
// /api/internal/telegram-pending calls 404'd on the VM API and nothing flagged
// it, because the caller lives in a server-side lib rather than a page):
//   * meetzo-web client calls   -> meetzo-server or Next routes
//   * meetzo-web server-side + meetzo-server internal calls -> /api/internal/*
//   * HTTP method mismatches (a path that exists, but not for that verb)
const fs = require("fs");
const path = require("path");

function walk(dir, out = [], extensions = /\.(ts|tsx|mjs|js)$/) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (["node_modules", ".next", "out", "android", "ios", ".git", "dist"].includes(e.name)) continue;
      walk(p, out, extensions);
    } else if (extensions.test(e.name)) out.push(p);
  }
  return out;
}

function norm(x) {
  const v = x.replace(/:[^/]+/g, "*").replace(/\/+$/, "");
  return v || "/";
}

// --- provider 1: Hono routes in meetzo-server ------------------------------
// Only real handlers count: `app.use("/api/*", ...)` matches everything and
// would hide genuinely missing endpoints.
//
// Runtime truth matters here: routes in files that index.ts never imports do
// not exist at runtime (they 404), even though a client may call them. The
// previous version scanned every file in meetzo-server/src, so a whole
// unregistered module (e.g. liveStreaming's /api/streams/*) looked "existing"
// while production answered 404. Count only files reachable from index.ts;
// report the rest separately as unregistered.
function reachableServerFiles() {
  const entry = path.resolve("meetzo-server/src/index.ts");
  const seen = new Set();
  const stack = [entry];
  const resolveSpec = (fromFile, spec) => {
    if (!spec.startsWith(".")) return null;
    const base = path.resolve(path.dirname(fromFile), spec);
    const candidates = [base + ".ts", base + ".tsx", base + ".js", path.join(base, "index.ts"), base];
    if (base.endsWith(".js")) candidates.unshift(base.slice(0, -3) + ".ts");
    for (const cand of candidates) {
      if (fs.existsSync(cand) && fs.statSync(cand).isFile()) return cand;
    }
    return null;
  };
  while (stack.length) {
    const file = stack.pop();
    if (seen.has(file)) continue;
    seen.add(file);
    let src;
    try { src = fs.readFileSync(file, "utf8"); } catch { continue; }
    const re = /(?:import|export)[^'"]*from\s*['"]([^'"]+)['"]|import\s*['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g;
    let m;
    while ((m = re.exec(src))) {
      const resolved = resolveSpec(file, m[1] || m[2] || m[3]);
      if (resolved && !seen.has(resolved)) stack.push(resolved);
    }
  }
  return seen;
}
const reachableFiles = reachableServerFiles();
const unregisteredRoutes = []; // { file, route, method }
const honoRoutes = new Map(); // path -> Set<method>
for (const f of walk("meetzo-server/src")) {
  const src = fs.readFileSync(f, "utf8");
  const reachable = reachableFiles.has(path.resolve(f));
  for (const m of src.matchAll(/\b\w+\.(get|post|put|patch|delete)\(\s*["'`](\/api\/[^"'`]+)["'`]/g)) {
    const route = norm(m[2]);
    if (!reachable) {
      unregisteredRoutes.push({ file: f.replace(/\\/g, "/"), route, method: m[1].toUpperCase() });
      continue;
    }
    if (!honoRoutes.has(route)) honoRoutes.set(route, new Set());
    honoRoutes.get(route).add(m[1].toUpperCase());
  }
}

// --- provider 1b: registration order and unreachable (shadowed) routes -----
// Hono matches the first pattern that fits, so a generic route registered
// earlier (`/api/.../:id/:action`) silently wins over a specific route
// registered later (`/api/.../:id/share-contact`). Nothing else notices —
// the parity check above happily finds a "match" that never reaches the
// intended handler. Reconstruct the registration order from index.ts and
// flag any later route that an earlier route would swallow whole.
const indexPath = "meetzo-server/src/index.ts";
const indexSrc = fs.existsSync(indexPath) ? fs.readFileSync(indexPath, "utf8") : "";
const registerOrder = [...indexSrc.matchAll(/\b(register[A-Za-z0-9_]+)\(app\)/g)].map((m) => m[1]);
const fileForRegister = new Map();
for (const f of walk("meetzo-server/src")) {
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(/export\s+(?:async\s+)?function\s+(register[A-Za-z0-9_]+)\s*\(/g)) {
    if (!fileForRegister.has(m[1])) fileForRegister.set(m[1], path.normalize(f));
  }
}
const orderIndex = new Map();
for (const [i, name] of registerOrder.entries()) {
  const f = fileForRegister.get(name);
  if (f) orderIndex.set(f, i + 1);
}
orderIndex.set(path.normalize(indexPath), 0);
const orderedRoutes = [];
for (const f of walk("meetzo-server/src")) {
  // Shadowing is a runtime property of mounted routes only; unregistered
  // files are reported separately above and cannot shadow anything.
  if (!reachableFiles.has(path.resolve(f))) continue;
  const normFile = path.normalize(f);
  const src = fs.readFileSync(f, "utf8");
  for (const m of src.matchAll(/\b\w+\.(get|post|put|patch|delete)\(\s*["'`](\/api\/[^"'`]+)["'`]/g)) {
    orderedRoutes.push({
      method: m[1].toUpperCase(),
      route: norm(m[2]),
      file: f.replace(/\\/g, "/"),
      order: orderIndex.get(normFile) ?? 999,
      index: m.index,
    });
  }
}
orderedRoutes.sort((a, b) => a.order - b.order || a.index - b.index);
const starCount = (r) => r.split("/").filter((s) => s === "*").length;
function earlierPatternMatchesLater(a, b) {
  const at = a.split("/"), bt = b.split("/");
  if (at.length !== bt.length) return false;
  for (let i = 0; i < at.length; i++) {
    if (at[i] === "*" || at[i] === bt[i]) continue;
    return false; // static vs different static, or static vs param
  }
  return true;
}
const shadowed = [];
for (let i = 0; i < orderedRoutes.length; i++) {
  for (let j = i + 1; j < orderedRoutes.length; j++) {
    const a = orderedRoutes[i], b = orderedRoutes[j];
    if (a.method !== b.method) continue;
    if (a.route === b.route) continue; // re-registration is a no-op, not a shadow
    if (starCount(a.route) <= starCount(b.route)) continue; // A must be strictly more general to swallow B whole
    if (earlierPatternMatchesLater(a.route, b.route)) {
      shadowed.push(`${b.method} ${b.route}  (${b.file})  is unreachable — shadowed by ${a.route}  (${a.file})`);
    }
  }
}

// --- provider 2: Next.js API routes in meetzo-web --------------------------
const nextRoutes = new Map(); // path -> Set<method>
for (const f of walk("meetzo-web/src/app/api")) {
  if (!/route\.(ts|tsx|js)$/.test(f)) continue;
  const rel = norm(
    f
      .replace(/\\/g, "/")
      .replace("meetzo-web/src/app/api", "/api")
      .replace(/\/route\.(ts|tsx|js)$/, "")
      .replace(/\[([^\]]+)\]/g, ":$1"),
  );
  const src = fs.readFileSync(f, "utf8");
  const verbs = new Set();
  for (const m of src.matchAll(/\bexport\s+(?:async\s+)?(?:default\s+)?(?:function|const)\s+(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\b/g))
    verbs.add(m[1]);
  if (!verbs.size) ["GET", "POST"].forEach((v) => verbs.add(v));
  nextRoutes.set(rel, verbs);
}

// --- consumers -------------------------------------------------------------
const calls = []; // { path, method, where }

// An interpolated URL means two different things, and reading them the same way
// produced false "missing endpoint" reports:
//   `/api/admin/user/${encodeURIComponent(uid)}`  — a path segment → the route is /api/admin/user/*
//   `/api/admin/users${qs({ q })}`                — a query tail  → the route is /api/admin/users
// So a `${…}` that follows a "/" becomes "*", and one that does not ends the path.
function resolveInterp(raw) {
  let out = "";
  let i = 0;
  for (;;) {
    const idx = raw.indexOf("${", i);
    if (idx === -1) {
      out += raw.slice(i);
      break;
    }
    out += raw.slice(i, idx);
    if (raw[idx - 1] !== "/") break;
    let depth = 0;
    let j = idx;
    for (; j < raw.length; j++) {
      if (raw[j] === "{") depth++;
      else if (raw[j] === "}" && --depth === 0) {
        j++;
        break;
      }
    }
    out += "*";
    i = j;
  }
  return out;
}

function addCall(rawPath, method, where) {
  if (typeof rawPath !== "string" || !rawPath) return;
  let p = rawPath.split("?")[0];
  // Resolve TypeScript template expressions before converting Retrofit's
  // `{id}` placeholders; doing this in the opposite order corrupts `${id}`
  // into `$*` and creates false missing-route/method reports.
  p = resolveInterp(p).replace(/\{[^}]+\}/g, "*");
  if (!p.startsWith("/")) p = `/${p}`; // Retrofit base URL is the API origin
  if (!p.includes("/api/")) return;
  if (!p.startsWith("/api")) p = p.slice(p.indexOf("/api/"));
  p = norm(p);
  if (!p.startsWith("/api/")) return;
  calls.push({ path: p, method: (method || "GET").toUpperCase(), where });
}

// Client wrappers (getApiUrl / apiFetch / apiGet / apiPost / …), the bot's
// internalFetch, and raw fetch through an API_URL template.
const CALL_SHAPES = [
  { re: /getApiUrl\(\s*[`"']([^`"']+)[`"']/g, verb: null },
  { re: /apiFetch\(\s*[`"']([^`"'?]+)/g, verb: null },
  { re: /apiGet(?:<[^>]*>)?\(\s*[^,()]+,\s*[`"']([^`"'?]+)/g, verb: "GET" },
  { re: /apiPost(?:<[^>]*>)?\(\s*[^,()]+,\s*[`"']([^`"'?]+)/g, verb: "POST" },
  { re: /apiPut(?:<[^>]*>)?\(\s*[^,()]+,\s*[`"']([^`"'?]+)/g, verb: "PUT" },
  { re: /apiPatch(?:<[^>]*>)?\(\s*[^,()]+,\s*[`"']([^`"'?]+)/g, verb: "PATCH" },
  { re: /apiDelete(?:<[^>]*>)?\(\s*[^,()]+,\s*[`"']([^`"'?]+)/g, verb: "DELETE" },
  { re: /internalFetch\(\s*[`"']([^`"'?]+)/g, verb: null },
  {
    re: /fetch\(\s*[`"'][^`"']*?\$\{[^}]{0,90}(?:API_URL|API_INTERNAL_URL|internalApiUrl|INTERNAL_API_URL|BASE_URL|baseUrl)[^}]*\}([^`"'\s?]+)/g,
    verb: null,
  },
];

// Locally-named wrappers inside a client module. adminApi.ts funnels every
// console call through one `request(path)` helper, which is invisible to the
// shapes above — so the whole admin surface used to be reported as a server
// capability nobody could reach. Applied to the client trees only: run against
// meetzo-server/src it would match the route registrations themselves
// (`app.get("/api/health", …)`) and report zero orphans by construction.
const CLIENT_SHAPES = [
  { re: /\b(?:request|apiRequest|http|api|call|send)\s*(?:<[^>]*>)?\(\s*[`"'](\/api\/[^`"'\s]*)/g, verb: null },
  // A few feature modules use descriptive wrapper names (`relationshipRequest`,
  // `pulseRequest`) around apiFetch(path). Their callers pass concrete route
  // strings here, so inspect these calls the same way as a local `request`.
  { re: /\b[A-Za-z_$][\w$]*Request\s*(?:<[^>]*>)?\(\s*[`"'](\/api\/[^`"'\s]*)/g, verb: null },
  // Feature components often wrap apiFetch in a typed `request<T>(path)`
  // helper. Inspect the wrapper call sites too; looking only at apiFetch(path)
  // inside the helper loses every concrete endpoint passed by its callers.
  { re: /\brequest\s*(?:<[^>]*>)?\(\s*[`"'](\/api\/[^`"'\s]*)/g, verb: null },
  { re: /\boptionalRequest\s*(?:<[^>]*>)?\(\s*[`"'](\/api\/[^`"'\s]*)/g, verb: null },
  // GamificationHub passes the endpoint as the SECOND argument of its local
  // runAction(key, path, …) helper, which then POSTs via request(path). Without
  // this shape both daily-bonus and challenge-claim are reported as server
  // routes no client can reach. The helper is POST-only, so seed that verb.
  { re: /\brunAction\s*(?:<[^>]*>)?\(\s*[^,()]+,\s*[`"'](\/api\/[^`"'\s]*)/g, verb: "POST" },
];

function directFetchMethod(src, index) {
  // CALL_SHAPES points inside the URL string. Counting parentheses from that
  // point starts with unmatched `getApiUrl(` syntax, and a template literal's
  // closing backtick is mistaken for its opening delimiter. Find the fetch
  // call that actually contains the URL, then inspect its balanced arguments.
  const preceding = src.slice(0, index);
  const fetchStarts = [...preceding.matchAll(/\bfetch\s*\(/g)];
  for (let candidate = fetchStarts.length - 1; candidate >= 0; candidate--) {
    const start = fetchStarts[candidate].index;
    if (start === undefined) continue;
    const open = src.indexOf("(", start);
    let depth = 0;
    let quote = "";
    let close = -1;
    for (let i = open; i < src.length; i++) {
      const ch = src[i];
      if (quote) {
        if (ch === "\\") { i++; continue; }
        if (ch === quote) quote = "";
        continue;
      }
      if (ch === "/" && src[i + 1] === "/") {
        while (i < src.length && src[i] !== "\n") i++;
        continue;
      }
      if (ch === "/" && src[i + 1] === "*") {
        i += 2;
        while (i < src.length && !(src[i] === "*" && src[i + 1] === "/")) i++;
        i++;
        continue;
      }
      if (ch === "'" || ch === '"' || ch === "`") { quote = ch; continue; }
      if (ch === "(") depth++;
      else if (ch === ")" && --depth === 0) { close = i; break; }
    }
    if (close < index) continue;
    const call = src.slice(open, close + 1);
    const method = call.match(/\bmethod\s*:\s*["'`](GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)["'`]/i);
    return method?.[1].toUpperCase() ?? null;
  }
  return null;
}

function inferMethod(src, index, fallback) {
  const directFetch = directFetchMethod(src, index);
  if (directFetch) return directFetch;
  // Follow a URL local to the containing function. A fixed character window
  // misses long signatures and mislabels writes as GETs (including gifts,
  // check-ins, rewards, and chat translation).
  const prefixSource = src.slice(0, index);
  const functionStarts = [...prefixSource.matchAll(/\b(?:export\s+)?(?:async\s+)?function\s+[\w$]+\s*\(/g)];
  const functionStart = functionStarts.at(-1)?.index ?? Math.max(0, index - 4000);
  const prefix = src.slice(functionStart, index);
  // XMLHttpRequest puts the verb before the URL, unlike fetch options.
  const xhr = prefix.match(/\.open\(\s*["'`](\w+)["'`]\s*,\s*$/);
  if (xhr) return xhr[1].toUpperCase();
  // Direct fetch calls can wrap getApiUrl across multiple lines. The general
  // statement scanner below starts at the URL expression and can see an
  // unmatched opening fetch parenthesis, which sends its depth below zero
  // before reaching the options object. Resolve this common shape from the
  // call head and first options object explicitly.
  if (/\bfetch\(\s*$/.test(prefix)) {
    const directFetch = src.slice(index).match(
      /^getApiUrl\(\s*`(?:\\.|[^`])*`\s*\)\s*,\s*\{([\s\S]*?)\}/,
    );
    const method = directFetch?.[1].match(/\bmethod\s*:\s*["'`](\w+)["'`]/);
    if (method) return method[1].toUpperCase();
  }
  // CALL_SHAPES points at the string inside getApiUrl("/api/…"), so the
  // assignment prefix already includes `getApiUrl(` at this point.
  const assigned = prefix.match(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:(?:new\s+URL\(\s*)?getApiUrl\(\s*)$/)
    || prefix.match(/\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:new\s+URL\(\s*)?$/);
  if (assigned) {
    const tail = src.slice(index);
    const nextFunction = tail.search(/\n\s*(?:export\s+)?(?:async\s+)?function\s+[\w$]+\s*\(/);
    const scope = nextFunction === -1 ? tail.slice(0, 4000) : tail.slice(0, nextFunction);
    const escaped = assigned[1].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const call = scope.match(new RegExp(
      "\\b(?:apiFetch|fetch)\\(\\s*" + escaped + "\\s*,\\s*\\{[\\s\\S]{0,1600}?\\bmethod\\s*:\\s*[\"'](\\w+)[\"']",
    ));
    if (call) return call[1].toUpperCase();
  }

  // Scan the ENTIRE statement the match lives in - not a character window and
  // not just the innermost parentheses. Innermost-paren scanning broke on
  // apiFetch(getApiUrl("/api/..."), { method: "POST" }) because the options
  // object lives in the OUTER call; fixed windows bled into the next helper (a
  // group-chat invite POST re-labelled DELETE from a neighbouring kick
  // helper). Depth covers (), [] and {} so option objects stay in scope; the
  // statement ends at ';', a closing '}', or a newline that starts a fresh
  // statement (the next significant char is not a continuation such as '.',
  // ',', ')', ']', '}' or an operator).
  const tail = src.slice(index);
  let depth = 0;
  let inStr = null;
  let lastSignificant = "";
  let end = tail.length;
  for (let i = 0; i < tail.length; i++) {
    const ch = tail[i];
    if (inStr) {
      if (ch === "\\") { i++; continue; }
      if (ch === inStr) { inStr = null; lastSignificant = ch; }
      continue;
    }
    if (ch === "/" && tail[i + 1] === "/") { while (i < tail.length && tail[i] !== "\n") i++; continue; }
    if (ch === "/" && tail[i + 1] === "*") { i += 2; while (i < tail.length && !(tail[i] === "*" && tail[i + 1] === "/")) i++; i++; continue; }
    if (ch === "'" || ch === '"' || ch === "`") { inStr = ch; lastSignificant = ch; continue; }
    if (ch === "(" || ch === "[" || ch === "{") { depth++; lastSignificant = ch; continue; }
    if (ch === ")" || ch === "]" || ch === "}") {
      depth--;
      if (ch === "}" && depth < 0) { end = i; break; }
      lastSignificant = ch;
      continue;
    }
    if (ch === ";" && depth <= 0) { end = i; break; }
    if (ch === "," && depth <= 0) continue; // sibling arguments stay in scope
    if (ch === "\n" && depth <= 0 && lastSignificant) {
      const nextSig = tail.slice(i + 1).match(/\S/);
      const continuation = !nextSig || [",", ".", ")", "]", "}", ";", "?", ":", "+", "-", "*", "/", "&", "|", "=", "<", ">"].includes(nextSig[0]);
      if (!continuation) { end = i; break; }
      lastSignificant = "";
      continue;
    }
    if (!/\s/.test(ch)) lastSignificant = ch;
  }
  const scope = tail.slice(0, end);
  const verbRe = /(?:method:\s*["'`](\w+)["'`])|(?:\bjson\(\s*["'`](\w+)["'`])/g;
  let verb = null;
  for (const m of scope.matchAll(verbRe)) {
    if (m[1] || m[2]) { verb = (m[1] || m[2]).toUpperCase(); break; }
  }
  return verb || fallback;
}

function inferHelperMethod(src, index, fallback) {
  const tail = src.slice(index);
  const nextFunction = tail.slice(1).search(/\n\s*(?:export\s+)?(?:async\s+)?function\s+[\w$]+\s*\(/);
  const scope = nextFunction === -1 ? tail.slice(0, 4000) : tail.slice(0, nextFunction + 1);
  const method = scope.match(/\bmethod\s*:\s*["'`](GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)["'`]|\bjson\(\s*["'`](GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)["'`]/i);
  return (method?.[1] || method?.[2] || fallback).toUpperCase();
}

for (const dir of ["meetzo-web/src", "meetzo-server/src"]) {
  const shapes = dir.startsWith("meetzo-server")
    ? CALL_SHAPES
    : [...CALL_SHAPES, ...CLIENT_SHAPES];
  for (const f of walk(dir)) {
    const src = fs.readFileSync(f, "utf8");
    const rel = f.replace(/\\/g, "/");
    for (const { re, verb } of shapes) {
      for (const m of src.matchAll(re)) {
        const line = src.slice(0, m.index).split("\n").length;
        addCall(m[1], inferMethod(src, m.index, verb || "GET"), `${rel}:${line}`);
      }
    }

    // Resolve small URL helpers such as `const chatPath = (id) =>
    // `/api/group-chats/${id}``. Without this pass the concrete requests
    // `${chatPath(id)}/calls` and `request(chatPath(id))` are invisible to the
    // parity and unconsumed-route checks, leaving live client features marked
    // as dead server routes.
    const pathHelpers = new Map();
    for (const match of src.matchAll(/\b(?:const|let)\s+([A-Za-z_$][\w$]*)\s*=\s*\([^)]*\)\s*=>\s*`([^`]+)`/g)) {
      const helperPath = resolveInterp(match[2]);
      if (helperPath.startsWith("/api/")) pathHelpers.set(match[1], helperPath);
    }
    for (const [helper, helperPath] of pathHelpers) {
      const escapedHelper = helper.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const templatedUse = new RegExp(
        "\\$\\{" + escapedHelper + "\\([^}]*\\)\\}((?:/(?:[A-Za-z0-9_-]+|\\$\\{[^}]+\\}))*)",
        "g",
      );
      for (const match of src.matchAll(templatedUse)) {
        const suffix = resolveInterp(match[1] || "");
        const callIndex = match.index ?? 0;
        const line = src.slice(0, callIndex).split("\n").length;
        addCall(helperPath + suffix, inferHelperMethod(src, callIndex, "GET"), `${rel}:${line}`);
      }

      const directUse = new RegExp("\\b" + escapedHelper + "\\([^)]*\\)", "g");
      for (const match of src.matchAll(directUse)) {
        const callIndex = match.index ?? 0;
        // Templated uses above retain their suffix; skip the embedded helper
        // call here so it doesn't also claim the collection root.
        if (src.slice(Math.max(0, callIndex - 2), callIndex) === "${") continue;
        const line = src.slice(0, callIndex).split("\n").length;
        addCall(helperPath, inferHelperMethod(src, callIndex, "GET"), `${rel}:${line}`);
      }
    }
  }
}

// Android Retrofit service contracts are an independent API consumer. Keeping
// these in the parity graph prevents valid native-only endpoints from being
// misreported as dead server routes and catches method drift in the APK.
let androidDeclarations = 0;
for (const f of walk("meetzo-kotlin-android/app/src/main", [], /\.kt$/)) {
  const src = fs.readFileSync(f, "utf8");
  const rel = f.replace(/\\/g, "/");
  const annotationPatterns = [
    { re: /@(GET|POST|PUT|PATCH|DELETE|HEAD)\s*\(\s*["']([^"']+)["']/g, method: true },
    { re: /@HTTP\s*\(\s*method\s*=\s*["'](GET|POST|PUT|PATCH|DELETE|HEAD)["']\s*,\s*path\s*=\s*["']([^"']+)["']/g, method: true },
  ];
  for (const { re } of annotationPatterns) {
    for (const m of src.matchAll(re)) {
      const line = src.slice(0, m.index).split("\n").length;
      addCall(m[2], m[1], `${rel}:${line}`);
      androidDeclarations++;
    }
  }
}

// --- matching --------------------------------------------------------------
function lookup(p) {
  if (honoRoutes.has(p)) return honoRoutes.get(p);
  const callParts = p.split("/");
  const matches = [];
  for (const [route, verbs] of honoRoutes) {
    const routeParts = route.split("/");
    if (route.endsWith("*") && callParts.length >= routeParts.length - 1) {
      const prefix = routeParts.slice(0, -1);
      if (prefix.every((part, index) => part === "*" || callParts[index] === "*" || part === callParts[index])) matches.push({ route, verbs });
      continue;
    }
    if (routeParts.length !== callParts.length) continue;
    if (routeParts.every((part, index) => part === "*" || callParts[index] === "*" || part === callParts[index])) matches.push({ route, verbs });
  }
  if (matches.length) return new Set(matches.flatMap((match) => [...match.verbs]));
  return nextRoutes.get(p) || null;
}

const missing = [];
const wrongMethod = [];
const seen = new Set();
for (const { path: p, method, where } of calls) {
  const key = `${method} ${p}`;
  if (seen.has(key)) continue;
  seen.add(key);
  const verbs = lookup(p);
  if (!verbs) missing.push(`${key}  (${where})`);
  else if (!verbs.has(method)) wrongMethod.push(`${key}  available: ${[...verbs].sort().join("/")}  (${where})`);
}

console.log(`calls: ${seen.size} | Android Retrofit declarations: ${androidDeclarations} | hono routes: ${honoRoutes.size} | next routes: ${nextRoutes.size}`);
if (missing.length) console.log(`\nMISSING ENDPOINTS:\n${missing.sort().join("\n")}`);
else console.log("\nNo missing endpoints.");
if (wrongMethod.length) console.log(`\nMETHOD MISMATCHES:\n${wrongMethod.sort().join("\n")}`);
else console.log("No method mismatches.");

const consumed = new Set(calls.map((c) => c.path));
function callCoversRoute(callPath, route) {
  const callParts = callPath.split("/");
  const routeParts = route.split("/");
  if (route.endsWith("*")) {
    const prefix = routeParts.slice(0, -1);
    return callParts.length >= prefix.length && prefix.every((part, index) => part === "*" || callParts[index] === "*" || part === callParts[index]);
  }
  return routeParts.length === callParts.length && routeParts.every((part, index) => part === "*" || callParts[index] === "*" || part === callParts[index]);
}
const orphan = [...honoRoutes.keys()].filter((r) => !r.endsWith("*") && ![...consumed].some((p) => callCoversRoute(p, r)));
if (shadowed.length) console.log(`\nSHADOWED ROUTES — registered, but never reached:\n${shadowed.sort().join("\n")}`);
else console.log("\nNo shadowed routes.");
// A route with no client caller is only dead if a client is the only thing that
// could ever call it. Payment providers, Telegram, the mobile push pipeline and
// the deploy health check all arrive from outside a browser.
const MACHINE = (r) =>
  r.startsWith("/api/internal/") ||
  r === "/api/meetup/calendar/*" || // calendar clients fetch the signed iCalendar URL
  r.endsWith("/webhook") ||
  r === "/api/health" ||
  /^\/api\/auth\/[^/]+\/callback$/.test(r);
// Routes kept for clients shipped before the canonical endpoint existed. They
// still have to work (old APKs and cached bundles call them), so they are not
// "dead" even though current sources no longer mention them.
const BACKWARD_COMPAT = new Set([
  "/api/messages/read", // alias of POST /api/match/:id/read
  "/api/login-log", // device-label refinement for pre-2.24 clients
  "/api/auth/google/exchange", // one-use PKCE handoff retained for already shipped Android clients
]);
const dead = orphan.filter((r) => !MACHINE(r) && !BACKWARD_COMPAT.has(r));
const machine = orphan.filter(MACHINE);
console.log(`Client-unconsumed server routes: ${dead.length}`);
if (dead.length) console.log(`\nUNCONSUMED SERVER ROUTES — no client can reach these:\n${dead.sort().join("\n")}`);
else console.log("\nEvery non-machine server route has a client caller.");
if (machine.length && process.argv.includes("--list")) {
  console.log(`\nNo client caller, external consumer expected:\n${machine.sort().join("\n")}`);
}
if (unregisteredRoutes.length) {
  const byFile = new Map();
  for (const r of unregisteredRoutes) {
    if (!byFile.has(r.file)) byFile.set(r.file, new Set());
    byFile.get(r.file).add(`${r.method} ${r.route}`);
  }
  console.log(`\nUNREGISTERED SERVER FILES — routes on disk that index.ts never mounts (404 at runtime if called):`);
  for (const [file, routes] of [...byFile.entries()].sort()) {
    console.log(`  ${file}: ${routes.size} route(s)`);
  }
}

process.exit(missing.length || wrongMethod.length || shadowed.length ? 1 : 0);
