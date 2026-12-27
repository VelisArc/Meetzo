import crypto from "node:crypto";
import { getDB } from "./env.js";
import { nowIso } from "../shared/common.js";

type InsightRule = {
  key: string;
  type: string;
  title: string;
  content: string;
  strength: "low" | "medium" | "high";
};

function countItems(value: unknown): number {
  try {
    const parsed = typeof value === "string" ? JSON.parse(value) as unknown : value;
    return Array.isArray(parsed) ? parsed.filter((item) => typeof item === "string" && item.trim()).length : 0;
  } catch {
    return 0;
  }
}

/** Refresh only rules derived from the member's own profile. Read state survives
 * refreshes and resets when the advice changes or a resolved rule reappears. */
export async function refreshMemberCoachInsights(uid: string): Promise<boolean> {
  const db = getDB();
  const profile = await db.prepare("SELECT bio, photos, interests FROM profiles WHERE uid = ?")
    .bind(uid).first<{ bio: string | null; photos: string | null; interests: string | null }>();
  if (!profile) return false;
  const rules: InsightRule[] = [];
  if ((profile.bio || "").trim().length < 30) rules.push({
    key: "profile:bio", type: "profile_optimization", title: "Add a detail to your bio",
    content: "Share a specific interest or everyday ritual that someone could ask you about.", strength: "high",
  });
  if (countItems(profile.photos) < 3) rules.push({
    key: "profile:photos", type: "profile_optimization", title: "Review your profile photos",
    content: "If you are comfortable sharing more photos, consider adding a clear portrait and a photo of an activity you enjoy.", strength: "medium",
  });
  if (countItems(profile.interests) < 3) rules.push({
    key: "profile:interests", type: "profile_optimization", title: "Add specific interests",
    content: "Choose interests you genuinely enjoy so potential matches have more ways to start a conversation.", strength: "medium",
  });
  if (rules.length === 0) rules.push({
    key: "profile:review", type: "profile_optimization", title: "Review your profile periodically",
    content: "Check that your photos, bio and interests still reflect what you want to share.", strength: "low",
  });
  const stamp = nowIso();
  const keys = rules.map((rule) => rule.key);
  const statements = rules.map((rule) => db.prepare(`INSERT INTO member_coach_insights
    (id,uid,rule_key,insight_type,title,content,strength,is_read,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,0,?,?)
    ON CONFLICT(uid,rule_key) DO UPDATE SET
      is_read=CASE WHEN title<>excluded.title OR content<>excluded.content OR strength<>excluded.strength THEN 0 ELSE is_read END,
      updated_at=CASE WHEN title<>excluded.title OR content<>excluded.content OR strength<>excluded.strength THEN excluded.updated_at ELSE updated_at END,
      title=excluded.title,content=excluded.content,strength=excluded.strength,insight_type=excluded.insight_type`)
    .bind(crypto.randomUUID(), uid, rule.key, rule.type, rule.title, rule.content, rule.strength, stamp, stamp));
  statements.push(db.prepare(`DELETE FROM member_coach_insights WHERE uid=? AND rule_key LIKE 'profile:%' AND rule_key NOT IN (${keys.map(() => "?").join(",")})`)
    .bind(uid, ...keys));
  await db.batch(statements);
  return true;
}
