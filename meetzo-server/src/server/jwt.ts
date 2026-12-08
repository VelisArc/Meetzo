import crypto from "node:crypto";

// ---------------------------------------------------------------------------
// Self-contained HS256 access-token verification.
//
// The web app (meetzo-web/src/lib/auth.ts) signs access tokens with HS256
// using JWT_SECRET. The VM backend must verify the exact same tokens, but
// importing the Next.js auth module here dragged `next/headers` into the
// production bundle and made the checkout layout part of the build contract.
// Keep the verification logic local and dependency-free instead. Any change
// to the web token format must be mirrored here.
// ---------------------------------------------------------------------------

// The .env file that holds these lives outside git (and the VM deploy script
// does not touch it), so a wiped or unconfigured host would silently fall back
// to the literals below — which are public in this repo, meaning anyone could
// mint a token for any uid, admin included. Refuse to boot in production
// instead of guessing.
const DEV_ACCESS_SECRET = "dev-secret-change-in-production";
const DEV_REFRESH_SECRET = "dev-refresh-secret-change-in-production";

// Read the literals directly (not through a name argument) so tooling that
// maps `process.env.X` to a config key still sees them.
function resolveSigningSecret(configured: string, primary: string, devDefault: string): string {
  const value = configured || process.env.NEXTAUTH_SECRET || "";
  if (value && value !== DEV_ACCESS_SECRET && value !== DEV_REFRESH_SECRET) {
    return value;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      `Refusing to start: ${primary} is not set. Without a real signing secret the API would ` +
      `issue access tokens anyone could forge (the fallback value is published in this repo). ` +
      `Set ${primary} (or REFRESH_SECRET / NEXTAUTH_SECRET) in meetzo-server/.env on this host.`
    );
  }
  console.warn(`[jwt] ${primary} is not set — using the development signing secret. Never do this in production.`);
  return devDefault;
}

const JWT_SECRET = resolveSigningSecret(process.env.JWT_SECRET || "", "JWT_SECRET", DEV_ACCESS_SECRET);
const REFRESH_SECRET = resolveSigningSecret(process.env.REFRESH_SECRET || "", "REFRESH_SECRET", DEV_REFRESH_SECRET);

export interface SessionPayload {
  uid: string;
  email: string;
  provider: "email" | "google";
  /** Per-account session version; bumped on password reset. */
  ver: number;
  /** Durable device session row id (`user_sessions.id`), when bound to a device session. */
  sid?: string;
  iat: number;
  exp: number;
}

function base64UrlDecode(input: string): Buffer {
  const b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  const padded = b64.length % 4 === 0 ? b64 : b64 + "=".repeat(4 - (b64.length % 4));
  return Buffer.from(padded, "base64");
}

function base64UrlEncode(data: string | Buffer): string {
  const buf = typeof data === "string" ? Buffer.from(data, "utf8") : data;
  return buf.toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

export function createAccessToken(
  payload: { uid: string; email: string; provider?: "email" | "google"; ver?: number; sid?: string },
  expiresInSeconds = 15 * 60
): string {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1000);
  const body = base64UrlEncode(
    JSON.stringify({
      uid: payload.uid,
      email: payload.email,
      provider: payload.provider || "email",
      ver: payload.ver ?? 0,
      ...(payload.sid ? { sid: payload.sid } : {}),
      iat: now,
      exp: now + expiresInSeconds,
    })
  );
  const signature = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${body}`).digest();
  return `${header}.${body}.${base64UrlEncode(signature)}`;
}

export function createRefreshToken(
  uid: string,
  ver = 0,
  expiresInSeconds = 30 * 24 * 60 * 60,
  sid?: string
): string {
  const header = base64UrlEncode(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const now = Math.floor(Date.now() / 1000);
  const body = base64UrlEncode(
    JSON.stringify({
      uid,
      type: "refresh",
      ver,
      ...(sid ? { sid } : {}),
      iat: now,
      exp: now + expiresInSeconds,
    })
  );
  const signature = crypto.createHmac("sha256", REFRESH_SECRET).update(`${header}.${body}`).digest();
  return `${header}.${body}.${base64UrlEncode(signature)}`;
}

export async function verifyRefreshToken(token: string): Promise<{ uid: string; ver: number; sid?: string } | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, payload, signature] = parts;

    const headerJson = JSON.parse(base64UrlDecode(header).toString("utf8")) as { alg?: string };
    if (headerJson?.alg !== "HS256") return null;

    const expected = crypto.createHmac("sha256", REFRESH_SECRET).update(`${header}.${payload}`).digest();
    const actual = base64UrlDecode(signature);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      return null;
    }

    const body = JSON.parse(base64UrlDecode(payload).toString("utf8")) as {
      uid?: unknown;
      type?: unknown;
      ver?: unknown;
      sid?: unknown;
      exp?: unknown;
    };
    if (typeof body.uid !== "string" || body.type !== "refresh") return null;
    if (typeof body.exp !== "number" || !Number.isFinite(body.exp) || body.exp * 1000 <= Date.now()) {
      return null;
    }

    return {
      uid: body.uid,
      ver: typeof body.ver === "number" ? body.ver : 0,
      ...(typeof body.sid === "string" && body.sid ? { sid: body.sid } : {}),
    };
  } catch {
    return null;
  }
}

export async function verifyAccessToken(token: string): Promise<SessionPayload | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [header, payload, signature] = parts;

    const headerJson = JSON.parse(base64UrlDecode(header).toString("utf8")) as { alg?: string };
    if (headerJson?.alg !== "HS256") return null;

    const expected = crypto.createHmac("sha256", JWT_SECRET).update(`${header}.${payload}`).digest();
    const actual = base64UrlDecode(signature);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) {
      return null;
    }

    const body = JSON.parse(base64UrlDecode(payload).toString("utf8")) as {
      uid?: unknown;
      email?: unknown;
      provider?: unknown;
      ver?: unknown;
      sid?: unknown;
      iat?: unknown;
      exp?: unknown;
    };
    if (typeof body.uid !== "string" || body.uid.length === 0) return null;
    if (typeof body.exp !== "number" || !Number.isFinite(body.exp) || body.exp * 1000 <= Date.now()) {
      return null;
    }

    return {
      uid: body.uid,
      email: typeof body.email === "string" ? body.email : "",
      provider: body.provider === "google" ? "google" : "email",
      ver: typeof body.ver === "number" ? body.ver : 0,
      ...(typeof body.sid === "string" && body.sid ? { sid: body.sid } : {}),
      iat: typeof body.iat === "number" ? body.iat : 0,
      exp: body.exp,
    };
  } catch {
    return null;
  }
}
