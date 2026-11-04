// Server-side Firebase ID token verification via Google JWKS.
// Pure Node (WebCrypto) — no Firebase Admin SDK / service account needed.

let jwksCache: { keys: Map<string, CryptoKey>; ts: number } | null = null;
const JWKS_TTL = 3600_000;

function b64UrlDecode(b64url: string): Uint8Array<ArrayBuffer> {
  let b64 = b64url.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  const bin = Buffer.from(b64, "base64");
  const out = new Uint8Array(bin.length);
  out.set(bin);
  return out;
}

async function getJwkKey(kid: string): Promise<CryptoKey | null> {
  if (jwksCache && Date.now() - jwksCache.ts < JWKS_TTL) {
    const k = jwksCache.keys.get(kid);
    if (k) return k;
  }
  try {
    const controller = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timeoutId = controller ? setTimeout(() => controller.abort(), 5_000) : null;
    let res: Response;
    try {
      res = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com", {
        signal: controller?.signal,
      });
    } finally {
      if (timeoutId) clearTimeout(timeoutId);
    }
    if (!res.ok) return null;
    const data = (await res.json()) as { keys: Array<{ kid: string; kty: string; n: string; e: string }> };
    const keys = new Map<string, CryptoKey>();
    for (const jwk of data.keys) {
      try {
        const key = await crypto.subtle.importKey(
          "jwk",
          { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", use: "sig" },
          { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
          true,
          ["verify"]
        );
        keys.set(jwk.kid, key);
      } catch { /* skip */ }
    }
    jwksCache = { keys, ts: Date.now() };
    return keys.get(kid) ?? null;
  } catch {
    return null;
  }
}

export interface VerifiedTokenPayload {
  uid: string;
  email?: string;
}

export async function verifyFirebaseToken(token: string, projectId?: string): Promise<string | null> {
  const result = await verifyFirebaseTokenPayload(token, projectId);
  return result?.uid ?? null;
}

export async function verifyFirebaseTokenPayload(token: string, projectId?: string): Promise<VerifiedTokenPayload | null> {
  try {
    const [h, p, s] = token.split(".");
    if (!h || !p || !s) return null;
    const header = JSON.parse(new TextDecoder().decode(b64UrlDecode(h))) as { kid?: string; alg?: string };
    if (header.alg !== "RS256" || !header.kid) return null;
    const key = await getJwkKey(header.kid);
    if (!key) return null;
    const valid = await crypto.subtle.verify(
      "RSASSA-PKCS1-v1_5",
      key,
      b64UrlDecode(s),
      new TextEncoder().encode(`${h}.${p}`)
    );
    if (!valid) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64UrlDecode(p))) as { aud?: string; sub?: string; email?: string; exp?: number; iss?: string };
    // Fail closed: without a known audience an attacker could present a token
    // minted for any other Firebase project. The audience used to default to a
    // hard-coded project id, which silently accepted that project's tokens
    // forever and then rejected every token from the project the apps actually
    // use. Configure it with NEXT_PUBLIC_FIREBASE_PROJECT_ID.
    const audience = projectId || process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || "";
    if (!audience) {
      console.error("[auth] NEXT_PUBLIC_FIREBASE_PROJECT_ID is not set; refusing to verify a Firebase ID token");
      return null;
    }
    if (payload.aud !== audience) return null;
    if (typeof payload.exp !== "number" || payload.exp * 1000 < Date.now()) return null;
    if (payload.iss !== `https://securetoken.google.com/${audience}`) return null;
    if (!payload.sub) return null;
    return { uid: payload.sub, email: payload.email };
  } catch {
    return null;
  }
}

export function isAdminUid(uid: string): boolean {
  const admins = (process.env.ADMIN_UIDS || process.env.NEXT_PUBLIC_ADMIN_UIDS || "")
    .split(",").map((s) => s.trim()).filter(Boolean);
  return admins.includes(uid);
}
