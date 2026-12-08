// Couple Pulse intelligence.
//
// Couple Pulse is a privacy-aware weekly check-in for a mutually-consented
// Couple Space. It intentionally uses only the two members' explicit pulse
// entries: chat content is never read or used to infer relationship state.
//
// Privacy rules enforced here:
//   - a member always receives their own entry (apart from private_note,
//     which is never serialized for anybody);
//   - a partner entry and its reflections/scores are visible only after the
//     partner opts in with shareWithPartner=true;
//   - joint score, dimension gaps, shared starters/actions and shared history
//     are returned only when both current-week entries opted in;
//   - writes require an accepted membership in an active Couple Space.

import crypto from "node:crypto";
import type { Context } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";

type Ctx = Context<{ Variables: AppVariables }>;

const DIMENSIONS = [
  "connection",
  "communication",
  "trust",
  "support",
  "fun",
  "growth",
] as const;
type Dimension = (typeof DIMENSIONS)[number];

type PulseStatus = "needs_input" | "waiting_partner" | "ready";
type PulseTrend = "new" | "improving" | "steady" | "declining";
type ActionStatus = "open" | "completed";
type StarterPriority = "high" | "medium" | "low";

const ID_RE = /^[A-Za-z0-9_-]{3,128}$/;
const MAX_HISTORY_PERIODS = 52;
const MAX_REFLECTION_LENGTH = 2_000;
const MAX_PRIVATE_NOTE_LENGTH = 4_000;

const DIMENSION_LABELS: Record<Dimension, string> = {
  connection: "Connection",
  communication: "Communication",
  trust: "Trust",
  support: "Support",
  fun: "Fun",
  growth: "Growth",
};

type PulseCheckinRow = {
  id: string;
  space_id: string;
  uid: string;
  period_key: string;
  connection: number;
  communication: number;
  trust: number;
  support: number;
  fun: number;
  growth: number;
  gratitude: string;
  concern: string;
  private_note: string;
  share_with_partner: number;
  created_at: string;
  updated_at: string;
};

type PulseActionRow = {
  id: string;
  space_id: string;
  period_key: string;
  category: string;
  title: string;
  description: string;
  assigned_to: string | null;
  status: ActionStatus;
  completed_by: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

type SpaceAccess = {
  spaceId: string;
  status: string;
  memberConsent: string;
  acceptedUids: string[];
  partnerUid: string | null;
};

type DimensionSummary = {
  mine: number | null;
  partner: number | null;
  average: number | null;
  gap: number | null;
};

type ConversationStarter = {
  id: string;
  category: string;
  title: string;
  description: string;
  priority: StarterPriority;
};

type GeneratedStarter = Omit<ConversationStarter, "id">;

type ValidatedCheckin = {
  scores: Record<Dimension, number>;
  gratitude: string;
  concern: string;
  privateNote: string;
  shareWithPartner: boolean;
};

type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; message: string };

const requestOrigin = (c: Ctx): string | null => c.req.header("origin") || null;

const success = (c: Ctx, value: unknown, status = 200): Response => {
  const response = json(value, status, requestOrigin(c));
  response.headers.set("Cache-Control", "no-store");
  return response;
};

/** Errors carry a stable code while retaining a human-readable message. */
const fail = (c: Ctx, code: string, message: string, status = 400): Response => {
  const base = err(message, status, requestOrigin(c));
  const headers = new Headers(base.headers);
  headers.set("Cache-Control", "no-store");
  headers.set("X-Meetzo-Error-Code", code);
  return new Response(JSON.stringify({ error: message, code }), {
    status: base.status,
    statusText: base.statusText,
    headers,
  });
};

const cleanText = (value: unknown, max: number): string =>
  typeof value === "string" ? value.normalize("NFC").trim().slice(0, max) : "";

const isShared = (row: PulseCheckinRow | undefined): boolean =>
  Boolean(row && Number(row.share_with_partner) === 1);

const roundNumber = (value: number, decimals = 2): number => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};

function scoreOf(row: PulseCheckinRow, dimension: Dimension): number {
  return Number(row[dimension]);
}

function entryAverage(row: PulseCheckinRow): number {
  const total = DIMENSIONS.reduce((sum, dimension) => sum + scoreOf(row, dimension), 0);
  return total / DIMENSIONS.length;
}

/** Six 1..5 dimensions normalized to a 0..100 score. */
function jointScore(first: PulseCheckinRow, second: PulseCheckinRow): number {
  const average = (entryAverage(first) + entryAverage(second)) / 2;
  return Math.max(0, Math.min(100, Math.round(((average - 1) / 4) * 100)));
}

/**
 * ISO-8601 week key. The Thursday of the week determines the ISO week-year,
 * including around New Year when the calendar year and ISO year differ.
 */
export function isoWeekKey(input: Date): string {
  const date = new Date(Date.UTC(input.getUTCFullYear(), input.getUTCMonth(), input.getUTCDate()));
  const day = date.getUTCDay() || 7;
  date.setUTCDate(date.getUTCDate() + 4 - day);
  const year = date.getUTCFullYear();
  const yearStart = new Date(Date.UTC(year, 0, 1));
  const week = Math.ceil((((date.getTime() - yearStart.getTime()) / 86_400_000) + 1) / 7);
  return `${year}-W${String(week).padStart(2, "0")}`;
}

function recentPeriodKeys(now: Date, count: number): string[] {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
  const day = start.getUTCDay() || 7;
  start.setUTCDate(start.getUTCDate() - (day - 1));
  const keys: string[] = [];
  for (let index = 0; index < count; index++) {
    keys.push(isoWeekKey(new Date(start.getTime() - index * 7 * 86_400_000)));
  }
  return keys;
}

/** RFC 4122 v5 UUID, used so generated action ids are stable across retries. */
function deterministicUuid(name: string): string {
  const namespace = Buffer.from("6ba7b8119dad11d180b400c04fd430c8", "hex");
  const bytes = crypto.createHash("sha1").update(namespace).update(name).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

const REQUIRED_SCHEMA_COLUMNS: Record<string, readonly string[]> = {
  couple_pulse_checkins: [
    "id",
    "space_id",
    "uid",
    "period_key",
    "connection",
    "communication",
    "trust",
    "support",
    "fun",
    "growth",
    "gratitude",
    "concern",
    "private_note",
    "share_with_partner",
    "created_at",
    "updated_at",
  ],
  couple_pulse_actions: [
    "id",
    "space_id",
    "period_key",
    "category",
    "title",
    "description",
    "assigned_to",
    "status",
    "completed_by",
    "completed_at",
    "created_at",
    "updated_at",
  ],
};

/** Detect an unapplied or older/incomplete schema without leaking SQL errors. */
async function pulseSchemaReady(): Promise<boolean> {
  const db = getDB();
  try {
    const tables = await db
      .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name IN (?,?)")
      .bind("couple_pulse_checkins", "couple_pulse_actions")
      .all<{ name: string }>();
    const names = new Set((tables.results || []).map((row) => row.name));
    if (!names.has("couple_pulse_checkins") || !names.has("couple_pulse_actions")) return false;

    for (const [table, required] of Object.entries(REQUIRED_SCHEMA_COLUMNS)) {
      const columns = await db.prepare(`PRAGMA table_info("${table}")`).all<{ name: string }>();
      const available = new Set((columns.results || []).map((row) => row.name));
      if (required.some((column) => !available.has(column))) return false;
    }
    return true;
  } catch {
    return false;
  }
}

async function resolveSpaceAccess(uid: string, spaceId: string): Promise<SpaceAccess | null> {
  if (!ID_RE.test(spaceId)) return null;
  const db = getDB();
  const row = await db
    .prepare(
      `SELECT s.id AS space_id, s.status, m.consent AS member_consent
       FROM couple_spaces s
       JOIN couple_members m ON m.space_id=s.id AND m.uid=?
       WHERE s.id=?`,
    )
    .bind(uid, spaceId)
    .first<{ space_id: string; status: string; member_consent: string }>();
  if (!row) return null;

  const members = await db
    .prepare("SELECT uid, consent FROM couple_members WHERE space_id=? ORDER BY created_at")
    .bind(spaceId)
    .all<{ uid: string; consent: string }>();
  const acceptedUids = (members.results || [])
    .filter((member) => member.consent === "accepted")
    .map((member) => member.uid);
  const partnerUid = acceptedUids.length === 2 ? acceptedUids.find((memberUid) => memberUid !== uid) || null : null;

  return {
    spaceId: row.space_id,
    status: row.status,
    memberConsent: row.member_consent,
    acceptedUids,
    partnerUid,
  };
}

async function pulseRateLimit(uid: string, action: string, max: number, windowMs: number): Promise<boolean> {
  return (
    await checkRateLimit(getDB(), `couple:pulse:${action}:${uid}`, max, windowMs, true)
  ).allowed;
}

function validateTextField(
  body: Record<string, unknown>,
  field: "gratitude" | "concern" | "privateNote",
  maxLength: number,
): ValidationResult<string> {
  const value = body[field];
  if (typeof value !== "string") return { ok: false, message: `${field} must be a string` };
  const normalized = value.normalize("NFC").trim();
  if (normalized.length > maxLength) {
    return { ok: false, message: `${field} must be at most ${maxLength} characters` };
  }
  return { ok: true, value: normalized };
}

function validateCheckinBody(raw: unknown): ValidationResult<ValidatedCheckin> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, message: "A JSON object is required" };
  }
  const body = raw as Record<string, unknown>;
  const scores = {} as Record<Dimension, number>;
  for (const dimension of DIMENSIONS) {
    const value = body[dimension];
    if (typeof value !== "number" || !Number.isInteger(value) || value < 1 || value > 5) {
      return { ok: false, message: `${dimension} must be an integer from 1 to 5` };
    }
    scores[dimension] = value;
  }

  const gratitude = validateTextField(body, "gratitude", MAX_REFLECTION_LENGTH);
  if ("message" in gratitude) return gratitude;
  const concern = validateTextField(body, "concern", MAX_REFLECTION_LENGTH);
  if ("message" in concern) return concern;
  const privateNote = validateTextField(body, "privateNote", MAX_PRIVATE_NOTE_LENGTH);
  if ("message" in privateNote) return privateNote;

  if (typeof body.shareWithPartner !== "boolean") {
    return { ok: false, message: "shareWithPartner must be true or false" };
  }

  return {
    ok: true,
    value: {
      scores,
      gratitude: gratitude.value,
      concern: concern.value,
      privateNote: privateNote.value,
      shareWithPartner: body.shareWithPartner,
    },
  };
}

function parsePeriodCount(raw: string | undefined): ValidationResult<number> {
  if (raw === undefined || raw === "") return { ok: true, value: 8 };
  if (!/^\d{1,2}$/.test(raw)) return { ok: false, message: "periods must be an integer from 1 to 52" };
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 1 || value > MAX_HISTORY_PERIODS) {
    return { ok: false, message: "periods must be an integer from 1 to 52" };
  }
  return { ok: true, value };
}

function serializeEntry(row: PulseCheckinRow | undefined) {
  if (!row) return null;
  return {
    id: row.id,
    period: row.period_key,
    connection: scoreOf(row, "connection"),
    communication: scoreOf(row, "communication"),
    trust: scoreOf(row, "trust"),
    support: scoreOf(row, "support"),
    fun: scoreOf(row, "fun"),
    growth: scoreOf(row, "growth"),
    gratitude: cleanText(row.gratitude, MAX_REFLECTION_LENGTH),
    concern: cleanText(row.concern, MAX_REFLECTION_LENGTH),
    shareWithPartner: isShared(row),
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    // private_note is deliberately absent: it is never returned, including to
    // its owner.
  };
}

function serializeAction(row: PulseActionRow) {
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    description: row.description,
    assignedTo: row.assigned_to ? row.assigned_to : null,
    status: row.status,
    completedAt: row.completed_at,
    // completed_by is intentionally not exposed; callers only need the shared
    // completion state and timestamp.
  };
}

function buildDimensionSummaries(
  mine: PulseCheckinRow | undefined,
  partner: PulseCheckinRow | undefined,
  partnerVisible: boolean,
  bothShared: boolean,
): Record<Dimension, DimensionSummary> {
  const result = {} as Record<Dimension, DimensionSummary>;
  for (const dimension of DIMENSIONS) {
    const mineScore = mine ? scoreOf(mine, dimension) : null;
    const partnerScore = partnerVisible && partner ? scoreOf(partner, dimension) : null;
    result[dimension] = {
      mine: mineScore,
      partner: partnerScore,
      average:
        bothShared && mineScore !== null && partnerScore !== null
          ? roundNumber((mineScore + partnerScore) / 2)
          : null,
      gap:
        bothShared && mineScore !== null && partnerScore !== null
          ? Math.abs(mineScore - partnerScore)
          : null,
    };
  }
  return result;
}

function buildStarters(
  mine: PulseCheckinRow,
  partner: PulseCheckinRow,
  score: number,
): GeneratedStarter[] {
  const averages = DIMENSIONS.map((dimension) => ({
    dimension,
    average: (scoreOf(mine, dimension) + scoreOf(partner, dimension)) / 2,
  }));
  const lowest = [...averages].sort(
    (left, right) => left.average - right.average || DIMENSIONS.indexOf(left.dimension) - DIMENSIONS.indexOf(right.dimension),
  )[0];
  const gaps = DIMENSIONS.map((dimension) => ({
    dimension,
    gap: Math.abs(scoreOf(mine, dimension) - scoreOf(partner, dimension)),
  }));
  const widest = [...gaps].sort(
    (left, right) => right.gap - left.gap || DIMENSIONS.indexOf(left.dimension) - DIMENSIONS.indexOf(right.dimension),
  )[0];

  const starters: GeneratedStarter[] = [];
  starters.push({
    category: `focus_${lowest.dimension}`,
    title: `Check in on ${DIMENSION_LABELS[lowest.dimension].toLowerCase()}`,
    description: `Your shared ${DIMENSION_LABELS[lowest.dimension].toLowerCase()} rating averaged ${roundNumber(lowest.average)}/5 this week. Take ten minutes to ask what would make next week feel stronger.`,
    priority: lowest.average <= 2 ? "high" : lowest.average <= 3 ? "medium" : "low",
  });

  if (widest.gap >= 2) {
    starters.push({
      category: `align_${widest.dimension}`,
      title: `Compare your ${DIMENSION_LABELS[widest.dimension].toLowerCase()} views`,
      description: `Your ${DIMENSION_LABELS[widest.dimension].toLowerCase()} ratings differ by ${widest.gap} point${widest.gap === 1 ? "" : "s"}. Compare what each rating means before deciding what to change.`,
      priority: widest.gap >= 3 ? "high" : "medium",
    });
  }

  if (cleanText(mine.gratitude, MAX_REFLECTION_LENGTH) || cleanText(partner.gratitude, MAX_REFLECTION_LENGTH)) {
    starters.push({
      category: "gratitude",
      title: "Revisit one appreciation",
      description: "Something you appreciate was shared this week. Take a moment to say why it mattered to you.",
      priority: "low",
    });
  }

  if (cleanText(mine.concern, MAX_REFLECTION_LENGTH) || cleanText(partner.concern, MAX_REFLECTION_LENGTH)) {
    starters.push({
      category: "concern",
      title: "Make room for a concern",
      description: "Something you would like support around was shared this week. Choose one small way to respond with care.",
      priority: "high",
    });
  }

  if (score >= 70) {
    starters.push({
      category: "celebration",
      title: "Celebrate what is working",
      description: `Your shared pulse is ${score}/100. Name one habit you both want to keep.`,
      priority: "low",
    });
  }

  const rank: Record<StarterPriority, number> = { high: 0, medium: 1, low: 2 };
  return starters.sort((left, right) => rank[left.priority] - rank[right.priority]);
}

async function loadActions(spaceId: string, periodKey: string): Promise<PulseActionRow[]> {
  const rows = await getDB()
    .prepare("SELECT * FROM couple_pulse_actions WHERE space_id=? AND period_key=?")
    .bind(spaceId, periodKey)
    .all<PulseActionRow>();
  return rows.results || [];
}

async function persistActions(
  spaceId: string,
  periodKey: string,
  starters: GeneratedStarter[],
): Promise<PulseActionRow[]> {
  const db = getDB();
  const stamp = nowIso();
  if (starters.length) {
    await db.batch(
      starters.map((starter) =>
        db
          .prepare(
            `INSERT INTO couple_pulse_actions
              (id,space_id,period_key,category,title,description,assigned_to,status,completed_by,completed_at,created_at,updated_at)
             VALUES (?,?,?,?,?,?,NULL,'open',NULL,NULL,?,?)
             ON CONFLICT(space_id,period_key,category) DO UPDATE SET
              title=excluded.title,
              description=excluded.description,
              updated_at=excluded.updated_at`,
          )
          .bind(
            deterministicUuid(`couple-pulse-action:${spaceId}:${periodKey}:${starter.category}`),
            spaceId,
            periodKey,
            starter.category,
            starter.title,
            starter.description,
            stamp,
            stamp,
          ),
      ),
    );
  }
  return loadActions(spaceId, periodKey);
}

async function notifyPartnerOfSharedEntry(
  spaceId: string,
  periodKey: string,
  sharingUid: string,
  partnerUid: string | null,
): Promise<void> {
  // This function is called only for an explicit share. An update that revokes
  // sharing never notifies the partner.
  if (!partnerUid) return;
  const db = getDB();
  const dedupeHash = crypto
    .createHash("sha256")
    .update(`${spaceId}:${periodKey}:${sharingUid}`)
    .digest("hex")
    .slice(0, 40);
  try {
    await db
      .prepare(
        `INSERT OR IGNORE INTO notifications
          (id,uid,category,kind,title,body,url,actor_uid,entity_type,entity_id,dedupe_key,priority,metadata_json,created_at)
         VALUES (?,?,'match','couple_pulse_shared',?,?,?,?,?,?,?,3,?,?)`,
      )
      .bind(
        crypto.randomUUID(),
        partnerUid,
        "Your partner shared their Couple Pulse",
        "Your partner shared this week's Couple Pulse check-in. Open Couple Pulse to see what they chose to share.",
        `/couple?space=${encodeURIComponent(spaceId)}&view=pulse`,
        sharingUid,
        "couple_space",
        spaceId,
        `couple:pulse:shared:${dedupeHash}`,
        JSON.stringify({ period: periodKey }),
        nowIso(),
      )
      .run();
  } catch {
    // A notification must never roll back or make the pulse write fail.
    console.warn("couple pulse sharing notification could not be queued");
  }
}

async function buildPulse(
  spaceId: string,
  spaceStatus: string,
  uid: string,
  partnerUid: string | null,
  periodCount: number,
  now = new Date(),
) {
  const currentPeriod = isoWeekKey(now);
  const periodKeys = recentPeriodKeys(now, periodCount);
  const placeholders = periodKeys.map(() => "?").join(",");
  const rows = await getDB()
    .prepare(
      `SELECT * FROM couple_pulse_checkins
       WHERE space_id=? AND period_key IN (${placeholders})`,
    )
    .bind(spaceId, ...periodKeys)
    .all<PulseCheckinRow>();

  const byPeriod = new Map<string, Map<string, PulseCheckinRow>>();
  for (const row of rows.results || []) {
    const members = byPeriod.get(row.period_key) || new Map<string, PulseCheckinRow>();
    members.set(row.uid, row);
    byPeriod.set(row.period_key, members);
  }

  const currentMembers = byPeriod.get(currentPeriod) || new Map<string, PulseCheckinRow>();
  const mine = currentMembers.get(uid);
  const partner = partnerUid ? currentMembers.get(partnerUid) : undefined;
  const partnerVisible = isShared(partner);
  const bothShared = isShared(mine) && partnerVisible;

  let status: PulseStatus;
  if (!isShared(mine)) status = "needs_input";
  else if (!partnerVisible) status = "waiting_partner";
  else status = "ready";

  const dimensions = buildDimensionSummaries(mine, partner, partnerVisible, bothShared);
  const score = bothShared && mine && partner ? jointScore(mine, partner) : null;

  const sharedHistory: Array<{ period: string; score: number; participantCount: number; createdAt: string }> = [];
  if (bothShared) {
    for (const periodKey of periodKeys) {
      const members = byPeriod.get(periodKey);
      const first = members?.get(uid);
      const second = partnerUid ? members?.get(partnerUid) : undefined;
      if (!isShared(first) || !isShared(second) || !first || !second) continue;
      sharedHistory.push({
        period: periodKey,
        score: jointScore(first, second),
        participantCount: 2,
        createdAt: first.updated_at >= second.updated_at ? first.updated_at : second.updated_at,
      });
    }
  }

  let trend: PulseTrend = "new";
  if (sharedHistory.length >= 2) {
    const difference = sharedHistory[0].score - sharedHistory[1].score;
    trend = difference > 0 ? "improving" : difference < 0 ? "declining" : "steady";
  }

  let generatedStarters: GeneratedStarter[] = [];
  let actionRows: PulseActionRow[] = [];
  if (bothShared && mine && partner && score !== null) {
    generatedStarters = buildStarters(mine, partner, score);
    if (spaceStatus === "active") {
      actionRows = await persistActions(spaceId, currentPeriod, generatedStarters);
    } else {
      actionRows = await loadActions(spaceId, currentPeriod);
    }
  }

  const generatedCategories = new Set(generatedStarters.map((starter) => starter.category));
  actionRows = actionRows.filter((row) => generatedCategories.has(row.category));
  const starterByCategory = new Map(generatedStarters.map((starter) => [starter.category, starter]));
  const conversationStarters: ConversationStarter[] = actionRows.map((row) => {
    const starter = starterByCategory.get(row.category);
    return {
      id: row.id,
      category: row.category,
      title: row.title,
      description: row.description,
      priority: starter?.priority || "low",
    };
  });

  return {
    period: currentPeriod,
    status,
    score,
    trend,
    dimensions,
    mine: serializeEntry(mine),
    partner: serializeEntry(partnerVisible ? partner : undefined),
    reflections: {
      mine: mine
        ? {
            gratitude: cleanText(mine.gratitude, MAX_REFLECTION_LENGTH),
            concern: cleanText(mine.concern, MAX_REFLECTION_LENGTH),
          }
        : null,
      partner: partnerVisible && partner
        ? {
            gratitude: cleanText(partner.gratitude, MAX_REFLECTION_LENGTH),
            concern: cleanText(partner.concern, MAX_REFLECTION_LENGTH),
          }
        : null,
    },
    conversationStarters,
    actions: actionRows.map(serializeAction),
    history: sharedHistory,
  };
}

async function handleSpacePulse(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth?.uid) return fail(c, "AUTH_REQUIRED", "Authentication required", 401);
  const spaceId = c.req.param("id") || "";
  const access = await resolveSpaceAccess(auth.uid, spaceId);
  if (!access) return fail(c, "COUPLE_SPACE_NOT_FOUND", "Couple space not found", 404);
  if (access.memberConsent !== "accepted") {
    return fail(c, "COUPLE_SPACE_CONSENT_REQUIRED", "Couple space consent is required", 403);
  }

  try {
    if (!(await pulseSchemaReady())) {
      return fail(c, "PULSE_SCHEMA_UNAVAILABLE", "Couple Pulse is temporarily unavailable", 503);
    }

    if (c.req.method === "GET") {
      if (!(await pulseRateLimit(auth.uid, "read", 120, 60_000))) {
        return fail(c, "PULSE_RATE_LIMITED", "Too many Couple Pulse requests", 429);
      }
      const periods = parsePeriodCount(c.req.query("periods"));
      if ("message" in periods) return fail(c, "PULSE_INVALID_INPUT", periods.message, 400);
      const pulse = await buildPulse(
        access.spaceId,
        access.status,
        auth.uid,
        access.partnerUid,
        periods.value,
      );
      return success(c, pulse);
    }

    if (c.req.method === "POST") {
      if (access.status !== "active") {
        return fail(c, "COUPLE_SPACE_NOT_ACTIVE", "This couple space is read-only", 409);
      }
      if (!(await pulseRateLimit(auth.uid, "checkin", 12, 60_000))) {
        return fail(c, "PULSE_RATE_LIMITED", "Too many Couple Pulse check-ins", 429);
      }

      let rawBody: unknown;
      try {
        rawBody = await c.req.json();
      } catch {
        return fail(c, "PULSE_INVALID_INPUT", "A valid JSON body is required", 400);
      }
      const validated = validateCheckinBody(rawBody);
      if ("message" in validated) return fail(c, "PULSE_INVALID_INPUT", validated.message, 400);
      const input = validated.value;
      const periodKey = isoWeekKey(new Date());
      const stamp = nowIso();
      const entry = await getDB()
        .prepare(
          `INSERT INTO couple_pulse_checkins
            (id,space_id,uid,period_key,connection,communication,trust,support,fun,growth,
             gratitude,concern,private_note,share_with_partner,created_at,updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
           ON CONFLICT(space_id,uid,period_key) DO UPDATE SET
            connection=excluded.connection,
            communication=excluded.communication,
            trust=excluded.trust,
            support=excluded.support,
            fun=excluded.fun,
            growth=excluded.growth,
            gratitude=excluded.gratitude,
            concern=excluded.concern,
            private_note=excluded.private_note,
            share_with_partner=excluded.share_with_partner,
            updated_at=excluded.updated_at
           RETURNING *`,
        )
        .bind(
          crypto.randomUUID(),
          access.spaceId,
          auth.uid,
          periodKey,
          input.scores.connection,
          input.scores.communication,
          input.scores.trust,
          input.scores.support,
          input.scores.fun,
          input.scores.growth,
          input.gratitude,
          input.concern,
          input.privateNote,
          input.shareWithPartner ? 1 : 0,
          stamp,
          stamp,
        )
        .first<PulseCheckinRow>();
      if (!entry) {
        return fail(c, "PULSE_WRITE_FAILED", "Couple Pulse check-in could not be saved", 500);
      }

      if (input.shareWithPartner) {
        await notifyPartnerOfSharedEntry(access.spaceId, periodKey, auth.uid, access.partnerUid);
      }

      const pulse = await buildPulse(access.spaceId, access.status, auth.uid, access.partnerUid, 8);
      return success(c, { entry: serializeEntry(entry), pulse });
    }

    return fail(c, "METHOD_NOT_ALLOWED", "Method not allowed", 405);
  } catch (error) {
    console.error("Couple Pulse request failed:", error instanceof Error ? error.message : String(error));
    return fail(c, "PULSE_INTERNAL_ERROR", "Couple Pulse request failed", 500);
  }
}

async function actionPeriodIsStillShared(spaceId: string, periodKey: string, acceptedUids: string[]): Promise<boolean> {
  if (acceptedUids.length !== 2) return false;
  const rows = await getDB()
    .prepare(
      `SELECT uid,share_with_partner FROM couple_pulse_checkins
       WHERE space_id=? AND period_key=? AND uid IN (?,?)`,
    )
    .bind(spaceId, periodKey, acceptedUids[0], acceptedUids[1])
    .all<{ uid: string; share_with_partner: number }>();
  const shared = new Set(
    (rows.results || [])
      .filter((row) => Number(row.share_with_partner) === 1)
      .map((row) => row.uid),
  );
  return acceptedUids.every((memberUid) => shared.has(memberUid));
}

async function handlePulseAction(c: Ctx): Promise<Response> {
  const auth = c.get("user");
  if (!auth?.uid) return fail(c, "AUTH_REQUIRED", "Authentication required", 401);
  const actionId = c.req.param("actionId") || "";
  if (!ID_RE.test(actionId)) {
    return fail(c, "PULSE_ACTION_NOT_FOUND", "Couple Pulse action not found", 404);
  }

  try {
    if (!(await pulseSchemaReady())) {
      return fail(c, "PULSE_SCHEMA_UNAVAILABLE", "Couple Pulse is temporarily unavailable", 503);
    }
    if (!(await pulseRateLimit(auth.uid, "action", 60, 60_000))) {
      return fail(c, "PULSE_RATE_LIMITED", "Too many Couple Pulse action updates", 429);
    }

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      return fail(c, "PULSE_INVALID_INPUT", "A valid JSON body is required", 400);
    }
    if (!rawBody || typeof rawBody !== "object" || Array.isArray(rawBody)) {
      return fail(c, "PULSE_INVALID_INPUT", "A JSON object is required", 400);
    }
    const status = (rawBody as Record<string, unknown>).status;
    if (status !== "open" && status !== "completed") {
      return fail(c, "PULSE_INVALID_INPUT", "status must be open or completed", 400);
    }

    const found = await getDB()
      .prepare(
        `SELECT a.*,s.status AS space_status,m.consent AS member_consent
         FROM couple_pulse_actions a
         JOIN couple_spaces s ON s.id=a.space_id
         JOIN couple_members m ON m.space_id=a.space_id AND m.uid=?
         WHERE a.id=?`,
      )
      .bind(auth.uid, actionId)
      .first<PulseActionRow & { space_status: string; member_consent: string }>();
    if (!found) return fail(c, "PULSE_ACTION_NOT_FOUND", "Couple Pulse action not found", 404);
    if (found.member_consent !== "accepted") {
      return fail(c, "COUPLE_SPACE_CONSENT_REQUIRED", "Couple space consent is required", 403);
    }
    if (found.space_status !== "active") {
      return fail(c, "COUPLE_SPACE_NOT_ACTIVE", "This couple space is read-only", 409);
    }

    const access = await resolveSpaceAccess(auth.uid, found.space_id);
    if (!access) return fail(c, "COUPLE_SPACE_NOT_FOUND", "Couple space not found", 404);
    if (!(await actionPeriodIsStillShared(found.space_id, found.period_key, access.acceptedUids))) {
      return fail(c, "PULSE_ACTION_NOT_AVAILABLE", "This Couple Pulse action is no longer shared", 409);
    }

    const stamp = nowIso();
    const completed = status === "completed";
    await getDB()
      .prepare(
        `UPDATE couple_pulse_actions
         SET status=?,completed_by=?,completed_at=?,updated_at=?
         WHERE id=? AND space_id=?`,
      )
      .bind(status, completed ? auth.uid : null, completed ? stamp : null, stamp, actionId, found.space_id)
      .run();
    const fresh = await getDB()
      .prepare("SELECT * FROM couple_pulse_actions WHERE id=? AND space_id=?")
      .bind(actionId, found.space_id)
      .first<PulseActionRow>();
    return success(c, { action: fresh ? serializeAction(fresh) : null });
  } catch (error) {
    console.error("Couple Pulse action update failed:", error instanceof Error ? error.message : String(error));
    return fail(c, "PULSE_INTERNAL_ERROR", "Couple Pulse action update failed", 500);
  }
}

export function registerCouplePulseRoutes(app: any): void {
  app.get("/api/couple/spaces/:id/pulse", handleSpacePulse);
  app.post("/api/couple/spaces/:id/pulse", handleSpacePulse);
  app.patch("/api/couple/pulse/actions/:actionId", handlePulseAction);
}
