import { Context, Next } from "hono";
import { getAdminAuth } from "../firebase/firebaseAdmin.js";

export interface VerifiedRequestUser {
  uid: string;
  email?: string;
}

/** Verify a Firebase bearer token for server-side routes that mutate billing or account state. */
export async function requireUser(c: Context, next: Next): Promise<void> {
  const authorization = c.req.header("authorization") || "";
  if (!authorization.startsWith("Bearer ")) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const token = authorization.slice("Bearer ".length).trim();
  if (!token || token.length > 8192) {
    return c.json({ error: "Unauthorized" }, 401);
  }

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "";

  // 1. Try Firebase Admin SDK if configured
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      const decoded = await (await getAdminAuth("request-auth")).verifyIdToken(token);
      c.set("user", { uid: decoded.uid, email: decoded.email });
      await next();
      return;
    } catch {
      // fall through to JWKS verification
    }
  }

  // 2. JWKS verification (stub - would need proper implementation)
  // For now, reject if no Admin SDK
  return c.json({ error: "Unauthorized" }, 401);
}

// Optional: middleware that allows unauthenticated requests but sets user if valid
export async function optionalUser(c: Context, next: Next): Promise<void> {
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

  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      const decoded = await (await getAdminAuth("optional-auth")).verifyIdToken(token);
      c.set("user", { uid: decoded.uid, email: decoded.email });
    } catch {
      // ignore
    }
  }
  await next();
}