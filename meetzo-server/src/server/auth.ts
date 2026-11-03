import { MiddlewareHandler, type Context } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import crypto from "node:crypto";
import { verifyAccessToken, verifyRefreshToken, createAccessToken, createRefreshToken } from "./jwt.js";
import { getDB, corsHeaders } from "./env.js";
import { nowIso, safeEqual } from "../shared/common.js";
import type { AppVariables } from "./env.js";

export interface AuthUser {
  uid: string;
  email: string;
  provider: "email" | "google";
}

type AppContext = Context<{ Variables: AppVariables }>;

const OTP_SECRET = process.env.OTP_SECRET || process.env.RAZORPAY_KEY_SECRET || "dev-otp-secret";
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || "";
const GOOGLE_CLIENT_SECRET = process.env.GOOGLE_CLIENT_SECRET || "";
const GOOGLE_REDIRECT_URI =
  process.env.GOOGLE_REDIRECT_URI || "https://api.meetzo.online/api/auth/google/callback";

function hashCode(code: string): string {
  return crypto.createHmac("sha256", OTP_SECRET).update(code).digest("hex");
}

/** Verify a JWT bearer token or cookie for routes that require authentication. */
export const requireUser: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
  const authorization = c.req.header("authorization") || "";
  let token = "";

  if (authorization.startsWith("Bearer ")) {
    token = authorization.slice("Bearer ".length).trim();
  } else {
    token = getCookie(c, "access_token") || "";
  }

  if (token && token.length <= 8192) {
    const payload = await verifyAccessToken(token);
    if (payload) {
      c.set("user", { uid: payload.uid, email: payload.email, provider: payload.provider });
      await next();
      return;
    }
  }

  // Fallback: try refresh token cookie
  const refreshToken = getCookie(c, "refresh_token");
  if (refreshToken) {
    const refreshed = await verifyRefreshToken(refreshToken);
    if (refreshed) {
      const db = getDB();
      const profile = await db.prepare("SELECT uid, email FROM profiles WHERE uid = ?").bind(refreshed.uid).first<{ uid: string; email: string }>();
      if (profile) {
        const newAccessToken = createAccessToken({ uid: profile.uid, email: profile.email });
        setCookie(c, "access_token", newAccessToken, {
          httpOnly: true,
          secure: process.env.NODE_ENV === "production",
          sameSite: "Lax",
          path: "/",
          maxAge: 15 * 60,
        });
        c.set("user", { uid: profile.uid, email: profile.email, provider: "email" });
        await next();
        return;
      }
    }
  }

  return c.json({ error: "Unauthorized" }, 401);
};

// Optional: middleware that allows unauthenticated requests but sets user if valid
export const optionalUser: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
  const authorization = c.req.header("authorization") || "";
  let token = "";

  if (authorization.startsWith("Bearer ")) {
    token = authorization.slice("Bearer ".length).trim();
  } else {
    token = getCookie(c, "access_token") || "";
  }

  if (token && token.length <= 8192) {
    const payload = await verifyAccessToken(token);
    if (payload) {
      c.set("user", { uid: payload.uid, email: payload.email, provider: payload.provider });
    }
  }
  await next();
};

// Middleware to get user from httpOnly cookie (for web app)
export const cookieAuth: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
  const accessToken = getCookie(c, "access_token");
  if (accessToken) {
    const payload = await verifyAccessToken(accessToken);
    if (payload) {
      c.set("user", { uid: payload.uid, email: payload.email, provider: payload.provider });
    }
  }
  await next();
};

// ---------------------------------------------------------------------------
// Route Handlers
// ---------------------------------------------------------------------------

export async function handleEmailSend(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const body = (await c.req.json().catch(() => ({}))) as { email?: string };
  const email = (body.email || "").trim().toLowerCase();

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return c.json({ error: "Invalid email" }, 400, corsHeaders(origin));
  }

  const code = Math.floor(100000 + Math.random() * 900000).toString();
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const codeHash = hashCode(code);

  const db = getDB();
  await db
    .prepare(
      `INSERT INTO otps (email, code_hash, expires_at, attempts, purpose)
       VALUES (?, ?, ?, 0, 'login')
       ON CONFLICT(email) DO UPDATE SET
         code_hash = excluded.code_hash,
         expires_at = excluded.expires_at,
         attempts = 0`
    )
    .bind(email, codeHash, expiresAt)
    .run();

  const RESEND_API_KEY = process.env.RESEND_API_KEY || "";
  const OTP_FROM_EMAIL = process.env.OTP_FROM_EMAIL || "Meetzo <no-reply@meetzo.online>";

  if (RESEND_API_KEY) {
    try {
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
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
        const detail = await res.text().catch(() => "");
        console.error(`Resend send failed (HTTP ${res.status}): ${detail.slice(0, 500)}`);
        return c.json(
          { error: "Could not send the verification email. Please try again shortly." },
          502,
          corsHeaders(origin)
        );
      }
    } catch (err) {
      console.error("Resend send error:", err);
      return c.json(
        { error: "Could not send the verification email. Please try again shortly." },
        502,
        corsHeaders(origin)
      );
    }
  } else if (process.env.OTP_DEV_LOG === "true" || process.env.NODE_ENV !== "production") {
    // Explicit opt-in for private/self-hosted setups: the code is written to
    // the server log instead of being emailed. Never enable this on a public
    // instance — it lets anyone with log access sign in as any user.
    console.log(`[DEV OTP] Code for ${email}: ${code}`);
  } else {
    console.error("RESEND_API_KEY is not configured — refusing to pretend an OTP email was sent.");
    return c.json(
      { error: "Email delivery is not configured. Please contact support." },
      503,
      corsHeaders(origin)
    );
  }

  return c.json({ ok: true, delivered: "email" }, 200, corsHeaders(origin));
}

export async function handleEmailVerify(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const body = (await c.req.json().catch(() => ({}))) as {
    email?: string;
    code?: string;
    fullName?: string;
  };
  const email = (body.email || "").trim().toLowerCase();
  const code = (body.code || "").trim();

  if (!email || !code || !/^\d{6}$/.test(code)) {
    return c.json({ error: "Invalid email or verification code" }, 400, corsHeaders(origin));
  }

  const db = getDB();
  const otp = await db
    .prepare("SELECT code_hash, expires_at, attempts FROM otps WHERE email = ?")
    .bind(email)
    .first<{ code_hash: string; expires_at: string; attempts: number }>();

  if (!otp) {
    return c.json({ error: "No verification code requested or code expired" }, 400, corsHeaders(origin));
  }

  if (new Date(otp.expires_at).getTime() < Date.now()) {
    await db.prepare("DELETE FROM otps WHERE email = ?").bind(email).run();
    return c.json({ error: "Verification code expired" }, 400, corsHeaders(origin));
  }

  if (otp.attempts >= 5) {
    return c.json({ error: "Too many failed attempts. Request a new code." }, 429, corsHeaders(origin));
  }

  if (hashCode(code) !== otp.code_hash) {
    await db.prepare("UPDATE otps SET attempts = attempts + 1 WHERE email = ?").bind(email).run();
    return c.json({ error: "Incorrect verification code" }, 400, corsHeaders(origin));
  }

  // Delete used OTP
  await db.prepare("DELETE FROM otps WHERE email = ?").bind(email).run();

  // Find or create profile
  let profile = await db.prepare("SELECT * FROM profiles WHERE email = ?").bind(email).first<Record<string, any>>();

  if (!profile) {
    const uid = crypto.randomUUID();
    const fullName = (body.fullName || "").trim() || "New User";
    const now = nowIso();
    await db
      .prepare(
        `INSERT INTO profiles (uid, email, full_name, created_at, updated_at, verified)
         VALUES (?, ?, ?, ?, ?, 'unverified')`
      )
      .bind(uid, email, fullName, now, now)
      .run();

    profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<Record<string, any>>();
  }

  const uid = profile?.uid || crypto.randomUUID();
  const accessToken = createAccessToken({ uid, email, provider: "email" });
  const refreshToken = createRefreshToken(uid);

  // Set httpOnly cookies
  setCookie(c, "access_token", accessToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "Lax",
    path: "/",
    maxAge: 15 * 60,
  });

  setCookie(c, "refresh_token", refreshToken, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "Lax",
    path: "/",
    maxAge: 30 * 24 * 60 * 60,
  });

  const user = {
    uid,
    email,
    name: profile?.full_name || "New User",
    provider: "email",
    emailVerified: true,
    createdAt: profile?.created_at || nowIso(),
  };

  return c.json({ ok: true, user, accessToken, refreshToken }, 200, corsHeaders(origin));
}

export async function handleAuthMe(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  let user = c.get("user");

  if (!user) {
    // Try cookie
    const token = getCookie(c, "access_token");
    if (token) {
      const payload = await verifyAccessToken(token);
      if (payload) {
        user = { uid: payload.uid, email: payload.email, provider: payload.provider };
      }
    }
  }

  if (!user) {
    // Try refresh cookie
    const refreshToken = getCookie(c, "refresh_token");
    if (refreshToken) {
      const refreshed = await verifyRefreshToken(refreshToken);
      if (refreshed) {
        const db = getDB();
        const p = await db.prepare("SELECT uid, email, full_name FROM profiles WHERE uid = ?").bind(refreshed.uid).first<Record<string, any>>();
        if (p) {
          user = { uid: p.uid, email: p.email, provider: "email" };
          const newAccess = createAccessToken({ uid: p.uid, email: p.email });
          setCookie(c, "access_token", newAccess, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "Lax",
            path: "/",
            maxAge: 15 * 60,
          });
        }
      }
    }
  }

  if (!user) {
    return c.json({ user: null }, 401, corsHeaders(origin));
  }

  const db = getDB();
  const profile = await db.prepare("SELECT uid, email, full_name, photos, created_at FROM profiles WHERE uid = ?").bind(user.uid).first<Record<string, any>>();

  let picture: string | undefined;
  if (profile?.photos) {
    try {
      const photos = JSON.parse(profile.photos);
      if (Array.isArray(photos) && photos.length > 0) picture = photos[0];
    } catch { /* ignored */ }
  }

  return c.json(
    {
      user: {
        uid: user.uid,
        email: user.email || profile?.email || "",
        name: profile?.full_name || "",
        picture,
        emailVerified: true,
        provider: user.provider || "email",
        createdAt: profile?.created_at || nowIso(),
      },
    },
    200,
    corsHeaders(origin)
  );
}

export async function handleAuthToken(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const authHeader = c.req.header("authorization") || "";
  let accessToken: string | null = null;

  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice("Bearer ".length).trim();
    const payload = await verifyAccessToken(token);
    if (payload) accessToken = token;
  }

  if (!accessToken) {
    const cookieToken = getCookie(c, "access_token");
    if (cookieToken) {
      const payload = await verifyAccessToken(cookieToken);
      if (payload) accessToken = cookieToken;
    }
  }

  if (!accessToken) {
    const refreshToken = getCookie(c, "refresh_token");
    if (refreshToken) {
      const refreshed = await verifyRefreshToken(refreshToken);
      if (refreshed) {
        const db = getDB();
        const profile = await db.prepare("SELECT uid, email FROM profiles WHERE uid = ?").bind(refreshed.uid).first<{ uid: string; email: string }>();
        if (profile) {
          accessToken = createAccessToken({ uid: profile.uid, email: profile.email });
          setCookie(c, "access_token", accessToken, {
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            sameSite: "Lax",
            path: "/",
            maxAge: 15 * 60,
          });
        }
      }
    }
  }

  if (!accessToken) {
    return c.json({ accessToken: null }, 401, corsHeaders(origin));
  }

  return c.json({ accessToken }, 200, corsHeaders(origin));
}

export async function handleAuthSignout(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  deleteCookie(c, "access_token", { path: "/" });
  deleteCookie(c, "refresh_token", { path: "/" });
  return c.json({ ok: true }, 200, corsHeaders(origin));
}

export async function handleGoogle(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");

  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    // Redirecting to Google with an empty client_id shows a confusing Google
    // error page; report the real deployment problem instead.
    return c.json({ error: "Google sign-in is not configured." }, 503, corsHeaders(origin));
  }

  const state = crypto.randomBytes(16).toString("hex");

  // Keep the state in an httpOnly cookie so the callback can prove the flow
  // started on this domain (OAuth login CSRF protection).
  setCookie(c, "oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "Lax",
    path: "/",
    maxAge: 10 * 60,
  });

  const params = new URLSearchParams({
    client_id: GOOGLE_CLIENT_ID,
    redirect_uri: GOOGLE_REDIRECT_URI,
    response_type: "code",
    scope: "openid email profile",
    state,
    access_type: "offline",
    prompt: "consent",
  });

  const url = `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`;

  // The web client navigates the whole window here, so return a real redirect
  // instead of JSON (which would render as a blank page).
  const accept = c.req.header("accept") || "";
  if (accept.includes("application/json")) {
    return c.json({ url }, 200, corsHeaders(origin));
  }
  return c.redirect(url);
}

export async function handleGoogleCallback(c: AppContext): Promise<Response> {
  const origin = c.req.header("origin");
  const code = c.req.query("code");
  const state = c.req.query("state") || "";
  const expectedState = getCookie(c, "oauth_state") || "";

  deleteCookie(c, "oauth_state", { path: "/" });

  if (!code || !GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) {
    return c.json({ error: "Invalid Google OAuth configuration or code" }, 400, corsHeaders(origin));
  }

  // Reject a callback that did not originate from a flow we started.
  if (!expectedState || !state || !safeEqual(state, expectedState)) {
    return c.json({ error: "Invalid OAuth state" }, 400, corsHeaders(origin));
  }

  try {
    const params = new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      client_secret: GOOGLE_CLIENT_SECRET,
      code,
      redirect_uri: GOOGLE_REDIRECT_URI,
      grant_type: "authorization_code",
    });

    const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: params.toString(),
    });

    if (!tokenRes.ok) {
      return c.json({ error: "Failed to exchange Google OAuth code" }, 400, corsHeaders(origin));
    }

    const tokenData = (await tokenRes.json()) as { access_token: string };
    const userRes = await fetch("https://www.googleapis.com/oauth2/v2/userinfo", {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    if (!userRes.ok) {
      return c.json({ error: "Failed to fetch Google user profile" }, 400, corsHeaders(origin));
    }

    const googleUser = (await userRes.json()) as {
      id: string;
      email: string;
      name?: string;
      picture?: string;
    };

    const db = getDB();
    let profile = await db.prepare("SELECT * FROM profiles WHERE email = ?").bind(googleUser.email).first<Record<string, any>>();

    if (!profile) {
      const uid = crypto.randomUUID();
      const now = nowIso();
      const photos = googleUser.picture ? JSON.stringify([googleUser.picture]) : "[]";
      await db
        .prepare(
          `INSERT INTO profiles (uid, email, full_name, photos, created_at, updated_at, verified)
           VALUES (?, ?, ?, ?, ?, ?, 'unverified')`
        )
        .bind(uid, googleUser.email, googleUser.name || "Meetzo User", photos, now, now)
        .run();

      profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<Record<string, any>>();
    }

    const uid = profile?.uid || crypto.randomUUID();
    const accessToken = createAccessToken({ uid, email: googleUser.email, provider: "google" });
    const refreshToken = createRefreshToken(uid);

    setCookie(c, "access_token", accessToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "Lax",
      path: "/",
      maxAge: 15 * 60,
    });

    setCookie(c, "refresh_token", refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "Lax",
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
    });

    return c.redirect(process.env.NEXT_PUBLIC_SITE_URL || "https://www.meetzo.online");
  } catch (err) {
    console.error("Google callback error:", err);
    return c.json({ error: "OAuth processing failed" }, 500, corsHeaders(origin));
  }
}
