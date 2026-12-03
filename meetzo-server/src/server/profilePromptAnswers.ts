import type { Context } from "hono";
import crypto from "node:crypto";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { requireAdminAccess } from "./adminAccess.js";
import { nowIso, escapeLike } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;
const user = (c: Ctx) => c.get("user") || null;

export interface PublicPromptAnswer {
  promptId: string;
  promptText: string;
  answerText: string;
  category: string;
  weight: number;
  displayOrder: number;
}

/** Batch-enrich public cards without an N+1 query. */
export async function loadPublicPromptAnswers(uids: string[]): Promise<Map<string, PublicPromptAnswer[]>> {
  const unique = [...new Set(uids.filter((uid) => typeof uid === "string" && uid.length > 0))];
  const grouped = new Map<string, PublicPromptAnswer[]>();
  if (!unique.length) return grouped;
  try {
    const rows = await getDB().prepare(`
      SELECT a.uid, p.id AS prompt_id, p.prompt_text, p.category, p.weight, a.answer_text, a.display_order
      FROM profile_prompt_answers a
      JOIN profile_prompts p ON p.id = a.prompt_id
      WHERE a.uid IN (${unique.map(() => "?").join(",")})
        AND a.status = 'published' AND p.active = 1
      ORDER BY a.uid, a.display_order, a.updated_at DESC
    `).bind(...unique).all<{
      uid: string; prompt_id: string; prompt_text: string; category: string; weight: number;
      answer_text: string; display_order: number;
    }>();
    for (const row of rows.results || []) {
      const list = grouped.get(row.uid) || [];
      list.push({
        promptId: row.prompt_id,
        promptText: row.prompt_text,
        answerText: row.answer_text,
        category: row.category,
        weight: Number(row.weight) || 5,
        displayOrder: Number(row.display_order) || 0,
      });
      grouped.set(row.uid, list);
    }
  } catch {
    // The profile and discovery APIs remain usable while a rolling deploy is
    // waiting for migration 0067; the prompt editor reports the missing schema.
  }
  return grouped;
}

interface PromptAnswerInput {
  promptId: string;
  answerText: string;
}

/**
 * Read the active prompt catalogue and the current member's answer set.
 * The catalogue is server-owned; clients can only choose a seeded prompt id.
 */
export async function handleProfilePrompts(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);

  const db = getDB();
  if (c.req.method === "GET") {
    try {
      const [prompts, answers] = await Promise.all([
        db.prepare(`SELECT id, category, prompt_text, hint, weight
                    FROM profile_prompts WHERE active = 1
                    ORDER BY category, weight DESC, id`).all<{
          id: string; category: string; prompt_text: string; hint: string; weight: number;
        }>(),
        db.prepare(`SELECT a.prompt_id, p.prompt_text, p.category, a.answer_text,
                           a.display_order, a.status, a.updated_at
                    FROM profile_prompt_answers a
                    JOIN profile_prompts p ON p.id = a.prompt_id
                    WHERE a.uid = ? AND p.active = 1
                    ORDER BY a.display_order, a.updated_at DESC`).bind(auth.uid).all<{
          prompt_id: string; prompt_text: string; category: string; answer_text: string;
          display_order: number; status: string; updated_at: string;
        }>(),
      ]);
      return json({
        prompts: (prompts.results || []).map((row) => ({
          id: row.id, category: row.category, promptText: row.prompt_text, hint: row.hint, weight: row.weight,
        })),
        answers: (answers.results || []).map((row) => ({
          promptId: row.prompt_id, promptText: row.prompt_text, category: row.category,
          answerText: row.answer_text, displayOrder: Number(row.display_order) || 0,
          status: row.status, updatedAt: row.updated_at,
        })),
      });
    } catch {
      return err("Profile prompts are not available until the latest database migration is applied.", 503);
    }
  }

  if (c.req.method !== "PUT") return err("Method not allowed", 405);
  const limit = await checkRateLimit(db, `profile-prompts:${auth.uid}`, 20, 3_600_000);
  if (!limit.allowed) return err("Too many changes. Please try again later.", 429);

  const body = await c.req.json().catch(() => null) as { answers?: unknown } | null;
  if (!body || !Array.isArray(body.answers) || body.answers.length > 3) {
    return err("Submit up to three prompt answers.", 400);
  }

  const answers: PromptAnswerInput[] = [];
  const seen = new Set<string>();
  for (const value of body.answers) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return err("Invalid prompt answer.", 400);
    const row = value as Record<string, unknown>;
    if (typeof row.promptId !== "string" || row.promptId.length > 80 || typeof row.answerText !== "string") {
      return err("Each answer needs a valid prompt and text.", 400);
    }
    const promptId = row.promptId.trim();
    const answerText = row.answerText.trim();
    if (!promptId || !answerText || answerText.length > 300) return err("Answers must contain 1–300 characters.", 400);
    if (seen.has(promptId)) return err("Choose a different prompt for each answer.", 400);
    seen.add(promptId);
    answers.push({ promptId, answerText });
  }

  try {
    if (answers.length) {
      const ids = answers.map((answer) => answer.promptId);
      const placeholders = ids.map(() => "?").join(",");
      const active = await db.prepare(
        `SELECT id FROM profile_prompts WHERE active = 1 AND id IN (${placeholders})`,
      ).bind(...ids).all<{ id: string }>();
      if ((active.results || []).length !== ids.length) return err("One or more prompts are no longer available.", 400);

      const flagged = await db.prepare(`
        SELECT prompt_id FROM profile_prompt_answers
        WHERE uid = ? AND status = 'flagged' AND prompt_id IN (${ids.map(() => "?").join(",")})
      `).bind(auth.uid, ...ids).first<{ prompt_id: string }>();
      if (flagged) return err("An answer is under review and cannot be changed yet.", 409);
    }

    const stamp = nowIso();
    const statements = [
      answers.length
        ? db.prepare(`DELETE FROM profile_prompt_answers WHERE uid = ? AND status != 'flagged' AND prompt_id NOT IN (${answers.map(() => "?").join(",")})`)
            .bind(auth.uid, ...answers.map((answer) => answer.promptId))
        : db.prepare("DELETE FROM profile_prompt_answers WHERE uid = ? AND status != 'flagged'").bind(auth.uid),
      ...answers.map((answer, displayOrder) => db.prepare(`
        INSERT INTO profile_prompt_answers
          (id, uid, prompt_id, answer_text, display_order, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'published', ?, ?)
        ON CONFLICT(uid, prompt_id) DO UPDATE SET
          answer_text = excluded.answer_text,
          display_order = excluded.display_order,
          status = 'published',
          updated_at = excluded.updated_at
        WHERE profile_prompt_answers.status != 'flagged'
      `).bind(crypto.randomUUID(), auth.uid, answer.promptId, answer.answerText, displayOrder, stamp, stamp)),
    ];
    await db.batch(statements);

    const saved = await db.prepare(`SELECT a.prompt_id, p.prompt_text, p.category, a.answer_text,
                                           a.display_order, a.status, a.updated_at
                                    FROM profile_prompt_answers a
                                    JOIN profile_prompts p ON p.id = a.prompt_id
                                    WHERE a.uid = ? AND p.active = 1
                                    ORDER BY a.display_order, a.updated_at DESC`).bind(auth.uid).all();
    return json({ answers: (saved.results || []).map((value) => {
      const row = value as { prompt_id: string; prompt_text: string; category: string; answer_text: string; display_order: number; status: string; updated_at: string };
      return {
        promptId: row.prompt_id, promptText: row.prompt_text, category: row.category,
        answerText: row.answer_text, displayOrder: Number(row.display_order) || 0,
        status: row.status, updatedAt: row.updated_at,
      };
    }) });
  } catch {
    return err("Profile prompts are not available until the latest database migration is applied.", 503);
  }
}

// ---------------------------------------------------------------------------
// Moderation
//
// Prompt answers are member-written prose that is shown on public cards, so
// they need the same review path as every other piece of member content. The
// queue is deliberately read from the same `prompt_answer_flags` table the
// report path writes to, so a report and a moderation decision always meet.
// ---------------------------------------------------------------------------

/** Every answer with its open flag count, newest-first, filterable by state. */
async function handleAdminPromptAnswers(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const admin = await requireAdminAccess(c, "viewer");
  if (!admin) return err("Forbidden", 403);

  const url = new URL(c.req.url);
  const status = (url.searchParams.get("status") || "").trim();
  const q = (url.searchParams.get("q") || "").trim().slice(0, 80);
  const limit = Math.min(100, Math.max(1, Number(url.searchParams.get("limit")) || 50));
  const offset = Math.max(0, Number(url.searchParams.get("offset")) || 0);

  const where: string[] = [];
  const params: unknown[] = [];
  if (["published", "hidden", "flagged"].includes(status)) {
    where.push("a.status = ?");
    params.push(status);
  }
  if (q) {
    // Parameterised LIKE: the needle is bound, never interpolated.
    where.push("(a.answer_text LIKE ? ESCAPE '\\' OR p.prompt_text LIKE ? ESCAPE '\\' OR pr.full_name LIKE ? ESCAPE '\\')");
    const needle = `%${escapeLike(q)}%`;
    params.push(needle, needle, needle);
  }

  try {
    const rows = await getDB().prepare(`
      SELECT a.id, a.uid, a.answer_text AS answerText, a.status, a.display_order AS displayOrder,
             a.created_at AS createdAt, a.updated_at AS updatedAt,
             p.prompt_text AS promptText, p.category,
             pr.full_name AS profileName,
             (SELECT COUNT(*) FROM prompt_answer_flags f WHERE f.answer_id = a.id AND f.status = 'open') AS openFlags
      FROM profile_prompt_answers a
      JOIN profile_prompts p ON p.id = a.prompt_id
      LEFT JOIN profiles pr ON pr.uid = a.uid
      ${where.length ? `WHERE ${where.join(" AND ")}` : ""}
      ORDER BY openFlags DESC, a.updated_at DESC
      LIMIT ? OFFSET ?
    `).bind(...params, limit, offset).all<Record<string, unknown>>();
    return json({ answers: rows.results || [], limit, offset });
  } catch {
    return err("Profile prompts are not available until the latest database migration is applied.", 503);
  }
}

/** Hide or restore an answer, and resolve its open flags in the same batch. */
async function handleAdminPromptAnswerModerate(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const admin = await requireAdminAccess(c, "manager");
  if (!admin) return err("Forbidden", 403);

  const id = c.req.param("id") || "";
  if (!id || id.length > 80) return err("An answer is required", 400);
  const body = await c.req.json().catch(() => null) as { status?: unknown } | null;
  const status = typeof body?.status === "string" ? body.status.trim() : "";
  if (status !== "published" && status !== "hidden") {
    return err("Choose either published or hidden.", 400);
  }

  try {
    const db = getDB();
    const now = nowIso();
    await db.batch([
      db.prepare("UPDATE profile_prompt_answers SET status = ?, updated_at = ? WHERE id = ?").bind(status, now, id),
      db.prepare(`UPDATE prompt_answer_flags
                  SET status = ?, reviewed_by = ?, reviewed_at = ?
                  WHERE answer_id = ? AND status = 'open'`)
        .bind(status === "hidden" ? "upheld" : "dismissed", admin.uid, now, id),
    ]);
    return json({ ok: true, id, status });
  } catch {
    return err("Profile prompts are not available until the latest database migration is applied.", 503);
  }
}

/** The open flag queue, joined to the answer it is about. */
async function handleAdminPromptFlags(c: Ctx): Promise<Response> {
  const auth = user(c);
  if (!auth) return err("Unauthorized", 401);
  const admin = await requireAdminAccess(c, "viewer");
  if (!admin) return err("Forbidden", 403);

  const url = new URL(c.req.url);
  const status = (url.searchParams.get("status") || "open").trim();
  const limit = Math.min(200, Math.max(1, Number(url.searchParams.get("limit")) || 50));

  try {
    const rows = await getDB().prepare(`
      SELECT f.id, f.reason, f.detail, f.status, f.created_at AS createdAt, f.reviewed_at AS reviewedAt,
             f.answer_id AS answerId, f.reporter_uid AS reporterUid,
             a.answer_text AS answerText, a.answer_status AS answerStatus,
             a.uid AS answerUid, p.prompt_text AS promptText,
             pr.full_name AS answerProfileName
      FROM prompt_answer_flags f
      JOIN (SELECT id, answer_text AS answer_text, status AS answer_status, uid FROM profile_prompt_answers) a
        ON a.id = f.answer_id
      JOIN profile_prompts p ON p.id = (SELECT prompt_id FROM profile_prompt_answers WHERE id = f.answer_id)
      LEFT JOIN profiles pr ON pr.uid = a.uid
      WHERE f.status = ?
      ORDER BY f.created_at DESC
      LIMIT ?
    `).bind(["open", "upheld", "dismissed"].includes(status) ? status : "open", limit)
      .all<Record<string, unknown>>();
    return json({ flags: rows.results || [], limit });
  } catch {
    return err("Profile prompts are not available until the latest database migration is applied.", 503);
  }
}

export function registerProfilePromptRoutes(app: any): void {
  app.get("/api/profile/prompts", handleProfilePrompts);
  app.put("/api/profile/prompts", handleProfilePrompts);
  // Admin moderation runs before the generic /api/admin/* console routes so a
  // reviewed prompt answer cannot be swallowed by a catch-all handler.
  app.get("/api/admin/prompts/answers", handleAdminPromptAnswers);
  app.patch("/api/admin/prompts/answers/:id", handleAdminPromptAnswerModerate);
  app.get("/api/admin/prompts/flags", handleAdminPromptFlags);
}
