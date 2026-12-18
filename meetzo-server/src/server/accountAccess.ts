import { getDB } from "./env.js";
import { parseDbTimestamp } from "../shared/common.js";

export type SessionAccount = {
  uid: string;
  email: string;
  token_version: number | null;
  moderation_status: string | null;
  suspended_until: string | null;
  deletion_requested_at: string | null;
  deletion_scheduled_at: string | null;
  session_id: string | null;
  revoked_at: string | null;
  expires_at: string | null;
};

export function readSessionAccount(uid: string, sid?: string): SessionAccount | undefined {
  return getDB().raw.prepare(`
    SELECT p.uid, p.email, p.token_version, p.moderation_status, p.suspended_until,
      p.deletion_requested_at, p.deletion_scheduled_at,
      s.id AS session_id, s.revoked_at, s.expires_at
    FROM profiles p LEFT JOIN user_sessions s ON s.uid = p.uid AND s.id = ?
    WHERE p.uid = ?
  `).get(sid ?? null, uid) as SessionAccount | undefined;
}

export function accountPendingDeletion(account: SessionAccount | undefined): boolean {
  return Boolean(account?.deletion_scheduled_at && String(account.deletion_scheduled_at).trim().length > 0);
}

export function accountRestricted(account: SessionAccount | undefined): boolean {
  if (account?.moderation_status === "banned") return true;
  if (account?.moderation_status !== "suspended") return false;
  const until = parseDbTimestamp(account.suspended_until);
  return !Number.isFinite(until) || until <= 0 || until > Date.now();
}

export function accountAllowsSession(account: SessionAccount | undefined, version: number, sid?: string): account is SessionAccount {
  if (!account || accountRestricted(account) || accountPendingDeletion(account) || Number(account.token_version ?? 0) !== version) return false;
  return !sid || (
    account.session_id === sid &&
    !account.revoked_at &&
    (!account.expires_at || parseDbTimestamp(account.expires_at) > Date.now())
  );
}

export async function isProfileSetupComplete(uid: string): Promise<boolean> {
  if (!uid) return false;
  const row = await getDB().prepare(
    `SELECT full_name, age, gender, location, photos
       FROM profiles
      WHERE uid = ?
        AND full_name IS NOT NULL AND LOWER(TRIM(full_name)) NOT IN ('', 'new user')
        AND age IS NOT NULL AND age >= 18
        AND gender IS NOT NULL AND TRIM(gender) != ''
        AND TRIM(COALESCE(location, '')) != ''
        AND COALESCE(photos, '[]') NOT IN ('', '[]')`
  ).bind(uid).first<{ full_name: string }>();
  return Boolean(row);
}

export function profileIncompletePayload() {
  return {
    error: "Complete your profile setup first to unlock swipes, likes & interactive features.",
    code: "profile_incomplete",
    requiresProfileSetup: true,
  };
}
