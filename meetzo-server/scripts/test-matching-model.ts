import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-matching-model-"));
process.env.DB_PATH = join(tempDir, "test.sqlite");

try {
  const { closeDB, getDB } = await import("../src/server/env.js");
  const { runMigrations } = await import("../src/migrate.js");
  const { trainMatchingModel, getModelMetrics } = await import("../src/server/aiMatchingEngine.js");
  runMigrations(process.env.DB_PATH);

  const db = getDB().raw;
  const features = ["embedding_similarity", "conflict_resolution", "values_alignment", "growth_mindset", "supportiveness", "lifestyle_compatibility", "interest_overlap", "personality_match", "attachment_style", "long_term_goals"];
  for (let index = 0; index < 50; index++) {
    const positive = index % 2 === 0;
    const uid = `viewer-${index}`;
    const targetUid = `candidate-${index}`;
    const shownAt = new Date(Date.now() - (30 + index) * 86_400_000).toISOString();
    const actedAt = new Date(Date.parse(shownAt) + 86_400_000).toISOString();
    const factors = Object.fromEntries(features.map((name) => [name, positive ? 0.8 : 0.2]));
    db.prepare(`
      INSERT INTO match_recommendations (id, uid, recommended_uid, score, factors, shown_at, acted_at, action, created_at)
      VALUES (?, ?, ?, 50, ?, ?, ?, ?, ?)
    `).run(`recommendation-${index}`, uid, targetUid, JSON.stringify(factors), shownAt, actedAt, positive ? "like" : "pass", shownAt);

    if (positive) {
      const matchId = `trained-match-${index}`;
      const matchedAt = new Date(Date.parse(shownAt) + 2 * 86_400_000).toISOString();
      db.prepare("INSERT INTO matches (id, users, created_at) VALUES (?, ?, ?)")
        .run(matchId, JSON.stringify([uid, targetUid]), matchedAt);
      db.prepare("INSERT INTO match_participants (uid, match_id) VALUES (?, ?), (?, ?)")
        .run(uid, matchId, targetUid, matchId);
    }
  }

  const metrics = await trainMatchingModel();
  assert.equal(metrics.trainingSamples, 40, "80/20 split uses mature, valid recommendation rows");
  assert.ok(Number.isFinite(metrics.accuracy));
  assert.ok(Number.isFinite(metrics.auc));
  const persisted = db.prepare("SELECT model_parameters FROM matching_model_metrics ORDER BY trained_at DESC LIMIT 1").get() as { model_parameters: string };
  const parsed = JSON.parse(persisted.model_parameters) as { bias: number; weights: Record<string, number> };
  assert.ok(Number.isFinite(parsed.bias));
  assert.deepEqual(Object.keys(parsed.weights).sort(), [...features].sort(), "all ranking features persist with the trained model");
  assert.equal((await getModelMetrics())?.modelVersion, metrics.modelVersion);

  closeDB();
  console.log("matching model ok: mature outcomes, holdout split, metrics and model parameters persist");
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
