import "dotenv/config";
import fs from "node:fs";
import net from "node:net";
import type { Server as HttpServer } from "node:http";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { bodyLimit } from "hono/body-limit";
import { createAdaptorServer } from "@hono/node-server";
import { WebSocketServer } from "ws";
import { config } from "./config.js";
import { configuredFirebaseProjects } from "./firebase/firebaseAdmin.js";
import { initEnv, closeDB, requireInternal, isOriginAllowed, corsHeaders, ALLOWED_HEADERS, ALLOWED_METHODS, EXPOSED_HEADERS, getDB, type AppVariables } from "./server/env.js";
import { isProfileSetupComplete, profileIncompletePayload, isIncompleteProfileMutationAllowed } from "./server/accountAccess.js";
import { refreshProfileStatsQuietly } from "./server/stats.js";
import { trafficLogger, startMaintenance, stopMaintenance } from "./server/observe.js";
import { startDateSafetyReminders, stopDateSafetyReminders } from "./server/dateSafetyReminders.js";
import { registerInternalRoutes } from "./server/internal.js";
import { registerApiRoutes, handlePhotoServe } from "./server/api.js";
import { registerEcosystemRoutes } from "./server/ecosystem.js";
import { registerMobileEcosystemRoutes } from "./server/mobileEcosystem.js";
import { registerAdvancedEcosystemRoutes } from "./server/advancedEcosystem.js";
import { registerInsightsRoutes } from "./server/insightsEngine.js";
import { registerIntegratedFeaturesRoutes } from "./server/integratedFeatures.js";
import { registerAccessibilityRoutes } from "./server/accessibility.js";
import { registerAdminAnalyticsRoutes } from "./server/adminAnalytics.js";
import { registerAdvancedChatRoutes } from "./server/advancedChat.js";
import { registerAdvancedMatchingRoutes } from "./server/advancedMatching.js";
import { registerAIMatchingRoutes } from "./server/aiMatching.js";
import { registerAIConversationRoutes } from "./server/aiConversation.js";
import { registerAIFeaturesRoutes } from "./server/aiFeatures.js";
import { registerRelationshipDepthRoutes } from "./server/relationshipDepth.js";
import { registerProfilePromptRoutes } from "./server/profilePromptAnswers.js";
import { registerIcebreakerRoutes } from "./server/icebreakers.js";
import { registerApiIntegrationsRoutes } from "./server/apiIntegrations.js";
import { registerGamificationRoutes } from "./server/gamification.js";
import { registerMeetupConciergeRoutes } from "./server/meetupConcierge.js";
import { registerCoupleSpaceRoutes, startCoupleSpaceReminders, stopCoupleSpaceReminders } from "./server/coupleSpace.js";
import { registerCouplePulseRoutes } from "./server/couplePulse.js";
import { registerNotificationRoutes } from "./server/notifications.js";
import { registerSavedProfileRoutes } from "./server/savedProfiles.js";
import { registerPerformanceRoutes } from "./server/performance.js";
import { registerSafetyEnhancementsRoutes } from "./server/safetyEnhancements.js";
import { registerVideoProfilesRoutes } from "./server/videoProfiles.js";
import { startEcosystemWorkers, stopEcosystemWorkers } from "./server/ecosystemWorkers.js";
import { startPresenceCleanup, stopPresenceCleanup } from "./server/presence.js";
import { registerBillingRoutes } from "./server/billing.js";

import { registerPushRoutes } from "./server/push.js";
import { registerTelegramRoutes } from "./server/telegram.js";
import { isTurnRelayConfigured, registerCallRoutes } from "./server/calls.js";
import { createChatServer, handleChatInternalStats, handleChatInternalPurge } from "./server/chat.js";

import { registerVirtualGiftsRoutes } from "./server/virtualGifts.js";
import { registerAdvancedAnalyticsRoutes } from "./server/advancedAnalytics.js"
import { registerModerationRoutes } from "./server/advancedModeration.js"
import { registerConnectionIntelligenceRoutes } from "./server/connectionIntelligence.js"
import { registerCommunitySystemRoutes } from "./server/communitySystem.js"
import { registerCommunityEngagementRoutes } from "./server/communityEngagement.js"
import { registerWellnessRoutes } from "./server/wellness.js"
import { registerMentorshipRoutes, registerCommunityRoutes } from "./server/mentorship.js"
import { registerAIMatchingEngineRoutes } from "./server/aiMatchingEngine.js"
import { registerPresenceRoutes } from "./server/presence.js"
import { registerGroupCollaborationRoutes } from "./server/groupChat.js"
import { registerGroupChatRoutes } from "./server/groupChats.js"
import { registerAIDatingCoachRoutes } from "./server/aiDatingCoach.js"
import { registerAIPersonalityRoutes } from "./server/aiPersonality.js"
import { registerSocialGraphRoutes } from "./server/socialGraph.js"
import { registerCreatorEconomyRoutes } from "./server/creatorEconomyRoutes.js"
import { registerPredictiveAnalyticsRoutes } from "./server/predictiveAnalyticsRoutes.js"
import { registerRelationshipHealthRoutes } from "./server/relationshipHealth.js"
import { registerVideoCallingRoutes } from "./server/videoCalling.js"

// Account, security, platform & analytics modules
import { registerActivityLogRoutes } from "./server/activityLog.js";
import { registerAccountSecurityRoutes } from "./server/accountSecurity.js";
import { registerAliasRoutes } from "./server/aliasGenerator.js";
import { registerInternationalizationRoutes } from "./server/internationalization.js";
import { registerMarketplaceRoutes } from "./server/marketplace.js";
import { registerVirtualEconomyRoutes } from "./server/virtualEconomy.js";
import { registerSocialProofRoutes } from "./server/socialProof.js";
import { registerAdvancedApiRoutes } from "./server/advancedApi.js";
import { registerAPIHealthRoutes } from "./server/apiHealth.js";
import { registerAnalyticsRoutes } from "./server/analyticsEngine.js";
import { registerRateLimitDashboardRoutes } from "./server/rateLimitDashboard.js";
import { registerReadinessRoutes } from "./server/readiness.js";
import { registerAIProfileOptimizerRoutes } from "./server/aiProfileOptimizerRoutes.js";
import { registerAIRelationshipCoachRoutes } from "./server/aiRelationshipCoach.js";
import { registerAdvancedCommunityRoutes } from "./server/advancedCommunityRoutes.js";
import { registerDateDebriefRoutes } from "./server/dateDebrief.js";
import { registerEcosystemExpansionRoutes } from "./server/ecosystemExpansion.js";
import { registerMobileEcosystemExpansionRoutes } from "./server/mobileEcosystemExpansion.js";
import { registerMatchPreferenceRoutes } from "./server/matchPreferences.js";
import { registerMatchQuestionRoutes } from "./server/matchQuestions.js";
import { registerRecommendationRoutes } from "./server/recommendationEngine.js";
import { registerRealtimeCollabRoutes } from "./server/realtimeCollab.js";
import { registerRealTimeEventRoutes } from "./server/realtimeEvents.js";
import { registerSocialFeedRoutes } from "./server/socialFeed.js";
import { registerSocialFeaturesRoutes } from "./server/socialFeatures.js";
import { registerSpotlightAnalyticsRoutes } from "./server/spotlightAnalytics.js";
import { registerComprehensiveNotificationRoutes } from "./server/comprehensiveNotifications.js";
import { registerSafetyVerificationRoutes } from "./server/safetyVerification.js";
import { registerSmartDatePlannerRoutes } from "./server/smartDatePlanner.js";
import { registerTimeCapsulesRoutes } from "./server/timeCapsules.js";
import { registerDatingPauseRoutes } from "./server/datingPause.js";
import { registerTravelModeRoutes } from "./server/travelMode.js";
import { registerVirtualEventsRoutes } from "./server/virtualEvents.js";
import { registerVoiceVideoRoutes } from "./server/voiceVideoMessages.js";

// NEW MODULES - Global Industry-Grade Expansion
import { registerMLPipelineRoutes } from "./server/mlPipeline.js";
import { registerContentPlatformRoutes } from "./server/contentPlatform.js";
import { registerSocialGraphIntelligenceRoutes } from "./server/socialGraphIntelligence.js";
import { registerAdvancedMonetizationRoutes } from "./server/advancedMonetization.js";
import { registerRealtimeCollaborationRoutes } from "./server/realtimeCollaboration.js";
import { registerDeveloperPlatformRoutes } from "./server/developerPlatform.js";
import { registerPredictiveLifecycleRoutes } from "./server/predictiveLifecycle.js";
import { registerAdvancedNotificationsRoutes } from "./server/advancedNotifications.js";
import { registerGlobalPlatformRoutes } from "./server/globalPlatform.js";
import { registerAccessibilityEngineRoutes } from "./server/accessibilityEngine.js";
import { registerAdvancedSafetyPlatformRoutes } from "./server/advancedSafetyPlatform.js";
import { registerCrossPlatformSyncRoutes } from "./server/crossPlatformSync.js";
import { registerOfflineSyncRoutes } from "./server/offlineSync.js";
import { registerTestingInfrastructureRoutes } from "./server/testingInfrastructure.js";
import { registerDocumentationHubRoutes } from "./server/documentationHub.js";
import { registerObservabilityRoutes } from "./server/observability.js";
import { registerErrorTrackerRoutes, recordCapturedError } from "./server/errorTracker.js";
import { registerFeatureFlagRoutes } from "./server/featureFlags.js";
import { registerAdminEcosystemRoutes } from "./server/adminEcosystemRoutes.js";
import { registerAdminApiKeysRoutes } from "./server/adminApiKeys.js";
import { registerDataGovernanceRoutes } from "./server/dataGovernance.js";

import {
  requireUser,
  optionalUser,
  handleEmailSend,
  handleEmailVerify,
  handlePasswordLogin,
  handleTwoFactorLogin,
  handlePasswordReset,
  handlePasswordChange,
  handleAuthMe,
  handleAuthToken,
  handleAuthSignout,
  handleListAuthSessions,
  handleRevokeSessionById,
  handleRevokeOtherSessions,
  handleGoogle,
  handleGoogleCallback,
  handleGoogleNative,
  handleGoogleNativeExchange,
  handleDeleteOtpSend,
  handleDeleteOtpVerify,
  handleAccountReactivate,
  handleReactivationSupport,
  authAbuseGuard,
} from "./server/auth.js";
import { injectInternalSecret } from "./server/env.js";

// ---------------------------------------------------------------------------
// Hono app
// ---------------------------------------------------------------------------

const app = new Hono<{ Variables: AppVariables }>();
const restoreDrill = process.env.RESTORE_DRILL_MODE === "true";
if (restoreDrill) {
  // A restored database contains real queued work. A drill must never dispatch
  // it or expose normal application routes, even with production credentials.
  app.use("*", async (c, next) => {
    if (c.req.method !== "GET" || !["/ready", "/health", "/api/health"].includes(c.req.path)) {
      return c.json({ error: "Unavailable in restore drill" }, 503);
    }
    await next();
  });
}

// Global security headers (defense-in-depth alongside Cloudflare & Nginx).
app.use("*", async (c, next) => {
  await next();
  const h = c.res.headers;
  if (!h.has("X-Content-Type-Options")) h.set("X-Content-Type-Options", "nosniff");
  if (!h.has("X-Frame-Options")) h.set("X-Frame-Options", "DENY");
  if (!h.has("Referrer-Policy")) h.set("Referrer-Policy", "no-referrer");
  if (!h.has("X-Permitted-Cross-Domain-Policies")) h.set("X-Permitted-Cross-Domain-Policies", "none");
  if (process.env.NODE_ENV === "production" && !h.has("Strict-Transport-Security")) {
    h.set("Strict-Transport-Security", "max-age=63072000; includeSubDomains");
  }
  const reqPath = c.req.path;
  if (
    reqPath.startsWith("/api/auth/") ||
    reqPath.startsWith("/api/otp/") ||
    reqPath.startsWith("/api/account/") ||
    reqPath.startsWith("/api/billing/") ||
    reqPath.startsWith("/internal/") ||
    reqPath.startsWith("/api/internal/")
  ) {
    if (!h.has("Cache-Control")) h.set("Cache-Control", "no-store, private");
    if (!h.has("Pragma")) h.set("Pragma", "no-cache");
  }
});

// Inject internal secret into context
app.use("*", injectInternalSecret);

// CORS for all routes.
// The callback reflects allowlisted origins instead of "*" because the web app
// sends credentialed requests, and browsers reject wildcard + credentials.
app.use("*", cors({
  origin: (origin) => (isOriginAllowed(origin) ? origin : undefined),
  allowMethods: ALLOWED_METHODS,
  allowHeaders: ALLOWED_HEADERS,
  exposeHeaders: EXPOSED_HEADERS,
  maxAge: 86400,
  credentials: true,
}));

// Request log for the admin Analytics tab. Installed before the routes so the
// latency covers the whole handler, and fire-and-forget inside: the traffic
// table used to be written only by the Cloudflare worker, so every chart on the
// tab reported zero while the API was actually serving requests.
app.use("*", trafficLogger);

// Auth payloads only carry short credentials/metadata. Reject oversized JSON
// before it is buffered or parsed, then apply a fail-closed source-IP budget.
const authBodyLimit = bodyLimit({
  maxSize: 16 * 1024,
  onError: (c) => c.json({ error: "Authentication request body is too large." }, 413),
});
app.use("/api/auth/*", authBodyLimit, authAbuseGuard);
app.use("/api/otp/*", authBodyLimit, authAbuseGuard);

// Health check (public). The version must come from the environment: a
// hard-coded string turns the endpoint that decides whether a deploy landed
// into a permanent lie.
const SERVICE_VERSION = process.env.APP_VERSION || "unknown";
let acceptingTraffic = false;
app.get("/health", (c) => c.json({ ok: true, service: "meetzo-api", version: SERVICE_VERSION }));
app.get("/api/health", (c) => c.json({ ok: true, service: "meetzo-api", version: SERVICE_VERSION }));
// Liveness remains available during draining. Readiness also checks the
// application's database schema before a load balancer sends new traffic.
app.get("/ready", async (c) => {
  if (!acceptingTraffic) return c.json({ ok: false }, 503);
  try {
    await getDB().prepare("SELECT uid FROM profiles LIMIT 1").first();
    if (!acceptingTraffic) return c.json({ ok: false }, 503);
    return c.json({ ok: true, service: "meetzo-api", version: SERVICE_VERSION,
      ...(restoreDrill ? { drillId: process.env.RESTORE_DRILL_ID } : {}) });
  } catch {
    return c.json({ ok: false }, 503);
  }
});
app.get("/", (c) => c.json({ ok: true, service: "meetzo-api", version: SERVICE_VERSION }));

// Static files for photos (public read)
app.get("/photos/*", handlePhotoServe);
app.on(["HEAD"], "/photos/*", handlePhotoServe);

// ---------------------------------------------------------------------------
// Internal routes (require INTERNAL_SECRET)
// ---------------------------------------------------------------------------

app.use("/api/internal/*", async (c, next) => {
  if (!requireInternal(c)) {
    return c.json({ error: "Forbidden" }, 403);
  }
  await next();
});

app.use("/internal/*", async (c, next) => {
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

function currentHaRole(): string {
  try {
    if (fs.existsSync("/etc/meetzo/ha-role")) {
      const val = fs.readFileSync("/etc/meetzo/ha-role", "utf8").trim();
      if (val) return val;
    }
  } catch { /* ignore on non-HA / sandboxed hosts */ }
  return process.env.NODE_ROLE || "primary";
}

app.get("/internal/db/status", async (c) => {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);
  const fs = await import("node:fs");
  const db = getDB();
  const pageCount = Number(db.raw.pragma("page_count", { simple: true }) ?? 0);
  const pageSize = Number(db.raw.pragma("page_size", { simple: true }) ?? 0);
  const dataVersion = Number(db.raw.pragma("data_version", { simple: true }) ?? 0);
  const stat = fs.statSync(config.dbPath);
  const walStat = fs.existsSync(`${config.dbPath}-wal`) ? fs.statSync(`${config.dbPath}-wal`) : null;
  return c.json({
    ok: true,
    nodeId: process.env.NODE_ID || "primary",
    nodeRole: currentHaRole(),
    dbPath: config.dbPath,
    sizeBytes: stat.size,
    walBytes: walStat ? walStat.size : 0,
    mtimeMs: stat.mtimeMs,
    walMtimeMs: walStat ? walStat.mtimeMs : 0,
    pageCount,
    pageSize,
    dataVersion,
  });
});

app.post("/internal/db/checkpoint", async (c) => {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);
  const result = getDB().raw.pragma("wal_checkpoint(TRUNCATE)");
  return c.json({ ok: true, result });
});

app.post("/internal/db/reload", async (c) => {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);
  const fs = await import("node:fs");
  const { createD1Database } = await import("./db/d1.js");
  const body = (await c.req.json().catch(() => ({}))) as { swapStaging?: boolean };
  const stagingPath = `${config.dbPath}.staging`;

  if (body.swapStaging !== false && fs.existsSync(stagingPath)) {
    // Verify integrity of the staged snapshot before touching the live handle.
    let checkHandle: ReturnType<typeof createD1Database> | null = null;
    try {
      checkHandle = createD1Database(stagingPath);
      const integrity = checkHandle.d1.raw.pragma("integrity_check", { simple: true });
      if (integrity !== "ok") {
        return c.json({ ok: false, error: `Staging DB failed integrity_check: ${String(integrity)}` }, 409);
      }
      checkHandle.d1.raw.pragma("wal_checkpoint(TRUNCATE)");
    } finally {
      checkHandle?.close();
    }

    closeDB();
    for (const sidecar of ["-wal", "-shm"]) {
      if (fs.existsSync(`${config.dbPath}${sidecar}`)) {
        fs.unlinkSync(`${config.dbPath}${sidecar}`);
      }
      if (fs.existsSync(`${stagingPath}${sidecar}`)) {
        fs.unlinkSync(`${stagingPath}${sidecar}`);
      }
    }
    fs.renameSync(stagingPath, config.dbPath);
  } else {
    closeDB();
  }

  await getDB().prepare("SELECT 1 AS ready").first();
  return c.json({
    ok: true,
    reloadedAt: new Date().toISOString(),
    nodeId: process.env.NODE_ID || "primary",
    nodeRole: currentHaRole(),
  });
});

// Operational truth, with no secrets in it. Which Firebase projects this
// process can verify tokens for is the first thing to check when native sign-in
// or push breaks after a key rotation, and the service account JSON itself is
// deliberately never echoed.
app.get("/internal/config", async (c) => {
  if (!requireInternal(c)) return c.json({ error: "Forbidden" }, 403);
  const { configuredFirebaseProjects } = await import("./firebase/firebaseAdmin.js");
  // Report the real migration gap instead of a hard-coded true, so a deploy
  // that booted with AUTO_MIGRATE off is visible to operators. `null` means the
  // check itself could not run; never report that as "everything is applied".
  let pendingMigrations: string[] | null = null;
  let migrationCheckError: string | null = null;
  try {
    const { listPendingMigrations } = await import("./migrate.js");
    pendingMigrations = listPendingMigrations();
  } catch (e) {
    // A missing/unreadable DB should not take down the config probe.
    migrationCheckError = e instanceof Error ? e.message : String(e);
    console.warn("[internal/config] migration check failed:", migrationCheckError);
  }
  return c.json({
    version: process.env.APP_VERSION || "unknown",
    node: process.version,
    env: process.env.NODE_ENV || "development",
    nodeId: process.env.NODE_ID || "primary",
    nodeRole: currentHaRole(),
    port: config.port,
    internalApiUrl: config.internalApiUrl,
    publicApiUrl: config.publicApiUrl,
    publicSocketUrl: config.publicSocketUrl,
    firebaseProjects: configuredFirebaseProjects(),
    channels: {
      resendEmail: Boolean(process.env.RESEND_API_KEY),
      razorpay: Boolean(process.env.RAZORPAY_KEY_SECRET),
      webPush: Boolean(process.env.WEB_PUSH_PRIVATE_KEY && process.env.NEXT_PUBLIC_WEB_PUSH_PUBLIC_KEY),
      telegram: Boolean(process.env.TELEGRAM_BOT_TOKEN),
      turn: isTurnRelayConfigured(),
      admins: (process.env.ADMIN_UIDS || "").split(",").map((s) => s.trim()).filter(Boolean).length,
    },
    migrationsApplied: pendingMigrations === null ? null : pendingMigrations.length === 0,
    pendingMigrations: pendingMigrations ? pendingMigrations.slice(0, 10) : null,
    migrationCheckError,
  });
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
  "/api/auth/2fa/login",
  "/api/auth/password/reset",
  "/api/auth/google",
  "/api/auth/google/callback",
  // Legacy route name retained for the current Android Credential Manager
  // flow. It accepts Google's ID token and creates a Meetzo-owned session.
  "/api/auth/google/native",
  "/api/auth/google/exchange",
  "/api/auth/signout",
  "/api/auth/token",
  "/api/auth/me",
  // Razorpay calls the webhook server-to-server (verified by signature only)
  // and coupon validation is safe to expose without a session.
  "/api/billing/webhook",
  // RevenueCat posts store events server-to-server, authenticated by the
  // HMAC in X-RevenueCat-Webhook-Signature — there is no user session here.
  "/api/billing/revenuecat/webhook",
  "/api/billing/validate-coupon",
  // Telegram authenticates with x-telegram-bot-api-secret-token instead.
  "/api/telegram/webhook",
  // Anonymous telemetry and support messages: both handlers already branch on
  // `auth?.uid || …`, but the auth gate 401'd them before the code could run,
  // so onboarding events and logged-out feedback were dropped entirely.
  "/api/events",
  "/api/feedback",
  "/api/errors/report",
  "/api/account/reactivate",
  // Public branding / announcement / feature switch for every client. Only
  // non-sensitive settings are returned by the handler.
  "/api/public/config",
  // The bearer token is a 256-bit one-time share capability; this read-only
  // endpoint exposes no account identifier and expires after the planned date.
  "/api/safety/date-plan-share",
  // One-time capability link: accepts only a hashed invitation token and
  // never exposes contact or account data.
  "/api/safety/trusted-contact/accept",
  // Exposes provider availability only; no API key or merchant secret.
  "/api/billing/providers",
  // Public developer documentation hub. The read routes (openapi.json, pages,
  // guides, examples) serve static content; every mutation route re-checks the
  // caller with requireAdminAccess inside its own handler, so sweeping the
  // prefix in here does not open an unauthenticated write path.
  "/api/docs",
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
  // A shared profile link has to answer for a stranger. With the gate in front,
  // GET /api/profile?uid=… 401'd and the page told visitors the profile had been
  // "removed, set to incognito, or the link is invalid" when it was none of those
  // things. Only this one read is anonymous: POST /api/profile keeps the session,
  // and the sub-paths are deliberately not swept in — PUBLIC_API_PATHS matches by
  // prefix, so adding "/api/profile" there would have made
  // /api/profile/e2ee-key-backup reachable without a token as well. The handler
  // still answers with the gated public shape and rate-limits by network.
  const anonymousProfileRead =
    c.req.method === "GET" && path === "/api/profile" && Boolean(c.req.query("uid"));
  // Return the middleware's Response: when auth rejects a request the result
  // must finalize the Hono context, otherwise unknown /api/* paths throw
  // "Context is not finalized" and surface as 500 instead of 401.
  if (isPublic || anonymousProfileRead) {
    return optionalUser(c, next);
  }
  // The versioned developer API authenticates with its own API keys
  // (see authenticateDeveloperApiKey); session cookies are not required.
  if (path === "/api/v1" || path.startsWith("/api/v1/")) {
    return next();
  }
  return requireUser(c, next);
});

// Enforce browse-only mode for members who signed up (e.g. via Gmail) without
// finishing profile setup: safe reads & setup/account routes work, while all
// rewards claims, economy, chat, swipes, and interactive mutations return 403.
app.use("/api/*", async (c, next) => {
  const auth = c.get("user");
  if (
    auth?.uid &&
    !c.get("adminApiKey") &&
    !isIncompleteProfileMutationAllowed(c.req.method, c.req.path) &&
    !(await isProfileSetupComplete(auth.uid))
  ) {
    return c.json(profileIncompletePayload(), 403, corsHeaders(c.req.header("origin")));
  }
  return next();
});

// Auth routes
app.post("/api/auth/email/send", handleEmailSend);
app.post("/api/auth/email/verify", handleEmailVerify);
app.post("/api/auth/password/login", handlePasswordLogin);
app.post("/api/auth/2fa/login", handleTwoFactorLogin);
app.post("/api/auth/password/reset", handlePasswordReset);
app.post("/api/auth/password/change", handlePasswordChange);
app.get("/api/auth/sessions", handleListAuthSessions);
app.post("/api/auth/sessions/revoke-others", handleRevokeOtherSessions);
app.delete("/api/auth/sessions/:id", handleRevokeSessionById);
app.delete("/api/privacy/sessions/:id", handleRevokeSessionById);
app.get("/api/auth/me", handleAuthMe);
app.get("/api/auth/token", handleAuthToken);
// Native clients cannot rely on the httpOnly refresh cookie inside a WebView
// (SameSite=Lax is not attached to cross-site requests from capacitor://), so
// handleAuthToken also accepts a refresh token in the body or the
// x-refresh-token header. Without the POST binding that branch was unreachable.
app.post("/api/auth/token", handleAuthToken);
app.post("/api/auth/signout", handleAuthSignout);
// Re-authentication for a destructive action: both are behind `requireUser`
// (they are not in PUBLIC_API_PATHS), so only the signed-in owner of that
// mailbox can request or consume the code.
app.post("/api/otp/send", handleDeleteOtpSend);
app.post("/api/otp/verify", handleDeleteOtpVerify);
app.post("/api/account/reactivate", handleAccountReactivate);
app.post("/api/account/reactivation-support", handleReactivationSupport);
app.get("/api/auth/google", handleGoogle);
app.get("/api/auth/google/callback", handleGoogleCallback);
// Android's native Credential Manager posts a Google-issued ID token here;
// handleGoogleNative verifies it with Google's JWKS before creating a Meetzo
// session. Firebase Authentication is not involved in this login flow.
app.post("/api/auth/google/native", handleGoogleNative);
app.post("/api/auth/google/exchange", handleGoogleNativeExchange);

registerBillingRoutes(app);
registerPushRoutes(app);
registerTelegramRoutes(app);
registerCallRoutes(app);
registerVirtualGiftsRoutes(app);
registerAIMatchingRoutes(app);
registerInsightsRoutes(app);
// These routes were implemented but never mounted, so clients received 404s
// despite the handlers and migrations being present. Register feature routes
// before the generic ecosystem and API handlers to keep their specific paths
// reachable.
registerAccessibilityRoutes(app);
registerAdminAnalyticsRoutes(app);
registerAdvancedChatRoutes(app);
registerAdvancedMatchingRoutes(app);
registerRelationshipDepthRoutes(app);
registerProfilePromptRoutes(app);
registerIcebreakerRoutes(app);
registerAIFeaturesRoutes(app);
registerApiIntegrationsRoutes(app);
// Developer API v1 (/api/v1/me, /me/activity, /openapi.json) is registered
// inside registerApiIntegrationsRoutes with authenticateDeveloperApiKey.
// A duplicate registration used to live here; Hono matched the first copy,
// so this block was dead code and a maintenance trap (edits here silently
// did nothing).
registerGamificationRoutes(app);
registerMeetupConciergeRoutes(app);
registerCoupleSpaceRoutes(app);
registerCouplePulseRoutes(app);
registerNotificationRoutes(app);
registerSavedProfileRoutes(app);
registerPerformanceRoutes(app);
registerSafetyEnhancementsRoutes(app);
registerVideoProfilesRoutes(app);
registerIntegratedFeaturesRoutes(app);

  // Advanced Analytics System - NEW MODULE
  registerAdvancedAnalyticsRoutes(app);
registerPredictiveAnalyticsRoutes(app);

  // Advanced Moderation & Wellness routes
  registerModerationRoutes(app);
  registerWellnessRoutes(app);

  // AI Conversation Engine - NEW MODULE
  registerAIConversationRoutes(app);

  // Community & Groups System - NEW MODULE
  registerCommunitySystemRoutes(app);

  // Advanced Community Engagement - NEW MODULE
  registerCommunityEngagementRoutes(app);

  // Mentorship System - connections with expert mentors
  registerMentorshipRoutes(app);
  registerCommunityRoutes(app);

  // Mobile ecosystem routes - device management, account activity, profile export
  registerMobileEcosystemRoutes(app);
  registerMobileEcosystemExpansionRoutes(app);
  // Advanced ecosystem features: discovery, analytics, events, gifts, social
  registerAdvancedEcosystemRoutes(app);
  // Ecosystem routes register before the generic API action routes: Hono matches
// the first pattern that fits, so the specific
// /api/safety/date-plans/:id/share-contact route must precede the generic
// /api/safety/date-plans/:id/:action handler or it can never be reached.
registerEcosystemRoutes(app);
registerApiRoutes(app);
// ecosystemExpansion exports registerEnterpriseRoutes and aliases it as
// registerEcosystemExpansionRoutes; keep the expansion mounted once, before the
// feature-module section below.
registerEcosystemExpansionRoutes(app);

// ---------------------------------------------------------------------------
// Additional feature modules - MASSIVE ECOSYSTEM EXPANSION
// Previously implemented modules now wired into the route tree.
// Specific routes are registered before the generic ecosystem/API handlers so
// their paths remain reachable.
// ---------------------------------------------------------------------------
// Account & security
registerActivityLogRoutes(app);
registerAccountSecurityRoutes(app);
registerAliasRoutes(app);
registerInternationalizationRoutes(app);

// Advanced API, analytics, health
registerAdvancedApiRoutes(app);
registerAPIHealthRoutes(app);
registerAnalyticsRoutes(app);
registerRateLimitDashboardRoutes(app);
registerReadinessRoutes(app);

// AI & personality
registerAIDatingCoachRoutes(app);
registerAIPersonalityRoutes(app);
registerAIProfileOptimizerRoutes(app);
registerAIRelationshipCoachRoutes(app);

// Community, social, creator, marketplace
registerAdvancedCommunityRoutes(app);
registerConnectionIntelligenceRoutes(app);
registerCreatorEconomyRoutes(app);
registerDateDebriefRoutes(app);
// The planner's fixed `/api/dates/plans` and `/api/dates/venues` GETs must be
// registered before realtimeCollab's generic `/api/dates/:id`, or Hono matches
// the id route first and the planner endpoints are unreachable.
registerSmartDatePlannerRoutes(app);
registerGroupChatRoutes(app);
// Collaboration sessions and presence are the only group-chat routes still
// owned by the compatibility module; the full CRUD/messaging system above wins
// every shared path.
registerGroupCollaborationRoutes(app);
registerMatchPreferenceRoutes(app);
registerMatchQuestionRoutes(app);
registerMarketplaceRoutes(app);
registerVirtualEconomyRoutes(app);
registerRecommendationRoutes(app);
registerRealtimeCollabRoutes(app);
registerRealTimeEventRoutes(app);
registerRelationshipHealthRoutes(app);
registerSocialFeedRoutes(app);
registerSocialGraphRoutes(app);
registerSocialFeaturesRoutes(app);
registerSocialProofRoutes(app);
registerSpotlightAnalyticsRoutes(app);

// Content, moderation, notifications, safety
registerComprehensiveNotificationRoutes(app);
registerContentPlatformRoutes(app);
registerSafetyVerificationRoutes(app);
registerTimeCapsulesRoutes(app);
registerDatingPauseRoutes(app);
registerTravelModeRoutes(app);
registerVirtualEventsRoutes(app);
registerVideoCallingRoutes(app);
registerVoiceVideoRoutes(app);

// Monetization & gamification
registerAdvancedMonetizationRoutes(app);
  // ============================================================================
  // GLOBAL INDUSTRY-GRADE ECOSYSTEM EXPANSION - NEW MODULES
  // ============================================================================

  // ML Pipeline & Feature Store
  registerMLPipelineRoutes(app);

  // Content Platform with AI Moderation is registered above; registering it
  // twice mounted every handler on two identical Hono routes.

  // Social Graph Intelligence
  registerSocialGraphIntelligenceRoutes(app);

  // Advanced Monetization Engine is registered above (single mount).

  // Real-time Collaboration Engine
  registerRealtimeCollaborationRoutes(app);

  // Developer Platform & API Marketplace
  registerDeveloperPlatformRoutes(app);

  // Predictive User Lifecycle Engine
  registerPredictiveLifecycleRoutes(app);

  // Advanced Notification Engine
  registerAdvancedNotificationsRoutes(app);

  // Global Platform & Localization
  registerGlobalPlatformRoutes(app);

  // Accessibility & Inclusion Engine
  registerAccessibilityEngineRoutes(app);

  // Advanced Safety & Trust Platform
  registerAdvancedSafetyPlatformRoutes(app);

  // Cross-Platform Sync Engine
  registerCrossPlatformSyncRoutes(app);

  // Offline-first sync (Android / any offline client)
  registerOfflineSyncRoutes(app);

  // Testing Infrastructure
  registerTestingInfrastructureRoutes(app);

  // Documentation Hub
  registerDocumentationHubRoutes(app);

  // Observability Stack
  registerObservabilityRoutes(app);

// Presence & AI matching engine routes (imported above, mounted cleanly with 0 conflicts)
registerAIMatchingEngineRoutes(app);
registerPresenceRoutes(app);

// Feature-flag evaluation/overrides and admin ecosystem (creators,
// currencies) — clients already call these; they were missing at runtime
// (404) because no mounted module owned the paths. Profile completeness
// is owned by api.ts handleProfileCompleteness.
registerFeatureFlagRoutes(app);
registerAdminEcosystemRoutes(app);
registerAdminApiKeysRoutes(app);

// Data Governance & Compliance: consent history ledger, DSAR lifecycle,
// retention policies, legal holds, processing register, compliance audit.
registerDataGovernanceRoutes(app);
registerErrorTrackerRoutes(app);

// ---------------------------------------------------------------------------
// 404 handler
// ---------------------------------------------------------------------------

app.notFound((c) => c.json({ error: "Not found" }, 404));

app.onError((err, c) => {
  console.error("Unhandled error:", err);
  c.set("errorCaptured" as never, true as never);
  const auth = c.get("user");
  void recordCapturedError({
    level: "fatal",
    source: "server",
    error: err,
    httpMethod: c.req.method,
    httpPath: c.req.path,
    httpStatus: 500,
    uid: auth?.uid || null,
    platform: c.req.header("x-meetzo-platform") || null,
    appVersion: c.req.header("x-app-version") || null,
    deviceInfo: c.req.header("x-device-info") || c.req.header("user-agent")?.slice(0, 180) || null,
  });
  return c.json({ error: "Internal server error" }, 500);
});

// ---------------------------------------------------------------------------
// HTTP + WebSocket server
// ---------------------------------------------------------------------------

const httpServer = createAdaptorServer({ fetch: app.fetch }) as HttpServer;

// Bound slow/header-heavy HTTP requests on the small single-VM deployment.
// WebSocket upgrades are unaffected after the HTTP handshake completes.
httpServer.headersTimeout = 15_000;
httpServer.requestTimeout = 120_000;
httpServer.maxHeadersCount = 100;

const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

httpServer.on("upgrade", (req, socket, head) => {
  if (restoreDrill) { socket.destroy(); return; }
  try {
    const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
    if (url.pathname === "/chat" || url.pathname === "/api/chat") {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
      return;
    }
  } catch {
    // Malformed upgrade targets are untrusted input; they must not escape the
    // EventEmitter callback and become an uncaught exception on the API host.
  }
  socket.destroy();
});

createChatServer(wss);

// ---------------------------------------------------------------------------
// Start
// ---------------------------------------------------------------------------

async function start(): Promise<void> {
  if (restoreDrill && (config.host !== "127.0.0.1" || config.autoMigrate)) {
    throw new Error("Restore drills require loopback binding and disabled auto-migration");
  }
  // Loudly surface a half-configured deployment. Falling back to the public
  // dev secrets in production would let anyone forge a session or read OTPs,
  // so the dev fallbacks are only allowed outside production; in production the
  // process refuses to boot rather than mint tokens with a known secret.
  const isProduction = process.env.NODE_ENV === "production";
  const insecure: string[] = [];
  for (const key of ["JWT_SECRET", "REFRESH_SECRET", "INTERNAL_SECRET", "OTP_SECRET"]) {
    if (!process.env[key]) insecure.push(key);
  }
  if (insecure.length > 0) {
    const message = `${insecure.join(", ")} not set`;
    if (isProduction) {
      throw new Error(
        `Refusing to start in production: ${message}. These fall back to publicly known dev secrets, which would let anyone forge a session. Set them in meetzo-server/.env.`,
      );
    }
    console.warn(`[config] ${message} — using insecure development fallbacks.`);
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
  for (const dir of [config.dataDir, config.photosDir, path.dirname(config.dbPath)]) {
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

  // Ranking input. Rebuilt at boot so a deploy never starts serving a deck
  // against yesterday's statistics, and deliberately fire-and-forget: the
  // table is derived data, so failing to refresh it must not take the API down
  // — the ranker just scores everyone against neutral priors until it works.
  if (!restoreDrill) void refreshProfileStatsQuietly(getDB());

  // Retention for the append-only log tables (traffic, logins, events, expired
  // rate-limit windows). Without this they grow forever on the same disk as the
  // photos.
  if (!restoreDrill) {
    startMaintenance();
    startDateSafetyReminders();
    startCoupleSpaceReminders();
    startEcosystemWorkers();
    startPresenceCleanup();
  }

  httpServer.listen(config.port, config.host, () => {
    acceptingTraffic = true;
    console.log(`Meetzo API listening on ${config.host}:${config.port}`);
    console.log(`WebSocket chat on ws://${config.host}:${config.port}/chat`);
    console.log(`Internal API on ${config.internalApiUrl}`);
    // Native Google sign-in and FCM both depend on this list containing the
    // project that the installed builds were built against; a rotated key that
    // matches no app fails silently per user instead of per deployment.
    try {
      const projects = configuredFirebaseProjects();
      console.log(projects.length
        ? `Firebase projects: ${projects.join(", ")}`
        : "Firebase: FIREBASE_SERVICE_ACCOUNT not set — Firebase-backed verification and push are disabled");
    } catch (err) {
      console.warn("[startup] could not read Firebase config:", err instanceof Error ? err.message : err);
    }
    if (!restoreDrill) void selfCheckInternalApiUrl();
  });
}

// The API calls its own /api/internal/* routes over HTTP (chat access checks,
// push, telegram relay, moderation). Those self-calls are wired through
// API_INTERNAL_URL, and an .env copied from another host can point it at a port
// nothing listens on. Every consumer then fails *closed*: chat messages come
// back "forbidden", notifications silently stop, and nothing in the logs looks
// like a configuration problem. Probe it once at boot, and if the configured
// target is dead but this process serves the internal routes itself, fall back
// to our own loopback listener instead of running blind.
async function selfCheckInternalApiUrl(): Promise<void> {
  const target = new URL(config.internalApiUrl);
  const port = Number(target.port || (target.protocol === "https:" ? 443 : 80));
  const host = target.hostname;
  const reachable = await new Promise<boolean>((resolve) => {
    const socket = net.connect({ host, port });
    const done = (value: boolean) => {
      clearTimeout(timer);
      socket.destroy();
      resolve(value);
    };
    const timer = setTimeout(() => done(false), 1500);
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
  });
  if (reachable) return;

  const sameMachine = /^(127\.0\.0\.1|localhost|::1|0\.0\.0\.0)$/.test(host);
  if (!sameMachine || port === config.port) {
    console.error(
      `[startup] API_INTERNAL_URL=${config.internalApiUrl} is not reachable. ` +
      "Internal self-calls (chat access, push, telegram) will fail closed — fix the env before trusting this deployment.",
    );
    return;
  }

  const fallback = `http://127.0.0.1:${config.port}`;
  console.error(
    `[startup] API_INTERNAL_URL=${config.internalApiUrl} is not reachable; this process serves the internal ` +
    `routes itself, so falling back to ${fallback}. Fix the env so the two agree.`,
  );
  config.internalApiUrl = fallback;
}

// A single rejected promise outside a request handler (a WebSocket close, a
// background timer, an internal self-call) would otherwise terminate Node and
// drop every live chat connection. Log and keep serving.
process.on("unhandledRejection", (reason) => {
  console.error("[unhandledRejection]", reason instanceof Error ? `${reason.message}\n${reason.stack ?? ""}` : String(reason));
  void recordCapturedError({
    level: "fatal",
    source: "server",
    error: reason,
    errorName: "UnhandledRejection",
    httpPath: "process:unhandledRejection",
  });
});
process.on("uncaughtException", (err) => {
  console.error("[uncaughtException]", err instanceof Error ? `${err.message}\n${err.stack ?? ""}` : String(err));
  void recordCapturedError({
    level: "fatal",
    source: "server",
    error: err,
    errorName: "UncaughtException",
    httpPath: "process:uncaughtException",
  });
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  acceptingTraffic = false;
  console.log(`[shutdown] ${signal}: draining requests and workers`);
  const deadline = setTimeout(() => {
    console.error("[shutdown] Drain deadline exceeded");
    for (const client of wss.clients) client.terminate();
    httpServer.closeAllConnections();
    process.exit(1);
  }, 20_000);
  try {
    const httpDrained = new Promise<void>((resolve) => httpServer.close(() => resolve()));
    const socketsDrained = new Promise<void>((resolve) => wss.close(() => resolve()));
    for (const client of wss.clients) client.close(1001, "Server shutting down");
    stopDateSafetyReminders();
    stopCoupleSpaceReminders();
    stopPresenceCleanup();
    await Promise.all([httpDrained, socketsDrained, stopEcosystemWorkers()]);
    await stopMaintenance();
    closeDB();
    clearTimeout(deadline);
    process.exit(0);
  } catch (error) {
    clearTimeout(deadline);
    console.error("[shutdown] Drain failed", error);
    process.exit(1);
  }
}
process.on("SIGINT", () => { void shutdown("SIGINT"); });
process.on("SIGTERM", () => { void shutdown("SIGTERM"); });

start().catch((e) => {
  console.error("Failed to start:", e);
  process.exit(1);
})
