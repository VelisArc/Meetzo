import { MiddlewareHandler } from "hono";
import { verifyAccessToken } from "../../meetzo/src/lib/auth.js";
import type { AppVariables } from "./env.js";

export interface AuthUser {
  uid: string;
  email: string;
  provider: "email" | "google";
}

/** Verify a JWT bearer token for server-side routes that mutate billing or account state. */
export const requireUser: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
  const authorization = c.req.header("authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const token = authorization.slice("Bearer ".length).trim();
  if (!token || token.length > 8192) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const payload = await verifyAccessToken(token);
  if (!payload) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  c.set("user", { uid: payload.uid, email: payload.email, provider: payload.provider });
  await next();
};

// Optional: middleware that allows unauthenticated requests but sets user if valid
export const optionalUser: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
  const authorization = c.req.header("authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    await next();
    return;
  }

  const token = authorization.slice("Bearer ".length).trim();
  if (!token || token.length > 8192) {
    await next();
    return;
  }

  const payload = await verifyAccessToken(token);
  if (payload) {
    c.set("user", { uid: payload.uid, email: payload.email, provider: payload.provider });
  }
  await next();
};

// Middleware to get user from httpOnly cookie (for web app)
export const cookieAuth: MiddlewareHandler<{ Variables: AppVariables }> = async (c, next) => {
  const accessToken = c.req.cookie("access_token");
  if (!accessToken) {
    await next();
    return;
  }

  const payload = await verifyAccessToken(accessToken);
  if (payload) {
    c.set("user", { uid: payload.uid, email: payload.email, provider: payload.provider });
  }
  await next();
};