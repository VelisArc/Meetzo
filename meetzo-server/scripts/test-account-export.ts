import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import Database from "better-sqlite3";
import { Hono } from "hono";

const directory = mkdtempSync(join(tmpdir(), "meetzo-export-"));
process.env.DB_PATH = join(directory, "test.sqlite");
process.env.DATA_DIR = directory;

try {
  const { runMigrations } = await import("../src/migrate.js");
  runMigrations(process.env.DB_PATH);
  const db = new Database(process.env.DB_PATH);
  try {
    db.prepare("INSERT INTO profiles (uid, email, fcm_token) VALUES (?, ?, ?)").run("owner", "owner@example.test", "secret-push-token");
    const profile = db.prepare("INSERT INTO profiles (uid) VALUES (?)");
    const saved = db.prepare("INSERT INTO saved_profiles (uid, target_uid, created_at) VALUES (?, ?, ?)");
    db.transaction(() => {
      for (let i = 0; i < 1005; i++) {
        const target = `target-${i}`;
        profile.run(target);
        saved.run("owner", target, "2026-01-01T00:00:00.000Z");
      }
    })();
    db.prepare("INSERT INTO matches (id, users) VALUES (?, ?)").run("match", JSON.stringify(["owner", "target-0"]));
    const participant = db.prepare("INSERT OR IGNORE INTO match_participants (match_id, uid) VALUES (?, ?)");
    participant.run("match", "owner");
    participant.run("match", "target-0");
    const message = db.prepare(`INSERT INTO messages
      (id, match_id, sender_uid, content, encrypted_content, encrypted_key, iv, timestamp, deleted_by)
      VALUES (?, 'match', 'target-0', ?, 'plaintext mirror', 'legacy-key-secret', 'legacy-iv-secret', ?, ?)`);
    message.run("visible", "Visible message", "2026-01-01T00:00:00.000Z", "[]");
    message.run("hidden", "Hidden message", "2026-01-02T00:00:00.000Z", '["owner"]');
    const proposal = db.prepare(`INSERT INTO offline_conflict_proposals
      (uid,device_id,entity_key,server_version,operation,data,updated_at) VALUES (?, 'device', 'entity', 1, 'update', ?, 1)`);
    proposal.run("owner", '{"text":"own edit"}');
    proposal.run("target-0", '{"text":"other edit"}');
    const state = db.prepare(`INSERT INTO sync_client_state
      (owner_uid,client_id,last_sync_timestamp,vector_clock) VALUES (?, 'device', '2026-01-01', '{}')`);
    state.run("owner");
    state.run("target-0");
  } finally {
    db.close();
  }

  const { handleAccountExport } = await import("../src/server/accountExport.js");
  const { closeDB } = await import("../src/server/env.js");
  const app = new Hono<{ Variables: { user?: { uid: string } } }>();
  app.use("*", async (c, next) => {
    c.set("user", { uid: "owner" });
    await next();
  });
  app.get("/json", (c) => handleAccountExport(c, { complete: true }));
  app.get("/csv", (c) => handleAccountExport(c, { complete: true, format: "csv" }));
  try {
    const response = await app.request("/json");
    assert.equal(response.status, 200);
    const text = await response.text();
    assert.ok(!text.includes("secret-push-token"));
    assert.ok(!text.includes("legacy-key-secret"));
    assert.ok(!text.includes("legacy-iv-secret"));
    assert.ok(!text.includes("Hidden message"));
    const data = JSON.parse(text);
    assert.deepEqual(data.messages.map((row: { id: string }) => row.id), ["visible"]);
    assert.equal(data.savedProfiles.length, 1005);
    assert.equal(new Set(data.savedProfiles.map((row: { target_uid: string }) => row.target_uid)).size, 1005);
    assert.equal(data.exportManifest.collectionCounts.savedProfiles, 1005);
    assert.equal(data.offlineConflictProposals.length, 1);
    assert.match(data.offlineConflictProposals[0].data, /own edit/);
    assert.ok(!text.includes("other edit"));
    assert.equal(data.syncClientState.length, 1);
    assert.deepEqual(data.exportManifest.truncatedCollections, []);
    const csv = await app.request("/csv");
    assert.match(csv.headers.get("content-type") || "", /text\/csv/);
    const csvText = await csv.text();
    assert.ok(csvText.startsWith('collection,record\r\n"profile",'));
    assert.ok(csvText.includes('"exportManifest",'));
    console.log("account export: paginated JSON and CSV verified");
  } finally {
    closeDB();
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
