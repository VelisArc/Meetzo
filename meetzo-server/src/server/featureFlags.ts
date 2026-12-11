/**
 * Feature flag evaluation + per-user overrides.
 *
 * The flag catalog, feature gates, and evaluation endpoint share the same
 * rule and rollout logic. Overrides apply to the evaluation preview only.
 */

import crypto from "node:crypto";
import type { Context, Hono } from "hono";
import { getDB, err, json, type AppVariables } from "./env.js";
import { requireAdminAccess } from "./adminAccess.js";
import { nowIso } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;

const safeJson = <T>(value: unknown, fallback: T): T => {
  try { return typeof value === "string" ? JSON.parse(value) as T : fallback; } catch { return fallback; }
};

export interface PlatformFlagRow {
  key: string;
  enabled: number;
  rollout_percent: number;
  rules_json: string | null;
}

export function evaluatePlatformFlag(row: PlatformFlagRow | null, uid: string): { enabled: boolean; reason: "default" | "rollout" | "disabled" } {
  if (!row || !row.enabled) return { enabled: false, reason: "disabled" };
  const providerReady = row.key === "chat_translation" ? Boolean(process.env.GOOGLE_TRANSLATE_API_KEY)
    : row.key === "voice_transcription" ? Boolean(process.env.GOOGLE_SPEECH_API_KEY) : true;
  if (!providerReady || safeJson<{ disabled?: boolean } | null>(row.rules_json, null)?.disabled === true) {
    return { enabled: false, reason: "disabled" };
  }
  const digest = crypto.createHash("sha256").update(`${row.key}:${uid}`).digest();
  const inRollout = digest.readUInt32BE(0) % 100 < row.rollout_percent;
  if (!inRollout) return { enabled: false, reason: "disabled" };
  return { enabled: true, reason: row.rollout_percent >= 100 ? "default" : "rollout" };
}

function parseVariantValue(variantKey: string): unknown {
  if (variantKey === "true") return true;
  if (variantKey === "false") return false;
  if (/^-?\d+(\.\d+)?$/.test(variantKey)) return Number(variantKey);
  if (variantKey.startsWith("{") || variantKey.startsWith("[")) {
    try { return JSON.parse(variantKey); } catch { /* fall through to string */ }
  }
  return variantKey;
}

export function registerFeatureFlagRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.post("/api/feature-flags/evaluate", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

    const body = (await c.req.json<{ flagKeys?: unknown } | null>().catch(() => null)) ?? {};
    const flagKeys = Array.isArray(body.flagKeys)
      ? body.flagKeys.filter((k): k is string => typeof k === "string" && k.length > 0 && k.length <= 128).slice(0, 100)
      : [];
    if (flagKeys.length === 0) return err("flagKeys must be a non-empty array", 400, c.req.header("origin"));

    const db = getDB();
    const now = nowIso();
    const placeholders = flagKeys.map(() => "?").join(", ");
    const rows = await db.prepare(
      `SELECT key, enabled, rollout_percent, rules_json FROM platform_feature_flags WHERE key IN (${placeholders})`,
    ).bind(...flagKeys).all<PlatformFlagRow>();
    const flagByKey = new Map(rows.results.map((row) => [row.key, row]));
    const overrides = await db.prepare(
      `SELECT flag_key, variant_key FROM flag_overrides
       WHERE user_id = ? AND flag_key IN (${placeholders})
         AND (expires_at IS NULL OR expires_at > ?)`,
    ).bind(auth.uid, ...flagKeys, now).all<{ flag_key: string; variant_key: string }>();
    const overrideByKey = new Map(overrides.results.map((row) => [row.flag_key, row.variant_key]));

    const evaluations: Record<string, unknown> = Object.create(null);
    for (const key of flagKeys) {
      const row = flagByKey.get(key);
      const overrideVariant = row ? overrideByKey.get(key) : undefined;
      if (overrideVariant !== undefined) {
        evaluations[key] = {
          flagKey: key,
          userId: auth.uid,
          value: parseVariantValue(overrideVariant),
          variantKey: overrideVariant,
          reason: "override",
          evaluatedAt: now,
        };
        continue;
      }
      const result = evaluatePlatformFlag(row ?? null, auth.uid);
      evaluations[key] = {
        flagKey: key,
        userId: auth.uid,
        value: result.enabled,
        variantKey: result.enabled ? "true" : "false",
        reason: result.reason,
        evaluatedAt: now,
      };
    }
    return json({ evaluations, evaluatedAt: now }, 200, c.req.header("origin"));
  });

  app.post("/api/feature-flags/overrides", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

    const body = (await c.req.json<{
      flagKey?: unknown; userId?: unknown; variantKey?: unknown; reason?: unknown;
    } | null>().catch(() => null)) ?? {};
    const flagKey = typeof body.flagKey === "string" ? body.flagKey.trim().slice(0, 128) : "";
    const targetUserId = typeof body.userId === "string" && body.userId ? body.userId : auth.uid;
    const variantKey = (typeof body.variantKey === "string" || typeof body.variantKey === "number" || typeof body.variantKey === "boolean")
      ? String(body.variantKey).slice(0, 256)
      : "";
    if (!flagKey) return err("flagKey is required", 400, c.req.header("origin"));
    if (!variantKey) return err("variantKey is required", 400, c.req.header("origin"));

    if (targetUserId !== auth.uid) {
      const admin = await requireAdminAccess(c, "admin");
      if (!admin) return err("Admin access required", 403, c.req.header("origin"));
    }

    const db = getDB();
    const flag = await db.prepare("SELECT key FROM platform_feature_flags WHERE key=?").bind(flagKey).first();
    if (!flag) return err("Unknown feature flag", 404, c.req.header("origin"));

    const now = nowIso();
    const reason = typeof body.reason === "string" ? body.reason.slice(0, 500) : null;
    const id = await db.prepare(`
      INSERT INTO flag_overrides (id, flag_key, user_id, variant_key, reason, created_by, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL)
      ON CONFLICT(flag_key, user_id) DO UPDATE SET
        variant_key = excluded.variant_key,
        reason = excluded.reason,
        created_by = excluded.created_by,
        created_at = excluded.created_at,
        expires_at = NULL
      RETURNING id
    `).bind(crypto.randomUUID(), flagKey, targetUserId, variantKey, reason, auth.uid, now).first<string>("id");

    return json({
      override: {
        id, flagKey, userId: targetUserId, variantKey, reason,
        createdBy: auth.uid, createdAt: now,
      },
    }, 201, c.req.header("origin"));
  });

  app.delete("/api/feature-flags/overrides/:flagKey/:userId", async (c: AppContext) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401, c.req.header("origin"));

    const flagKey = c.req.param("flagKey");
    const targetUserId = c.req.param("userId");
    if (targetUserId !== auth.uid) {
      const admin = await requireAdminAccess(c, "admin");
      if (!admin) return err("Admin access required", 403, c.req.header("origin"));
    }

    await getDB().prepare("DELETE FROM flag_overrides WHERE flag_key = ? AND user_id = ?")
      .bind(flagKey, targetUserId).run();
    return json({ ok: true }, 200, c.req.header("origin"));
  });
}
