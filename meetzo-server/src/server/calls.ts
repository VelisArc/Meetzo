import { createHmac, randomUUID } from "node:crypto";
import type { Hono } from "hono";
import type { AppVariables } from "./env.js";
import { checkRateLimit, getDB } from "./env.js";
import { config } from "../config.js";

const PUBLIC_STUN_URLS = [
  "stun:stun.l.google.com:19302",
  "stun:stun1.l.google.com:19302",
  "stun:stun2.l.google.com:19302",
  "stun:stun.cloudflare.com:3478",
];

type IceServer = {
  urls: string | string[];
  username?: string;
  credential?: string;
};

function configuredTurnUrls(): string[] {
  return config.turnServerUrls
    .split(",")
    .map((value) => value.trim())
    .filter((value) => {
      if (!value || value.length > 512) return false;
      try {
        const url = new URL(value);
        return (url.protocol === "turn:" || url.protocol === "turns:") &&
          Boolean(url.hostname) && !url.username && !url.password;
      } catch {
        return false;
      }
    });
}

export function isTurnRelayConfigured(): boolean {
  return Boolean(config.turnSharedSecret && configuredTurnUrls().length > 0);
}

function credentialTtlSeconds(): number {
  return Math.min(Math.floor(config.turnCredentialTtlSeconds), 60 * 60);
}

export function buildIceServers(ttlOverrideSeconds?: number): {
  iceServers: IceServer[];
  relayAvailable: boolean;
  expiresAt: number | null;
  turnCredential?: { username: string; credential: string; ttlSeconds: number; expiresAtIso: string };
} {
  const iceServers: IceServer[] = PUBLIC_STUN_URLS.map((urls) => ({ urls }));
  const urls = configuredTurnUrls();
  const sharedSecret = config.turnSharedSecret;
  let expiresAt: number | null = null;
  let turnCredential: { username: string; credential: string; ttlSeconds: number; expiresAtIso: string } | undefined;

  if (urls.length > 0 && sharedSecret) {
    const ttlSeconds = ttlOverrideSeconds
      ? Math.max(60, Math.min(Math.floor(ttlOverrideSeconds), 60 * 60))
      : credentialTtlSeconds();
    expiresAt = Math.floor(Date.now() / 1000) + ttlSeconds;
    // Use an opaque nonce in the TURN username; coturn does not need the
    // account identifier and should not receive it on every relay allocation.
    const username = `${expiresAt}:${randomUUID()}`;
    const credential = createHmac("sha1", sharedSecret).update(username).digest("base64");
    iceServers.push({ urls, username, credential });
    turnCredential = {
      username,
      credential,
      ttlSeconds,
      expiresAtIso: new Date(expiresAt * 1000).toISOString(),
    };
  }

  return { iceServers, relayAvailable: expiresAt !== null, expiresAt, turnCredential };
}

/**
 * Supplies time-limited coturn REST credentials to an authenticated caller.
 * The shared secret stays on the server; only the derived HMAC credential is
 * sent to the client, and it expires before it can become a durable TURN key.
 */
export function registerCallRoutes(app: Hono<{ Variables: AppVariables }>): void {
  app.get("/api/calls/ice-servers", async (c) => {
    const user = c.get("user");
    if (!user?.uid) return c.json({ error: "Unauthorized" }, 401);

    const limit = await checkRateLimit(getDB(), `call-ice:${user.uid}`, 120, 60 * 60_000);
    if (!limit.allowed) return c.json({ error: "Too many call setup requests. Try again later." }, 429);

    const { iceServers, relayAvailable, expiresAt } = buildIceServers();

    return c.json({
      iceServers,
      relayAvailable,
      expiresAt,
    });
  });
}
