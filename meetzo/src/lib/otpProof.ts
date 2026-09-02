import crypto from "crypto";

// Server-side proof-of-verification for the OTP login flow.
// /api/otp/verify mints a short-lived HMAC proof after a correct code;
// /api/otp/token refuses to mint a Firebase custom token without a valid
// proof, so an attacker who never received the code cannot sign in as an
// arbitrary email by calling the token endpoint directly.

const PROOF_TTL_MS = 5 * 60 * 1000;

function getOtpSecret(): string {
  const secret = process.env.OTP_SECRET || process.env.RAZORPAY_KEY_SECRET;
  if (!secret) throw new Error("OTP_SECRET or RAZORPAY_KEY_SECRET must be configured");
  return secret;
}

function sign(email: string, expiresAt: number): string {
  const payload = `otp:${email}:${expiresAt}`;
  return crypto.createHmac("sha256", getOtpSecret()).update(payload).digest("base64url");
}

function safeEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    try { crypto.timingSafeEqual(bufA, bufA); } catch { /* ignore */ }
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

// Returns `${expiresAt}.${signature}`.
export function mintOtpProof(email: string): string {
  const expiresAt = Date.now() + PROOF_TTL_MS;
  return `${expiresAt}.${sign(email, expiresAt)}`;
}

export function verifyOtpProof(email: string, proof: unknown): boolean {
  if (typeof proof !== "string" || !proof || proof.length > 512) return false;
  const separator = proof.indexOf(".");
  if (separator <= 0) return false;
  const expiresAtStr = proof.slice(0, separator);
  const signature = proof.slice(separator + 1);
  if (!/^\d{1,15}$/.test(expiresAtStr)) return false;
  const expiresAt = Number(expiresAtStr);
  if (expiresAt < Date.now() || expiresAt > Date.now() + PROOF_TTL_MS + 60_000) return false;
  return safeEqual(sign(email, expiresAt), signature);
}
