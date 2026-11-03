import crypto from "node:crypto";
import { promisify } from "node:util";

// ---------------------------------------------------------------------------
// Password hashing (scrypt, Node built-in — no native dependency).
//
// Parameters follow OWASP's minimum recommendation for scrypt (N=2^14, r=8,
// p=1, 64-byte output) with a fresh 16-byte salt per password. Parameters are
// embedded in the stored string so they can be upgraded transparently.
// ---------------------------------------------------------------------------

const scryptAsync = promisify(crypto.scrypt) as unknown as (
  password: string | Buffer,
  salt: string | Buffer,
  keylen: number,
  options: crypto.ScryptOptions
) => Promise<Buffer>;

const PARAMS = { N: 16384, r: 8, p: 1 } as const;
const KEY_LENGTH = 64;
const MAX_MEMORY = 64 * 1024 * 1024;

export function validatePasswordStrength(password: unknown): string | null {
  if (typeof password !== "string" || password.length === 0) {
    return "Password is required.";
  }
  if (password.length < 8) {
    return "Password must be at least 8 characters.";
  }
  if (password.length > 128) {
    return "Password must be at most 128 characters.";
  }
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return "Use at least one letter and one number.";
  }
  return null;
}

export async function hashPassword(password: string): Promise<string> {
  const salt = crypto.randomBytes(16);
  const hash = await scryptAsync(password, salt, KEY_LENGTH, { ...PARAMS, maxmem: MAX_MEMORY });
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string | null | undefined): Promise<boolean> {
  if (!stored) return false;
  try {
    const [scheme, nRaw, rRaw, pRaw, saltRaw, hashRaw] = stored.split("$");
    if (scheme !== "scrypt") return false;
    const N = Number(nRaw);
    const r = Number(rRaw);
    const p = Number(pRaw);
    if (!Number.isFinite(N) || !Number.isFinite(r) || !Number.isFinite(p)) return false;

    const salt = Buffer.from(saltRaw, "base64");
    const expected = Buffer.from(hashRaw, "base64");
    if (!salt.length || !expected.length) return false;

    const derived = await scryptAsync(password, salt, expected.length, {
      N,
      r,
      p,
      maxmem: Math.max(MAX_MEMORY, 128 * N * r * 2),
    });
    return derived.length === expected.length && crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Timing equalisation for unknown accounts.
//
// A login for a non-existent email must cost roughly the same as a wrong
// password, otherwise the response time reveals which emails are registered.
// ---------------------------------------------------------------------------
let dummyHash: string | null = null;

export async function burnPasswordCheck(password: string): Promise<void> {
  if (!dummyHash) dummyHash = await hashPassword("meetzo-dummy-password-1");
  await verifyPassword(password, dummyHash);
}
