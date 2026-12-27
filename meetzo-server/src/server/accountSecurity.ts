/**
 * Account security: TOTP two-factor authentication (RFC 6238), an account
 * security event feed, password strength scoring, and the HTTP surface for
 * all of it.
 *
 * Design notes:
 * - TOTP secrets are stored AES-256-GCM encrypted. The key comes from
 *   TOTP_ENCRYPTION_KEY, falling back to INTERNAL_SECRET (or a development-only
 *   constant) so a database dump alone never yields usable secrets.
 * - Backup codes are single-use, shown once at generation time, and stored as
 *   SHA-256 hashes only.
 * - Failed second-factor verification increments a per-account counter and
 *   locks further attempts for 15 minutes after 5 consecutive failures.
 * - Password login completion (the `/api/auth/2fa/login` step) lives in
 *   auth.ts next to the rest of the session machinery; this module owns
 *   everything else.
 * - `security_events` is an append-only, member-visible audit trail for
 *   sensitive account actions. It intentionally contains no message bodies,
 *   passwords, or tokens.
 */

import crypto from "node:crypto";
import { Hono, type Context } from "hono";
import { getDB, json, err, checkRateLimit, clientIp, type AppVariables } from "./env.js";
import { nowIso, safeEqual } from "../shared/common.js";

type AppContext = Context<{ Variables: AppVariables }>;
const authed = (c: AppContext) => c.get("user") || null;

const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;
const TOTP_WINDOW = 1; // ±1 step (±30s) clock-drift tolerance
const CHALLENGE_TTL_SECONDS = 5 * 60;
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60_000;
const BACKUP_CODE_COUNT = 10;

// ---------------------------------------------------------------------------
// Base32 (RFC 4648, no padding) + TOTP primitives
// ---------------------------------------------------------------------------

const BASE32_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = "";
  for (const byte of buffer) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  return output;
}

function base32Decode(input: string): Buffer {
  const cleaned = input.replace(/[\s=]/g, "").toUpperCase();
  if (!cleaned || !/^[A-Z2-7]+$/.test(cleaned)) throw new Error("Invalid base32 secret");
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (const ch of cleaned) {
    const idx = BASE32_ALPHABET.indexOf(ch);
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return Buffer.from(out);
}

function hotp(secret: Buffer, counter: number): string {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const digest = crypto.createHmac("sha1", secret).update(msg).digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const code =
    ((digest[offset] & 0x7f) << 24) |
    (digest[offset + 1] << 16) |
    (digest[offset + 2] << 8) |
    digest[offset + 3];
  const mod = 10 ** TOTP_DIGITS;
  return String(code % mod).padStart(TOTP_DIGITS, "0");
}

export function totpCodeAt(secretBase32: string, forTimeMs = Date.now()): string {
  const secret = base32Decode(secretBase32);
  const counter = Math.floor(forTimeMs / 1000 / TOTP_PERIOD_SECONDS);
  return hotp(secret, counter);
}

/** Verify a 6-digit code, tolerating ±1 time-step of clock drift. */
export function verifyTotpCode(secretBase32: string, code: string): boolean {
  const normalized = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(normalized)) return false;
  let secret: Buffer;
  try {
    secret = base32Decode(secretBase32);
  } catch {
    return false;
  }
  const counter = Math.floor(Date.now() / 1000 / TOTP_PERIOD_SECONDS);
  const expected = Buffer.from(
    String(Number(normalized)).padStart(TOTP_DIGITS, "0"),
    "utf8",
  );
  for (let step = -TOTP_WINDOW; step <= TOTP_WINDOW; step += 1) {
    const candidate = hotp(secret, counter + step);
    const a = Buffer.from(candidate, "utf8");
    if (a.length === expected.length && crypto.timingSafeEqual(a, expected)) return true;
  }
  return false;
}

export function generateTotpSecret(): string {
  return base32Encode(crypto.randomBytes(20)); // 160-bit secret
}

export function buildOtpauthUrl(account: string, secretBase32: string, issuer = "Meetzo"): string {
  const label = `${encodeURIComponent(issuer)}:${encodeURIComponent(account)}`;
  const params = new URLSearchParams({
    secret: secretBase32,
    issuer,
    algorithm: "SHA1",
    digits: String(TOTP_DIGITS),
    period: String(TOTP_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

// ---------------------------------------------------------------------------
// Secret encryption at rest (AES-256-GCM)
// ---------------------------------------------------------------------------

function encryptionKey(): Buffer | null {
  const material =
    process.env.TOTP_ENCRYPTION_KEY ||
    process.env.INTERNAL_SECRET ||
    (process.env.NODE_ENV !== "production" ? "meetzo-dev-totp-key-material" : "");
  if (!material) return null;
  return crypto.createHash("sha256").update(`meetzo-totp:${material}`).digest();
}

export function encryptSecret(plain: string): string {
  const key = encryptionKey();
  if (!key) throw new Error("TOTP encryption key is not configured (set TOTP_ENCRYPTION_KEY).");
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1.${iv.toString("base64url")}.${tag.toString("base64url")}.${encrypted.toString("base64url")}`;
}

export function decryptSecret(stored: string): string | null {
  const key = encryptionKey();
  if (!key) return null;
  const parts = stored.split(".");
  if (parts.length !== 4 || parts[0] !== "v1") return null;
  try {
    const iv = Buffer.from(parts[1], "base64url");
    const tag = Buffer.from(parts[2], "base64url");
    const data = Buffer.from(parts[3], "base64url");
    const decipher = crypto.createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(data), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// Backup codes
// ---------------------------------------------------------------------------

const BACKUP_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no I, L, O, 0, 1

export function generateBackupCodes(count = BACKUP_CODE_COUNT): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const raw = Array.from(crypto.randomBytes(10)).map((b) => BACKUP_ALPHABET[b % BACKUP_ALPHABET.length]).join("");
    codes.push(`${raw.slice(0, 5)}-${raw.slice(5)}`);
  }
  return codes;
}

export function normalizeBackupCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

export function hashBackupCode(code: string): string {
  return crypto.createHash("sha256").update(normalizeBackupCode(code)).digest("hex");
}

// ---------------------------------------------------------------------------
// Row types + persistence helpers
// ---------------------------------------------------------------------------

interface TwoFactorRow {
  uid: string;
  secret_encrypted: string | null;
  pending_secret_encrypted: string | null;
  pending_expires_at: string | null;
  enabled: number;
  backup_code_hashes: string | null;
  backup_codes_remaining: number;
  enabled_at: string | null;
  disabled_at: string | null;
  last_verified_at: string | null;
  failed_attempts: number;
  locked_until: string | null;
}

async function getTwoFactorRow(uid: string): Promise<TwoFactorRow | null> {
  const row = await getDB().prepare("SELECT * FROM user_two_factor WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  if (!row) return null;
  return {
    uid: String(row.uid),
    secret_encrypted: row.secret_encrypted ? String(row.secret_encrypted) : null,
    pending_secret_encrypted: row.pending_secret_encrypted ? String(row.pending_secret_encrypted) : null,
    pending_expires_at: row.pending_expires_at ? String(row.pending_expires_at) : null,
    enabled: Number(row.enabled) || 0,
    backup_code_hashes: row.backup_code_hashes ? String(row.backup_code_hashes) : "[]",
    backup_codes_remaining: Number(row.backup_codes_remaining ?? 0),
    enabled_at: row.enabled_at ? String(row.enabled_at) : null,
    disabled_at: row.disabled_at ? String(row.disabled_at) : null,
    last_verified_at: row.last_verified_at ? String(row.last_verified_at) : null,
    failed_attempts: Number(row.failed_attempts ?? 0),
    locked_until: row.locked_until ? String(row.locked_until) : null,
  };
}

export async function isTwoFactorEnabled(uid: string): Promise<boolean> {
  const row = await getDB().prepare("SELECT enabled FROM user_two_factor WHERE uid = ?").bind(uid).first<{ enabled: number }>();
  return Boolean(row && Number(row.enabled) === 1);
}

function parseBackupHashes(row: TwoFactorRow | null): string[] {
  if (!row?.backup_code_hashes) return [];
  try {
    const parsed = JSON.parse(row.backup_code_hashes) as unknown;
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function publicStatus(row: TwoFactorRow | null) {
  const enabled = Boolean(row && row.enabled === 1);
  const lockedUntil = row?.locked_until && Date.parse(row.locked_until) > Date.now() ? row.locked_until : null;
  return {
    enabled,
    method: enabled ? ("totp" as const) : null,
    backupCodesRemaining: enabled ? (row?.backup_codes_remaining ?? 0) : 0,
    enabledAt: enabled ? row?.enabled_at ?? null : null,
    lastVerifiedAt: row?.last_verified_at ?? null,
    lockedUntil,
  };
}

function isLocked(row: TwoFactorRow | null): boolean {
  return Boolean(row?.locked_until && Date.parse(row.locked_until) > Date.now());
}

async function registerFailure(uid: string): Promise<{ locked: boolean; lockedUntil: string | null }> {
  const now = nowIso();
  const until = new Date(Date.now() + LOCKOUT_MS).toISOString();
  // Update the current counter in the database so simultaneous attempts cannot
  // overwrite one another or clear an active lockout.
  const result = await getDB().prepare(`UPDATE user_two_factor SET
    failed_attempts = CASE WHEN locked_until > ? THEN failed_attempts
      WHEN failed_attempts + 1 >= ? THEN 0 ELSE failed_attempts + 1 END,
    locked_until = CASE WHEN locked_until > ? THEN locked_until
      WHEN failed_attempts + 1 >= ? THEN ? ELSE NULL END, updated_at = ?
    WHERE uid = ? AND enabled = 1 RETURNING locked_until`)
    .bind(now, MAX_FAILED_ATTEMPTS, now, MAX_FAILED_ATTEMPTS, until, now, uid)
    .all<{ locked_until: string | null }>();
  const lockedUntil = result.results[0]?.locked_until ?? null;
  return { locked: Boolean(lockedUntil), lockedUntil };
}

// ---------------------------------------------------------------------------
// Security events
// ---------------------------------------------------------------------------

export type SecurityEventType =
  | "two_factor_enabled"
  | "two_factor_disabled"
  | "two_factor_login"
  | "two_factor_failed"
  | "backup_code_used"
  | "backup_codes_regenerated"
  | "password_changed"
  | "password_reset"
  | "session_revoked"
  | "sessions_revoked";

export async function recordSecurityEvent(
  uid: string,
  type: SecurityEventType,
  request: { ip?: string | null; userAgent?: string | null } = {},
  metadata?: Record<string, unknown>,
): Promise<void> {
  try {
    const stamp = nowIso();
    // The reconciled schema retains required columns from the original
    // security_events table alongside the account-security fields.
    const db = getDB();
    const columns = db.raw.prepare("PRAGMA table_info(security_events)").all() as Array<{ name: string }>;
    const legacy = columns.some(column => column.name === "event_type");
    const values = [crypto.randomUUID(), uid, type,
      request.ip ? String(request.ip).slice(0, 64) : legacy ? "" : null,
      request.userAgent ? String(request.userAgent).slice(0, 300) : legacy ? "" : null,
      metadata ? JSON.stringify(metadata).slice(0, 2000) : null, stamp];
    if (legacy) {
      await db.prepare(`INSERT INTO security_events
        (id,uid,type,ip,user_agent,metadata_json,created_at,user_id,event_type,timestamp)
        VALUES (?,?,?,?,?,?,?,?,?,?)`).bind(...values, uid, type, stamp).run();
    } else {
      await db.prepare(`INSERT INTO security_events (id,uid,type,ip,user_agent,metadata_json,created_at)
        VALUES (?,?,?,?,?,?,?)`).bind(...values).run();
    }
  } catch (error) {
    // The audit trail must never take the auth path down with it; log and move on.
    console.warn("[security-events] failed to record event:", error instanceof Error ? error.message : error);
  }
}

export function requestMetaOf(c: AppContext): { ip: string | null; userAgent: string | null } {
  return { ip: clientIp(c), userAgent: c.req.header("user-agent") || null };
}

interface SecurityEventOut {
  id: string;
  type: string;
  at: string | null;
  ip: string | null;
  userAgent?: string | null;
  device?: string | null;
  country?: string | null;
  metadata?: Record<string, unknown> | null;
}

async function listSecurityEvents(uid: string, limit: number, offset: number): Promise<{ events: SecurityEventOut[]; total: number }> {
  const db = getDB();
  const cap = Math.min(Math.max(limit, 1), 100);
  // Page the combined feed after ordering, so offsets do not skip entries
  // independently in both sources.
  const [rows, count] = await Promise.all([
    db.prepare(`SELECT id, type, ip, user_agent, metadata_json, created_at, device, country, source
      FROM (
        SELECT id, type, ip, user_agent, metadata_json, created_at, NULL AS device, NULL AS country, 'security' AS source
          FROM security_events WHERE uid = ?
        UNION ALL
        SELECT id, 'login' AS type, ip, NULL AS user_agent, NULL AS metadata_json, created_at, device, country, 'login' AS source
          FROM login_logs WHERE uid = ?
      ) ORDER BY julianday(created_at) DESC, source DESC, id DESC LIMIT ? OFFSET ?`)
      .bind(uid, uid, cap, offset).all<Record<string, unknown>>(),
    db.prepare(`SELECT (SELECT COUNT(*) FROM security_events WHERE uid = ?) +
      (SELECT COUNT(*) FROM login_logs WHERE uid = ?) AS cnt`).bind(uid, uid).first<{ cnt: number }>(),
  ]);

  const merged: SecurityEventOut[] = [];
  for (const row of rows.results || []) {
    if (row.source === "login") {
      merged.push({
        id: `login-${row.id}`, type: "login",
        at: row.created_at ? String(row.created_at) : null,
        ip: row.ip ? String(row.ip) : null,
        device: row.device ? String(row.device) : null,
        country: row.country ? String(row.country) : null,
      });
      continue;
    }
    let metadata: Record<string, unknown> | null = null;
    try {
      metadata = row.metadata_json ? (JSON.parse(String(row.metadata_json)) as Record<string, unknown>) : null;
    } catch { metadata = null; }
    merged.push({
      id: String(row.id),
      type: String(row.type),
      at: row.created_at ? String(row.created_at) : null,
      ip: row.ip ? String(row.ip) : null,
      userAgent: row.user_agent ? String(row.user_agent) : null,
      metadata,
    });
  }
  return {
    events: merged,
    total: Number(count?.cnt ?? 0),
  };
}

// ---------------------------------------------------------------------------
// Challenges (pre-session tickets for the 2FA login step)
// ---------------------------------------------------------------------------

export interface TwoFactorChallenge {
  id: string;
  uid: string;
  tokenVer: number;
  purpose: string;
  expiresAt: string;
}

export async function createTwoFactorChallenge(uid: string, ver: number): Promise<{ id: string; expiresAt: string; expiresInSeconds: number }> {
  const db = getDB();
  await db.prepare("DELETE FROM two_factor_challenges WHERE expires_at < ?").bind(nowIso()).run().catch(() => {});
  const id = crypto.randomUUID();
  const created = nowIso();
  const expiresAt = new Date(Date.now() + CHALLENGE_TTL_SECONDS * 1000).toISOString();
  await db.prepare("INSERT INTO two_factor_challenges (id, uid, token_ver, purpose, created_at, expires_at, consumed_at) VALUES (?, ?, ?, 'password_login', ?, ?, NULL)")
    .bind(id, uid, Math.trunc(ver) || 0, created, expiresAt)
    .run();
  return { id, expiresAt, expiresInSeconds: CHALLENGE_TTL_SECONDS };
}

/** Fetch an unconsumed, unexpired challenge without consuming it. */
export async function peekTwoFactorChallenge(id: string): Promise<TwoFactorChallenge | null> {
  const row = await getDB().prepare("SELECT id, uid, token_ver, purpose, expires_at FROM two_factor_challenges WHERE id = ? AND consumed_at IS NULL")
    .bind(id).first<{ id: string; uid: string; token_ver: number; purpose: string; expires_at: string }>();
  if (!row) return null;
  if (Date.parse(row.expires_at) <= Date.now()) return null;
  return { id: row.id, uid: row.uid, tokenVer: Number(row.token_ver) || 0, purpose: row.purpose, expiresAt: row.expires_at };
}

/** Atomically mark a challenge consumed. Returns false when already consumed/expired. */
export async function consumeTwoFactorChallenge(id: string): Promise<boolean> {
  const result = await getDB().prepare("UPDATE two_factor_challenges SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL AND expires_at > ?")
    .bind(nowIso(), id, nowIso()).run();
  return Number(result.meta?.changes ?? 0) === 1;
}

// ---------------------------------------------------------------------------
// Shared second-factor verification (TOTP or single-use backup code)
// ---------------------------------------------------------------------------

export type SecondFactorResult =
  | { ok: true; via: "totp" | "backup_code" }
  | { ok: false; status: number; error: string; lockedUntil?: string | null };

export type SecondFactorFailure = Extract<SecondFactorResult, { ok: false }>;
export function isSecondFactorFailure(result: SecondFactorResult): result is SecondFactorFailure {
  return !result.ok;
}

export async function verifySecondFactor(uid: string, rawCode: string): Promise<SecondFactorResult> {
  const code = String(rawCode || "").trim();
  // Retry when another verification or a settings change wins the update.
  // A backup code is accepted only by the request that removes its hash.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const row = await getTwoFactorRow(uid);
    if (!row || row.enabled !== 1 || !row.secret_encrypted) {
      return { ok: false, status: 400, error: "Two-factor authentication is not enabled for this account." };
    }
    if (isLocked(row)) {
      return { ok: false, status: 429, error: "Too many failed attempts. Try again in 15 minutes.", lockedUntil: row.locked_until };
    }

    const secret = decryptSecret(row.secret_encrypted);
    if (secret && /^\d{6}$/.test(code.replace(/\s/g, "")) && verifyTotpCode(secret, code)) {
      const now = nowIso();
      const result = await getDB().prepare(`UPDATE user_two_factor SET failed_attempts = 0,
        locked_until = NULL, last_verified_at = ?, updated_at = ?
        WHERE uid = ? AND enabled = 1 AND secret_encrypted = ?
          AND (locked_until IS NULL OR locked_until <= ?)`)
        .bind(now, now, uid, row.secret_encrypted, now).run();
      if (Number(result.meta?.changes ?? 0) === 1) return { ok: true, via: "totp" };
      continue;
    }

    const hashes = parseBackupHashes(row);
    const target = hashBackupCode(code);
    const index = hashes.findIndex((h) => safeEqual(h, target));
    if (index >= 0) {
      const remaining = hashes.filter((_, i) => i !== index);
      const now = nowIso();
      const result = await getDB().prepare(`UPDATE user_two_factor SET backup_code_hashes = ?,
        backup_codes_remaining = ?, failed_attempts = 0, locked_until = NULL,
        last_verified_at = ?, updated_at = ?
        WHERE uid = ? AND enabled = 1 AND secret_encrypted = ? AND backup_code_hashes = ?
          AND (locked_until IS NULL OR locked_until <= ?)`)
        .bind(JSON.stringify(remaining), remaining.length, now, now, uid,
          row.secret_encrypted, row.backup_code_hashes, now).run();
      if (Number(result.meta?.changes ?? 0) === 1) return { ok: true, via: "backup_code" };
      continue;
    }

    const { locked, lockedUntil } = await registerFailure(uid);
    return locked
      ? { ok: false, status: 429, error: "Too many failed attempts. Try again in 15 minutes.", lockedUntil }
      : { ok: false, status: 401, error: "Invalid authentication code." };
  }
  return { ok: false, status: 409, error: "Authentication settings changed. Try again." };
}

// ---------------------------------------------------------------------------
// Password strength (dependency-free heuristic, explainable score 0-100)
// ---------------------------------------------------------------------------

const COMMON_PASSWORDS = new Set([
  "password","password1","password123","123456","1234567","12345678","123456789","1234567890",
  "qwerty","qwerty123","qwertyuiop","1q2w3e4r","abc123","abcdef","abc12345","letmein","welcome",
  "welcome1","iloveyou","admin","admin123","welcome123","monkey","dragon","football","baseball",
  "sunshine","master","shadow","michael","superman","batman","trustno1","hello","hello123",
  "charlie","donald","freedom","whatever","qazwsx","password!","p@ssw0rd","passw0rd","pa55word",
  "dragon123","master123","login","passw0rd1","starwars","mustang","hockey","killer","jordan23",
  "harley","ranger","thomas","robert","matthew","jennifer","michelle","andrea","secret",
  "meetzo","meetzo123","dating","iloveyou1","princess","solo","cheese","whatever1","nothing",
]);

export interface PasswordStrength {
  score: number;
  label: "very_weak" | "weak" | "fair" | "strong" | "excellent";
  checks: {
    minLength: boolean;
    goodLength: boolean;
    lowerAndUpper: boolean;
    number: boolean;
    symbol: boolean;
    notCommon: boolean;
    noSequence: boolean;
  };
  suggestions: string[];
}

export function assessPasswordStrength(password: string): PasswordStrength {
  const pw = typeof password === "string" ? password : "";
  const lower = pw.toLowerCase();
  const checks = {
    minLength: pw.length >= 8,
    goodLength: pw.length >= 12,
    lowerAndUpper: /[a-z]/.test(pw) && /[A-Z]/.test(pw),
    number: /[0-9]/.test(pw),
    symbol: /[^A-Za-z0-9]/.test(pw),
    notCommon: !COMMON_PASSWORDS.has(lower) && !COMMON_PASSWORDS.has(lower.replace(/[^a-z0-9]/g, "")),
    noSequence: !/(.)\1\1/.test(pw) && !/(?:0123|1234|2345|3456|4567|5678|6789|abcd|qwer|asdf)/i.test(pw),
  };

  let score = 0;
  score += Math.min(30, Math.floor((Math.min(pw.length, 20) / 20) * 30));
  if (checks.lowerAndUpper) score += 15;
  if (checks.number) score += 15;
  if (checks.symbol) score += 15;
  if (checks.goodLength) score += 10;
  if (checks.noSequence) score += 10;
  if (!checks.notCommon) score = Math.min(score, 10);
  if (pw.length === 0) score = 0;
  score = Math.max(0, Math.min(100, score));

  const label: PasswordStrength["label"] =
    score < 20 ? "very_weak" : score < 40 ? "weak" : score < 60 ? "fair" : score < 80 ? "strong" : "excellent";

  const suggestions: string[] = [];
  if (!checks.minLength) suggestions.push("Use at least 8 characters.");
  else if (!checks.goodLength) suggestions.push("Use 12 or more characters for a stronger password.");
  if (!checks.lowerAndUpper) suggestions.push("Mix upper- and lower-case letters.");
  if (!checks.number) suggestions.push("Add at least one number.");
  if (!checks.symbol) suggestions.push("Add a symbol such as !, ? or #.");
  if (!checks.notCommon) suggestions.push("Avoid common passwords — pick something unique to you.");
  if (!checks.noSequence) suggestions.push("Avoid repeated or sequential characters.");

  return { score, label, checks, suggestions: suggestions.slice(0, 4) };
}

// ---------------------------------------------------------------------------
// Route handlers
// ---------------------------------------------------------------------------

export async function handleTwoFactorStatus(c: AppContext): Promise<Response> {
  const auth = authed(c);
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  const row = await getTwoFactorRow(auth.uid);
  return json(publicStatus(row), 200, c.req.header("origin"));
}

export async function handleTwoFactorSetup(c: AppContext): Promise<Response> {
  const auth = authed(c);
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  const origin = c.req.header("origin");
  const db = getDB();
  const limit = await checkRateLimit(db, `2fa-setup:${auth.uid}`, 5, 60 * 60_000, true);
  if (!limit.allowed) return err("Too many setup attempts. Try again later.", 429, origin);

  const existing = await getTwoFactorRow(auth.uid);
  if (existing?.enabled === 1) return err("Two-factor authentication is already enabled.", 409, origin);

  let secretEnc: string;
  let secret: string;
  try {
    secret = generateTotpSecret();
    secretEnc = encryptSecret(secret);
  } catch {
    return err("Two-factor setup is not available on this server right now.", 503, origin);
  }

  const expiresAt = new Date(Date.now() + 10 * 60_000).toISOString();
  const setup = await db.prepare(`INSERT INTO user_two_factor (uid, pending_secret_encrypted, pending_expires_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET pending_secret_encrypted = excluded.pending_secret_encrypted,
      pending_expires_at = excluded.pending_expires_at, updated_at = excluded.updated_at
    WHERE user_two_factor.enabled = 0`)
    .bind(auth.uid, secretEnc, expiresAt, nowIso(), nowIso()).run();
  if (Number(setup.meta?.changes ?? 0) !== 1) return err("Two-factor authentication is already enabled.", 409, origin);

  const account = auth.email || auth.uid;
  return json({ secret, otpauthUrl: buildOtpauthUrl(account, secret), expiresInSeconds: 600 }, 200, origin);
}

export async function handleTwoFactorEnable(c: AppContext): Promise<Response> {
  const auth = authed(c);
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  const origin = c.req.header("origin");
  const db = getDB();
  const limit = await checkRateLimit(db, `2fa-enable:${auth.uid}`, 8, 60 * 60_000, true);
  if (!limit.allowed) return err("Too many attempts. Try again later.", 429, origin);

  const body = (await c.req.json().catch(() => ({}))) as { code?: string };
  const code = typeof body.code === "string" ? body.code.replace(/\s/g, "") : "";
  if (!/^\d{6}$/.test(code)) return err("Enter the 6-digit code from your authenticator app.", 400, origin);

  const row = await getTwoFactorRow(auth.uid);
  if (!row || !row.pending_secret_encrypted || !row.pending_expires_at) {
    return err("Start the setup again — this setup request expired.", 400, origin);
  }
  if (Date.parse(row.pending_expires_at) <= Date.now()) {
    return err("This setup request expired. Start again to get a new code.", 400, origin);
  }
  const pendingSecret = decryptSecret(row.pending_secret_encrypted);
  if (!pendingSecret || !verifyTotpCode(pendingSecret, code)) {
    return err("That code did not match. Check your authenticator and try again.", 400, origin);
  }

  const backupCodes = generateBackupCodes(BACKUP_CODE_COUNT);
  const hashes = backupCodes.map(hashBackupCode);
  const enabled = await db.prepare(`UPDATE user_two_factor SET
      secret_encrypted = ?, pending_secret_encrypted = NULL, pending_expires_at = NULL,
      enabled = 1, enabled_at = ?, disabled_at = NULL, backup_code_hashes = ?, backup_codes_remaining = ?,
      failed_attempts = 0, locked_until = NULL, updated_at = ?
    WHERE uid = ? AND enabled = 0 AND pending_secret_encrypted = ? AND pending_expires_at > ?`)
    .bind(row.pending_secret_encrypted, nowIso(), JSON.stringify(hashes), hashes.length, nowIso(), auth.uid,
      row.pending_secret_encrypted, nowIso()).run();
  if (Number(enabled.meta?.changes ?? 0) !== 1) return err("Setup changed or expired. Start again.", 409, origin);

  await recordSecurityEvent(auth.uid, "two_factor_enabled", requestMetaOf(c));
  return json({ ok: true, backupCodes }, 200, origin);
}

export async function handleTwoFactorDisable(c: AppContext): Promise<Response> {
  const auth = authed(c);
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  const origin = c.req.header("origin");
  const body = (await c.req.json().catch(() => ({}))) as { code?: string };
  const code = typeof body.code === "string" ? body.code : "";
  if (!code.trim()) return err("Enter a code from your authenticator app or a backup code.", 400, origin);

  const row = await getTwoFactorRow(auth.uid);
  if (!row?.secret_encrypted || row.enabled !== 1) return err("Two-factor authentication is not enabled.", 400, origin);
  const verification = await verifySecondFactor(auth.uid, code);
  if (isSecondFactorFailure(verification)) {
    return json({ error: verification.error, lockedUntil: verification.lockedUntil ?? null }, verification.status as 400 | 401 | 409 | 429, origin);
  }

  const result = await getDB().prepare(`UPDATE user_two_factor SET
      secret_encrypted = NULL, pending_secret_encrypted = NULL, pending_expires_at = NULL,
      enabled = 0, disabled_at = ?, backup_code_hashes = '[]', backup_codes_remaining = 0,
      failed_attempts = 0, locked_until = NULL, updated_at = ?
    WHERE uid = ? AND enabled = 1 AND secret_encrypted = ?`)
    .bind(nowIso(), nowIso(), auth.uid, row.secret_encrypted).run();
  if (Number(result.meta?.changes ?? 0) !== 1) return err("Security settings changed. Try again.", 409, origin);
  await recordSecurityEvent(auth.uid, "two_factor_disabled", requestMetaOf(c), { via: verification.via });
  return json({ ok: true }, 200, origin);
}

export async function handleTwoFactorVerify(c: AppContext): Promise<Response> {
  const auth = authed(c);
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  const origin = c.req.header("origin");
  const body = (await c.req.json().catch(() => ({}))) as { code?: string };
  const code = typeof body.code === "string" ? body.code : "";
  if (!code.trim()) return err("Enter a code from your authenticator app or a backup code.", 400, origin);

  const verification = await verifySecondFactor(auth.uid, code);
  if (isSecondFactorFailure(verification)) {
    if (verification.status === 401) {
      await recordSecurityEvent(auth.uid, "two_factor_failed", requestMetaOf(c), { context: "step_up" });
    }
    return json({ error: verification.error, lockedUntil: verification.lockedUntil ?? null }, verification.status as 400 | 401 | 409 | 429, origin);
  }
  if (verification.via === "backup_code") {
    await recordSecurityEvent(auth.uid, "backup_code_used", requestMetaOf(c), { context: "step_up" });
  }
  return json({ ok: true, via: verification.via }, 200, origin);
}

export async function handleTwoFactorBackupCodes(c: AppContext): Promise<Response> {
  const auth = authed(c);
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  const origin = c.req.header("origin");
  const limit = await checkRateLimit(getDB(), `2fa-regen:${auth.uid}`, 5, 60 * 60_000, true);
  if (!limit.allowed) return err("Too many requests. Try again later.", 429, origin);

  const body = (await c.req.json().catch(() => ({}))) as { code?: string };
  const code = typeof body.code === "string" ? body.code : "";
  const row = await getTwoFactorRow(auth.uid);
  if (!row || row.enabled !== 1 || !row.secret_encrypted) {
    return err("Two-factor authentication is not enabled.", 400, origin);
  }
  if (!/^\d{6}$/.test(code.replace(/\s/g, ""))) {
    return err("Enter the current 6-digit code from your authenticator app.", 401, origin);
  }
  const verification = await verifySecondFactor(auth.uid, code);
  if (isSecondFactorFailure(verification)) {
    return json({ error: verification.error, lockedUntil: verification.lockedUntil ?? null },
      verification.status as 400 | 401 | 409 | 429, origin);
  }

  const backupCodes = generateBackupCodes(BACKUP_CODE_COUNT);
  const hashes = backupCodes.map(hashBackupCode);
  const result = await getDB().prepare(`UPDATE user_two_factor SET backup_code_hashes = ?,
    backup_codes_remaining = ?, updated_at = ? WHERE uid = ? AND enabled = 1 AND secret_encrypted = ?`)
    .bind(JSON.stringify(hashes), hashes.length, nowIso(), auth.uid, row.secret_encrypted).run();
  if (Number(result.meta?.changes ?? 0) !== 1) return err("Security settings changed. Try again.", 409, origin);
  await recordSecurityEvent(auth.uid, "backup_codes_regenerated", requestMetaOf(c));
  return json({ ok: true, backupCodes }, 200, origin);
}

export async function handleSecurityEvents(c: AppContext): Promise<Response> {
  const auth = authed(c);
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  const requestedLimit = Number(c.req.query("limit") || 25);
  const requestedOffset = Number(c.req.query("offset") || 0);
  const limit = Number.isFinite(requestedLimit) ? Math.min(Math.max(Math.trunc(requestedLimit), 1), 100) : 25;
  const offset = Number.isSafeInteger(requestedOffset) ? Math.max(0, requestedOffset) : 0;
  const { events, total } = await listSecurityEvents(auth.uid, limit, offset);
  return json({ events, total, limit, offset }, 200, c.req.header("origin"));
}

export async function handlePasswordStrength(c: AppContext): Promise<Response> {
  const auth = authed(c);
  if (!auth) return err("Unauthorized", 401, c.req.header("origin"));
  const body = (await c.req.json().catch(() => ({}))) as { password?: unknown };
  const password = typeof body.password === "string" ? body.password : "";
  if (password.length > 256) return err("Password is too long to evaluate.", 400, c.req.header("origin"));
  return json(assessPasswordStrength(password), 200, c.req.header("origin"));
}

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerAccountSecurityRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.get("/api/auth/2fa/status", handleTwoFactorStatus);
  app.post("/api/auth/2fa/setup", handleTwoFactorSetup);
  app.post("/api/auth/2fa/enable", handleTwoFactorEnable);
  app.post("/api/auth/2fa/disable", handleTwoFactorDisable);
  app.post("/api/auth/2fa/verify", handleTwoFactorVerify);
  app.post("/api/auth/2fa/backup-codes", handleTwoFactorBackupCodes);
  app.get("/api/auth/security/events", handleSecurityEvents);
  app.post("/api/auth/password/strength", handlePasswordStrength);
}
