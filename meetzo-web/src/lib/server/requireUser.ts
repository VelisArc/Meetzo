import { verifyAccessToken } from "@/lib/auth";

export interface VerifiedRequestUser {
  uid: string;
  email?: string;
}

/** Verify a JWT bearer token for server-side routes that mutate billing or account state. */
export async function requireUser(request: Request): Promise<VerifiedRequestUser | null> {
  const authorization = request.headers.get("authorization") || "";
  if (!authorization.startsWith("Bearer ")) return null;

  const token = authorization.slice("Bearer ".length).trim();
  if (!token || token.length > 8192) return null;

  const payload = await verifyAccessToken(token);
  if (payload?.uid) {
    return { uid: payload.uid, email: payload.email };
  }

  return null;
}