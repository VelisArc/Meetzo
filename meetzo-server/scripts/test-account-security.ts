import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const directory = mkdtempSync(join(tmpdir(), "meetzo-security-"));
process.env.DB_PATH = join(directory, "test.sqlite");
process.env.DATA_DIR = directory;
process.env.NODE_ENV = "test";

try {
  const { encryptSecret, hashBackupCode, verifySecondFactor, handleSecurityEvents } =
    await import("../src/server/accountSecurity.js");
  const { closeDB } = await import("../src/server/env.js");
  const db = new Database(process.env.DB_PATH);
  try {
    db.exec(`CREATE TABLE profiles (uid TEXT PRIMARY KEY);
      CREATE TABLE login_logs (id INTEGER PRIMARY KEY, uid TEXT, device TEXT, ip TEXT, country TEXT, created_at TEXT);`);
    db.exec(readFileSync(new URL("../migrations/0112_two_factor_auth.sql", import.meta.url), "utf8"));
    db.prepare("INSERT INTO profiles (uid) VALUES (?)").run("owner");
    db.prepare(`INSERT INTO user_two_factor
      (uid, enabled, secret_encrypted, backup_code_hashes, backup_codes_remaining)
      VALUES (?, 1, ?, ?, 1)`).run("owner", encryptSecret("JBSWY3DPEHPK3PXP"),
        JSON.stringify([hashBackupCode("ABCDE-23456")]));
    const event = db.prepare("INSERT INTO security_events (id, uid, type, created_at) VALUES (?, 'owner', 'session_revoked', ?)");
    const login = db.prepare("INSERT INTO login_logs (uid, created_at) VALUES ('owner', ?)");
    event.run("event-1", "2026-01-01T00:00:01.000Z");
    login.run("2026-01-01T00:00:02.000Z");
    event.run("event-2", "2026-01-01T00:00:03.000Z");
    login.run("2026-01-01T00:00:04.000Z");

    const results = await Promise.all(Array.from({ length: 4 }, () => verifySecondFactor("owner", "ABCDE-23456")));
    assert.equal(results.filter((result) => result.ok).length, 1);
    db.prepare("UPDATE user_two_factor SET failed_attempts = 0, locked_until = NULL WHERE uid = 'owner'").run();
    const failures = await Promise.all(Array.from({ length: 5 }, () => verifySecondFactor("owner", "invalid")));
    assert.equal(failures.filter((result) => "status" in result && result.status === 429).length, 1);
    const locked = await verifySecondFactor("owner", "invalid");
    assert.equal("status" in locked ? locked.status : 200, 429);

    const app = new Hono<{ Variables: AppVariables }>();
    app.use("*", async (c, next) => { c.set("user", { uid: "owner" }); await next(); });
    app.get("/", (c) => handleSecurityEvents(c));
    const first = await (await app.request("/?limit=2")).json() as { events: { type: string }[]; total: number };
    const second = await (await app.request("/?limit=2&offset=2")).json() as typeof first;
    assert.equal(first.total, 4);
    assert.deepEqual([...first.events, ...second.events].map((item) => item.type),
      ["login", "session_revoked", "login", "session_revoked"]);
    console.log("account security: single-use codes, lockout and combined pagination verified");
  } finally {
    db.close();
    closeDB();
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
