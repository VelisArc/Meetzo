#!/usr/bin/env node
// Wiring audit — the string-keyed connections TypeScript cannot check.
//
// A component can dispatch a custom event nobody listens to, a bot keyboard can
// render a button whose callback prefix no handler knows, the server can push a
// socket event no client switches on, a storage key can be read that nothing
// ever writes, and a page can read a query parameter no link produces. Each of
// those compiles, ships, and then silently does nothing — the same class of
// defect as a handler that was never wired up.
//
// Scope per check: custom events are compared inside one app (a web dispatch
// listened to only by the native app is still a bug there), while sockets, bot
// callbacks, and query parameters are compared across the whole ecosystem,
// because those names are shared on purpose — the server sends, a client reads.
const fs = require("fs");
const path = require("path");

const PROJECTS = ["meetzo-web", "meetzo-server"];
const SKIP_DIRS = new Set(["node_modules", ".next", "out", "android", "ios", "dist", "data", ".git"]);

function walk(dir, files = []) {
  if (!fs.existsSync(dir)) return files;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") && entry.name !== ".env.example") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full, files);
    } else if (/\.(ts|tsx|js|cjs|mjs)$/.test(entry.name)) {
      files.push(full);
    }
  }
  return files;
}

const readFiles = (files) => files.map((f) => ({ f, src: fs.readFileSync(f, "utf8") }));

const load = (project) => readFiles(walk(path.join(project, "src")));
const loadAll = (projects) => projects.flatMap((p) => load(p));

function literals(blobs, patterns, group = 2) {
  const out = new Map();
  const list = Array.isArray(patterns) ? patterns : [patterns];
  for (const { f, src } of blobs) {
    for (const pattern of list) {
      for (const m of src.matchAll(pattern)) {
        const value = m[group] || m[1];
        if (!value || value.includes("${")) continue;
        if (!out.has(value)) out.set(value, `${f}:${src.slice(0, m.index).split("\n").length}`);
      }
    }
  }
  return out;
}

// Events the browser (or a Web API) dispatches itself — an app never does.
const BROWSER_EVENTS = new Set(
  ("load error abort message online offline focus blur resize visibilitychange scroll " +
    "keydown keyupkeypress mousedown mouseup mousemove mouseover mouseout mouseenter mouseleave " +
    "click dblclick contextmenu touchstart touchmove touchend touchcancel pointerdown pointerup " +
    "pointermove pointerenter pointerleave dragover dragleave drop dragstart dragend change input " +
    "submit reset focusin focusout paste copy cut beforeunload unload pagehide pageshow hashchange " +
    "popstate freeze resume beforeinstallprompt appinstalled installationchange open close " +
    "connecting connected reconnect reconnectattempt push pushsubscriptionchange notificationclick " +
    "notificationclose animationend animationstart transitionend transitionstart play pause ended " +
    "timeupdate volumechange ratechange canplay success statuschange permissionchange " +
    "orientationchange languagechange storage unhandledrejection securitypolicyviolation " +
    "formdata error statechange updateready noupdateavailable updateavailable")
    .split(/\s+/)
    .filter(Boolean)
);

// Parameters produced outside the app (OAuth providers, CDNs, share targets).
//  - reset / email: the auth page is opened from the password-reset e-mail the
//    server sends, so no link inside the app produces them.
//  - kind / matchId / requesterUid: internal server-to-server calls whose query
//    string is built from a variable (`?${query}` in chat.ts and the web push
//    route), so a literal regex cannot see the key.
//  - clientId / since / entityTypes: the cross-platform sync protocol's GET
//    parameters, produced by native offline clients that live outside the
//    trees this web-focused audit scans.
//  - sessionId: WebSocket room id for the realtime collaboration socket.
const EXTERNAL_PARAMS = new Set([
  "code", "state", "error", "error_description", "scope", "iss", "aud", "v", "ext",
  "reset", "reactivate", "until", "email", "kind", "matchId", "requesterUid",
  "clientId", "since", "entityTypes", "sessionId",
]);

let issues = 0;

function report(title, orphans, label) {
  if (!orphans.length) {
    console.log(`${title}: ok`);
    return;
  }
  issues += orphans.length;
  console.log(`\n${title}: ${orphans.length} ${label}`);
  for (const line of orphans) console.log(`  ${line}`);
}

// Handlers test the payload by prefix (`data.startsWith("obpick_")`) or by
// equality on a whole token, so a button named "obpick_gender_visible" counts as
// handled when any handler token is a prefix of it.
function handledBy(prefix, tokens) {
  for (const token of tokens) {
    if (token === prefix) return true;
    if (prefix.startsWith(token)) return true;
    if (token.startsWith(prefix)) return true;
  }
  return false;
}

const apps = [];
for (const project of PROJECTS) {
  const root = path.join(project, "src");
  if (!fs.existsSync(root)) continue;
  const blobs = load(project);
  apps.push({ project, short: project.replace("meetzo-", ""), blobs });

  // 1. Custom events, per app.
  const listeners = literals(blobs, /\baddEventListener\(\s*(["'`])([a-z][a-z0-9_-]{3,})\1/g);
  const dispatchers = literals(blobs, /\bdispatchEvent\(\s*new\s+(?:Custom)?Event\(\s*(["'`])([a-z][a-z0-9_-]{3,})\1/g);
  const eventOrphans = [];
  for (const [name, where] of dispatchers) {
    if (!listeners.has(name)) eventOrphans.push(`dispatched but nobody listens: "${name}" (${where})`);
  }
  for (const [name, where] of listeners) {
    if (!dispatchers.has(name) && !BROWSER_EVENTS.has(name)) eventOrphans.push(`listened but never dispatched: "${name}" (${where})`);
  }
  report(`${project} custom events`, eventOrphans, "orphan(s)");

  // 2. Storage keys, per app.
  const writes = literals(blobs, [
    /\b(?:local|session)Storage\.setItem\(\s*(["'`])([a-z][a-z0-9_]{3,})\1/g,
    /\b(?:set|save|store|write|persist)Local(?:Storage)?\(\s*(["'`])([a-z][a-z0-9_]{3,})\1/g,
    /\bsetLocal\(\s*(["'`])([a-z][a-z0-9_]{3,})\1/g,
  ]);
  const reads = literals(blobs, [
    /\b(?:local|session)Storage\.getItem\(\s*(["'`])([a-z][a-z0-9_]{3,})\1/g,
    /\b(?:get|load|read|retrieve)Local(?:Storage)?\(\s*(["'`])([a-z][a-z0-9_]{3,})\1/g,
    /\bgetLocal\(\s*(["'`])([a-z][a-z0-9_]{3,})\1/g,
  ]);
  const removed = literals(blobs, /\b(?:local|session)Storage\.removeItem\(\s*(["'`])([a-z][a-z0-9_]{3,})\1/g);
  const storageOrphans = [];
  for (const [key, where] of reads) {
    if (!writes.has(key)) storageOrphans.push(`read but never written: "${key}" (${where})`);
  }
  for (const [key, where] of writes) {
    if (!reads.has(key) && !removed.has(key)) storageOrphans.push(`written but never read: "${key}" (${where})`);
  }
  report(`${project} storage keys`, storageOrphans, "orphan(s)");
}

// 3. Bot callbacks — one engine, two copies (the web bundle and the server), so
//    compare each copy's own buttons against its own handlers.
for (const { project, blobs } of apps) {
  const engineBlobs = blobs.filter(({ f }) => /telegram[\\/]engine|telegramEngine/.test(f));
  if (!engineBlobs.length) continue;
  const buttons = literals(engineBlobs, /callback_data:\s*(["'`])([a-z][a-z0-9_]*)[:_]/g);
  const tokens = new Set();
  for (const { src } of engineBlobs) {
    for (const m of src.matchAll(/\.startsWith\(\s*(["'`])([a-z][a-z0-9_]*)[:_]/g)) tokens.add(m[2]);
    for (const m of src.matchAll(/(?:===|==)\s*(["'`])([a-z][a-z0-9_]+)\1/g)) tokens.add(m[2]);
    for (const m of src.matchAll(/case\s*(["'`])([a-z][a-z0-9_]+)\1\s*:/g)) tokens.add(m[2]);
    for (const m of src.matchAll(/(?:action|kind|verb|op|cmd)\s*===?\s*(["'`])([a-z][a-z0-9_]+)\1/g)) tokens.add(m[2]);
    for (const m of src.matchAll(/replace\(\s*\/\^([a-z0-9_|]+)[/_]/gi)) for (const p of m[1].split("|")) tokens.add(p);
    for (const m of src.matchAll(/slice\(\s*(["'`])([a-z][a-z0-9_]*)[:_]\1/g)) tokens.add(m[2]);
    for (const m of src.matchAll(/split\(\s*(["'`])[:_]\1\s*\)/g)) tokens.add("");
  }
  // Prefixes handled through a generic split(":") + action === "x" fall through
  // handledBy(); an empty token means the dispatcher splits the payload at all.
  const genericSplit = tokens.delete("");
  const orphans = [];
  for (const [prefix, where] of buttons) {
    if (handledBy(prefix, tokens)) continue;
    if (genericSplit) {
      // The dispatcher also does `const [action, target] = data.split(":")`;
      // collect those action comparisons from the same file set.
      const actionNames = new Set();
      for (const { src } of engineBlobs) {
        for (const m of src.matchAll(/\[(\s*)?action\s*,/g)) void m;
        for (const m of src.matchAll(/\baction\s*===?\s*(["'`])([a-z][a-z0-9_]+)\1/g)) actionNames.add(m[2]);
      }
      if (actionNames.has(prefix)) continue;
    }
    orphans.push(`keyboard button "${prefix}" has no handler (${where})`);
  }
  report(`${project} bot callbacks`, orphans, "orphan(s)");
}

// 4. Socket events: the server sends, the apps read.
{
  const server = apps.find((a) => a.project === "meetzo-server");
  const clients = apps.filter((a) => a.project !== "meetzo-server");
  if (server && clients.length) {
    const sent = literals(server.blobs, [
      /\{\s*event:\s*(["'`])([a-z][a-z0-9_-]{2,})\1/g,
      /\bsend(?:String|Frame|ToUser|All)?\(\s*[^,()]+,\s*(["'`])([a-z][a-z0-9_-]{2,})\1/g,
    ]);
    const handled = literals(loadAll(clients.map((c) => c.project).concat(["meetzo-server"])), [
      /\bevent\s*===?\s*(["'`])([a-z][a-z0-9_-]{2,})\1/g,
      /\.type\s*===?\s*(["'`])([a-z][a-z0-9_-]{2,})\1/g,
      /case\s*(["'`])([a-z][a-z0-9_-]{2,})\1\s*:/g,
      // socket.io style: socket.on("message_delivered", handler)
      /\b(?:socket|ws|wsRef|channel)\.(?:on|off|once)\(\s*(["'`])([a-z][a-z0-9_-]{2,})\1/g,
      /\baddEventListener\(\s*(["'`])([a-z][a-z0-9_-]{2,})\1/g,
    ]);
    const orphans = [];
    for (const [name, where] of sent) {
      if (name === "ping" || name === "pong" || name === "error") continue;
      if (!handled.has(name)) orphans.push(`server sends socket event "${name}" but no client handles it (${where})`);
    }
    report("socket events (server → clients)", orphans, "orphan(s)");
  }
}

// 5. Query parameters: the API reads them, the apps produce them.
{
  const server = apps.find((a) => a.project === "meetzo-server");
  const clients = apps.filter((a) => a.project !== "meetzo-server");
  if (server && clients.length) {
    const clientBlobs = loadAll(clients.map((c) => c.project));
    const clientProduced = literals(clientBlobs, [
      /[?&]([a-zA-Z][a-zA-Z0-9_]{1,})=/g,
      /\b(?:params|searchParams|query|sp|q)\.(?:set|append|delete)\(\s*(["'`])([\w-]+)\1/g,
    ]);
    // A query-builder call such as qs({ status, plan, sort }) sends every key in
    // its object literal; the generic patterns above cannot see through it.
    for (const { f, src } of clientBlobs) {
      for (const call of src.matchAll(/\bqs\(\s*\{([^}]*)\}/g)) {
        // Both `key: value` and shorthand `{ key }` forms.
        for (const key of call[1].matchAll(/(?:^|,)\s*([a-zA-Z][\w]*)\s*(?=,|:|$)/g)) {
          if (!clientProduced.has(key[1])) clientProduced.set(key[1], f);
        }
      }
      // Key-array builders like `const scalarKeys = ["location", "query", "orderBy"] as const;`
      for (const arr of src.matchAll(/\b[a-zA-Z]+Keys\s*=\s*\[([^\]]+)\]/g)) {
        for (const k of arr[1].matchAll(/(["'])([a-zA-Z][a-zA-Z0-9_]*)\1/g)) {
          if (!clientProduced.has(k[2])) clientProduced.set(k[2], f);
        }
      }
    }
    const serverProduced = literals(server.blobs, [
      /[?&]([a-zA-Z][a-zA-Z0-9_]{1,})=/g,
      /\b(?:params|searchParams|query|sp|q)\.(?:set|append)\(\s*(["'`])([\w-]+)\1/g,
    ]);
    const internalProduced = new Map([...clientProduced, ...serverProduced]);
    const reads = literals(server.blobs, /(?:searchParams|params)\.get\(\s*(["'`])([a-zA-Z][a-zA-Z0-9_]{1,})\1/g);
    const orphans = [];
    for (const [name, where] of reads) {
      if (internalProduced.has(name) || EXTERNAL_PARAMS.has(name)) continue;
      orphans.push(`API reads "?${name}=" but no client or route produces it (${where})`);
    }
    // Params a page reads but no link in that same app produces.
    for (const { project, blobs } of clients) {
      const pageReads = literals(blobs, /searchParams\.get\(\s*(["'`])([a-zA-Z][a-zA-Z0-9_]{1,})\1/g);
      const produced = literals(blobs, [
        /[?&]([a-zA-Z][a-zA-Z0-9_]{1,})=/g,
        /\b(?:params|searchParams|query|sp|q)\.(?:set|append|delete)\(\s*(["'`])([\w-]+)\1/g,
      ]);
      for (const { src } of blobs) {
        for (const call of src.matchAll(/\bqs\(\s*\{([^}]*)\}/g)) {
          for (const key of call[1].matchAll(/(?:^|,)\s*([a-zA-Z][\w]*)\s*(?=,|:|$)/g)) produced.set(key[1], "qs");
        }
      }
      for (const [name, where] of pageReads) {
        if (!produced.has(name) && !EXTERNAL_PARAMS.has(name)) orphans.push(`${project} reads "?${name}=" but no link in it produces it (${where})`);
      }
    }
    report("query parameters", orphans, "orphan(s)");
  }
}

console.log(issues ? `\n${issues} wiring issue(s)` : "\nWiring clean");
process.exit(issues ? 1 : 0);
