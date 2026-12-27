import { getDB } from "./env.js";

/** Recheck ownership immediately before sending a previously selected target. */
export async function isPushTargetOwned(uid: string, kind: "web" | "fcm", id: string | null, token: string): Promise<boolean> {
  const db = getDB();
  const row = id
    ? await db.prepare("SELECT 1 FROM push_devices WHERE uid=? AND kind=? AND id=? AND token=?").bind(uid, kind, id, token).first()
    : kind === "fcm"
      ? await db.prepare("SELECT 1 FROM profiles WHERE uid=? AND fcm_token=?").bind(uid, token).first()
      : await db.prepare("SELECT 1 FROM profiles WHERE uid=? AND push_subscription=?").bind(uid, token).first();
  return Boolean(row);
}

/** Older clients still write a single profile token. Transfer it using the
 * same ownership rules while preserving their single-token logout behavior. */
export async function registerLegacyPushToken(uid: string, kind: "web" | "fcm", token: string, identity: string): Promise<void> {
  const db = getDB();
  const deviceIdentity = "CASE WHEN kind='fcm' THEN token WHEN json_valid(token) THEN json_extract(token,'$.endpoint') END";
  const clear = kind === "fcm"
    ? db.prepare("UPDATE profiles SET fcm_token=NULL WHERE fcm_token=? AND uid<>?").bind(identity, uid)
    : db.prepare(`UPDATE profiles SET push_subscription=NULL WHERE uid<>? AND push_subscription IS NOT NULL
        AND (CASE WHEN json_valid(push_subscription) THEN json_extract(push_subscription,'$.endpoint') END)=?`).bind(uid, identity);
  await db.batch([
    db.prepare(`DELETE FROM push_devices WHERE kind=? AND (${deviceIdentity})=?`).bind(kind, identity),
    clear,
    kind === "fcm" ? db.prepare("UPDATE profiles SET fcm_token=? WHERE uid=?").bind(token, uid)
      : db.prepare("UPDATE profiles SET push_subscription=? WHERE uid=?").bind(token, uid),
  ]);
}

/** Transfer a provider identity atomically when a shared installation signs
 * into another account. Legacy profile tokens must not retain ownership. */
export async function registerOwnedPushDevice(input: {
  uid: string; id: string; kind: "web" | "fcm"; platform: "web" | "android" | "ios";
  token: string; identity: string; stamp: string;
}): Promise<void> {
  const db = getDB();
  const { uid, id, kind, platform, token, identity, stamp } = input;
  const deviceIdentity = "CASE WHEN kind='fcm' THEN token WHEN json_valid(token) THEN json_extract(token,'$.endpoint') END";
  const statements = [
    db.prepare(`DELETE FROM push_devices WHERE kind=? AND (${deviceIdentity})=? AND uid<>?`).bind(kind, identity, uid),
    kind === "fcm"
      ? db.prepare("UPDATE profiles SET fcm_token=NULL WHERE fcm_token=?").bind(identity)
      : db.prepare(`UPDATE profiles SET push_subscription=NULL WHERE push_subscription IS NOT NULL
          AND (CASE WHEN json_valid(push_subscription) THEN json_extract(push_subscription,'$.endpoint') END)=?`).bind(identity),
    db.prepare(`INSERT INTO push_devices(id,uid,kind,platform,token_hash,token,created_at,updated_at,last_seen_at)
      VALUES(?,?,?,?,?,?,?,?,?) ON CONFLICT(uid,kind,token_hash) DO UPDATE SET
      platform=excluded.platform,token=excluded.token,updated_at=excluded.updated_at,last_seen_at=excluded.last_seen_at`)
      .bind(id, uid, kind, platform, id, token, stamp, stamp, stamp),
    db.prepare(`DELETE FROM push_devices WHERE uid=? AND id IN (
      SELECT id FROM push_devices WHERE uid=? ORDER BY last_seen_at DESC,id DESC LIMIT -1 OFFSET 20
    )`).bind(uid, uid),
  ];
  await db.batch(statements);
}
