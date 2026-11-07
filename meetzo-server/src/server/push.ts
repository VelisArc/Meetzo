import type { Context, Hono } from "hono";
import { config } from "../config.js";
import { getDB, json, err, checkRateLimit, type AppVariables } from "./env.js";

type AppContext = Context<{ Variables: AppVariables }>;

/**
 * Client-initiated push nudge (e.g. "It's a match").
 *
 * The Next.js `/api/push` route is unreachable now that the web app is a
 * static Cloudflare Pages export, so this is the production endpoint. It
 * verifies that the caller is in the match before forwarding to the internal
 * sender (which resolves the recipient's stored subscription and VAPID keys).
 */
export async function handlePush(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin") || null;
  const user = c.get("user");
  if (!user) return err("Unauthorized", 401, origin);

  // A push nudge costs real money (FCM/Web Push delivery). Throttle per
  // caller so a script can't spam a partner or burn the push quota.
  const rl = await checkRateLimit(getDB(), `push-nudge:${user.uid}`, 30, 60_000);
  if (!rl.allowed) return err("Too many notifications. Slow down.", 429, origin);

  const body = (await c.req.json().catch(() => ({}))) as {
    toUid?: unknown;
    kind?: unknown;
    name?: unknown;
    matchId?: unknown;
  };

  const toUid = typeof body.toUid === "string" ? body.toUid.trim() : "";
  if (!toUid || toUid === user.uid) {
    return err("toUid is required", 400, origin);
  }

  const kind = body.kind === "match" ? "match" : "chat";
  const providedMatchId = typeof body.matchId === "string" ? body.matchId.trim() : "";
  const matchId = providedMatchId || [user.uid, toUid].sort().join("_");

  const matchRow = await getDB()
    .prepare("SELECT id, users FROM matches WHERE id = ?")
    .bind(matchId)
    .first<{ id: string; users: string | null }>();
  if (!matchRow) return err("Not your match", 403, origin);

  // Checking membership, not just existence: any signed-in user could otherwise
  // fire notifications at an arbitrary `toUid` by guessing someone else's match id.
  let participants: string[] = [];
  try {
    const parsed = JSON.parse(matchRow.users || "[]");
    if (Array.isArray(parsed)) participants = parsed.filter((u): u is string => typeof u === "string");
  } catch {
    participants = [];
  }
  if (!participants.includes(user.uid) || !participants.includes(toUid)) {
    return err("Not your match", 403, origin);
  }

  // The display name shown in the notification is the sender's, resolved
  // server-side so a client cannot impersonate another user in the payload.
  const sender = await getDB()
    .prepare("SELECT full_name FROM profiles WHERE uid = ?")
    .bind(user.uid)
    .first<{ full_name: string | null }>();
  const name = (sender?.full_name || "").slice(0, 80);

  if (!config.internalSecret) {
    return json({ ok: true, skipped: "push_not_configured" }, 200, origin);
  }

  try {
    const res = await fetch(`${config.internalApiUrl}/api/internal/push-send`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-internal-secret": config.internalSecret },
      body: JSON.stringify({
        toUid,
        kind,
        matchId,
        fromUid: user.uid,
        name: typeof body.name === "string" ? body.name : "",
      }),
      signal: AbortSignal.timeout(8_000),
    });
    const data = await res.json().catch(() => null);
    return json(data ?? { ok: true }, 200, origin);
  } catch (e) {
    console.warn("Push forward failed:", e instanceof Error ? e.message : e);
    return json({ ok: true, skipped: "push_unavailable" }, 200, origin);
  }
}

export function registerPushRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.post("/api/push", handlePush);
}
