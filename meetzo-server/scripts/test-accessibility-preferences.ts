/** Regression coverage for the user preference and preset upsert paths. */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";

const tempDir = mkdtempSync(join(tmpdir(), "meetzo-accessibility-"));
const previousDbPath = process.env.DB_PATH;
process.env.DB_PATH = join(tempDir, "test.sqlite");

const { closeDB, getDB } = await import("../src/server/env.js");
const { handleApplyAccessibilityPreset, handleUpdateAccessibilityPreferences } = await import("../src/server/accessibility.js");
const db = getDB();

db.raw.exec(`
  CREATE TABLE user_accessibility_preferences (
    uid TEXT PRIMARY KEY,
    high_contrast_mode INTEGER NOT NULL DEFAULT 0,
    focus_indicator_style TEXT,
    preset_profile TEXT,
    reduced_motion INTEGER NOT NULL DEFAULT 0,
    reduced_transparency INTEGER NOT NULL DEFAULT 0,
    font_scale REAL NOT NULL DEFAULT 1.0,
    touch_accommodations_json TEXT NOT NULL DEFAULT '{}',
    updated_at TEXT NOT NULL
  );
  CREATE TABLE accessibility_presets (key TEXT PRIMARY KEY, settings_json TEXT NOT NULL);
  INSERT INTO accessibility_presets (key, settings_json) VALUES
    ('high_contrast', '{"high_contrast_mode":1,"focus_indicator_style":"thick","preset_profile":"low_vision"}'),
    ('motion_comfort', '{"reduced_motion":1,"reduced_transparency":1,"preset_profile":"photosensitive"}');
`);

const app = new Hono();
app.use("*", async (c, next) => {
  c.set("user" as never, { uid: "accessibility-test-user" } as never);
  await next();
});
app.put("/preferences", (c) => handleUpdateAccessibilityPreferences(c as never));
app.post("/presets/:presetKey/apply", (c) => handleApplyAccessibilityPreset(c as never));

async function request(method: "PUT" | "POST", path: string, body: unknown) {
  return app.request(path, {
    method,
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

try {
  const firstUpdate = await request("PUT", "/preferences", { high_contrast_mode: 1 });
  assert.equal(firstUpdate.status, 200, "first preference insert succeeds");

  const secondUpdate = await request("PUT", "/preferences", {
    font_scale: 1.25,
    touch_accommodations: { hold_duration: 300, tap_assistance: true },
  });
  assert.equal(secondUpdate.status, 200, "conflict update succeeds with multiple fields");
  assert.equal((await request("PUT", "/preferences", { fontScale: 1.25 })).status, 200);
  assert.equal((await request("PUT", "/preferences", { font_scale: 9 })).status, 400);
  assert.equal((await request("PUT", "/preferences", { reduced_motion: "false" })).status, 400);
  assert.equal((await request("PUT", "/preferences", { touch_accommodations: [] })).status, 400);

  const highContrast = await request("POST", "/presets/high_contrast/apply", {});
  assert.equal(highContrast.status, 200, "high contrast preset applies");

  const motionComfort = await request("POST", "/presets/motion_comfort/apply", {});
  assert.equal(motionComfort.status, 200, "motion comfort preset applies");

  const row = db.raw.prepare("SELECT * FROM user_accessibility_preferences WHERE uid = ?")
    .get("accessibility-test-user") as Record<string, unknown>;
  assert.equal(row.high_contrast_mode, 1);
  assert.equal(row.focus_indicator_style, "thick");
  assert.equal(row.preset_profile, "photosensitive");
  assert.equal(row.reduced_motion, 1);
  assert.equal(row.reduced_transparency, 1);
  assert.equal(row.font_scale, 1.25);
  assert.deepEqual(JSON.parse(String(row.touch_accommodations_json)), {
    hold_duration: 300,
    tap_assistance: true,
  });

  console.log("accessibility-preferences: 4 passed, 0 failed");
} finally {
  closeDB();
  if (previousDbPath === undefined) delete process.env.DB_PATH;
  else process.env.DB_PATH = previousDbPath;
  rmSync(tempDir, { recursive: true, force: true });
}
