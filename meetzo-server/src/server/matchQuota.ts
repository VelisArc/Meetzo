import { monthStartIso, nowIso } from "../shared/common.js";
import { getDB } from "./env.js";

/**
 * Insert a new conversation match only when each free member still has their
 * one monthly match. A unique (uid, month) claim makes concurrent matches
 * race safely; existing matches are handled by callers before reaching here.
 */
export async function createMatchWithinMonthlyLimit(
  uidA: string,
  uidB: string,
  matchId: string,
  usersJson: string,
  stamp = nowIso(),
): Promise<boolean> {
  const db = getDB();
  const monthStart = monthStartIso();
  const monthKey = monthStart.slice(0, 7);
  const premium = "(premium_status = 'active' AND premium_expires_at IS NOT NULL AND datetime(premium_expires_at) > datetime(?))";

  await db.batch([
    db.prepare(`
      INSERT OR IGNORE INTO free_monthly_match_usage (uid, month_key, match_id, created_at)
      SELECT p.uid, ?, ?, ?
      FROM profiles p
      WHERE p.uid IN (?, ?)
        AND NOT ${premium.replaceAll("premium_status", "p.premium_status").replaceAll("premium_expires_at", "p.premium_expires_at")}
        AND (
          SELECT COUNT(*) FROM matches m
          JOIN json_each(CASE WHEN json_valid(m.users) THEN m.users ELSE '[]' END) members
            ON members.value = p.uid
          WHERE m.created_at >= ?
        ) = 0
    `).bind(monthKey, matchId, stamp, uidA, uidB, stamp, monthStart),
    db.prepare(`
      INSERT OR IGNORE INTO matches (id, users, created_at, unread_by, hidden_by)
      SELECT ?, ?, ?, '[]', '[]'
      WHERE NOT EXISTS (
        SELECT 1 FROM profiles p
        WHERE p.uid IN (?, ?)
          AND NOT ${premium.replaceAll("premium_status", "p.premium_status").replaceAll("premium_expires_at", "p.premium_expires_at")}
          AND NOT EXISTS (
            SELECT 1 FROM free_monthly_match_usage u
            WHERE u.uid = p.uid AND u.month_key = ? AND u.match_id = ?
          )
      )
    `).bind(matchId, usersJson, stamp, uidA, uidB, stamp, monthKey, matchId),
    db.prepare(`
      DELETE FROM free_monthly_match_usage
      WHERE month_key = ? AND match_id = ?
        AND NOT EXISTS (SELECT 1 FROM matches WHERE id = ?)
    `).bind(monthKey, matchId, matchId),
    db.prepare(`
      INSERT OR IGNORE INTO match_participants (uid, match_id)
      SELECT ?, ? WHERE EXISTS (SELECT 1 FROM matches WHERE id = ?)
    `).bind(uidA, matchId, matchId),
    db.prepare(`
      INSERT OR IGNORE INTO match_participants (uid, match_id)
      SELECT ?, ? WHERE EXISTS (SELECT 1 FROM matches WHERE id = ?)
    `).bind(uidB, matchId, matchId),
  ]);

  return Boolean(await db.prepare("SELECT 1 FROM matches WHERE id = ?").bind(matchId).first());
}
