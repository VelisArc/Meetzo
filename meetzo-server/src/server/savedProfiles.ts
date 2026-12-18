import type { Context } from "hono";
import { getDB, checkRateLimit, type AppVariables } from "./env.js";
import { isProfileSetupComplete, profileIncompletePayload } from "./accountAccess.js";
import { loadPublicPromptAnswers } from "./profilePromptAnswers.js";
import { mapProfileRow } from "./api.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
const PUBLIC_PROFILE_SQL = `
  p.uid <> ? AND p.age >= 18 AND p.incognito = 0 AND p.moderation_status = 'clear'
  AND COALESCE(up.discoverable, 1) = 1
  AND p.full_name IS NOT NULL AND LOWER(TRIM(p.full_name)) NOT IN ('', 'new user')
  AND p.age IS NOT NULL AND p.gender IS NOT NULL
  AND TRIM(COALESCE(p.location, '')) != '' AND COALESCE(p.photos, '[]') NOT IN ('', '[]')
  AND NOT EXISTS (
    SELECT 1 FROM blocks b
    WHERE (b.blocker_uid = ? AND b.blocked_uid = p.uid)
       OR (b.blocker_uid = p.uid AND b.blocked_uid = ?)
  )`;

const respond = (c: Ctx, value: unknown, status = 200) =>
  c.json(value, status as never, { "Cache-Control": "no-store, private" });
const auth = (c: Ctx) => c.get("user") || null;
const validTarget = (value: unknown): value is string =>
  typeof value === "string" && value.trim().length >= 1 && value.trim().length <= 128;

async function withinRateLimit(uid: string, action: string, limit: number): Promise<boolean> {
  return (await checkRateLimit(getDB(), `saved-profiles:${action}:${uid}`, limit, 60_000, true)).allowed;
}

function pageParams(url: URL): { limit: number; offset: number } {
  const read = (key: string, fallback: number) => {
    const raw = url.searchParams.get(key);
    if (!raw?.trim()) return fallback;
    const parsed = Number(raw);
    return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : fallback;
  };
  return { limit: Math.min(100, Math.max(1, read("limit", 40))), offset: Math.min(1_000_000, read("offset", 0)) };
}

async function handleSavedProfiles(c: Ctx): Promise<Response> {
  const member = auth(c);
  if (!member) return respond(c, { error: "Unauthorized" }, 401);
  const db = getDB();

  if (c.req.method === "GET") {
    if (!(await withinRateLimit(member.uid, "list", 90))) return respond(c, { error: "Too many requests. Try again shortly." }, 429);
    const url = new URL(c.req.url);
    const { limit, offset } = pageParams(url);
    const condition = `s.uid = ? AND ${PUBLIC_PROFILE_SQL}`;
    const params = [member.uid, member.uid, member.uid, member.uid];
    const [rows, total] = await Promise.all([
      db.prepare(`
        SELECT p.*, COALESCE(up.location_visibility, 'city') AS privacy_location_visibility,
               s.created_at AS saved_at
        FROM saved_profiles s
        JOIN profiles p ON p.uid = s.target_uid
        LEFT JOIN user_privacy_preferences up ON up.uid = p.uid
        WHERE ${condition}
        ORDER BY s.created_at DESC, s.target_uid ASC
        LIMIT ? OFFSET ?
      `).bind(...params, limit, offset).all<Record<string, unknown>>(),
      db.prepare(`
        SELECT COUNT(*) AS count FROM saved_profiles s
        JOIN profiles p ON p.uid = s.target_uid
        LEFT JOIN user_privacy_preferences up ON up.uid = p.uid
        WHERE ${condition}
      `).bind(...params).first<{ count: number }>(),
    ]);

    const source = rows.results || [];
    const prompts = await loadPublicPromptAnswers(source.map((row) => String(row.uid)));
    const items = source.map((row) => {
      const uid = String(row.uid);
      const promptAnswers = prompts.get(uid) || [];
      return {
        savedAt: String(row.saved_at || ""),
        profile: { ...mapProfileRow({ ...row, promptAnswers }, false), promptAnswers },
      };
    });
    const count = Number(total?.count || 0);
    const nextOffset = offset + items.length < count ? offset + items.length : null;
    return respond(c, { items, total: count, nextOffset });
  }

  if (!(await withinRateLimit(member.uid, "save", 40))) return respond(c, { error: "Too many requests. Try again shortly." }, 429);
  if (!(await isProfileSetupComplete(member.uid))) return respond(c, profileIncompletePayload(), 403);
  const body = await c.req.json().catch(() => null) as Record<string, unknown> | null;
  const targetUid = typeof body?.targetUid === "string" ? body.targetUid.trim() : "";
  if (!validTarget(targetUid) || targetUid === member.uid) return respond(c, { error: "Invalid profile." }, 400);

  // A shortlist is private. Only profiles currently visible to members can be
  // saved; mutual blocks and privacy/suspension controls are applied here and
  // again at read time so stale entries never reveal a hidden profile.
  const visible = await db.prepare(`
    SELECT p.uid FROM profiles p
    LEFT JOIN user_privacy_preferences up ON up.uid = p.uid
    WHERE p.uid = ? AND ${PUBLIC_PROFILE_SQL}
  `).bind(targetUid, member.uid, member.uid, member.uid).first<{ uid: string }>();
  if (!visible) return respond(c, { error: "Profile not found." }, 404);

  const stamp = nowIso();
  await db.prepare(`INSERT OR IGNORE INTO saved_profiles(uid, target_uid, created_at) VALUES(?, ?, ?)`)
    .bind(member.uid, targetUid, stamp).run();
  const saved = await db.prepare("SELECT 1 FROM saved_profiles WHERE uid = ? AND target_uid = ?")
    .bind(member.uid, targetUid).first();
  return respond(c, { ok: true, saved: Boolean(saved) }, 200);
}

async function handleSavedProfileStatus(c: Ctx): Promise<Response> {
  const member = auth(c);
  if (!member) return respond(c, { error: "Unauthorized" }, 401);
  if (!(await withinRateLimit(member.uid, "status", 120))) return respond(c, { error: "Too many requests. Try again shortly." }, 429);
  const targetUid = new URL(c.req.url).searchParams.get("targetUid")?.trim() || "";
  if (!validTarget(targetUid) || targetUid === member.uid) return respond(c, { saved: false });
  const row = await getDB().prepare("SELECT 1 FROM saved_profiles WHERE uid = ? AND target_uid = ?")
    .bind(member.uid, targetUid).first();
  return respond(c, { saved: Boolean(row) });
}

async function handleSavedProfileDelete(c: Ctx): Promise<Response> {
  const member = auth(c);
  if (!member) return respond(c, { error: "Unauthorized" }, 401);
  if (!(await withinRateLimit(member.uid, "remove", 120))) return respond(c, { error: "Too many requests. Try again shortly." }, 429);
  const targetUid = c.req.param("targetUid").trim();
  if (!validTarget(targetUid) || targetUid === member.uid) return respond(c, { error: "Invalid profile." }, 400);
  await getDB().prepare("DELETE FROM saved_profiles WHERE uid = ? AND target_uid = ?")
    .bind(member.uid, targetUid).run();
  return respond(c, { ok: true, saved: false });
}

export function registerSavedProfileRoutes(app: any): void {
  app.get("/api/saved-profiles/status", handleSavedProfileStatus);
  app.get("/api/saved-profiles", handleSavedProfiles);
  app.put("/api/saved-profiles", handleSavedProfiles);
  app.delete("/api/saved-profiles/:targetUid", handleSavedProfileDelete);
}
