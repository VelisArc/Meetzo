import crypto from "node:crypto";
import { getDB } from "./env.js";

/** Accept only the generated profile-photo keys belonging to this member. */
export function ownedProfilePhotoKey(value: unknown, uid: string): string | null {
  if (typeof value !== "string") return null;
  let key = value;
  try {
    if (/^https?:\/\//i.test(value)) key = new URL(value).pathname;
    key = decodeURIComponent(key).replace(/^\/?photos\//, "").replace(/^\/+/, "");
  } catch { return null; }
  const prefix = `${uid}/`;
  if (!key.startsWith(prefix) || !/^\d+_[a-f0-9]{32}\.(?:jpg|png|webp|gif)$/.test(key.slice(prefix.length))) return null;
  return key;
}

export function profilePhotoCleanupJob(key: string, stamp: string) {
  return getDB().prepare(`INSERT OR IGNORE INTO durable_jobs
    (id,kind,payload_json,status,attempts,max_attempts,run_at,created_at,updated_at)
    VALUES(?,'media_delete',?,'queued',0,10,?,?,?)`)
    .bind(`profile-photo-delete:${crypto.randomUUID()}`, JSON.stringify({ key }), stamp, stamp, stamp);
}

/** Preserve photos still used by any profile or verification record. */
export async function isProfilePhotoReferenced(key: string): Promise<boolean> {
  const suffix = `/photos/${key}`;
  const row = await getDB().prepare(`SELECT 1 FROM profiles p WHERE
    p.verified_photo_url=? OR substr(p.verified_photo_url,-length(?))=? OR EXISTS (
      SELECT 1 FROM json_each(CASE WHEN json_valid(p.photos) THEN p.photos ELSE '[]' END) j
      WHERE j.value=? OR substr(j.value,-length(?))=?
    ) LIMIT 1`).bind(key, suffix, suffix, key, suffix, suffix).first();
  return Boolean(row);
}

/** Legacy selfies uploaded to the public photo namespace must be reviewed
 * through the authenticated route unless the owner also uses them publicly. */
export async function isLegacyVerificationOnly(value: string): Promise<boolean> {
  const uid = value.split("/")[0];
  const key = ownedProfilePhotoKey(value, uid);
  if (!key) return false;
  const row = await getDB().prepare("SELECT photos,verified_photo_url FROM profiles WHERE uid=?")
    .bind(uid).first<{ photos: string | null; verified_photo_url: string | null }>();
  if (!row || ownedProfilePhotoKey(row.verified_photo_url, uid) !== key) return false;
  try {
    const photos: unknown = JSON.parse(row.photos || "[]");
    return !Array.isArray(photos) || !photos.some((photo) => ownedProfilePhotoKey(photo, uid) === key);
  } catch { return true; }
}
