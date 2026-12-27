import crypto from "node:crypto";
import { getDB } from "./env.js";
import { nowIso } from "../shared/common.js";

export interface FlagSnapshot {
  key: string;
  description: string | null;
  enabled: number;
  rollout_percent: number;
  rules_json: string;
  revision: number;
}

export class FlagRevisionConflict extends Error {}

/** Serialize the revision check, update and history entry in one transaction. */
export function savePlatformFlag(input: {
  key: string; description?: string; enabled?: boolean; rolloutPercent?: number;
  rules?: Record<string, unknown>; expectedRevision?: number; actor: string; reason?: string;
  restoreRevision?: number;
  createOnly?: boolean;
}): FlagSnapshot {
  const db = getDB().raw;
  return db.transaction(() => {
    const previous = db.prepare("SELECT * FROM platform_feature_flags WHERE key=?").get(input.key) as FlagSnapshot | undefined;
    if (input.createOnly && previous) throw new FlagRevisionConflict("Flag already exists. Refresh and try again.");
    if (input.expectedRevision !== undefined && input.expectedRevision !== (previous?.revision ?? 0)) {
      throw new FlagRevisionConflict("Flag changed. Refresh and try again.");
    }
    let restored: FlagSnapshot | undefined;
    if (input.restoreRevision !== undefined) {
      const row = db.prepare("SELECT current_json FROM platform_flag_changes WHERE flag_key=? AND revision=?")
        .get(input.key, input.restoreRevision) as { current_json: string } | undefined;
      const initial = input.restoreRevision === 0 ? db.prepare(
        "SELECT previous_json FROM platform_flag_changes WHERE flag_key=? AND revision=1",
      ).get(input.key) as { previous_json: string | null } | undefined : undefined;
      const snapshot = row?.current_json || initial?.previous_json;
      if (!snapshot) throw new RangeError("Flag revision not found.");
      restored = JSON.parse(snapshot) as FlagSnapshot;
    }
    const next: FlagSnapshot = {
      key: input.key,
      description: restored?.description ?? input.description ?? previous?.description ?? "",
      enabled: restored?.enabled ?? (input.enabled === undefined ? previous?.enabled ?? 0 : Number(input.enabled)),
      rollout_percent: restored?.rollout_percent ?? input.rolloutPercent ?? previous?.rollout_percent ?? 0,
      rules_json: restored?.rules_json ?? (input.rules === undefined ? previous?.rules_json ?? "{}" : JSON.stringify(input.rules)),
      revision: (previous?.revision ?? 0) + 1,
    };
    const stamp = nowIso();
    const hasName = (db.pragma("table_info(platform_feature_flags)") as { name: string }[]).some((column) => column.name === "name");
    db.prepare(`INSERT INTO platform_feature_flags(key,description,enabled,rollout_percent,rules_json,revision,updated_by,updated_at${hasName ? ",name" : ""})
      VALUES(?,?,?,?,?,?,?,?${hasName ? ",?" : ""}) ON CONFLICT(key) DO UPDATE SET description=excluded.description,
      enabled=excluded.enabled,rollout_percent=excluded.rollout_percent,rules_json=excluded.rules_json,
      revision=excluded.revision,updated_by=excluded.updated_by,updated_at=excluded.updated_at`)
      .run(next.key, next.description, next.enabled, next.rollout_percent, next.rules_json, next.revision, input.actor, stamp,
        ...(hasName ? [next.key] : []));
    db.prepare(`INSERT INTO platform_flag_changes(id,flag_key,revision,previous_json,current_json,actor_uid,reason,created_at)
      VALUES(?,?,?,?,?,?,?,?)`).run(crypto.randomUUID(), next.key, next.revision,
      previous ? JSON.stringify(previous) : null, JSON.stringify(next), input.actor, input.reason || "", stamp);
    return next;
  })();
}

export function platformFlagHistory(key: string) {
  return getDB().raw.prepare(`SELECT revision,previous_json,current_json,actor_uid,reason,created_at
    FROM platform_flag_changes WHERE flag_key=? ORDER BY revision DESC LIMIT 30`).all(key);
}
