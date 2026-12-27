import { getDB } from "./env.js";

/** Resolve realtime capabilities against current membership and blocks.
 * A previously authorized socket must lose access as soon as a relationship changes. */
export async function resolveRealtimeMatchAccess(matchId: string, uid: string, targetUid = "", scope: "chat" | "call" = "chat"): Promise<string[] | null> {
  if (!matchId || !uid || matchId.length > 128 || uid.length > 128 || targetUid.length > 128) return null;
  const db = getDB();
  const match = await db.prepare("SELECT users FROM matches WHERE id=?").bind(matchId).first<{ users: string }>();
  let users: string[];
  if (match) {
    try {
      const parsed: unknown = JSON.parse(match.users);
      if (!Array.isArray(parsed) || parsed.length < 2 || parsed.some((u) => typeof u !== "string" || !u)) return null;
      users = [...new Set(parsed as string[])];
    } catch { return null; }
  } else {
    if (scope !== "call" || !matchId.startsWith("speedcall_")) return null;
    const now = new Date().toISOString();
    const round = await db.prepare(`SELECT r.uid_a,r.uid_b FROM speed_date_rounds r
      JOIN speed_date_sessions s ON s.id=r.session_id
      WHERE r.call_match_id=? AND s.status='active' AND r.starts_at<=? AND r.ends_at>?
        AND r.status IN ('scheduled','active')
        AND EXISTS (SELECT 1 FROM speed_date_participants p WHERE p.session_id=r.session_id AND p.uid=r.uid_a AND p.status='joined')
        AND EXISTS (SELECT 1 FROM speed_date_participants p WHERE p.session_id=r.session_id AND p.uid=r.uid_b AND p.status='joined') LIMIT 1`)
      .bind(matchId, now, now).first<{ uid_a: string; uid_b: string }>();
    if (!round) return null;
    users = [round.uid_a, round.uid_b];
  }
  if (!users.includes(uid) || (targetUid && !users.includes(targetUid))) return null;
  for (const other of users) {
    if (other === uid) continue;
    const blocked = await db.prepare(`SELECT 1 FROM blocks WHERE
      (blocker_uid=? AND blocked_uid=?) OR (blocker_uid=? AND blocked_uid=?) LIMIT 1`)
      .bind(uid, other, other, uid).first();
    if (blocked) return null;
  }
  return users;
}

export async function visibleRealtimePartners(uid: string): Promise<Set<string>> {
  const rows = await getDB().prepare(`SELECT DISTINCT other.uid AS partner FROM match_participants me
    JOIN match_participants other ON other.match_id=me.match_id AND other.uid!=me.uid
    JOIN matches m ON m.id=me.match_id
    WHERE me.uid=? AND NOT EXISTS (SELECT 1 FROM blocks b WHERE
      (b.blocker_uid=me.uid AND b.blocked_uid=other.uid) OR (b.blocker_uid=other.uid AND b.blocked_uid=me.uid))`)
    .bind(uid).all<{ partner: string }>();
  return new Set((rows.results || []).map((row) => row.partner));
}

export async function realtimeVisibility(uid: string): Promise<{ online: boolean; lastSeen: boolean; typing: boolean; readReceipts: boolean }> {
  const row = await getDB().prepare(`SELECT c.show_online_status,c.show_last_seen,c.show_typing_indicator,c.invisible_mode,
    p.show_online,p.status,s.show_online_status AS safety_online,s.show_last_seen AS safety_last_seen,
    s.show_typing_indicator AS safety_typing,s.show_read_receipts AS safety_reads
    FROM (SELECT ? AS uid) u LEFT JOIN presence_config c ON c.uid=u.uid
    LEFT JOIN user_presence p ON p.uid=u.uid LEFT JOIN user_safety_settings s ON s.uid=u.uid`).bind(uid).first<{
      show_online_status: number | null; show_last_seen: number | null; show_typing_indicator: number | null;
      invisible_mode: number | null; show_online: number | null; status: string | null;
      safety_online: number | null; safety_last_seen: number | null; safety_typing: number | null; safety_reads: number | null;
    }>();
  const invisible = Boolean(row?.invisible_mode) || row?.status === "invisible" || row?.show_online === 0;
  const online = !invisible && row?.show_online_status !== 0 && row?.safety_online !== 0;
  return { online,
    lastSeen: online && row?.show_last_seen !== 0 && row?.safety_last_seen !== 0,
    typing: !invisible && row?.show_typing_indicator !== 0 && row?.safety_typing !== 0,
    readReceipts: row?.safety_reads !== 0 };
}
