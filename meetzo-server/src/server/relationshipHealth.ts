/**
 * Relationship Health Routes
 * Health assessments, conflicts, intimacy, goals, check-ins, insights, couples.
 */

import { Context } from "hono";
import { getDB, err, json, checkRateLimit } from "./env.js";
import { nowIso } from "../shared/common.js";

function requireAuth(c: Context): string | null {
  const user = (c.get as unknown as (key: string) => { uid?: string } | undefined)("user");
  if (!user?.uid) return null;
  return user.uid;
}

async function readBody(c: Context): Promise<Record<string, unknown> | null> {
  const value: unknown = await c.req.json().catch(() => null);
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

async function getCoupleForMember(uid: string, coupleId: string): Promise<Record<string, unknown> | null> {
  return getDB()
    .prepare("SELECT id, uid_a, uid_b, status FROM couples WHERE id = ? AND status = 'active' AND (uid_a = ? OR uid_b = ?)")
    .bind(coupleId, uid, uid)
    .first<Record<string, unknown>>();
}

async function getActiveCouple(uidA: string, uidB: string): Promise<Record<string, unknown> | null> {
  return getDB().prepare(`
    SELECT id, uid_a, uid_b, status, started_at, updated_at
    FROM couples
    WHERE status = 'active' AND ((uid_a = ? AND uid_b = ?) OR (uid_a = ? AND uid_b = ?))
    LIMIT 1
  `).bind(uidA, uidB, uidB, uidA).first<Record<string, unknown>>();
}

async function isExistingMatch(uidA: string, uidB: string): Promise<boolean> {
  const rows = await getDB()
    .prepare("SELECT users FROM matches WHERE users LIKE ?")
    .bind(`%\"${uidA}\"%`)
    .all<{ users: string }>();
  return (rows.results || []).some((row) => {
    try {
      const members = JSON.parse(row.users) as unknown;
      return Array.isArray(members) && members.includes(uidA) && members.includes(uidB);
    } catch {
      return false;
    }
  });
}

async function withinWriteLimit(uid: string, action: string, limit = 30): Promise<boolean> {
  const result = await checkRateLimit(getDB(), `relationship-health:${action}:${uid}`, limit, 60_000, true);
  return result.allowed;
}

function validDateOnly(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function textWithin(value: unknown, maxLength: number, required = false): value is string {
  return typeof value === "string" && value.length <= maxLength && (!required || value.trim().length > 0);
}

export function registerRelationshipHealthRoutes(app: {
  get: (path: string, handler: (c: Context) => Promise<Response>) => void;
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Request a couple relationship. The relationship becomes active only after
  // the invited member accepts through the recipient-only response route.
  app.post("/api/relationship/couple", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const body = await readBody(c);
    if (!body) return err("Invalid request body", 400, c.req.header("origin"));
    const uid_b = body.uid_b;
    if (!textWithin(uid_b, 128, true)) return err("uid_b required", 400, c.req.header("origin"));
    if (uid_b === uid) return err("Cannot couple with yourself", 400, c.req.header("origin"));

    const target = await getDB().prepare("SELECT uid FROM profiles WHERE uid = ?").bind(uid_b).first();
    if (!target) return err("User not found", 404, c.req.header("origin"));
    if (!(await isExistingMatch(uid, uid_b))) return err("A confirmed match is required before creating a couple record", 403, c.req.header("origin"));
    if (!(await withinWriteLimit(uid, "couple", 5))) return err("Too many couple requests. Try again later.", 429, c.req.header("origin"));

    const activeCouple = await getActiveCouple(uid, uid_b);
    if (activeCouple) return err("An active couple relationship already exists", 409, c.req.header("origin"));

    const [uid_low, uid_high] = uid < uid_b ? [uid, uid_b] : [uid_b, uid];
    const pending = await getDB().prepare(`
      SELECT id, requester_uid, invitee_uid, status, created_at
      FROM relationship_couple_invitations
      WHERE uid_low = ? AND uid_high = ? AND status = 'pending'
      LIMIT 1
    `).bind(uid_low, uid_high).first<Record<string, unknown>>();
    if (pending) {
      if (pending.requester_uid === uid) return json({ ...pending, reused: true }, 200, c.req.header("origin"));
      return err("The other member already sent a pending invitation", 409, c.req.header("origin"));
    }
    const now = nowIso();
    const id = `couple_invite_${crypto.randomUUID()}`;
    try {
      await getDB().prepare(`
        INSERT INTO relationship_couple_invitations
          (id, requester_uid, invitee_uid, uid_low, uid_high, status, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
      `).bind(id, uid, uid_b, uid_low, uid_high, now, now).run();
    } catch {
      const raced = await getDB().prepare(`
        SELECT id, requester_uid, invitee_uid, status, created_at
        FROM relationship_couple_invitations
        WHERE uid_low = ? AND uid_high = ? AND status = 'pending'
        LIMIT 1
      `).bind(uid_low, uid_high).first<Record<string, unknown>>();
      if (raced?.requester_uid === uid) return json({ ...raced, reused: true }, 200, c.req.header("origin"));
      return err("A couple invitation is already pending", 409, c.req.header("origin"));
    }
    return json({ id, requester_uid: uid, invitee_uid: uid_b, status: "pending", created_at: now }, 201, c.req.header("origin"));
  });

  // List sent and received couple invitations for the authenticated member.
  app.get("/api/relationship/couple-invitations", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`
      SELECT rci.id, rci.requester_uid, rci.invitee_uid, rci.status, rci.created_at, rci.updated_at, rci.responded_at,
        CASE WHEN rci.requester_uid = ? THEN rci.invitee_uid ELSE rci.requester_uid END AS other_uid,
        CASE WHEN rci.requester_uid = ? THEN 'outgoing' ELSE 'incoming' END AS direction
      FROM relationship_couple_invitations rci
      WHERE rci.requester_uid = ? OR rci.invitee_uid = ?
      ORDER BY rci.created_at DESC
      LIMIT 100
    `).bind(uid, uid, uid, uid).all<Record<string, unknown>>();
    return json({ invitations: rows.results || [] }, 200, c.req.header("origin"));
  });

  // Only the invited member may accept or decline. Acceptance creates the
  // active couple row and marks the invitation in one SQLite transaction.
  app.post("/api/relationship/couple-invitations/:id/respond", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const body = await readBody(c);
    if (!body || (body.response !== "accept" && body.response !== "decline")) {
      return err("response must be accept or decline", 400, c.req.header("origin"));
    }
    const invitation = await getDB().prepare(`
      SELECT id, requester_uid, invitee_uid, uid_low, uid_high, status
      FROM relationship_couple_invitations WHERE id = ?
    `).bind(id).first<Record<string, unknown>>();
    if (!invitation || invitation.invitee_uid !== uid) return err("Invitation not found", 404, c.req.header("origin"));

    if (body.response === "decline") {
      if (invitation.status !== "pending") return err("Invitation is no longer pending", 409, c.req.header("origin"));
      const now = nowIso();
      const result = await getDB().prepare(`
        UPDATE relationship_couple_invitations
        SET status = 'declined', responded_at = ?, updated_at = ?
        WHERE id = ? AND invitee_uid = ? AND status = 'pending'
      `).bind(now, now, id, uid).run();
      if (Number(result.meta.changes || 0) !== 1) return err("Invitation is no longer pending", 409, c.req.header("origin"));
      return json({ id, status: "declined" }, 200, c.req.header("origin"));
    }

    if (invitation.status === "accepted") {
      const existing = await getActiveCouple(String(invitation.uid_low), String(invitation.uid_high));
      if (existing) return json({ id, status: "accepted", couple: existing, reused: true }, 200, c.req.header("origin"));
    }
    if (invitation.status !== "pending") return err("Invitation is no longer pending", 409, c.req.header("origin"));
    if (!(await isExistingMatch(String(invitation.requester_uid), String(invitation.invitee_uid)))) {
      return err("The confirmed match is no longer available", 403, c.req.header("origin"));
    }

    const existing = await getActiveCouple(String(invitation.uid_low), String(invitation.uid_high));
    if (existing) return err("An active couple relationship already exists", 409, c.req.header("origin"));

    const now = nowIso();
    const coupleId = `couple_${crypto.randomUUID()}`;
    await getDB().batch([
      getDB().prepare(`
        UPDATE couples SET status = 'active', started_at = ?, updated_at = ?
        WHERE id = (
          SELECT id FROM couples
          WHERE (uid_a = ? AND uid_b = ?) OR (uid_a = ? AND uid_b = ?)
          ORDER BY CASE WHEN status = 'active' THEN 0 ELSE 1 END
          LIMIT 1
        ) AND status <> 'active'
          AND EXISTS (
            SELECT 1 FROM relationship_couple_invitations
            WHERE id = ? AND invitee_uid = ? AND status = 'pending'
          )
      `).bind(now, now, invitation.uid_low, invitation.uid_high, invitation.uid_high, invitation.uid_low, id, uid),
      getDB().prepare(`
        INSERT INTO couples (id, user_a, user_b, uid_a, uid_b, status, started_at, updated_at)
        SELECT ?, ?, ?, ?, ?, 'active', ?, ?
        FROM relationship_couple_invitations
        WHERE id = ? AND invitee_uid = ? AND status = 'pending'
          AND NOT EXISTS (
            SELECT 1 FROM couples
            WHERE (uid_a = ? AND uid_b = ?) OR (uid_a = ? AND uid_b = ?)
          )
      `).bind(coupleId, invitation.uid_low, invitation.uid_high, invitation.uid_low, invitation.uid_high,
        now, now, id, uid, invitation.uid_low, invitation.uid_high, invitation.uid_high, invitation.uid_low),
      getDB().prepare(`
        UPDATE relationship_couple_invitations
        SET status = 'accepted', responded_at = ?, updated_at = ?
        WHERE id = ? AND invitee_uid = ? AND status = 'pending'
      `).bind(now, now, id, uid),
    ]);

    const accepted = await getDB().prepare(`SELECT id, status FROM relationship_couple_invitations WHERE id = ?`).bind(id).first<Record<string, unknown>>();
    const couple = await getActiveCouple(String(invitation.uid_low), String(invitation.uid_high));
    if (accepted?.status !== "accepted" || !couple) return err("Invitation is no longer pending", 409, c.req.header("origin"));
    return json({ id, status: "accepted", couple }, 200, c.req.header("origin"));
  });

  // The requester may withdraw only a still-pending invitation.
  app.post("/api/relationship/couple-invitations/:id/cancel", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const now = nowIso();
    const result = await getDB().prepare(`
      UPDATE relationship_couple_invitations
      SET status = 'cancelled', updated_at = ?, responded_at = ?
      WHERE id = ? AND requester_uid = ? AND status = 'pending'
    `).bind(now, now, id, uid).run();
    if (Number(result.meta.changes || 0) !== 1) return err("Pending invitation not found", 404, c.req.header("origin"));
    return json({ id, status: "cancelled" }, 200, c.req.header("origin"));
  });

  // Get couples for user
  app.get("/api/relationship/couples", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM couples WHERE uid_a = ? OR uid_b = ? ORDER BY updated_at DESC`).bind(uid, uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Get couple by id
  app.get("/api/relationship/couple/:id", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    const row = await getDB().prepare(`SELECT * FROM couples WHERE id = ? AND (uid_a = ? OR uid_b = ?)`).bind(id, uid, uid).first();
    if (!row) return err("Couple not found", 404, c.req.header("origin"));
    return json(row, 200, c.req.header("origin"));
  });

  // Submit health assessment
  app.post("/api/relationship/health-assessment", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    if (!(await withinWriteLimit(uid, "assessment"))) return err("Too many assessments. Try again later.", 429, c.req.header("origin"));
    const body = await readBody(c);
    if (!body) return err("Invalid request body", 400, c.req.header("origin"));
    const { couple_id, communication_score, trust_score, intimacy_score, conflict_resolution_score, shared_values_score, support_score, fun_score, growth_score, notes } = body;
    if (!textWithin(couple_id, 128, true)) return err("couple_id required", 400, c.req.header("origin"));
    if (!(await getCoupleForMember(uid, couple_id))) return err("Couple not found or access denied", 404, c.req.header("origin"));

    const scores = [communication_score, trust_score, intimacy_score, conflict_resolution_score, shared_values_score, support_score, fun_score, growth_score];
    if (scores.some((score) => typeof score !== "number" || !Number.isInteger(score) || score < 0 || score > 100)) {
      return err("All 8 scores must be integers between 0 and 100", 400, c.req.header("origin"));
    }
    if (notes !== undefined && notes !== null && !textWithin(notes, 2000)) {
      return err("notes must be 2,000 characters or fewer", 400, c.req.header("origin"));
    }

    const scoreValues = scores as number[];
    const overall = Math.round(scoreValues.reduce((a, b) => a + b, 0) / scoreValues.length);
    const now = nowIso();
    const id = `health_${crypto.randomUUID()}`;
    await getDB().prepare(`
      INSERT INTO relationship_couple_health_assessments (id, couple_id, uid, assessment_date, communication_score, trust_score, intimacy_score,
        conflict_resolution_score, shared_values_score, support_score, fun_score, growth_score, overall_score, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, couple_id, uid, now, ...scoreValues, overall,
      typeof notes === "string" ? notes.trim() || null : null, now).run();

    return json({ id, couple_id, overall_score: overall, assessment_date: now }, 201, c.req.header("origin"));
  });

  // Health history for couple
  app.get("/api/relationship/couple/:coupleId/health", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const coupleId = c.req.param("coupleId");
    if (!(await getCoupleForMember(uid, coupleId))) return err("Couple not found or access denied", 404, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM relationship_couple_health_assessments WHERE couple_id = ? AND uid = ? ORDER BY assessment_date DESC LIMIT 50`).bind(coupleId, uid).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  // Log conflict event
  app.post("/api/relationship/conflict", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    if (!(await withinWriteLimit(uid, "conflict"))) return err("Too many conflict logs. Try again later.", 429, c.req.header("origin"));
    const body = await readBody(c);
    if (!body) return err("Invalid request body", 400, c.req.header("origin"));
    const { couple_id, trigger, intensity, resolution_style, outcome, repair_attempt } = body;
    if (!textWithin(couple_id, 128, true) || !textWithin(trigger, 200, true)) {
      return err("couple_id and a trigger of 200 characters or fewer are required", 400, c.req.header("origin"));
    }
    if (!(await getCoupleForMember(uid, couple_id))) return err("Couple not found or access denied", 404, c.req.header("origin"));
    const intensityValue = intensity === undefined ? 5 : intensity;
    const resolution = resolution_style === undefined ? "collaborative" : resolution_style;
    const outcomeValue = outcome === undefined ? "unresolved" : outcome;
    if (typeof intensityValue !== "number" || !Number.isInteger(intensityValue) || intensityValue < 1 || intensityValue > 10) {
      return err("intensity must be an integer between 1 and 10", 400, c.req.header("origin"));
    }
    if (!["collaborative", "competitive", "avoiding", "accommodating", "compromising"].includes(String(resolution))) {
      return err("Unsupported resolution_style", 400, c.req.header("origin"));
    }
    if (!["resolved", "unresolved", "escalated", "partial"].includes(String(outcomeValue))) {
      return err("Unsupported outcome", 400, c.req.header("origin"));
    }
    if (repair_attempt !== undefined && repair_attempt !== null && !textWithin(repair_attempt, 2000)) {
      return err("repair_attempt must be 2,000 characters or fewer", 400, c.req.header("origin"));
    }

    const now = nowIso();
    const id = `conflict_${crypto.randomUUID()}`;
    await getDB().prepare(`
      INSERT INTO relationship_couple_conflict_events (id, couple_id, uid, trigger, intensity, resolution_style, outcome, repair_attempt, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, couple_id, uid, trigger.trim(), intensityValue, String(resolution), String(outcomeValue),
      typeof repair_attempt === "string" ? repair_attempt.trim() || null : null, now).run();
    return json({ id, couple_id, created_at: now }, 201, c.req.header("origin"));
  });

  // Intimacy check-in
  app.post("/api/relationship/intimacy-checkin", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    if (!(await withinWriteLimit(uid, "intimacy"))) return err("Too many intimacy check-ins. Try again later.", 429, c.req.header("origin"));
    const body = await readBody(c);
    if (!body) return err("Invalid request body", 400, c.req.header("origin"));
    const { couple_id, intimacy_type, satisfaction, frequency, notes } = body;
    if (!textWithin(couple_id, 128, true)) return err("couple_id required", 400, c.req.header("origin"));
    if (!(await getCoupleForMember(uid, couple_id))) return err("Couple not found or access denied", 404, c.req.header("origin"));
    if (!["emotional", "physical", "intellectual", "spiritual", "experiential"].includes(String(intimacy_type))) {
      return err("Unsupported intimacy_type", 400, c.req.header("origin"));
    }
    if (typeof satisfaction !== "number" || !Number.isInteger(satisfaction) || satisfaction < 1 || satisfaction > 10) {
      return err("satisfaction must be an integer between 1 and 10", 400, c.req.header("origin"));
    }
    if (frequency !== undefined && frequency !== null && !textWithin(frequency, 80)) {
      return err("frequency must be 80 characters or fewer", 400, c.req.header("origin"));
    }
    if (notes !== undefined && notes !== null && !textWithin(notes, 2000)) {
      return err("notes must be 2,000 characters or fewer", 400, c.req.header("origin"));
    }
    const frequencyValue = typeof frequency === "string" && frequency.trim() ? frequency.trim() : "unspecified";

    const now = nowIso();
    const id = `intimacy_${crypto.randomUUID()}`;
    await getDB().prepare(`
      INSERT INTO relationship_couple_intimacy_checkins (id, couple_id, uid, intimacy_type, satisfaction, frequency, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, couple_id, uid, String(intimacy_type), satisfaction,
      frequencyValue,
      typeof notes === "string" ? notes.trim() || null : null, now).run();
    return json({ id, couple_id, created_at: now }, 201, c.req.header("origin"));
  });

  // Create relationship goal
  app.post("/api/relationship/goals", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    if (!(await withinWriteLimit(uid, "goal", 20))) return err("Too many goal requests. Try again later.", 429, c.req.header("origin"));
    const body = await readBody(c);
    if (!body) return err("Invalid request body", 400, c.req.header("origin"));
    const { couple_id, category, title, description, milestone, target_date } = body;
    if (!textWithin(couple_id, 128, true) || !textWithin(title, 120, true)) {
      return err("couple_id and a title of 120 characters or fewer are required", 400, c.req.header("origin"));
    }
    if (!(await getCoupleForMember(uid, couple_id))) return err("Couple not found or access denied", 404, c.req.header("origin"));
    if (!["communication", "trust", "intimacy", "conflict_resolution", "shared_values", "support", "fun", "growth", "finances"].includes(String(category))) {
      return err("Unsupported goal category", 400, c.req.header("origin"));
    }
    if (description !== undefined && description !== null && !textWithin(description, 2000)) {
      return err("description must be 2,000 characters or fewer", 400, c.req.header("origin"));
    }
    if (milestone !== undefined && milestone !== null && !textWithin(milestone, 500)) {
      return err("milestone must be 500 characters or fewer", 400, c.req.header("origin"));
    }
    if (target_date !== undefined && target_date !== null && !validDateOnly(target_date)) {
      return err("target_date must be a valid YYYY-MM-DD date", 400, c.req.header("origin"));
    }

    const now = nowIso();
    const id = `goal_${crypto.randomUUID()}`;
    await getDB().prepare(`
      INSERT INTO relationship_couple_goals (id, couple_id, created_by, category, title, description, milestone, status, progress, target_date, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'active', 0, ?, ?, ?)
    `).bind(id, couple_id, uid, String(category), title.trim(),
      typeof description === "string" ? description.trim() || null : null,
      typeof milestone === "string" ? milestone.trim() || null : null,
      typeof target_date === "string" ? target_date : null, now, now).run();
    return json({ id, couple_id, status: 'active', progress: 0, created_at: now }, 201, c.req.header("origin"));
  });

  // List goals for couple
  app.get("/api/relationship/couple/:coupleId/goals", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const coupleId = c.req.param("coupleId");
    if (!(await getCoupleForMember(uid, coupleId))) return err("Couple not found or access denied", 404, c.req.header("origin"));
    const rows = await getDB().prepare(`SELECT * FROM relationship_couple_goals WHERE couple_id = ? ORDER BY created_at DESC`).bind(coupleId).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.patch("/api/relationship/goals/:id", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    if (!(await withinWriteLimit(uid, "goal-update", 30))) return err("Too many goal updates. Try again later.", 429, c.req.header("origin"));
    const id = c.req.param("id");
    const body = await readBody(c);
    if (!body) return err("Invalid request body", 400, c.req.header("origin"));
    const goal = await getDB().prepare("SELECT id, couple_id, progress, status, milestone FROM relationship_couple_goals WHERE id = ?")
      .bind(id).first<Record<string, unknown>>();
    if (!goal || !(await getCoupleForMember(uid, String(goal.couple_id)))) {
      return err("Goal not found or access denied", 404, c.req.header("origin"));
    }
    const hasProgress = Object.prototype.hasOwnProperty.call(body, "progress");
    const hasStatus = Object.prototype.hasOwnProperty.call(body, "status");
    const hasMilestone = Object.prototype.hasOwnProperty.call(body, "milestone");
    if (!hasProgress && !hasStatus && !hasMilestone) return err("At least one goal field is required", 400, c.req.header("origin"));
    if (hasProgress && (typeof body.progress !== "number" || !Number.isInteger(body.progress) || body.progress < 0 || body.progress > 100)) {
      return err("progress must be an integer between 0 and 100", 400, c.req.header("origin"));
    }
    if (hasStatus && !["active", "completed", "paused", "abandoned"].includes(String(body.status))) {
      return err("Unsupported goal status", 400, c.req.header("origin"));
    }
    if (hasMilestone && body.milestone !== null && !textWithin(body.milestone, 500)) {
      return err("milestone must be 500 characters or fewer", 400, c.req.header("origin"));
    }
    let progress = hasProgress ? Number(body.progress) : Number(goal.progress);
    let status = hasStatus ? String(body.status) : String(goal.status);
    if (hasStatus && status === "completed") progress = 100;
    else if (hasProgress && progress === 100) status = "completed";
    else if (hasProgress && status === "completed" && progress < 100) status = "active";
    const milestone = hasMilestone
      ? (typeof body.milestone === "string" ? body.milestone.trim() || null : null)
      : goal.milestone;
    const now = nowIso();
    await getDB().prepare(`
      UPDATE relationship_couple_goals SET progress = ?, status = ?, milestone = ?, updated_at = ? WHERE id = ?
    `).bind(progress, status, milestone, now, id).run();
    return json({ id, couple_id: goal.couple_id, progress, status, milestone, updated_at: now }, 200, c.req.header("origin"));
  });

  // Create checkin session
  app.post("/api/relationship/checkin", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    if (!(await withinWriteLimit(uid, "checkin", 20))) return err("Too many check-ins. Try again later.", 429, c.req.header("origin"));
    const body = await readBody(c);
    if (!body) return err("Invalid request body", 400, c.req.header("origin"));
    const { couple_id, frequency, questions, ratings, action_items } = body;
    if (!textWithin(couple_id, 128, true)) return err("couple_id required", 400, c.req.header("origin"));
    if (!(await getCoupleForMember(uid, couple_id))) return err("Couple not found or access denied", 404, c.req.header("origin"));
    if (!["weekly", "monthly", "quarterly", "custom"].includes(String(frequency))) {
      return err("Unsupported check-in frequency", 400, c.req.header("origin"));
    }
    if (!Array.isArray(questions) || questions.length < 1 || questions.length > 30 || questions.some((question) => !textWithin(question, 500, true))) {
      return err("questions must contain between 1 and 30 short text items", 400, c.req.header("origin"));
    }
    if (ratings !== undefined && ratings !== null && (typeof ratings !== "object" || Array.isArray(ratings))) {
      return err("ratings must be an object", 400, c.req.header("origin"));
    }
    const ratingEntries = ratings && typeof ratings === "object" ? Object.entries(ratings as Record<string, unknown>) : [];
    if (ratingEntries.length > 30 || ratingEntries.some(([key, value]) => key.length > 80 || typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 10)) {
      return err("ratings must contain at most 30 numeric values between 0 and 10", 400, c.req.header("origin"));
    }
    if (action_items !== undefined && action_items !== null &&
        (!Array.isArray(action_items) || action_items.length > 30 || action_items.some((item) => !textWithin(item, 300)))) {
      return err("action_items must contain at most 30 short text items", 400, c.req.header("origin"));
    }

    const now = nowIso();
    const id = `checkin_${crypto.randomUUID()}`;
    await getDB().prepare(`
      INSERT INTO relationship_couple_checkin_sessions (id, couple_id, uid, frequency, questions, ratings, action_items, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(id, couple_id, uid, String(frequency),
      JSON.stringify((questions as string[]).map((question) => question.trim())),
      JSON.stringify(ratings || {}),
      JSON.stringify((action_items as string[] | undefined) || []), now).run();
    return json({ id, couple_id, frequency, created_at: now }, 201, c.req.header("origin"));
  });

  // Relationship insights
  app.get("/api/relationship/insights", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const couple_id = c.req.query("couple_id");
    if (couple_id && !(await getCoupleForMember(uid, couple_id))) {
      return err("Couple not found or access denied", 404, c.req.header("origin"));
    }
    let query = `SELECT * FROM relationship_couple_insights WHERE uid = ?`;
    const params: unknown[] = [uid];
    if (couple_id) { query += ` AND couple_id = ?`; params.push(couple_id); }
    query += ` ORDER BY created_at DESC LIMIT 50`;
    const rows = await getDB().prepare(query).bind(...params).all();
    return json(rows.results || [], 200, c.req.header("origin"));
  });

  app.post("/api/relationship/insights", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    if (!(await withinWriteLimit(uid, "insight", 60))) return err("Too many insight requests. Try again later.", 429, c.req.header("origin"));
    const body = await readBody(c);
    if (!body) return err("Invalid request body", 400, c.req.header("origin"));
    const { couple_id, insight_type, title, content, strength, action_suggested, expires_at } = body;
    if (!textWithin(couple_id, 128, true) || !textWithin(insight_type, 80, true) ||
        !textWithin(title, 160, true) || !textWithin(content, 4000, true)) {
      return err("couple_id, insight_type, title and content are required and must be within size limits", 400, c.req.header("origin"));
    }
    if (!(await getCoupleForMember(uid, couple_id))) return err("Couple not found or access denied", 404, c.req.header("origin"));
    const strengthValue = strength === undefined ? "medium" : strength;
    if (!["low", "medium", "high"].includes(String(strengthValue))) return err("Unsupported insight strength", 400, c.req.header("origin"));
    if (action_suggested !== undefined && action_suggested !== null && !textWithin(action_suggested, 500)) {
      return err("action_suggested must be 500 characters or fewer", 400, c.req.header("origin"));
    }
    if (expires_at !== undefined && expires_at !== null &&
        (typeof expires_at !== "string" || !Number.isFinite(Date.parse(expires_at)))) {
      return err("expires_at must be a valid date", 400, c.req.header("origin"));
    }

    const now = nowIso();
    const id = `insight_${crypto.randomUUID()}`;
    await getDB().prepare(`
      INSERT INTO relationship_couple_insights (id, couple_id, uid, insight_type, title, content, strength, is_read, action_suggested, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?)
    `).bind(id, couple_id, uid, insight_type.trim(), title.trim(), content.trim(), String(strengthValue),
      typeof action_suggested === "string" ? action_suggested.trim() || null : null, now,
      typeof expires_at === "string" ? expires_at : null).run();
    return json({ id, couple_id, created_at: now }, 201, c.req.header("origin"));
  });

  // Mark insight read
  app.patch("/api/relationship/insights/:id/read", async (c) => {
    const uid = requireAuth(c);
    if (!uid) return err("Authentication required", 401, c.req.header("origin"));
    const id = c.req.param("id");
    await getDB().prepare(`UPDATE relationship_couple_insights SET is_read = 1 WHERE id = ? AND uid = ?`).bind(id, uid).run();
    return json({ ok: true }, 200, c.req.header("origin"));
  });
}
