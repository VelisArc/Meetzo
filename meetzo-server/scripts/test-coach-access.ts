import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { Hono } from "hono";

const directory = mkdtempSync(join(tmpdir(), "meetzo-coach-"));
process.env.DB_PATH = join(directory, "test.sqlite");
process.env.DATA_DIR = directory;

try {
  const { runMigrations } = await import("../src/migrate.js");
  runMigrations(process.env.DB_PATH);
  const db = new Database(process.env.DB_PATH);
  try {
    const profile = db.prepare("INSERT INTO profiles (uid) VALUES (?)");
    profile.run("owner");
    profile.run("other");
    const session = db.prepare(`INSERT INTO dating_coach_sessions
      (id, user_uid, uid, type, session_type, status, created_at, updated_at)
      VALUES (?, ?, ?, 'conversation', 'conversation', 'active', datetime('now'), datetime('now'))`);
    session.run("owned-session", "owner", "owner");
    session.run("foreign-session", "other", "other");
  } finally {
    db.close();
  }

  const { registerAIDatingCoachRoutes } = await import("../src/server/aiDatingCoach.js");
  const { closeDB } = await import("../src/server/env.js");
  const app = new Hono<{ Variables: { user?: { uid: string } } }>();
  app.use("*", async (c, next) => {
    c.set("user", { uid: "owner" });
    await next();
  });
  registerAIDatingCoachRoutes(app as unknown as Parameters<typeof registerAIDatingCoachRoutes>[0]);
  try {
    for (const route of ["profile-review", "message-analysis", "date-prep", "relationship-advice", "breakup-support", "feedback"]) {
      const post = (session_id: string) => app.request(`/api/coach/${route}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ session_id, message_text: "Hello", relationship_stage: "dating", stage: "acceptance", rating: 4 }),
      });
      assert.equal((await post("foreign-session")).status, 404, `${route} must reject foreign sessions`);
      assert.equal((await post("owned-session")).status, 201, `${route} must accept owned sessions`);
    }
    console.log("coach access: owned and foreign session writes verified");
  } finally {
    closeDB();
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
