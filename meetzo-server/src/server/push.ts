import type { Context, Hono } from "hono";
import { config } from "../config.js";
import { getDB, json, err, type AppVariables } from "./env.js";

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

  const match = await getDB().prepare("SELECT id FROM matches WHERE id = ?").bind(matchId).first();
  if (!match) return err("Not your match", 403, origin);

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
