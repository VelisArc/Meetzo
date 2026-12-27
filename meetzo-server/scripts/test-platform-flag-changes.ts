import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const directory = mkdtempSync(join(tmpdir(), "meetzo-flags-"));
process.env.DB_PATH = join(directory, "test.sqlite");
process.env.DATA_DIR = directory;
try {
  const { runMigrations } = await import("../src/migrate.js");
  runMigrations(process.env.DB_PATH);
  const { closeDB } = await import("../src/server/env.js");
  const { savePlatformFlag, platformFlagHistory, FlagRevisionConflict } = await import("../src/server/platformFlagChanges.js");
  try {
    const first = savePlatformFlag({ key: "test_flag", actor: "staff", enabled: true, rolloutPercent: 25,
      rules: { disabled: true }, createOnly: true });
    assert.equal(first.revision, 1);
    assert.throws(() => savePlatformFlag({ key: "test_flag", actor: "staff", createOnly: true }), FlagRevisionConflict);
    const second = savePlatformFlag({ key: "test_flag", actor: "staff", enabled: false, expectedRevision: 1 });
    assert.equal(second.rules_json, first.rules_json);
    assert.throws(() => savePlatformFlag({ key: "test_flag", actor: "staff", expectedRevision: 1 }), FlagRevisionConflict);
    const restored = savePlatformFlag({ key: "test_flag", actor: "staff", restoreRevision: 1, expectedRevision: 2, reason: "rollback" });
    assert.equal(restored.enabled, 1);
    assert.equal(restored.rollout_percent, 25);
    assert.equal(restored.revision, 3);
    assert.equal(platformFlagHistory("test_flag").length, 3);
    console.log("Platform flag revision, preservation and restore verified");
  } finally { closeDB(); }
} finally { rmSync(directory, { recursive: true, force: true }); }
