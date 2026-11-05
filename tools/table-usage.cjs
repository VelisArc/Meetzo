// Which tables does the API actually use? A table with no writer is a dead
// feature the UI may still promise; a table with no reader is stored weight.
// Usage: node tools/table-usage.cjs [project-src-dir ...]
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const dirs = process.argv.slice(2).length
  ? process.argv.slice(2)
  : [path.join(ROOT, "meetzo-server", "src")];

const TABLES = [
  "profiles", "matches", "likes", "swipes", "messages", "reports", "otps",
  "rate_limits", "profile_views", "blocks", "compliments", "appeals", "events",
  "feedback", "login_logs", "payments", "email_log", "telegram_state",
  "telegram_messages", "telegram_groups", "telegram_group_joins",
  "telegram_group_admins", "telegram_group_bans", "telegram_group_stats",
  "match_participants", "admin_roles", "traffic_log", "payment_fulfillments",
  "profile_stats",
];

// Tables that exist because production had them, not because the VM build uses
// them. Listed here so a clean census is not confused for an unimplemented
// feature: the Telegram group engine (night-time flips, per-group bans and
// stats) was part of the old Cloudflare bot and was never ported, while the
// joins/admins tables the current bot does use are left in the real census.
const KNOWN_UNUSED = new Set([
  "telegram_groups", "telegram_group_bans", "telegram_group_stats",
]);

function collect(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collect(full));
    else if (entry.isFile() && /\.ts$/.test(entry.name)) out.push(full);
  }
  return out;
}

const files = dirs.flatMap(collect);
const src = files.map((f) => fs.readFileSync(f, "utf8")).join("\n");
console.log(`scanned ${files.length} files, ${src.length} bytes`);

const counts = {};
for (const table of TABLES) {
  const insert = (src.match(new RegExp(`INSERT (OR REPLACE )?INTO\\s+${table}\\b`, "gi")) || []).length;
  const update = (src.match(new RegExp(`UPDATE\\s+${table}\\b`, "gi")) || []).length;
  const del = (src.match(new RegExp(`DELETE FROM\\s+${table}\\b`, "gi")) || []).length;
  const read = (src.match(new RegExp(`(FROM|JOIN)\\s+${table}\\b`, "gi")) || []).length;
  counts[table] = { insert, update, del, read, writes: insert + update + del };
}

const noWriter = TABLES.filter((t) => counts[t].writes === 0 && !KNOWN_UNUSED.has(t));
const noReader = TABLES.filter((t) => counts[t].writes > 0 && counts[t].read === 0);

console.log("\nNO WRITER — the table is read but nothing in the API ever inserts/updates it:");
for (const t of noWriter) console.log(`  ${t.padEnd(26)} reads=${counts[t].read}`);
console.log("\nNO READER — the API writes it and never reads it back:");
for (const t of noReader) console.log(`  ${t.padEnd(26)} writes=${counts[t].writes}`);
if (!noWriter.length && !noReader.length) console.log("  none");
console.log("\nKNOWN UNUSED — schema kept, feature not ported to this build:");
for (const t of [...KNOWN_UNUSED].sort()) console.log(`  ${t.padEnd(26)} reads=${counts[t].read}`);
