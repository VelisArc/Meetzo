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
 *   npm run test:account-deletion   (tsx, no network, no database)
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(process.cwd());

/**
 * The tables that keep the uid on purpose, and why.
 *
 *  * admin_audit_log   — the audit trail. An operator's actions are recorded
 *                        for as long as the console keeps them.
 *  * email_log         — who sent which broadcast. Same reasoning.
 *  * profile_stats     — derived counters, rebuilt from scratch from the
 *                        event tables. The next recompute drops the row.
 *  * payu_orders       — a historical provider ledger for a gateway that is
 *                        gone. It holds no personal data beyond the uid.
 */
const KEPT_ON_PURPOSE = new Set([
  "admin_audit_log",
  "email_log",
  "profile_stats",
  "payu_orders",
]);

/** Tables whose uid column is a Telegram id, not a Meetzo account. */
const TELEGRAM_ID_TABLES = new Set([
  "telegram_group_joins",
  "telegram_group_admins",
  "telegram_group_bans",
]);

/** Every table in the migrations, with the columns that hold an account id. */
function uidTables(): Map<string, string[]> {
  const dir = path.join(ROOT, "migrations");
  const tables = new Map<string, string[]>();
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".sql"))) {
    const sql = fs.readFileSync(path.join(dir, file), "utf8");
    for (const m of sql.matchAll(/CREATE TABLE IF NOT EXISTS (\w+)\s*\(([\s\S]*?)\n\);/g)) {
      const [, name, body] = m;
      if (tables.has(name)) continue;
      const cols = body
        .split("\n")
        .map((line) => line.trim())
        .filter((line) => line && !line.startsWith("--"));
      const uidCols = cols
        .filter((line) => /^(uid|from_uid|to_uid|user_id|actor_uid|viewer_uid|target_uid|swiper_uid|reported_uid|reporter_uid|referrer_uid|referred_uid|blocker_uid|blocked_uid|sender_uid|recipient_uid|by_uid|owner_uid|host_uid|author_uid)\b/i.test(line))
        .map((line) => line.split(/\s+/)[0]);
      if (uidCols.length) tables.set(name, uidCols);
    }
  }
  return tables;
}

/** The account-deletion handler's body. */
function deletionBody(): string {
  const api = fs.readFileSync(path.join(ROOT, "src", "server", "api.ts"), "utf8");
  const start = api.indexOf("export async function handleAccountDelete");
  assert.ok(start > 0, "handleAccountDelete not found");
  const end = api.indexOf("// /api/admin/* (admin-only routes)", start);
  return api.slice(start, end > 0 ? end : undefined);
}

function internalDeletionBody(): string {
  const internal = fs.readFileSync(path.join(ROOT, "src", "server", "internal.ts"), "utf8");
  const start = internal.indexOf("export async function handleInternalAccountDelete");
  assert.ok(start > 0, "handleInternalAccountDelete not found");
  const end = internal.indexOf("export function registerInternalRoutes", start);
  return internal.slice(start, end > 0 ? end : undefined);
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
  if (KEPT_ON_PURPOSE.has(table)) continue;
  if (TELEGRAM_ID_TABLES.has(table)) continue;
  if (deleted.has(table) || detached.has(table)) continue;
  uncovered.push(`${table} (${cols.join(", ")})`);
}

const internalUncovered: string[] = [];
for (const [table, cols] of [...tables.entries()].sort()) {
  if (KEPT_ON_PURPOSE.has(table)) continue;
  if (TELEGRAM_ID_TABLES.has(table)) continue;
  if (internalDeleted.has(table) || internalDetached.has(table)) continue;
  internalUncovered.push(`${table} (${cols.join(", ")})`);
}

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
