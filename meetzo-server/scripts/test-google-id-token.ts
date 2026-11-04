/**
 * Self-test for the Google ID-token verifier (src/firebase/googleIdToken.ts).
 *
 * Runs offline: it generates its own RSA key pair, mints tokens with it and
 * hands the verifier a stubbed certificate endpoint. That is enough to prove the
 * parts that are security-relevant — signature, kid selection and rotation,
 * audience, issuer, expiry, and the refusal to treat an HS256 token (this
 * platform's own session token format) as a Google credential.
 *
 *   npm run test:google-token        (tsx, no network, no database)
 *
 * tools/deploy-api.sh runs it before restarting the API, so a broken verifier
 * never becomes the reason a phone cannot sign in.
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import {
  InvalidGoogleIssuedToken,
  NotGoogleIssuedToken,
  resetCertificateCache,
  verifyGoogleIssuedIdToken,
} from "../src/firebase/googleIdToken.js";

const CLIENT_ID = "1234-meetzo.apps.googleusercontent.com";
const { publicKey, privateKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = publicKey.export({ format: "jwk" }) as crypto.JsonWebKey;
jwk.kid = "key-a";
jwk.alg = "RS256";
jwk.use = "sig";

const b64 = (buf: Buffer) => buf.toString("base64url");
const encode = (obj: unknown) => b64(Buffer.from(JSON.stringify(obj), "utf8"));

function mint(claims: Record<string, unknown>, header: Record<string, unknown> = {}, key: crypto.KeyObject | string = privateKey) {
  const head = { alg: "RS256", typ: "JWT", kid: "key-a", ...header };
  const body = { iss: "https://accounts.google.com", aud: CLIENT_ID, sub: "google-user-1", iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600, email: "user@gmail.com", email_verified: true, name: "Meetzo User", ...claims };
  const input = `${encode(head)}.${encode(body)}`;
  const signature = crypto.sign("sha256", Buffer.from(input, "utf8"), key);
  return `${input}.${b64(signature)}`;
}

let fetchCalls = 0;
const certificates = (keys: crypto.JsonWebKey[]) => {
  fetchCalls += 1;
  return Response.json({ keys });
};
const fetcher = (async (url: string | URL | Request) => {
  if (String(url) === "https://www.googleapis.com/oauth2/v3/certs") return certificates([jwk]);
  return new Response("not found", { status: 404 });
}) as unknown as typeof fetch;

const results: string[] = [];
async function check(name: string, fn: () => Promise<void>) {
  try {
    await fn();
    results.push(`PASS  ${name}`);
  } catch (err) {
    results.push(`FAIL  ${name} — ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 1;
  }
}

resetCertificateCache();
fetchCalls = 0;

await check("accepts a Google-signed token and returns its identity", async () => {
  const claims = await verifyGoogleIssuedIdToken(mint({}), { clientId: CLIENT_ID, fetcher });
  assert.equal(claims.sub, "google-user-1");
  assert.equal(claims.email, "user@gmail.com");
  assert.equal(claims.email_verified, true);
});

await check("certificates are cached, not fetched per login", async () => {
  await verifyGoogleIssuedIdToken(mint({ sub: "second" }), { clientId: CLIENT_ID, fetcher });
  assert.equal(fetchCalls, 1, `expected one certificate fetch, saw ${fetchCalls}`);
});

await check("rejects a token minted for a different OAuth client", async () => {
  await assert.rejects(
    () => verifyGoogleIssuedIdToken(mint({ aud: "someone-else.apps.googleusercontent.com" }), { clientId: CLIENT_ID, fetcher }),
    (err: unknown) => err instanceof InvalidGoogleIssuedToken && /audience/i.test(String((err as Error).message)),
  );
});

await check("rejects a tampered payload", async () => {
  const token = mint({});
  const [h, p, s] = token.split(".");
  const evil = { ...JSON.parse(Buffer.from(p, "base64url").toString("utf8")), email: "attacker@gmail.com" };
  const swapped = `${h}.${encode(evil)}.${s}`;
  await assert.rejects(
    () => verifyGoogleIssuedIdToken(swapped, { clientId: CLIENT_ID, fetcher }),
    (err: unknown) => err instanceof InvalidGoogleIssuedToken && /signature/i.test(String((err as Error).message)),
  );
});

await check("rejects an expired token", async () => {
  const now = Math.floor(Date.now() / 1000);
  await assert.rejects(
    () => verifyGoogleIssuedIdToken(mint({ iat: now - 7200, exp: now - 60 }), { clientId: CLIENT_ID, fetcher }),
    (err: unknown) => err instanceof InvalidGoogleIssuedToken && /expired/i.test(String((err as Error).message)),
  );
});

await check("rejects a token from a non-Google issuer", async () => {
  await assert.rejects(
    () => verifyGoogleIssuedIdToken(mint({ iss: "https://evil.example" }), { clientId: CLIENT_ID, fetcher }),
    (err: unknown) => err instanceof NotGoogleIssuedToken && /issuer/i.test(String((err as Error).message)),
  );
});

await check("refuses an HS256 token — this platform's own session JWT format", async () => {
  const header = encode({ alg: "HS256", typ: "JWT" });
  const payload = encode({ uid: "local-user", email: "user@gmail.com", exp: Math.floor(Date.now() / 1000) + 900 });
  const sig = b64(crypto.createHmac("sha256", "dev-secret-change-in-production").update(`${header}.${payload}`).digest());
  await assert.rejects(
    () => verifyGoogleIssuedIdToken(`${header}.${payload}.${sig}`, { clientId: CLIENT_ID, fetcher }),
    (err: unknown) => err instanceof NotGoogleIssuedToken && /RS256/i.test(String((err as Error).message)),
  );
});

await check("refuses a token whose header has no kid", async () => {
  await assert.rejects(
    () => verifyGoogleIssuedIdToken(mint({}, { kid: undefined }), { clientId: CLIENT_ID, fetcher }),
    (err: unknown) => err instanceof NotGoogleIssuedToken && /kid/i.test(String((err as Error).message)),
  );
});

await check("refuses to verify when no client id is configured", async () => {
  await assert.rejects(
    () => verifyGoogleIssuedIdToken(mint({}), { clientId: "", fetcher }),
    (err: unknown) => err instanceof InvalidGoogleIssuedToken && /GOOGLE_CLIENT_ID/i.test(String((err as Error).message)),
  );
});

await check("unknown kid after a forced refetch is still rejected", async () => {
  const missingKidFetcher = (async () => certificates([jwk])) as unknown as typeof fetch;
  await assert.rejects(
    () => verifyGoogleIssuedIdToken(mint({ sub: "x" }, { kid: "key-never-published" }), { clientId: CLIENT_ID, fetcher: missingKidFetcher }),
    (err: unknown) => err instanceof InvalidGoogleIssuedToken && /matches kid/i.test(String((err as Error).message)),
  );
});

await check("a rotated key is picked up on the second fetch", async () => {
  const { publicKey: rotatedPublic, privateKey: rotatedPrivate } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
  const rotated = rotatedPublic.export({ format: "jwk" }) as crypto.JsonWebKey;
  rotated.kid = "key-b";
  rotated.alg = "RS256";
  let first = true;
  const rotatingFetcher = (async () => {
    const keys = first ? [jwk] : [jwk, rotated];
    first = false;
    return Response.json({ keys });
  }) as unknown as typeof fetch;
  resetCertificateCache();
  const token = mint({ sub: "rotated-user" }, { kid: "key-b" }, rotatedPrivate);
  const claims = await verifyGoogleIssuedIdToken(token, { clientId: CLIENT_ID, fetcher: rotatingFetcher });
  assert.equal(claims.sub, "rotated-user");
});

resetCertificateCache();

console.log(results.join("\n"));
const failed = results.filter((line) => line.startsWith("FAIL")).length;
console.log(`\ngoogle-id-token: ${results.length - failed}/${results.length} checks passed`);
if (failed) process.exit(1);
