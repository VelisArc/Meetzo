import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { Hono } from "hono";

const directory = mkdtempSync(join(tmpdir(), "meetzo-member-coach-"));
process.env.DB_PATH = join(directory, "test.sqlite");
process.env.DATA_DIR = directory;

try {
  const { runMigrations } = await import("../src/migrate.js");
  runMigrations(process.env.DB_PATH);
  const db = new Database(process.env.DB_PATH);
  db.prepare("INSERT INTO profiles(uid) VALUES (?)").run("member");
  db.prepare("INSERT INTO profiles(uid) VALUES (?)").run("other");
  const { registerAIDatingCoachRoutes } = await import("../src/server/aiDatingCoach.js");
  const { closeDB } = await import("../src/server/env.js");
  const app = new Hono<{ Variables: { user?: { uid: string } } }>();
  app.use("*", async (c, next) => {
    c.set("user", { uid: c.req.header("test-user") || "member" });
    await next();
  });
  registerAIDatingCoachRoutes(app as unknown as Parameters<typeof registerAIDatingCoachRoutes>[0]);
  try {
    type Insight = { id: string; title: string; is_read: number };
    const list = async () => await (await app.request("/api/coach/insights")).json() as Insight[];
    const initial = await list();
    assert.ok(initial.length > 0);
    const id = initial[0].id;
    const read = (uid: string) => app.request(`/api/coach/insights/${id}/read`, {
      method: "PATCH", headers: { "test-user": uid },
    });
    assert.equal((await read("other")).status, 404);
    assert.equal((await read("member")).status, 200);
    assert.equal((await list()).find((item) => item.id === id)?.is_read, 1);
    db.prepare("UPDATE profiles SET bio=?, photos=?, interests=? WHERE uid=?")
      .run("A specific and detailed introduction to my favorite weekend activities.", '["a","b","c"]', '["a","b","c"]', "member");
    const resolved = await list();
    assert.equal(resolved.length, 1);
    assert.equal((await read("member")).status, 404);
    console.log("member coach insights: ownership, read state and resolution verified");
  } finally {
    closeDB();
    db.close();
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
