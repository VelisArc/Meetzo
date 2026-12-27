import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const directory = mkdtempSync(join(tmpdir(), "meetzo-reactivation-"));
process.env.DB_PATH = join(directory, "test.sqlite");
process.env.DATA_DIR = directory;
process.env.OTP_SECRET = "test-reactivation-secret";

try {
  const db = new Database(process.env.DB_PATH);
  try {
    db.exec(`CREATE TABLE profiles (uid TEXT PRIMARY KEY, token_version INTEGER, deletion_requested_at TEXT, deletion_scheduled_at TEXT);
      CREATE TABLE rate_limits (key TEXT PRIMARY KEY, count INTEGER, window_start TEXT, window_seconds INTEGER);
      CREATE TABLE support_tickets (id TEXT PRIMARY KEY, uid TEXT, category TEXT, subject TEXT, status TEXT, priority TEXT, created_at TEXT, updated_at TEXT);
      CREATE TABLE support_ticket_messages (id TEXT PRIMARY KEY, ticket_id TEXT, author_uid TEXT, author_role TEXT, message TEXT, attachments_json TEXT, created_at TEXT);`);
    db.prepare("INSERT INTO profiles VALUES (?, ?, ?, ?)").run("owner", 2,
      new Date(Date.now() - 40 * 86_400_000).toISOString(), new Date(Date.now() + 140 * 86_400_000).toISOString());
    const { handleReactivationSupport } = await import("../src/server/auth.js");
    const { closeDB } = await import("../src/server/env.js");
    const app = new Hono<{ Variables: AppVariables }>();
    app.post("/", handleReactivationSupport);
    const token = (purpose: string, ver = 2) => {
      const payload = Buffer.from(JSON.stringify({ uid: "owner", ver, exp: Date.now() + 60_000, p: purpose })).toString("base64url");
      return `${payload}.${createHmac("sha256", process.env.OTP_SECRET!).update(`reactivate:${payload}`).digest("base64url")}`;
    };
    const submit = (supportToken: string) => app.request("/", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ supportToken }),
    });
    try {
      assert.equal((await submit(token("reactivate"))).status, 401);
      const first = await submit(token("reactivation_support"));
      assert.equal(first.status, 201);
      const created = await first.json() as { ticketId: string };
      const repeat = await submit(token("reactivation_support"));
      assert.equal(repeat.status, 200);
      assert.equal((await repeat.json() as { ticketId: string }).ticketId, created.ticketId);
      assert.equal((await submit(token("reactivation_support", 1))).status, 409);
      assert.equal((db.prepare("SELECT COUNT(*) AS n FROM support_ticket_messages").get() as { n: number }).n, 1);
      console.log("reactivation support: scoped proof, deduplication and version checks verified");
    } finally {
      closeDB();
    }
  } finally {
    db.close();
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
