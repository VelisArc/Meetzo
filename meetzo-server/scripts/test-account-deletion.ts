/**
 * Self-test for the account-deletion coverage (src/server/api.ts).
 *
 * Deleting an account is the promise that the data goes with it. The tables
 * are written by hand, one statement at a time, and a table added later — or
 * a column added to an old one — is not something anybody thinks about when
 * they write that statement. So the coverage is checked here instead: every
 * table that holds a uid has to be either deleted or detached, and the ones
 * that are deliberately kept are named explicitly.
 *
 *   npm run test:account-deletion   (tsx, no network, ephemeral in-memory schema)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";

const ROOT = path.resolve(process.cwd());

/** Tables whose uid column is a Telegram id, not a Meetzo account. */
const TELEGRAM_ID_TABLES = new Set([
  "telegram_group_joins",
  "telegram_group_admins",
  "telegram_group_bans",
]);

/** The FTS sender id is removed by the messages table's delete trigger. */
const FTS_SOURCE_TABLES = new Map([["messages_fts", "messages"]]);

/** Every migrated account reference, taken from SQLite's actual schema. */
function uidTables(): Map<string, string[]> {
  const dir = path.join(ROOT, "migrations");
  const tables = new Map<string, string[]>();

  const db = new DatabaseSync(":memory:");
  try {
    db.exec("CREATE TABLE IF NOT EXISTS _cf_migrations (name TEXT PRIMARY KEY, applied_at TEXT DEFAULT (datetime('now')))");
    const files = fs.readdirSync(dir).filter((file) => file.endsWith(".sql")).sort();
    for (const file of files) {
      db.exec(fs.readFileSync(path.join(dir, file), "utf8"));
    }

    const names = db
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
      .all() as Array<{ name: string }>;
    for (const { name } of names) {
      const cols = db.prepare(`PRAGMA table_info("${name.replaceAll('"', '""')}")`).all() as Array<{ name: string }>;
      const uidCols = cols
        .map((column) => column.name)
        .filter((column) => /^(?:uid|uid_[ab]|user_id|[a-z][a-z0-9_]*_uid)$/i.test(column));
      if (uidCols.length) tables.set(name, uidCols);
    }
  } catch (error) {
    throw new Error(`Could not inspect migrated schema: ${error instanceof Error ? error.message : String(error)}`);
  } finally {
    db.close();
  }
  return tables;
}

/** Identity columns checked by each handler's actual DELETE/UPDATE predicates. */
function cleanupPredicates(source: string): Map<string, Set<string>> {
  const byTable = new Map<string, Set<string>>();
  const prepareSql = /\.prepare\(\s*(`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*')/gs;
  for (const match of source.matchAll(prepareSql)) {
    const raw = match[1];
    const quote = raw[0];
    let sql = raw.slice(1, -1).replace(/\\([`"'\\])/g, "$1").replace(/\\n/g, "\n");
    if (quote === "`" && sql.includes("${")) continue;

    const target = sql.match(/^\s*(?:DELETE\s+FROM|UPDATE)\s+["`]?([a-z][a-z0-9_]*)/i);
    if (!target) continue;
    const where = sql.match(/\bWHERE\b([\s\S]*)/i)?.[1] ?? "";
    const table = target[1].toLowerCase();
    const columns = byTable.get(table) ?? new Set<string>();
    for (const column of where.matchAll(/\b(uid|uid_[ab]|user_id|[a-z][a-z0-9_]*_uid)\b/gi)) {
      columns.add(column[1].toLowerCase());
    }
    byTable.set(table, columns);
  }
  return byTable;
}

/** The account-deletion handler's body. */
function deletionBody(): string {
  const api = fs.readFileSync(path.join(ROOT, "src", "server", "api.ts"), "utf8");
  const start = api.indexOf("export async function executePermanentAccountDeletion");
  assert.ok(start > 0, "executePermanentAccountDeletion not found");
  const end = api.indexOf("let deletionSweepCursor:", start);
  return api.slice(start, end > 0 ? end : undefined);
}

function internalDeletionBody(): string {
  const internal = fs.readFileSync(path.join(ROOT, "src", "server", "internal.ts"), "utf8");
  const start = internal.indexOf("export async function handleInternalAccountDelete");
  assert.ok(start > 0, "handleInternalAccountDelete not found");
  const end = internal.indexOf("export function registerInternalRoutes", start);
  const handler = internal.slice(start, end > 0 ? end : undefined);
  assert.match(handler, /await executePermanentAccountDeletion\(getDB\(\), uid\)/,
    "internal deletion must use the shared erasure service");
  return deletionBody();
}

function accountMediaSource(): string {
  return fs.readFileSync(path.join(ROOT, "src", "server", "accountMedia.ts"), "utf8");
}

const body = deletionBody();
const deleted = new Set([...body.matchAll(/DELETE FROM (\w+)/g)].map((m) => m[1]));
const detached = new Set(
  [...body.matchAll(/UPDATE (\w+) SET (\w+) = \? WHERE \2 = \?/g)].map((m) => m[1]),
);

const internalBody = internalDeletionBody();
const internalDeleted = new Set(
  [...internalBody.matchAll(/DELETE FROM (\w+)/g)].map((m) => m[1]),
);
const internalDetached = new Set(
  [...internalBody.matchAll(/UPDATE (\w+) SET (\w+) = \? WHERE \2 = \?/g)].map((m) => m[1]),
);
const apiPredicates = cleanupPredicates(body);
const internalPredicates = cleanupPredicates(internalBody);

let passed = 0;
let failed = 0;

function check(name: string, fn: () => void): void {
  try {
    fn();
    passed++;
    console.log(`PASS  ${name}`);
  } catch (err) {
    failed++;
    console.log(`FAIL  ${name} — ${err instanceof Error ? err.message : String(err)}`);
  }
}

const tables = uidTables();
const uncovered: string[] = [];

for (const [table, cols] of [...tables.entries()].sort()) {
  if (TELEGRAM_ID_TABLES.has(table)) continue;
  const sourceTable = FTS_SOURCE_TABLES.get(table);
  if (sourceTable && deleted.has(sourceTable)) continue;
  if (deleted.has(table) || detached.has(table)) continue;
  uncovered.push(`${table} (${cols.join(", ")})`);
}

const internalUncovered: string[] = [];
for (const [table, cols] of [...tables.entries()].sort()) {
  if (TELEGRAM_ID_TABLES.has(table)) continue;
  const sourceTable = FTS_SOURCE_TABLES.get(table);
  if (sourceTable && internalDeleted.has(sourceTable)) continue;
  if (internalDeleted.has(table) || internalDetached.has(table)) continue;
  internalUncovered.push(`${table} (${cols.join(", ")})`);
}

function uncoveredIdentityColumns(predicates: Map<string, Set<string>>): string[] {
  const uncovered: string[] = [];
  for (const [table, columns] of [...tables.entries()].sort()) {
    if (TELEGRAM_ID_TABLES.has(table)) continue;
    if (FTS_SOURCE_TABLES.has(table)) continue;
    const cleaned = predicates.get(table) ?? new Set<string>();
    for (const column of columns) {
      if (!cleaned.has(column.toLowerCase())) uncovered.push(`${table}.${column}`);
    }
  }
  return uncovered;
}

const apiUncoveredColumns = uncoveredIdentityColumns(apiPredicates);
const internalUncoveredColumns = uncoveredIdentityColumns(internalPredicates);

check("every table that holds a uid is deleted or detached on account deletion", () => {
  assert.deepEqual(
    uncovered,
    [],
    `these tables keep the uid of a deleted account: ${uncovered.join(", ")}`,
  );
});

check("the internal purge route covers the same tables", () => {
  assert.deepEqual(
    internalUncovered,
    [],
    `the internal purge keeps the uid of a deleted account: ${internalUncovered.join(", ")}`,
  );
});

check("message search rows are erased through the FTS delete trigger", () => {
  assert.ok(deleted.has("messages"), "the message rows that feed FTS must be deleted");
  assert.ok(internalDeleted.has("messages"), "the internal purge must delete the same FTS source rows");
});

check("match-linked rows are removed before their match rows", () => {
  for (const [name, source] of [["member", body], ["internal", internalBody]] as const) {
    const parent = source.indexOf('db.prepare("DELETE FROM matches WHERE EXISTS');
    assert.ok(parent >= 0, `${name} purge must delete the member's matches`);
    for (const table of ["call_metrics", "disappearing_messages_config", "video_call_recordings"]) {
      const child = source.indexOf(`db.prepare("DELETE FROM ${table} WHERE`);
      assert.ok(child >= 0 && child < parent, `${name} purge must clear ${table} before deleting matches`);
    }
  }
});

check("speed-date rounds are removed before their hosted events", () => {
  for (const [name, source] of [["member", body], ["internal", internalBody]] as const) {
    const rounds = source.indexOf('db.prepare("DELETE FROM video_speed_dating_rounds WHERE');
    const events = source.indexOf('db.prepare("DELETE FROM video_speed_dating_events WHERE host_uid = ?")');
    assert.ok(rounds >= 0 && events >= 0 && rounds < events, `${name} purge must clear rounds before hosted events`);
  }
});

check("shared date and group children are removed before their parent plans", () => {
  for (const [name, source] of [["member", body], ["internal", internalBody]] as const) {
    const checkins = source.indexOf('db.prepare("DELETE FROM date_plan_checkins WHERE');
    const dates = source.indexOf('db.prepare("DELETE FROM date_plans WHERE');
    const invitations = source.indexOf('db.prepare("DELETE FROM group_match_invitations WHERE');
    const groups = source.indexOf('db.prepare("DELETE FROM group_matches WHERE');
    assert.ok(checkins >= 0 && dates >= 0 && checkins < dates, `${name} purge must clear check-ins before date plans`);
    assert.ok(invitations >= 0 && groups >= 0 && invitations < groups, `${name} purge must clear invites before group plans`);
  }
});

check("member and internal deletion share the fail-closed media purge", () => {
  const mediaPurge = accountMediaSource();
  assert.match(body, /await deleteAccountMedia\((?:auth\.)?uid\)/);
  assert.match(internalBody, /await deleteAccountMedia\(uid\)/);
  assert.match(mediaPurge, /if \(!nextCursor \|\| visitedCursors\.has\(nextCursor\)\)/);
});

check("the storage namespace registry includes every upload surface", () => {
  const mediaPurge = accountMediaSource();
  for (const namespace of ["chat/${uid}/", "private-albums/${uid}/", "voice-intros/${uid}/", "time-capsules/${uid}/"]) {
    assert.ok(mediaPurge.includes(namespace), `missing account-owned media namespace ${namespace}`);
  }
});

check("the member deletion covers every account-reference column", () => {
  assert.deepEqual(
    apiUncoveredColumns,
    [],
    `these account references are not removed or detached: ${apiUncoveredColumns.join(", ")}`,
  );
});

check("the internal purge covers every account-reference column", () => {
  assert.deepEqual(
    internalUncoveredColumns,
    [],
    `these internal account references are not removed or detached: ${internalUncoveredColumns.join(", ")}`,
  );
});

check("the payment ledger is detached, not deleted", () => {
  assert.ok(detached.has("payments"), "payments must be detached, not deleted");
  assert.ok(!deleted.has("payments"), "the accounting ledger must survive");
});

check("the fulfilment ledger is detached too", () => {
  assert.ok(
    detached.has("payment_fulfillments"),
    "payment_fulfillments points at the same person and must be detached",
  );
});

check("the refund requests are detached too", () => {
  assert.ok(
    detached.has("refund_requests"),
    "refund_requests points at the same person and must be detached",
  );
});

check("provider order and audit records do not retain the account uid", () => {
  assert.ok(detached.has("payu_orders"), "the PayU ledger must be detached");
  assert.ok(detached.has("admin_audit_log"), "the admin audit actor must be detached");
  assert.ok(detached.has("email_log"), "the email log sender must be detached");
  assert.ok(deleted.has("profile_stats"), "derived profile statistics must be purged");
});

check("the pair data goes with the swipes and the likes", () => {
  assert.ok(deleted.has("swipes") && deleted.has("likes"), "swipes and likes must go");
  assert.ok(deleted.has("unmatch_events"), "unmatch_events must go with them");
});

check("the Telegram bridge keeps neither their messages nor their name", () => {
  assert.ok(deleted.has("telegram_messages"), "telegram_messages must go");
  assert.ok(
    /telegram_state SET state = \?/.test(body),
    "the telegram state must be reset - it holds the account link, a token and the onboarding draft",
  );
});

console.log(`\naccount-deletion: ${passed} passed, ${failed} failed`);
if (failed > 0) process.exit(1);
