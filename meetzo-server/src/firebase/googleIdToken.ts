import crypto from "node:crypto";

/**
 * Verification for a Google-issued ID token from Android Credential Manager;
 * Firebase Authentication tokens are not accepted.
 *
 * Native Android receives a Google-issued ID token from Credential Manager.
 * This verifier accepts only Google's RS256 signature and configured OAuth
 * audiences; it does not accept Firebase Authentication tokens. The backend
 * then creates the separate Meetzo application session.
 *
 * Node's crypto does the whole job, so there is no new dependency to install on
 * the API host or to keep in sync in three lockfiles.
 */

const CERTS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const TRUSTED_ISSUERS = new Set(["https://accounts.google.com", "accounts.google.com"]);
const CERT_CACHE_MS = 60 * 60 * 1000;
const UNKNOWN_KID_REFRESH_COOLDOWN_MS = 60_000;

export class NotGoogleIssuedToken extends Error {
  constructor(detail: string) {
    super(detail);
    this.name = "NotGoogleIssuedToken";
  }
}

export class InvalidGoogleIssuedToken extends Error {
  constructor(detail: string) {
    super(`Invalid Google ID token: ${detail}`);
    this.name = "InvalidGoogleIssuedToken";
  }
}

export type GoogleIdTokenClaims = {
  sub: string;
  email?: string;
  name?: string;
  picture?: string;
  email_verified?: boolean;
  iss?: string;
  aud?: string;
  exp?: number;
};

type Jwk = { kid?: string; kty?: string; alg?: string; use?: string; n?: string; e?: string };

let cache: { at: number; keys: Jwk[] } | null = null;
let inflight: Promise<Jwk[]> | null = null;
let lastUnknownKidRefreshAt = 0;

/** Exposed so the self-test can run without talking to Google. */
export function resetCertificateCache(): void {
  cache = null;
  inflight = null;
  lastUnknownKidRefreshAt = 0;
}

async function googleKeys(fetcher: typeof fetch, force = false): Promise<Jwk[]> {
  if (!force && cache && Date.now() - cache.at < CERT_CACHE_MS) return cache.keys;
  if (force && cache && Date.now() - lastUnknownKidRefreshAt < UNKNOWN_KID_REFRESH_COOLDOWN_MS) {
    return cache.keys;
  }
  if (inflight) return inflight;
  if (force) lastUnknownKidRefreshAt = Date.now();
  inflight = (async () => {
    let res: Awaited<ReturnType<typeof fetch>>;
    try {
      res = await fetcher(CERTS_URL, { signal: AbortSignal.timeout(5_000) });
    } catch (err) {
      throw new InvalidGoogleIssuedToken(
        `could not reach Google's certificate endpoint: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (!res.ok) throw new InvalidGoogleIssuedToken(`certificate endpoint answered ${res.status}`);
    const body = (await res.json()) as { keys?: Jwk[] };
    const keys = (body.keys || []).filter((k) => k && typeof k.kid === "string" && k.kty === "RSA" && k.n && k.e);
    if (!keys.length) throw new InvalidGoogleIssuedToken("no usable RSA keys in Google's JWKS");
    cache = { at: Date.now(), keys };
    return keys;
  })().finally(() => {
    inflight = null;
  });
  return inflight;
}

function decodeSegment(segment: string, what: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(Buffer.from(segment, "base64url").toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("not an object");
    return parsed as Record<string, unknown>;
  } catch (err) {
    throw new NotGoogleIssuedToken(`could not decode the ${what} of this token: ${err instanceof Error ? err.message : String(err)}`);
  }
}

export type VerifyOptions = {
  /** The token's `aud` must be this. Required: without it any Google-issued
   *  token from any OAuth client would be accepted for a Meetzo account. */
  clientId: string;
  /** Extra audiences that are also accepted — e.g. the web client ID that
   *  lives in the same Google Cloud project as the app's google-services.json,
   *  so a native Credential Manager token (whose aud differs from the website's
   *  client ID) verifies through the same Google certificates. */
  clientIds?: string[];
  fetcher?: typeof fetch;
  now?: number;
};

export async function verifyGoogleIssuedIdToken(
  idToken: string,
  options: VerifyOptions,
): Promise<GoogleIdTokenClaims> {
  const parts = String(idToken || "").split(".");
  if (parts.length !== 3) throw new NotGoogleIssuedToken("not a JWS of three segments");

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  const header = decodeSegment(encodedHeader, "header");

  // Google signs ID tokens with RS256. Anything else (HS256, for instance — the
  // algorithm this platform's own session tokens use) is not a Google ID token,
  // and must not be verified with a key picked from a remote JWKS.
  if (header.alg !== "RS256") throw new NotGoogleIssuedToken(`signed with ${String(header.alg)}, not RS256`);
  const kid = typeof header.kid === "string" ? header.kid : "";
  if (!kid) throw new NotGoogleIssuedToken("header carries no kid");

  const payload = decodeSegment(encodedPayload, "payload");
  const iss = typeof payload.iss === "string" ? payload.iss : "";
  if (!TRUSTED_ISSUERS.has(iss)) throw new NotGoogleIssuedToken(`issuer is ${iss || "missing"}, not Google`);

  const fetcher = options.fetcher ?? fetch;
  const now = options.now ?? Date.now();

  let keys = await googleKeys(fetcher);
  let jwk = keys.find((k) => k.kid === kid);
  if (!jwk) {
    // Key rotation: refetch once before giving up.
    keys = await googleKeys(fetcher, true);
    jwk = keys.find((k) => k.kid === kid);
  }
  if (!jwk) throw new InvalidGoogleIssuedToken(`no Google certificate matches kid ${kid}`);

  let publicKey: crypto.KeyObject;
  try {
    // Cast through the function's own input type: the JWK fields are validated
    // above (kty RSA, n and e present), and @types/node's JwkKeyPair shape names
    // only a few algorithms.
    publicKey = crypto.createPublicKey({ key: jwk, format: "jwk" } as Parameters<typeof crypto.createPublicKey>[0]);
  } catch (err) {
    throw new InvalidGoogleIssuedToken(`certificate ${kid} is not a usable key: ${err instanceof Error ? err.message : String(err)}`);
  }

  const signingInput = Buffer.from(`${encodedHeader}.${encodedPayload}`, "utf8");
  const signature = Buffer.from(encodedSignature, "base64url");
  let signatureOk = false;
  try {
    signatureOk = crypto.verify("sha256", signingInput, publicKey, signature);
  } catch (err) {
    throw new InvalidGoogleIssuedToken(`signature check failed: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!signatureOk) throw new InvalidGoogleIssuedToken("signature does not match Google's certificate");

  if (!options.clientId && !(options.clientIds?.length)) {
    throw new InvalidGoogleIssuedToken("GOOGLE_CLIENT_ID is not configured on this server");
  }
  const accepted = new Set(
    [options.clientId, ...(options.clientIds ?? [])]
      .map((value) => String(value || "").trim())
      .filter(Boolean),
  );
  const aud = typeof payload.aud === "string" ? payload.aud : "";
  if (!accepted.has(aud)) {
    throw new InvalidGoogleIssuedToken(`audience is ${aud || "missing"}, not this application`);
  }

  const exp = typeof payload.exp === "number" ? payload.exp : 0;
  if (!exp || exp * 1000 <= now) throw new InvalidGoogleIssuedToken("token is expired");
  const iat = typeof payload.iat === "number" ? payload.iat : 0;
  if (iat && iat * 1000 > now + 60_000) throw new InvalidGoogleIssuedToken("token was issued in the future");

  const sub = typeof payload.sub === "string" ? payload.sub : "";
  if (!sub) throw new InvalidGoogleIssuedToken("token has no subject");

  return {
    sub,
    email: typeof payload.email === "string" ? payload.email : undefined,
    name: typeof payload.name === "string" ? payload.name : undefined,
    picture: typeof payload.picture === "string" ? payload.picture : undefined,
    email_verified: typeof payload.email_verified === "boolean" ? payload.email_verified : undefined,
    iss,
    aud,
    exp,
  };
}

/** True when the token is plausibly a Google ID token, for the log line. */
export function looksLikeGoogleIdToken(idToken: string): boolean {
  const parts = String(idToken || "").split(".");
  if (parts.length !== 3) return false;
  try {
    const header = decodeSegment(parts[0], "header");
    const payload = decodeSegment(parts[1], "payload");
    return header.alg === "RS256" && typeof header.kid === "string" && TRUSTED_ISSUERS.has(String(payload.iss));
  } catch {
    return false;
  }
}
