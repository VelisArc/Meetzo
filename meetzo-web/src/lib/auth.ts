// =============================================================================
// Meetzo Auth Library - Replaces Firebase Auth
// =============================================================================
// JWT-based auth with:
// - Email OTP via Resend (existing)
// - Google OAuth via Google Cloud (new)
// - Secure session management with httpOnly cookies + refresh tokens
// =============================================================================

import { SignJWT, jwtVerify, createRemoteJWKSet } from "jose";
import { cookies } from "next/headers";
import * as crypto from "node:crypto";

export interface AuthUser {
  uid: string;
  email: string;
  name?: string;
  displayName?: string;
  picture?: string;
  photoURL?: string;
  emailVerified: boolean;
  provider: "email" | "google";
  providerData?: Array<{ providerId: string }>;
  createdAt: string;
  getIdToken?: (forceRefresh?: boolean) => Promise<string>;
}

export interface SessionPayload {
  uid: string;
  email: string;
  provider: "email" | "google";
  iat: number;
  exp: number;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

// =============================================================================
// Configuration
// =============================================================================

// These literals are public in this repository, so falling back to them on a
// host where JWT_SECRET is missing would let anyone mint an access token for
// any uid — admin included. On real production we fail loudly instead; a
// preview/deploy run without secrets gets an ephemeral per-instance key, which
// keeps the page working while staying unforgeable from the outside.
const DEV_ACCESS_SECRET = "dev-secret-change-in-production";
const DEV_REFRESH_SECRET = "dev-refresh-secret-change-in-production";

// Vercel builds previews with NODE_ENV=production too, so the framework flag
// alone cannot tell a preview from the live site.
const IS_PRODUCTION_RUNTIME = process.env.VERCEL_ENV
  ? process.env.VERCEL_ENV === "production"
  : process.env.NODE_ENV === "production";

// The literals are read directly (not through a name argument) so tooling that
// maps `process.env.X` to a config key still sees them.
function resolveSigningSecret(configured: string, primary: string): string {
  const value = configured || process.env.NEXTAUTH_SECRET || "";
  if (value && value !== DEV_ACCESS_SECRET && value !== DEV_REFRESH_SECRET) {
    return value;
  }
  if (IS_PRODUCTION_RUNTIME) {
    throw new Error(
      `Refusing to sign sessions: ${primary} is not set. Without a real signing secret every ` +
      `token this app issues could be forged by anyone (the fallback value is published in the repo). ` +
      `Add ${primary} to the Production environment variables on Vercel.`
    );
  }
  console.warn(`[auth] ${primary} is not set — using an ephemeral development key for this instance`);
  return crypto.randomBytes(32).toString("hex");
}

const JWT_SECRET = new TextEncoder().encode(resolveSigningSecret(process.env.JWT_SECRET || "", "JWT_SECRET"));

const REFRESH_SECRET = new TextEncoder().encode(resolveSigningSecret(process.env.REFRESH_SECRET || "", "REFRESH_SECRET"));

const ACCESS_TOKEN_EXPIRY = "15m";
const REFRESH_TOKEN_EXPIRY = "30d";

const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";
const GOOGLE_REDIRECT_URI = process.env.GOOGLE_REDIRECT_URI || "https://www.meetzo.online/api/auth/google/callback";

// Google's public keys for ID token verification
const GOOGLE_JWKS = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs")
);

// =============================================================================
// Token Management
// =============================================================================

export async function createTokenPair(user: AuthUser): Promise<TokenPair> {
  const accessToken = await new SignJWT({
    uid: user.uid,
    email: user.email,
    provider: user.provider,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(ACCESS_TOKEN_EXPIRY)
    .sign(JWT_SECRET);

  const refreshToken = await new SignJWT({
    uid: user.uid,
    type: "refresh",
  })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(REFRESH_TOKEN_EXPIRY)
    .sign(REFRESH_SECRET);

  return {
    accessToken,
    refreshToken,
    expiresIn: 15 * 60, // 15 minutes in seconds
  };
}

export async function verifyAccessToken(token: string): Promise<SessionPayload | null> {
  try {
    const { payload } = await jwtVerify(token, JWT_SECRET);
    return {
      uid: payload.uid as string,
      email: payload.email as string,
      provider: payload.provider as "email" | "google",
      iat: payload.iat as number,
      exp: payload.exp as number,
    };
  } catch {
    return null;
  }
}

export async function verifyRefreshToken(token: string): Promise<{ uid: string } | null> {
  try {
    const { payload } = await jwtVerify(token, REFRESH_SECRET);
    if (payload.type !== "refresh") return null;
    return { uid: payload.uid as string };
  } catch {
    return null;
  }
}

// =============================================================================
// Cookie Management (Server-side only)
// =============================================================================

const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax" as const,
  path: "/",
  maxAge: 30 * 24 * 60 * 60, // 30 days for refresh token
};

export async function setAuthCookies(accessToken: string, refreshToken: string): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.set("access_token", accessToken, { ...COOKIE_OPTIONS, maxAge: 15 * 60 });
  cookieStore.set("refresh_token", refreshToken, COOKIE_OPTIONS);
}

export async function clearAuthCookies(): Promise<void> {
  const cookieStore = await cookies();
  cookieStore.delete("access_token");
  cookieStore.delete("refresh_token");
}

export async function getAccessTokenFromCookie(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get("access_token")?.value || null;
}

export async function getRefreshTokenFromCookie(): Promise<string | null> {
  const cookieStore = await cookies();
  return cookieStore.get("refresh_token")?.value || null;
}

// =============================================================================
// Google OAuth
// =============================================================================

export function getGoogleAuthUrl(state: string): string {
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: GOOGLE_REDIRECT_URI,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "offline",
    prompt: "consent",
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;
}

export interface GoogleTokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in: number;
  id_token: string;
  token_type: "Bearer";
  scope: string;
}

export async function exchangeGoogleCode(code: string): Promise<GoogleTokenResponse> {
  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    client_secret: GOOGLE_CLIENT_SECRET,
    code,
    redirect_uri: GOOGLE_REDIRECT_URI,
    grant_type: "authorization_code",
  });

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: params.toString(),
  });

  if (!res.ok) {
    const err = await res.text();
    throw new Error(`Google token exchange failed: ${err}`);
  }

  return res.json() as Promise<GoogleTokenResponse>;
}

export interface GoogleIDTokenPayload {
  iss: string;
  azp: string;
  aud: string;
  sub: string;
  email: string;
  email_verified: boolean;
  name?: string;
  picture?: string;
  given_name?: string;
  family_name?: string;
  iat: number;
  exp: number;
}

export async function verifyGoogleIDToken(idToken: string): Promise<GoogleIDTokenPayload | null> {
  try {
    const { payload } = await jwtVerify(idToken, GOOGLE_JWKS, {
      issuer: "https://accounts.google.com",
      audience: GOOGLE_CLIENT_ID,
    });
    return payload as unknown as GoogleIDTokenPayload;
  } catch {
    return null;
  }
}

export async function getGoogleUserInfo(accessToken: string): Promise<{ email: string; name?: string; picture?: string } | null> {
  try {
    const res = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

// =============================================================================
// Email OTP (uses existing Resend flow)
// =============================================================================

const OTP_SECRET = process.env.OTP_SECRET || process.env.RAZORPAY_KEY_SECRET || "";

function hashCode(code: string): string {
  return crypto.createHmac("sha256", OTP_SECRET).update(code).digest("hex");
}

export async function sendEmailOTP(email: string): Promise<{ success: boolean; error?: string }> {
  const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
  const OTP_FROM_EMAIL = process.env.OTP_FROM_EMAIL || "Meetzo <no-reply@meetzo.online>";

  if (!RESEND_API_KEY) {
    return { success: false, error: "Email service not configured" };
  }

  // CSPRNG: Math.random() codes are predictable from observed outputs.
  const code = crypto.randomInt(100000, 1000000).toString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const codeHash = hashCode(code);

  // Store OTP in database (via internal API)
  const internalApiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";
  const internalSecret = process.env.INTERNAL_SECRET || "";

  try {
    await fetch(`${internalApiUrl}/api/internal/otp`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": internalSecret,
      },
      body: JSON.stringify({ email, codeHash, expiresAt }),
    });
  } catch {
    return { success: false, error: "Failed to store OTP" };
  }

  // Send email via Resend
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: OTP_FROM_EMAIL,
        to: [email],
        subject: "Your Meetzo verification code",
        html: `<div style="font-family:Arial,sans-serif;max-width:480px;margin:auto;padding:24px">
          <h2 style="margin:0 0 12px">Your Meetzo verification code</h2>
          <p style="color:#555">Use this code to sign in to Meetzo. It expires in 10 minutes.</p>
          <div style="font-size:32px;font-weight:700;letter-spacing:8px;background:#f5f5f5;border-radius:12px;padding:16px;text-align:center">${code}</div>
          <p style="color:#999;font-size:12px;margin-top:16px">If you didn't request this, you can safely ignore this email.</p>
        </div>`,
      }),
    });

    if (!res.ok) {
      const err = await res.text();
      return { success: false, error: `Email send failed: ${err}` };
    }
  } catch (err) {
    return { success: false, error: `Email send error: ${err}` };
  }

  return { success: true };
}

export async function verifyEmailOTP(email: string, code: string): Promise<{ success: boolean; proof?: string; error?: string }> {
  const internalApiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";
  const internalSecret = process.env.INTERNAL_SECRET || "";

  try {
    const res = await fetch(`${internalApiUrl}/api/internal/otp?email=${encodeURIComponent(email)}`, {
      headers: { "x-internal-secret": internalSecret },
    });

    if (!res.ok) return { success: false, error: "OTP not found" };

    const data = await res.json() as { found: boolean; codeHash?: string; expiresAt?: string; attempts?: number };
    if (!data.found || !data.codeHash || !data.expiresAt) {
      return { success: false, error: "OTP not found" };
    }

    if (new Date(data.expiresAt).getTime() < Date.now()) {
      return { success: false, error: "Code expired" };
    }

    if ((data.attempts || 0) >= 5) {
      return { success: false, error: "Too many attempts" };
    }

    const codeHash = hashCode(code);
    if (codeHash !== data.codeHash) {
      // Increment attempts
      await fetch(`${internalApiUrl}/api/internal/otp/attempts?email=${encodeURIComponent(email)}`, {
        method: "POST",
        headers: { "x-internal-secret": internalSecret },
      });
      return { success: false, error: "Incorrect code" };
    }

    // Delete OTP after successful verification
    await fetch(`${internalApiUrl}/api/internal/otp?email=${encodeURIComponent(email)}`, {
      method: "DELETE",
      headers: { "x-internal-secret": internalSecret },
    });

    // Generate proof token (short-lived)
    const proof = await createOTPProof(email);
    return { success: true, proof };
  } catch (err) {
    return { success: false, error: `Verification failed: ${err}` };
  }
}

// Short-lived proof for OTP -> session exchange
async function createOTPProof(email: string): Promise<string> {
  const crypto = await import("node:crypto");
  const secret = OTP_SECRET;
  const expiresAt = Date.now() + 5 * 60 * 1000; // 5 minutes
  const payload = `otp:${email}:${expiresAt}`;
  const signature = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${expiresAt}.${signature}`;
}

export async function verifyOTPProof(email: string, proof: string): Promise<boolean> {
  const crypto = await import("node:crypto");
  const secret = OTP_SECRET;
  const [expiresAtStr, signature] = proof.split(".");
  if (!expiresAtStr || !signature) return false;
  const expiresAt = parseInt(expiresAtStr, 10);
  if (isNaN(expiresAt) || expiresAt < Date.now() || expiresAt > Date.now() + 5 * 60 * 1000 + 60000) {
    return false;
  }
  const payload = `otp:${email}:${expiresAt}`;
  const expected = crypto.createHmac("sha256", secret).update(payload).digest("base64url");
  return crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expected));
}

// =============================================================================
// User Management (Database)
// =============================================================================

const internalApiUrl = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080";
const internalSecret = process.env.INTERNAL_SECRET || "";

export async function findUserByEmail(email: string): Promise<AuthUser | null> {
  try {
    const res = await fetch(`${internalApiUrl}/api/internal/user/by-email?email=${encodeURIComponent(email)}`, {
      headers: { "x-internal-secret": internalSecret },
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export async function findUserByUID(uid: string): Promise<AuthUser | null> {
  try {
    const res = await fetch(`${internalApiUrl}/api/internal/user/by-uid?uid=${encodeURIComponent(uid)}`, {
      headers: { "x-internal-secret": internalSecret },
    });
    if (!res.ok) return null;
    return res.json();
  } catch {
    return null;
  }
}

export async function createUser(user: Omit<AuthUser, "createdAt">): Promise<AuthUser> {
  const newUser: AuthUser = { ...user, createdAt: new Date().toISOString() };
  try {
    const res = await fetch(`${internalApiUrl}/api/internal/user/create`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": internalSecret,
      },
      body: JSON.stringify(newUser),
    });
    if (!res.ok) throw new Error("Failed to create user");
    return res.json();
  } catch {
    throw new Error("Failed to create user");
  }
}

export async function updateUser(uid: string, data: Partial<AuthUser>): Promise<void> {
  try {
    await fetch(`${internalApiUrl}/api/internal/user/update?uid=${encodeURIComponent(uid)}`, {
      method: "PATCH",
      headers: {
        "Content-Type": "application/json",
        "x-internal-secret": internalSecret,
      },
      body: JSON.stringify(data),
    });
  } catch {
    // Silently fail for non-critical updates
  }
}

// =============================================================================
// Session Management (Client-side helpers for browser)
// =============================================================================

export async function getSession(): Promise<SessionPayload | null> {
  // Server-side: read from cookies
  const token = await getAccessTokenFromCookie();
  if (!token) return null;
  return verifyAccessToken(token);
}

export async function refreshSession(): Promise<TokenPair | null> {
  const refreshToken = await getRefreshTokenFromCookie();
  if (!refreshToken) return null;

  const verified = await verifyRefreshToken(refreshToken);
  if (!verified) {
    await clearAuthCookies();
    return null;
  }

  const user = await findUserByUID(verified.uid);
  if (!user) {
    await clearAuthCookies();
    return null;
  }

  const tokens = await createTokenPair(user);
  await setAuthCookies(tokens.accessToken, tokens.refreshToken);
  return tokens;
}

export async function signOut(): Promise<void> {
  await clearAuthCookies();
}