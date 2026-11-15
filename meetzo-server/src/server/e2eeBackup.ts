import type { Context } from "hono";
import { getDB, checkRateLimit, corsHeaders, type AppVariables } from "./env.js";

// ---------------------------------------------------------------------------
// Legacy chat-key recovery.
//
// Old app versions stored a password-wrapped key backup on the profile. The
// current application has retired message encryption and exposes this data
// read-only so an old key can still recover history during migration. There
// are no active upload or delete routes.
// ---------------------------------------------------------------------------

type AppContext = Context<{ Variables: AppVariables }>;

const B64 = /^[A-Za-z0-9+/]+={0,2}$/;

export interface KeyBackupEnvelope {
  v: 1;
  kdf: string;
  iterations: number;
  salt: string;
  iv: string;
  ct: string;
  pub?: string;
}

export const MAX_BACKUP_JSON_LENGTH = 12_000;

/**
 * Validates the historical envelope format used by old clients and migration
 * tooling. The production API no longer accepts backup writes.
 */
export function validateKeyBackup(input: unknown): { json?: string; error?: string } {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "The backup must be a JSON object." };
  }
  const raw = input as Record<string, unknown>;

  if (raw.v !== 1) return { error: "Unsupported backup version." };
  if (raw.kdf !== "PBKDF2-SHA256") return { error: "Unsupported key derivation function." };

  const iterations = Number(raw.iterations);
  // 100k is the floor WebCrypto itself enforces; the ceiling stops a client
  // from making every restore take minutes.
  if (!Number.isInteger(iterations) || iterations < 100_000 || iterations > 2_000_000) {
    return { error: "Invalid PBKDF2 iteration count." };
  }

  const base64Field = (value: unknown, min: number, max: number, name: string): string | null => {
    if (typeof value !== "string" || value.length < min || value.length > max || !B64.test(value)) {
      return `${name} is not a valid base64 value.`;
    }
    return null;
  };

  for (const [name, min, max] of [
    ["salt", 16, 128],
    ["iv", 16, 32],
    ["ct", 32, 8192],
  ] as const) {
    const problem = base64Field(raw[name], min, max, name);
    if (problem) return { error: problem };
  }

  if (raw.pub !== undefined) {
    const problem = base64Field(raw.pub, 20, 8000, "pub");
    if (problem) return { error: problem };
  }

  const json = JSON.stringify({
    v: 1,
    kdf: raw.kdf,
    iterations,
    salt: raw.salt,
    iv: raw.iv,
    ct: raw.ct,
    ...(typeof raw.pub === "string" ? { pub: raw.pub } : {}),
  });
  if (json.length > MAX_BACKUP_JSON_LENGTH) return { error: "Backup is too large." };
  return { json };
}

async function requireSession(c: AppContext): Promise<string | null> {
  const user = c.get("user") as { uid?: string } | undefined;
  return user?.uid || null;
}

/** GET-only legacy key recovery; current clients cannot create or replace backups. */
export async function handleE2eeKeyBackup(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const uid = await requireSession(c);
  if (!uid) return c.json({ error: "Unauthorized" }, 401, corsHeaders(origin));

  const db = getDB();
  const method = c.req.method;

  if (method === "GET") {
    // The blob is an offline-guessable wrapper around the private chat key;
    // reading it is cheap for the owner and expensive to expose without limit.
    const readLimit = await checkRateLimit(db, `e2ee-backup-read:${uid}`, 30, 60 * 60_000, true);
    if (!readLimit.allowed) {
      return c.json({ error: "Too many backup reads. Try again later." }, 429, corsHeaders(origin));
    }
    const row = await db
      .prepare("SELECT e2ee_key_backup FROM profiles WHERE uid = ?")
      .bind(uid)
      .first<{ e2ee_key_backup: string | null }>();
    let backup: unknown = null;
    try {
      backup = row?.e2ee_key_backup ? JSON.parse(row.e2ee_key_backup) : null;
    } catch {
      // A row written before the validator existed, or corrupted by hand.
      // Report it as absent so the client can offer a fresh backup instead of
      // failing the restore on unparseable data.
      backup = null;
    }
    return c.json({ ok: true, backup }, 200, corsHeaders(origin));
  }

  return c.json({ error: "Legacy chat-key recovery is read-only." }, 405, corsHeaders(origin));
}
