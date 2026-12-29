import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const directory = mkdtempSync(join(tmpdir(), "meetzo-logout-test-"));
process.env.DB_PATH = join(directory, "test.sqlite");
process.env.DATA_DIR = directory;
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "logout-test-access-secret";
process.env.REFRESH_SECRET = "logout-test-refresh-secret";
process.env.INTERNAL_SECRET = "logout-test-internal-secret";
process.env.OTP_SECRET = "logout-test-otp-secret";

try {
  const { getDB, closeDB } = await import("../src/server/env.js");
  const { handleAuthSignout } = await import("../src/server/auth.js");
  const { createAccessToken, createRefreshToken } = await import("../src/server/jwt.js");
  const db = getDB();
  try {
    db.raw.exec("CREATE TABLE user_sessions (id TEXT PRIMARY KEY, uid TEXT NOT NULL, revoked_at TEXT)");
    db.raw.prepare("INSERT INTO user_sessions (id, uid) VALUES (?, ?)").run("one", "alice");
    db.raw.prepare("INSERT INTO user_sessions (id, uid) VALUES (?, ?)").run("two", "alice");
    db.raw.prepare("INSERT INTO user_sessions (id, uid) VALUES (?, ?)").run("three", "bob");
    const app = new Hono<{ Variables: AppVariables }>();
    app.post("/signout", handleAuthSignout);
    const expired = createAccessToken({ uid: "alice", email: "alice@example.invalid", sid: "one" }, -60);
    const refresh = createRefreshToken("alice", 0, 60, "one");
    const result = await app.request("/signout", { method: "POST", headers: {
      cookie: `access_token=${expired}; refresh_token=${refresh}`,
    } });
    assert.equal(result.status, 200);
    assert.ok((db.raw.prepare("SELECT revoked_at FROM user_sessions WHERE id = ?").get("one") as { revoked_at: string }).revoked_at);
    assert.equal((db.raw.prepare("SELECT revoked_at FROM user_sessions WHERE id = ?").get("two") as { revoked_at: string | null }).revoked_at, null);
    assert.equal((db.raw.prepare("SELECT revoked_at FROM user_sessions WHERE id = ?").get("three") as { revoked_at: string | null }).revoked_at, null);
    const native = await app.request("/signout", { method: "POST", headers: {
      "x-refresh-token": createRefreshToken("alice", 0, 60, "two"),
    }});
    assert.equal(native.status, 200);
    assert.ok((db.raw.prepare("SELECT revoked_at FROM user_sessions WHERE id = ?").get("two") as { revoked_at: string }).revoked_at);
    db.raw.exec("DROP TABLE user_sessions");
    assert.equal((await app.request("/signout", { method: "POST", headers: {
      "x-refresh-token": createRefreshToken("bob", 0, 60, "three"),
    }})).status, 503, "DB failure is not successful revocation");
    console.log("logout with expired access token, native refresh, session isolation and DB failure verified");
  } finally { closeDB(); }
} finally { rmSync(directory, { recursive: true, force: true }); }
