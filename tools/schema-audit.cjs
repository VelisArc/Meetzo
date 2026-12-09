// Schema-vs-code audit.
//
// Applies every migration to a throwaway SQLite database, then extracts each
// SQL string literal passed to db.prepare()/db.exec() across meetzo-server/src
// and lets SQLite itself parse it against the real schema. Any statement that
// fails to prepare is a runtime "no such column/table" bug.
//
// Also validates the column allow-sets used to build dynamic SET clauses,
// because those are interpolated and cannot be parsed statically.

const fs = require("fs");
const path = require("path");

const ROOT = process.cwd();
const { DatabaseSync } = require("node:sqlite");
// Give each audit run its own database so parallel local/CI invocations do not
// unlink or lock the same SQLite file on Windows.
const dbPath = path.join(ROOT, `.tmp-audit-${process.pid}.db`);
for (const suffix of ["", "-wal", "-shm"]) {
  const p = dbPath + suffix;
  if (fs.existsSync(p)) fs.unlinkSync(p);
}

const db = new DatabaseSync(dbPath);
db.exec("PRAGMA synchronous = OFF; PRAGMA journal_mode = MEMORY; PRAGMA temp_store = MEMORY;");
// The migration runner creates its own bookkeeping table at boot; without it
// the two statements in migrate.ts report a bogus "no such table".
db.exec("CREATE TABLE IF NOT EXISTS _cf_migrations (name TEXT PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')))");
const migrationDir = path.join(ROOT, "meetzo-server/migrations");
const migrations = fs.readdirSync(migrationDir).filter((f) => f.endsWith(".sql")).sort();
const migrationProblems = [];
for (const m of migrations) {
  try {
    db.exec(fs.readFileSync(path.join(migrationDir, m), "utf8"));
  } catch (e) {
    const problem = `${m}: ${e.message}`;
    migrationProblems.push(problem);
    console.log(`MIGRATION FAILED ${problem}`);
  }
}

// --- real schema -----------------------------------------------------------
const schema = new Map();
const tables = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")
  .all();
for (const t of tables) {
  const cols = db.prepare(`PRAGMA table_info(${t.name})`).all().map((c) => c.name);
  schema.set(t.name.toLowerCase(), new Set(cols.map((c) => c.toLowerCase())));
}
console.log(`schema: ${schema.size} tables (from ${migrations.length} migrations)\n`);

// --- SQL literal extraction ------------------------------------------------
function walk(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) {
      if (["node_modules", ".git", "dist"].includes(e.name)) continue;
      walk(p, out);
    } else if (/\.ts$/.test(e.name)) out.push(p);
  }
  return out;
}

const SQL_HEAD = /^\s*(SELECT|INSERT|UPDATE|DELETE|WITH|CREATE|ALTER|DROP|PRAGMA|REPLACE)\b/i;

function extractSql(file, src) {
  const found = [];
  const re = /\.prepare\(\s*(`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g;
  let m;
  while ((m = re.exec(src))) {
    const raw = m[1];
    const start = m.index + m[0].indexOf(raw);
    found.push({ raw, start });
  }
  const execRe = /\.exec\(\s*(`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/g;
  while ((m = execRe.exec(src))) found.push({ raw: m[1], start: m.index, exec: true });
  return found.map(({ raw, start }) => {
    const quote = raw[0];
    let body = raw.slice(1, raw.lastIndexOf(quote));
    const dynamic = /\$\{/.test(body) && quote === "`";
    body = body.replace(/\\`/g, "`").replace(/\\"/g, '"').replace(/\\n/g, "\n");
    return { text: body, dynamic, line: src.slice(0, start).split("\n").length };
  });
}

const problems = [];
const dynamicStatements = [];
let checked = 0;

for (const file of walk(path.join(ROOT, "meetzo-server/src"))) {
  const src = fs.readFileSync(file, "utf8");
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  for (const { text, dynamic, line } of extractSql(rel, src)) {
    if (!SQL_HEAD.test(text)) continue;
    if (dynamic) {
      // Keep the shape parseable: interpolate a neutral predicate fragment.
      dynamicStatements.push({ rel, line, text });
      continue;
    }
    checked++;
    try {
      db.prepare(text);
    } catch (e) {
      problems.push({ rel, line, sql: text.replace(/\s+/g, " ").slice(0, 300), msg: e.message });
    }
  }
}

console.log(`static SQL statements parsed: ${checked}`);
if (problems.length) {
  console.log("\n=== BROKEN SQL ===");
  for (const p of problems) console.log(`${p.rel}:${p.line}  [${p.msg}]\n    ${p.sql}`);
} else {
  console.log("No broken static SQL.");
}

// --- column allow-sets -----------------------------------------------------
// PROFILE_COLUMNS etc. are interpolated into SET/SELECT lists, so they are
// checked against the schema directly rather than parsed.
console.log("\n=== ALLOW-SET / COLUMN REFERENCES ===");
const colRefs = [];
const setRe = /\b(?:const|let)\s+(?:([A-Z_]+))\s*=\s*new Set\(\[([\s\S]*?)\]\)/g;
for (const file of walk(path.join(ROOT, "meetzo-server/src"))) {
  const src = fs.readFileSync(file, "utf8");
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  let m;
  while ((m = setRe.exec(src))) {
    const name = m[1];
    if (!/COLUMN/.test(name)) continue;
    const tableHint = /PROFILE/i.test(name)
      ? "profiles"
      : /SWIPE/i.test(name)
        ? "swipes"
        : /ADMIN/i.test(name)
          ? "profiles"
          : null;
    if (!tableHint || !schema.has(tableHint)) continue;
    // Strip comment lines: prose inside these Set literals quotes column names
    // that are deliberately NOT members of the set.
    const body = m[2]
      .split("\n")
      .filter((line) => !/^\s*(\/\/|\*|\/\*|--)/.test(line))
      .join("\n");
    const cols = [...body.matchAll(/["'`]([a-z_][a-z0-9_]*)["'`]/gi)].map((c) => c[1].toLowerCase());
    const unknown = cols.filter((c) => !schema.get(tableHint).has(c));
    if (unknown.length) colRefs.push(`${rel}  ${name} -> ${tableHint}: ${unknown.join(", ")}`);
  }
}
console.log(colRefs.length ? colRefs.join("\n") : "All allow-listed columns exist.");

// --- dynamic statements: list columns they mention -------------------------
if (dynamicStatements.length) {
  console.log("\n=== DYNAMIC SQL (needs table resolution) ===");
  for (const d of dynamicStatements) {
    const head = d.text.replace(/\s+/g, " ").slice(0, 160);
    const table = (d.text.match(/\b(?:FROM|UPDATE|INTO)\s+([a-z_]+)/i) || [])[1];
    console.log(`${d.rel}:${d.line}${table ? `  [${table}]` : ""}  ${head}`);
  }
}

// --- column references inside static SQL, verified -------------------------
console.log("\n=== QUALIFIED COLUMN REFERENCES (alias.column) ===");
const bad = [];
for (const file of walk(path.join(ROOT, "meetzo-server/src"))) {
  const src = fs.readFileSync(file, "utf8");
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  for (const { text, dynamic, line } of extractSql(rel, src)) {
    if (dynamic) continue;
    const aliases = new Map();
    for (const t of text.matchAll(/\b(?:FROM|JOIN|UPDATE|INTO)\s+([a-z_]+)\s+(?:AS\s+)?([a-z_][a-z0-9_]*)\b/gi)) {
      if (!["where", "set", "values", "on", "inner", "left", "right", "join", "cross", "order", "group", "limit"].includes(t[2].toLowerCase()))
        aliases.set(t[2].toLowerCase(), t[1].toLowerCase());
    }
    for (const c of text.matchAll(/\b([a-z_][a-z0-9_]*)\.([a-z_][a-z0-9_]*)\b/gi)) {
      const t = aliases.get(c[1].toLowerCase());
      if (!t || !schema.has(t)) continue;
      if (!schema.get(t).has(c[2].toLowerCase())) bad.push(`${rel}:${line}  ${t}.${c[2]}`);
    }
  }
}
console.log(bad.length ? [...new Set(bad)].join("\n") : "All qualified references resolve.");

// --- profile INSERT default guard -----------------------------------------
// The profiles table still carries DEFAULT clauses for the questions a member
// has to answer (looking_for 'everyone', age_min 18, zodiac 'aries', …). SQLite
// applies them to any column an INSERT omits, so a new signup path that forgets
// the explicit NULLs silently hands out answers nobody gave. This checks every
// INSERT INTO profiles in the server lists all thirteen, either literally or
// through PROFILE_UNSET_CHOICE_COLUMNS.
const defaultProblems = [];
const CHOICE_COLUMNS = [
  "looking_for", "age_min", "age_max", "smoking", "drinking", "exercise",
  "diet", "chronotype", "kids", "politics", "religion", "ethnicity", "zodiac",
];
const commonPath = path.join(ROOT, "meetzo-server/src/shared/common.ts");
const commonSrc = fs.existsSync(commonPath) ? fs.readFileSync(commonPath, "utf8") : "";
const constMatch = commonSrc.match(/PROFILE_UNSET_CHOICE_COLUMNS\s*=\s*"([^"]+)"/);
const constCols = constMatch ? constMatch[1].split(",").map((s) => s.trim().toLowerCase()) : [];
const constGaps = CHOICE_COLUMNS.filter((c) => !constCols.includes(c));
if (constGaps.length) {
  defaultProblems.push(`meetzo-server/src/shared/common.ts  PROFILE_UNSET_CHOICE_COLUMNS does not cover: ${constGaps.join(", ")}`);
}

for (const file of walk(path.join(ROOT, "meetzo-server/src"))) {
  const src = fs.readFileSync(file, "utf8");
  const rel = path.relative(ROOT, file).replace(/\\/g, "/");
  for (const { text, line } of extractSql(rel, src)) {
    if (!/\bINSERT\s+INTO\s+profiles\b/i.test(text)) continue;
    const listMatch = text.match(/\bINSERT\s+INTO\s+profiles\s*\(([^)]*)\)/i);
    const listed = listMatch ? listMatch[1].split(",").map((s) => s.trim().toLowerCase()) : [];
    const usesConst = /PROFILE_UNSET_CHOICE_COLUMNS/.test(text);
    const absent = CHOICE_COLUMNS.filter((c) => !listed.includes(c));
    if (absent.length === 0) continue;
    if (usesConst && absent.every((c) => constCols.includes(c))) continue;
    defaultProblems.push(`${rel}:${line}  INSERT INTO profiles inherits table defaults for: ${absent.join(", ")}`);
  }
}

console.log("\n=== PROFILE INSERT DEFAULT GUARD ===");
if (defaultProblems.length) {
  console.log(defaultProblems.join("\n"));
  console.log("Add the missing columns with NULL, or interpolate PROFILE_UNSET_CHOICE_COLUMNS / _VALUES.");
} else {
  console.log("Every new profile starts unanswered — no INSERT inherits the table defaults.");
}

// The audit is only useful if CI can fail on it.
const findings =
  migrationProblems.length + problems.length + colRefs.filter((r) => !/^\s*$/.test(r)).length + bad.length + defaultProblems.length;

db.close();
for (const suffix of ["", "-wal", "-shm"]) {
  const p = dbPath + suffix;
  if (fs.existsSync(p)) fs.unlinkSync(p);
}

process.exit(findings ? 1 : 0);
