import "dotenv/config";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { serveStatic } from "@hono/node-server/serve-static";
import { createAdaptorServer } from "@hono/node-server";
import { WebSocketServer } from "ws";
import { config } from "./config.js";
import { initEnv, closeDB, requireInternal, isOriginAllowed, type AppVariables } from "./server/env.js";
import { registerInternalRoutes } from "./server/internal.js";
import { registerApiRoutes } from "./server/api.js";
import { registerBillingRoutes } from "./server/billing.js";
import { registerPushRoutes } from "./server/push.js";
import { registerTelegramRoutes } from "./server/telegram.js";
import { createChatServer, handleChatInternalStats, handleChatInternalPurge } from "./server/chat.js";
import {
  requireUser,
  optionalUser,
  handleEmailSend,
  handleEmailVerify,
  handlePasswordLogin,
  handlePasswordReset,
  handlePasswordChange,
  handleAuthMe,
  handleAuthToken,
  handleAuthSignout,
  handleGoogle,
  handleGoogleCallback,
} from "./server/auth.js";
import { injectInternalSecret } from "./server/env.js";

// ---------------------------------------------------------------------------
// Hono app
// ---------------------------------------------------------------------------

const app = new Hono<{ Variables: AppVariables }>();

// Inject internal secret into context
app.use("*", injectInternalSecret);

// CORS for all routes.
// The callback reflects allowlisted origins instead of "*" because the web app
// sends credentialed requests, and browsers reject wildcard + credentials.
app.use("*", cors({
  origin: (origin) => (isOriginAllowed(origin) ? origin : undefined),
  allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  allowHeaders: ["Content-Type", "Authorization", "x-forwarded-for", "Accept", "Origin", "X-Requested-With", "Cache-Control", "X-Internal-Secret", "x-internal-secret"],
  exposeHeaders: [],
  maxAge: 86400,
  credentials: true,
}));

// Health check (public)
app.get("/health", (c) => c.json({ ok: true, service: "meetzo-api", version: "2.19.0" }));
app.get("/api/health", (c) => c.json({ ok: true, service: "meetzo-api", version: "2.19.0" }));
app.get("/", (c) => c.json({ ok: true, service: "meetzo-api", version: "2.19.0" }));

// Static files for photos (public read)
app.use("/photos/*", serveStatic({ root: config.photosDir }));

// ---------------------------------------------------------------------------
// Internal routes (require INTERNAL_SECRET)
// ---------------------------------------------------------------------------

app.use("/api/internal/*", async (c, next) => {
  if (!requireInternal(c)) {
    return c.json({ error: "Forbidden" }, 403);
  }
  await next();
});

registerInternalRoutes(app);

// Chat internal endpoints
app.get("/internal/stats", async (c) => {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);
  return handleChatInternalStats();
});

app.post("/internal/purge", async (c) => {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);
  const body = await c.req.json().catch(() => ({}));
  return handleChatInternalPurge(body);
});

// ---------------------------------------------------------------------------
// Public API routes (require JWT auth via requireUser middleware)
// ---------------------------------------------------------------------------

// Apply requireUser to all /api/* except public endpoints
const PUBLIC_API_PATHS = new Set([
  "/api/appeal",
  "/api/auth/email/send",
  "/api/auth/email/verify",
  "/api/auth/password/login",
  "/api/auth/password/reset",
  "/api/auth/google",
  "/api/auth/google/callback",
  "/api/auth/signout",
  "/api/auth/token",
  "/api/auth/me",
  // Razorpay calls the webhook server-to-server (verified by signature only)
  // and coupon validation is safe to expose without a session.
  "/api/billing/webhook",
  "/api/billing/validate-coupon",
  // Telegram authenticates with x-telegram-bot-api-secret-token instead.
  "/api/telegram/webhook",
]);

app.use("/api/*", async (c, next) => {
  const path = c.req.path;
  // Check if it's a public path (exact match or starts with)
  let isPublic = false;
  for (const publicPath of PUBLIC_API_PATHS) {
    if (path === publicPath || path.startsWith(publicPath + "/")) {
      isPublic = true;
      break;
    }
  }
  // Return the middleware's Response: when auth rejects a request the result
  // must finalize the Hono context, otherwise unknown /api/* paths throw
  // "Context is not finalized" and surface as 500 instead of 401.
  if (isPublic) {
    return optionalUser(c, next);
  }
  return requireUser(c, next);
});

// Auth routes
app.post("/api/auth/email/send", handleEmailSend);
app.post("/api/auth/email/verify", handleEmailVerify);
app.post("/api/auth/password/login", handlePasswordLogin);
app.post("/api/auth/password/reset", handlePasswordReset);
app.post("/api/auth/password/change", handlePasswordChange);
app.get("/api/auth/me", handleAuthMe);
app.get("/api/auth/token", handleAuthToken);
// Native clients cannot rely on the httpOnly refresh cookie inside a WebView
// (SameSite=Lax is not attached to cross-site requests from capacitor://), so
// handleAuthToken also accepts a refresh token in the body or the
// x-refresh-token header. Without the POST binding that branch was unreachable.
app.post("/api/auth/token", handleAuthToken);
app.post("/api/auth/signout", handleAuthSignout);
app.get("/api/auth/google", handleGoogle);
app.get("/api/auth/google/callback", handleGoogleCallback);

registerBillingRoutes(app);
registerPushRoutes(app);
registerTelegramRoutes(app);
registerApiRoutes(app);

// ---------------------------------------------------------------------------
// 404 handler
// ---------------------------------------------------------------------------

app.notFound((c) => c.json({ error: "Not found" }, 404));

app.onError((err, c) => {
  console.error("Unhandled error:", err);
  return c.json({ error: "Internal server error" }, 500);
});

// ---------------------------------------------------------------------------
// HTTP + WebSocket server
// ---------------------------------------------------------------------------

const httpServer = createAdaptorServer({ fetch: app.fetch });

const wss = new WebSocketServer({ noServer: true });

httpServer.on("upgrade", (req, socket, head) => {
  const url = new URL(req.url || "/", `http://${req.headers.host}`);
  if (url.pathname === "/chat" || url.pathname === "/api/chat") {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit("connection", ws, req);
    });
  } else {
    socket.destroy();
  }
});

createChatServer(wss);

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function start(): Promise<void> {
  // Loudly surface a half-configured deployment. Falling back to the public
  // dev secrets in production would let anyone forge a session or read OTPs.
  for (const key of ["JWT_SECRET", "REFRESH_SECRET", "INTERNAL_SECRET", "OTP_SECRET"]) {
    if (!process.env[key]) {
      console.warn(`[config] ${key} is not set — using an insecure development fallback.`);
    }
  }
  if (!process.env.RESEND_API_KEY) {
    if (process.env.OTP_DEV_LOG === "true") {
      console.warn("[config] RESEND_API_KEY missing — OTP codes are written to the server log (OTP_DEV_LOG=true).");
    } else {
      console.error("[config] RESEND_API_KEY missing — email OTP sign-in will be unavailable.");
    }
  }

  // Ensure data directories
  const fs = await import("node:fs");
  const path = await import("node:path");
  for (const dir of [config.dataDir, config.photosDir, path.dirname(config.dbPath), path.dirname(config.chatDbPath)]) {
    fs.mkdirSync(dir, { recursive: true });
  }

  // Initialize DB
  await initEnv();

  // Auto-migrate if enabled
  if (config.autoMigrate) {
    try {
      const { runMigrations } = await import("./migrate.js");
      runMigrations();
    } catch (e) {
      console.error("Auto-migration failed:", e instanceof Error ? e.message : e);
      throw e;
    }
  }

  httpServer.listen(config.port, config.host, () => {
    console.log(`Meetzo API listening on ${config.host}:${config.port}`);
    console.log(`WebSocket chat on ws://${config.host}:${config.port}/chat`);
    console.log(`Internal API on ${config.internalApiUrl}`);
  });
}

// Graceful shutdown
process.on("SIGINT", async () => {
  console.log("Shutting down...");
  wss.close();
  httpServer.close();
  closeDB();
  process.exit(0);
});

process.on("SIGTERM", async () => {
  console.log("Shutting down...");
  wss.close();
  httpServer.close();
  closeDB();
  process.exit(0);
});

start().catch((e) => {
  console.error("Failed to start:", e);
  process.exit(1);
});