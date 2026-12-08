import "dotenv/config";
import * as fs from "node:fs";
import * as path from "node:path";

function intEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const value = Number(raw);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

const dataDir = path.resolve(process.env.DATA_DIR || "./data");

function normalizeInternalApiUrl(value: string): string {
  return value.replace(/\/+$/, "");
}

export const config = {
  host: process.env.HOST || "0.0.0.0",
  port: intEnv("PORT", 8080),
  internalHost: process.env.INTERNAL_HOST || "127.0.0.1",
  internalPort: intEnv("INTERNAL_PORT", 8081),

  dataDir,
  dbPath: path.resolve(process.env.DB_PATH || path.join(dataDir, "meetzo.db")),
  photosDir: path.resolve(process.env.PHOTOS_DIR || path.join(dataDir, "photos")),
  migrationsDir: path.resolve(process.env.MIGRATIONS_DIR || "./migrations"),

  publicApiUrl: (process.env.PUBLIC_API_URL || "https://api.meetzo.online").replace(/\/+$/, ""),
  // Server-to-server calls deliberately bypass the public listener. The Node
  // deployment serves the internal routes on the same loopback listener as
  // the public API (they are guarded by INTERNAL_SECRET), so the default must
  // point at PORT — the old 8081 default had no listener at all.
  // Mutable: index.ts re-probes this at boot and falls back to its own
  // loopback listener when a stale API_INTERNAL_URL points at a dead port.
  internalApiUrl: normalizeInternalApiUrl(
    process.env.API_INTERNAL_URL || `http://127.0.0.1:${intEnv("PORT", 8080)}`
  ),
  publicSocketUrl: (process.env.PUBLIC_SOCKET_URL || "wss://api.meetzo.online/chat").replace(/\/+$/, ""),

  // coturn REST authentication. The API derives short-lived caller credentials
  // from this private secret; it is never included in a response.
  turnServerUrls: process.env.TURN_SERVER_URLS || "",
  turnSharedSecret: (process.env.TURN_SHARED_SECRET || "").trim(),
  turnCredentialTtlSeconds: intEnv("TURN_CREDENTIAL_TTL_SECONDS", 10 * 60),

  internalSecret: process.env.INTERNAL_SECRET || "",

  autoMigrate: process.env.AUTO_MIGRATE !== "false",
  trustProxy: process.env.TRUST_PROXY !== "false",
  logLevel: process.env.LOG_LEVEL || "info",

  // Comma-separated browser origins allowed to make credentialed requests.
  // Use "*" only if you intentionally want to reflect every origin.
  corsAllowedOrigins: (process.env.CORS_ALLOWED_ORIGINS || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
};

export function ensureDataDirs(): void {
  // One database holds profiles and messages, so there is one directory to make.
  // A chatDbPath used to be created here as well: the file was never opened by
  // anything, but its name in the systemd unit and the backup script implied a
  // second database that would need its own restore.
  for (const dir of [config.dataDir, config.photosDir, path.dirname(config.dbPath)]) {
    fs.mkdirSync(dir, { recursive: true });
  }
}
