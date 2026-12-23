import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import type { AppVariables } from "../src/server/env.js";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-call-signal-ack-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");

try {
  const { closeDB, getDB } = await import("../src/server/env.js");
  const { runMigrations } = await import("../src/migrate.js");
  const { registerVideoCallingRoutes } = await import("../src/server/videoCalling.js");
  runMigrations(process.env.DB_PATH);

  const app = new Hono<{ Variables: AppVariables }>();
  app.use("/api/*", async (c, next) => {
    const uid = c.req.header("x-test-uid");
    if (uid) c.set("user", { uid });
    await next();
  });
  registerVideoCallingRoutes(app);

  const request = async (uid: string | null, path: string, method = "GET", body?: unknown) => {
    const headers: Record<string, string> = {};
    if (uid) headers["x-test-uid"] = uid;
    if (body !== undefined) headers["content-type"] = "application/json";
    const response = await app.request(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() as any };
  };

  const db = getDB().raw;
  const alice = "signal-alice";
  const bob = "signal-bob";
  db.prepare("INSERT INTO profiles (uid) VALUES (?), (?)").run(alice, bob);
  db.prepare(`
    INSERT INTO call_sessions (id, type, initiator_uid, participants_json, status, signaling_server, created_at, updated_at)
    VALUES ('call-signal-1', 'video', ?, ?, 'active', 'test', datetime('now'), datetime('now'))
  `).run(alice, JSON.stringify([bob]));

  const insertSignal = db.prepare(`
    INSERT INTO call_signals (id, call_id, from_uid, to_uid, type, data_json, created_at)
    VALUES (?, 'call-signal-1', ?, ?, ?, ?, ?)
  `);
  insertSignal.run("signal-2", alice, bob, "answer", JSON.stringify({ sdp: { type: "answer" } }), "2026-01-02T00:00:00.000Z");
  insertSignal.run("signal-1", alice, bob, "offer", JSON.stringify({ sdp: { type: "offer" } }), "2026-01-01T00:00:00.000Z");

  assert.equal((await request(null, "/api/calls/call-signal-1/signals")).status, 401, "signal reads require auth");
  const pending = await request(bob, "/api/calls/call-signal-1/signals");
  assert.equal(pending.status, 200);
  assert.deepEqual(pending.body.map((signal: { id: string }) => signal.id), ["signal-1", "signal-2"], "signals are delivered oldest first");

  const wrongRecipient = await request(alice, "/api/calls/call-signal-1/signals/ack", "POST", { signalIds: ["signal-1"] });
  assert.equal(wrongRecipient.status, 200);
  assert.equal(wrongRecipient.body.acknowledged, 0, "a participant cannot acknowledge another participant's inbox");

  const invalidBatch = await request(bob, "/api/calls/call-signal-1/signals/ack", "POST", { signalIds: Array.from({ length: 51 }, (_, i) => `id-${i}`) });
  assert.equal(invalidBatch.status, 400, "ack batches are bounded");
  const acked = await request(bob, "/api/calls/call-signal-1/signals/ack", "POST", { signalIds: ["signal-1", "signal-2"] });
  assert.equal(acked.status, 200);
  assert.equal(acked.body.acknowledged, 2);
  assert.deepEqual((await request(bob, "/api/calls/call-signal-1/signals")).body, [], "acknowledged signals do not replay");

  closeDB();
  console.log("call signal acknowledgement ok: auth, recipient scope, ordering, bounds, no replay");
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
