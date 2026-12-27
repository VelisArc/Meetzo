import crypto from "node:crypto";
import { getDB, getPhotos } from "./env.js";
import { isAccountHeld } from "./legalHoldAccess.js";

const NAMESPACE = "verification-selfies";
const GRACE_MS = 48 * 60 * 60_000;
const LEASE_MS = 5 * 60_000;

/** Recover uploads interrupted before the profile reference was committed.
 * Scan a bounded page, persist the cursor, and queue deletion through the normal
 * worker so references are checked again immediately before physical removal. */
export async function reconcileVerificationMedia(now: number): Promise<number> {
  const db = getDB();
  const owner = crypto.randomUUID();
  await db.prepare("INSERT OR IGNORE INTO media_reconciliation_state(namespace) VALUES(?)").bind(NAMESPACE).run();
  const claim = await db.prepare(`UPDATE media_reconciliation_state SET lease_owner=?,lease_until=?
    WHERE namespace=? AND next_run_at<=? AND lease_until<=?`)
    .bind(owner, now + LEASE_MS, NAMESPACE, now, now).run();
  if (Number(claim.meta?.changes) !== 1) return 0;
  try {
    const state = await db.prepare("SELECT cursor FROM media_reconciliation_state WHERE namespace=? AND lease_owner=?")
      .bind(NAMESPACE, owner).first<{ cursor: string }>();
    if (!state) return 0;
    const page = await getPhotos().list({ prefix: `${NAMESPACE}/`, limit: 100, cursor: state.cursor || undefined });
    if (!Array.isArray(page.objects) || typeof page.truncated !== "boolean" ||
        (page.truncated && (!page.cursor || page.cursor === state.cursor))) {
      throw new Error("Invalid verification media listing");
    }
    let queued = 0;
    for (const object of page.objects) {
      const key = String(object.key || "");
      if (!/^verification-selfies\/[A-Za-z0-9_.@-]+\/[A-Za-z0-9_-]+\.(?:jpg|png|webp|gif)$/.test(key)) continue;
      const uploaded = new Date(object.uploaded).getTime();
      if (!Number.isFinite(uploaded) || uploaded > now - GRACE_MS) continue;
      if (isAccountHeld(key.split("/")[1])) continue;
      const referenced = await db.prepare("SELECT 1 FROM profiles WHERE verified_photo_url=? LIMIT 1").bind(key).first();
      if (referenced) continue;
      const stamp = new Date(now).toISOString();
      const job = await db.prepare(`INSERT OR IGNORE INTO durable_jobs
        (id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at)
        VALUES(?,'media_delete',?,'queued',0,10,?,?,?)`)
        .bind(`verification-orphan:${key}`, JSON.stringify({ key }), stamp, stamp, stamp).run();
      queued += Number(job.meta?.changes || 0);
    }
    await db.prepare(`UPDATE media_reconciliation_state SET cursor=?,next_run_at=?,lease_owner='',lease_until=0
      WHERE namespace=? AND lease_owner=?`)
      .bind(page.truncated ? page.cursor || "" : "", now + (page.truncated ? 5 * 60_000 : 24 * 60 * 60_000), NAMESPACE, owner).run();
    return queued;
  } catch (error) {
    await db.prepare(`UPDATE media_reconciliation_state SET next_run_at=?,lease_owner='',lease_until=0
      WHERE namespace=? AND lease_owner=?`).bind(now + 5 * 60_000, NAMESPACE, owner).run();
    throw error;
  }
}
