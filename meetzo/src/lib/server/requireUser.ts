import { getAdminAuth } from "@/lib/firebaseAdmin";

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

  try {
    const decoded = await (await getAdminAuth("request-auth")).verifyIdToken(token);
    return { uid: decoded.uid, email: decoded.email };
  } catch {
    return null;
  }
}
