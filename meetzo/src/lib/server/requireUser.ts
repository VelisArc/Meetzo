import { getAdminAuth } from "@/lib/firebaseAdmin";
import { verifyFirebaseTokenPayload } from "@/lib/server/verifyToken";

export interface VerifiedRequestUser {
  uid: string;
  email?: string;
}

/** Verify a Firebase bearer token for server-side routes that mutate billing or account state. */
export async function requireUser(request: Request): Promise<VerifiedRequestUser | null> {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return null;

  const token = authorization.slice("Bearer ".length).trim();
  if (!token || token.length > 8192) return null;

  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "";

  // 1. Direct Google JWKS token verification (no service account required)
  try {
    const verified = await verifyFirebaseTokenPayload(token, projectId);
    if (verified?.uid) {
      return { uid: verified.uid, email: verified.email };
    }
  } catch {
    // continue to fallback
  }

  // 2. Fallback to Firebase Admin SDK if configured
  if (process.env.FIREBASE_SERVICE_ACCOUNT) {
    try {
      const decoded = await (await getAdminAuth("request-auth")).verifyIdToken(token);
      return { uid: decoded.uid, email: decoded.email };
    } catch {
      // ignore
    }
  }

  return null;
}
