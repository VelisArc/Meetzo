import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import { promises as fs } from "fs";
import path from "path";
import { fileURLToPath } from "url";

import {
  applyModerationThresholds,
  buildActivatedPlanState,
  isIdentitySensitiveReason,
  normalizeGovernanceState,
  toPublicGovernancePatch,
} from "./meetzo-governance.mjs";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const storePath = path.join(__dirname, "../../.meetzo-governance.json");
const verificationSessionLifetimeMs = 1000 * 60 * 30;
const storeCacheTtlMs = 1000 * 2;
const verificationTokenSecret =
  process.env.MEETZO_VERIFICATION_SECRET?.trim() ||
  process.env.RAZORPAY_KEY_SECRET?.trim() ||
  "meetzo-release-secret";

const defaultStore = Object.freeze({
  users: {},
  profiles: {},
  reports: {},
  pendingOrders: {},
  payments: [],
  verificationSessions: {},
});

let writeQueue = Promise.resolve();
let storeCache = null;
let storeCacheLoadedAt = 0;
let storePersistenceMode = "filesystem";

function encodeBase64Url(value) {
  return Buffer.from(value, "utf8").toString("base64url");
}

function decodeBase64Url(value) {
  return Buffer.from(value, "base64url").toString("utf8");
}

function signVerificationTokenPayload(payload) {
  const encodedPayload = encodeBase64Url(JSON.stringify(payload));
  const signature = createHmac("sha256", verificationTokenSecret).update(encodedPayload).digest("base64url");
  return `${encodedPayload}.${signature}`;
}

function readSignedVerificationToken(token) {
  if (typeof token !== "string" || !token.includes(".")) {
    return null;
  }

  const [encodedPayload, signature] = token.split(".", 2);

  if (!encodedPayload || !signature) {
    return null;
  }

  const expectedSignature = createHmac("sha256", verificationTokenSecret).update(encodedPayload).digest("base64url");

  if (
    signature.length !== expectedSignature.length ||
    !timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSignature))
  ) {
    return null;
  }

  try {
    const parsed = JSON.parse(decodeBase64Url(encodedPayload));

    if (
      typeof parsed?.sid !== "string" ||
      typeof parsed?.uid !== "string" ||
      typeof parsed?.iat !== "number" ||
      typeof parsed?.exp !== "number"
    ) {
      return null;
    }

    return parsed;
  } catch {
    return null;
  }
}

function getMemoryStore() {
  const globalKey = "__MEETZO_MEMORY_STORE__";
  const scope = globalThis;

  if (!scope[globalKey]) {
    scope[globalKey] = cloneStore(defaultStore);
  }

  return scope[globalKey];
}

function cloneStore(store) {
  return structuredClone(store);
}

function normalizeProfilePatch(input = {}) {
  const patch = typeof input === "object" && input ? input : {};

  return {
    ...(typeof patch.fullName === "string" ? { fullName: patch.fullName } : {}),
    ...((patch.gender === "woman" ||
      patch.gender === "man" ||
      patch.gender === "non_binary" ||
      patch.gender === "prefer_not_to_say")
      ? { gender: patch.gender }
      : {}),
    ...((patch.matchPreference === "women" ||
      patch.matchPreference === "men" ||
      patch.matchPreference === "everyone")
      ? { matchPreference: patch.matchPreference }
      : {}),
    ...(typeof patch.isVerified === "boolean" ? { isVerified: patch.isVerified } : {}),
    ...((patch.verificationStatus === "verified" || patch.verificationStatus === "failed" || patch.verificationStatus === "unverified")
      ? { verificationStatus: patch.verificationStatus }
      : {}),
    ...(("verificationMethod" in patch && (typeof patch.verificationMethod === "string" || patch.verificationMethod === null))
      ? { verificationMethod: patch.verificationMethod }
      : {}),
    ...(("verificationNote" in patch && (typeof patch.verificationNote === "string" || patch.verificationNote === null))
      ? { verificationNote: patch.verificationNote }
      : {}),
    ...(("verificationConfidence" in patch &&
      (Number.isFinite(Number(patch.verificationConfidence)) || patch.verificationConfidence === null))
      ? { verificationConfidence: patch.verificationConfidence === null ? null : Number(patch.verificationConfidence) }
      : {}),
    ...(("verificationCompletedAt" in patch &&
      (typeof patch.verificationCompletedAt === "string" || patch.verificationCompletedAt === null))
      ? { verificationCompletedAt: patch.verificationCompletedAt }
      : {}),
    ...(("verificationPhotoPath" in patch &&
      (typeof patch.verificationPhotoPath === "string" || patch.verificationPhotoPath === null))
      ? { verificationPhotoPath: patch.verificationPhotoPath }
      : {}),
    ...(("verificationVideoPath" in patch &&
      (typeof patch.verificationVideoPath === "string" || patch.verificationVideoPath === null))
      ? { verificationVideoPath: patch.verificationVideoPath }
      : {}),
    ...(("verificationVideoUrl" in patch &&
      (typeof patch.verificationVideoUrl === "string" || patch.verificationVideoUrl === null))
      ? { verificationVideoUrl: patch.verificationVideoUrl }
      : {}),
    ...(("avatarUrl" in patch && (typeof patch.avatarUrl === "string" || patch.avatarUrl === null))
      ? { avatarUrl: patch.avatarUrl }
      : {}),
    ...(typeof patch.avatarLocked === "boolean" ? { avatarLocked: patch.avatarLocked } : {}),
    ...(typeof patch.createdAt === "string" ? { createdAt: patch.createdAt } : {}),
    ...(typeof patch.updatedAt === "string" ? { updatedAt: patch.updatedAt } : {}),
  };
}

function mergeUserProfilePatch(store, uid, patch) {
  const now = new Date().toISOString();
  const previousPatch = normalizeProfilePatch(store.profiles[uid]);
  const nextPatch = normalizeProfilePatch({
    ...previousPatch,
    ...patch,
    createdAt: previousPatch.createdAt ?? now,
    updatedAt: patch.updatedAt ?? now,
  });

  store.profiles[uid] = nextPatch;
  return nextPatch;
}

function normalizeVerificationSession(input = {}) {
  const session = typeof input === "object" && input ? input : {};

  return {
    id: typeof session.id === "string" ? session.id : randomUUID(),
    uid: typeof session.uid === "string" ? session.uid : "",
    token: typeof session.token === "string" ? session.token : randomUUID(),
    requestedGender:
      session.requestedGender === "woman" ||
      session.requestedGender === "man" ||
      session.requestedGender === "non_binary" ||
      session.requestedGender === "prefer_not_to_say"
        ? session.requestedGender
        : "prefer_not_to_say",
    status:
      session.status === "verified" ||
      session.status === "failed" ||
      session.status === "expired" ||
      session.status === "cancelled"
        ? session.status
        : "pending",
    createdAt: typeof session.createdAt === "string" ? session.createdAt : new Date().toISOString(),
    updatedAt: typeof session.updatedAt === "string" ? session.updatedAt : new Date().toISOString(),
    expiresAt:
      typeof session.expiresAt === "string"
        ? session.expiresAt
        : new Date(Date.now() + verificationSessionLifetimeMs).toISOString(),
    completedAt: typeof session.completedAt === "string" ? session.completedAt : null,
    failureReason: typeof session.failureReason === "string" ? session.failureReason : null,
    resultMessage: typeof session.resultMessage === "string" ? session.resultMessage : null,
    verificationMethod: typeof session.verificationMethod === "string" ? session.verificationMethod : null,
    verificationConfidence: Number.isFinite(Number(session.verificationConfidence))
      ? Number(session.verificationConfidence)
      : null,
    startedFrom: typeof session.startedFrom === "string" ? session.startedFrom : "account",
  };
}

function sanitizeVerificationSession(session, { includeToken = false } = {}) {
  if (!session) {
    return null;
  }

  const normalized = normalizeVerificationSession(session);

  return {
    id: normalized.id,
    uid: normalized.uid,
    ...(includeToken ? { token: normalized.token } : {}),
    requestedGender: normalized.requestedGender,
    status: normalized.status,
    createdAt: normalized.createdAt,
    updatedAt: normalized.updatedAt,
    expiresAt: normalized.expiresAt,
    completedAt: normalized.completedAt,
    failureReason: normalized.failureReason,
    resultMessage: normalized.resultMessage,
    verificationMethod: normalized.verificationMethod,
    verificationConfidence: normalized.verificationConfidence,
    startedFrom: normalized.startedFrom,
  };
}

function hasExpired(expiresAt) {
  return !expiresAt || Number.isNaN(Date.parse(expiresAt)) || Date.parse(expiresAt) <= Date.now();
}

function ensureSessionFresh(session) {
  const normalized = normalizeVerificationSession(session);

  if (normalized.status === "pending" && hasExpired(normalized.expiresAt)) {
    return normalizeVerificationSession({
      ...normalized,
      status: "expired",
      failureReason: normalized.failureReason ?? "Verification session expired. Create a new secure link to continue.",
      resultMessage: normalized.resultMessage ?? "This verification session has expired.",
      updatedAt: new Date().toISOString(),
      completedAt: normalized.completedAt ?? new Date().toISOString(),
    });
  }

  return normalized;
}

async function ensureStoreFile() {
  if (storePersistenceMode === "memory") {
    return;
  }

  try {
    await fs.access(storePath);
  } catch {
    try {
      await fs.writeFile(storePath, JSON.stringify(defaultStore, null, 2), "utf8");
      storeCache = cloneStore(defaultStore);
      storeCacheLoadedAt = Date.now();
    } catch {
      storePersistenceMode = "memory";
      storeCache = cloneStore(getMemoryStore());
      storeCacheLoadedAt = Date.now();
    }
  }
}

async function readStore({ fresh = false } = {}) {
  await ensureStoreFile();

  if (storePersistenceMode === "memory") {
    const memoryStore = cloneStore(getMemoryStore());
    storeCache = cloneStore(memoryStore);
    storeCacheLoadedAt = Date.now();
    return memoryStore;
  }

  if (!fresh && storeCache && Date.now() - storeCacheLoadedAt < storeCacheTtlMs) {
    return cloneStore(storeCache);
  }

  try {
    const raw = await fs.readFile(storePath, "utf8");
    const parsed = JSON.parse(raw);

    const normalizedStore = {
      users: typeof parsed?.users === "object" && parsed.users ? parsed.users : {},
      profiles: typeof parsed?.profiles === "object" && parsed.profiles ? parsed.profiles : {},
      reports: typeof parsed?.reports === "object" && parsed.reports ? parsed.reports : {},
      pendingOrders: typeof parsed?.pendingOrders === "object" && parsed.pendingOrders ? parsed.pendingOrders : {},
      payments: Array.isArray(parsed?.payments) ? parsed.payments : [],
      verificationSessions:
        typeof parsed?.verificationSessions === "object" && parsed.verificationSessions
          ? parsed.verificationSessions
          : {},
    };

    storeCache = cloneStore(normalizedStore);
    storeCacheLoadedAt = Date.now();

    return normalizedStore;
  } catch {
    storeCache = cloneStore(defaultStore);
    storeCacheLoadedAt = Date.now();
    return cloneStore(defaultStore);
  }
}

async function writeStore(nextStore) {
  storeCache = cloneStore(nextStore);
  storeCacheLoadedAt = Date.now();

  if (storePersistenceMode === "memory") {
    globalThis.__MEETZO_MEMORY_STORE__ = cloneStore(nextStore);
    return;
  }

  try {
    await fs.writeFile(storePath, JSON.stringify(nextStore, null, 2), "utf8");
  } catch {
    storePersistenceMode = "memory";
    globalThis.__MEETZO_MEMORY_STORE__ = cloneStore(nextStore);
  }
}

async function withStore(mutator) {
  const nextOperation = writeQueue.catch(() => undefined).then(async () => {
    const store = await readStore({ fresh: true });
    const result = await mutator(store);
    await writeStore(store);
    return result;
  });

  writeQueue = nextOperation.then(
    () => undefined,
    () => undefined,
  );

  return nextOperation;
}

export async function getUserGovernanceState(uid) {
  if (!uid) {
    return normalizeGovernanceState();
  }

  const store = await readStore();
  return normalizeGovernanceState(store.users[uid]);
}

export async function getUserGovernancePatch(uid) {
  return toPublicGovernancePatch(await getUserGovernanceState(uid));
}

export async function getUserProfilePatch(uid) {
  if (!uid) {
    return {};
  }

  const store = await readStore();
  const storedPatch = store.profiles[uid];
  return storedPatch ? normalizeProfilePatch(storedPatch) : {};
}

export async function upsertUserProfilePatch(uid, patch = {}) {
  if (!uid) {
    return null;
  }

  return withStore((store) => mergeUserProfilePatch(store, uid, patch));
}

/**
 * @param {{ uid: string; requestedGender?: "woman" | "man" | "non_binary" | "prefer_not_to_say"; startedFrom?: string }} input
 */
export async function createVerificationSession({ uid, requestedGender, startedFrom = "account" } = {}) {
  if (!uid) {
    return null;
  }

  return withStore((store) => {
    const now = new Date().toISOString();
    const session = normalizeVerificationSession({
      id: randomUUID(),
      uid,
      token: "",
      requestedGender,
      status: "pending",
      createdAt: now,
      updatedAt: now,
      expiresAt: new Date(Date.now() + verificationSessionLifetimeMs).toISOString(),
      completedAt: null,
      failureReason: null,
      resultMessage: "Verification session ready.",
      verificationMethod: null,
      verificationConfidence: null,
      startedFrom,
    });

    session.token = signVerificationTokenPayload({
      sid: session.id,
      uid,
      rg: session.requestedGender,
      sf: startedFrom,
      iat: Date.now(),
      exp: Date.now() + verificationSessionLifetimeMs,
    });

    store.verificationSessions[session.id] = session;
    return sanitizeVerificationSession(session, { includeToken: true });
  });
}

export async function getVerificationSessionForUser(sessionId, uid) {
  if (!sessionId || !uid) {
    return null;
  }

  const store = await readStore();
  const current = store.verificationSessions[sessionId];

  if (!current || current.uid !== uid) {
    return null;
  }

  const nextSession = ensureSessionFresh(current);

  if (nextSession.status === current.status) {
    return sanitizeVerificationSession(nextSession);
  }

  return withStore((mutableStore) => {
    const latest = mutableStore.verificationSessions[sessionId];

    if (!latest || latest.uid !== uid) {
      return null;
    }

    const refreshedSession = ensureSessionFresh(latest);
    mutableStore.verificationSessions[sessionId] = refreshedSession;
    return sanitizeVerificationSession(refreshedSession);
  });
}

export async function getVerificationSessionForToken(sessionId, token) {
  if (!sessionId || !token) {
    return null;
  }

  const store = await readStore();
  const current = store.verificationSessions[sessionId];

  if (!current || current.token !== token) {
    const payload = readSignedVerificationToken(token);

    if (!payload || payload.sid !== sessionId) {
      return null;
    }

    const fallbackSession = ensureSessionFresh(
      normalizeVerificationSession({
        id: payload.sid,
        uid: payload.uid,
        token,
        requestedGender: payload.rg,
        status: "pending",
        createdAt: new Date(payload.iat).toISOString(),
        updatedAt: new Date(payload.iat).toISOString(),
        expiresAt: new Date(payload.exp).toISOString(),
        completedAt: null,
        failureReason: null,
        resultMessage: "Verification session ready.",
        verificationMethod: null,
        verificationConfidence: null,
        startedFrom: payload.sf ?? "account",
      }),
    );

    return withStore((mutableStore) => {
      const latest = mutableStore.verificationSessions[sessionId];

      if (latest?.token === token) {
        return sanitizeVerificationSession(ensureSessionFresh(latest), { includeToken: true });
      }

      mutableStore.verificationSessions[sessionId] = fallbackSession;
      return sanitizeVerificationSession(fallbackSession, { includeToken: true });
    });
  }

  const nextSession = ensureSessionFresh(current);

  if (nextSession.status === current.status) {
    return sanitizeVerificationSession(nextSession, { includeToken: true });
  }

  return withStore((mutableStore) => {
    const latest = mutableStore.verificationSessions[sessionId];

    if (!latest || latest.token !== token) {
      return null;
    }

    const refreshedSession = ensureSessionFresh(latest);
    mutableStore.verificationSessions[sessionId] = refreshedSession;
    return sanitizeVerificationSession(refreshedSession, { includeToken: true });
  });
}

/**
 * @param {string} sessionId
 * @param {{
 *   reason?: string;
 *   verificationConfidence?: number | null;
 *   verificationMethod?: string;
 *   requestedGender?: "woman" | "man" | "non_binary" | "prefer_not_to_say";
 * }} options
 */
export async function failVerificationSession(
  sessionId,
  {
    reason = "Verification failed.",
    verificationConfidence = null,
    verificationMethod = "server_media_review",
    requestedGender = "prefer_not_to_say",
  } = {},
) {
  if (!sessionId) {
    return null;
  }

  return withStore((store) => {
    const current = store.verificationSessions[sessionId];

    if (!current) {
      return null;
    }

    const normalizedSession = ensureSessionFresh(current);
    const now = new Date().toISOString();
    const nextSession = normalizeVerificationSession({
      ...normalizedSession,
      requestedGender,
      status: "failed",
      updatedAt: now,
      completedAt: now,
      failureReason: reason,
      resultMessage: reason,
      verificationMethod,
      verificationConfidence,
    });

    store.verificationSessions[sessionId] = nextSession;

    const existingProfile = normalizeProfilePatch(store.profiles[nextSession.uid]);

    mergeUserProfilePatch(store, nextSession.uid, {
      gender: requestedGender,
      isVerified: existingProfile.isVerified,
      verificationStatus: "failed",
      verificationMethod,
      verificationNote: reason,
      verificationConfidence,
      updatedAt: now,
    });

    return sanitizeVerificationSession(nextSession);
  });
}

/**
 * @param {string} sessionId
 * @param {{
 *   avatarUrl?: string | null;
 *   requestedGender?: "woman" | "man" | "non_binary" | "prefer_not_to_say";
 *   verificationConfidence?: number | null;
 *   verificationMethod?: string;
 *   resultMessage?: string;
 * }} options
 */
export async function completeVerificationSession(
  sessionId,
  {
    avatarUrl,
    requestedGender = "prefer_not_to_say",
    verificationConfidence = null,
    verificationMethod = "server_media_review",
    resultMessage = "Verification complete.",
  } = {},
) {
  if (!sessionId) {
    return null;
  }

  return withStore((store) => {
    const current = store.verificationSessions[sessionId];

    if (!current) {
      return null;
    }

    const now = new Date().toISOString();
    const nextSession = normalizeVerificationSession({
      ...current,
      requestedGender,
      status: "verified",
      updatedAt: now,
      completedAt: now,
      failureReason: null,
      resultMessage,
      verificationMethod,
      verificationConfidence,
    });

    store.verificationSessions[sessionId] = nextSession;

    const profilePatch = mergeUserProfilePatch(store, nextSession.uid, {
      gender: requestedGender,
      isVerified: true,
      verificationStatus: "verified",
      verificationMethod,
      verificationNote: resultMessage,
      verificationConfidence,
      verificationCompletedAt: now,
      verificationPhotoPath: `session:${sessionId}:avatar`,
      verificationVideoPath: null,
      verificationVideoUrl: null,
      avatarUrl: typeof avatarUrl === "string" ? avatarUrl : null,
      avatarLocked: true,
      updatedAt: now,
    });

    return {
      profilePatch,
      session: sanitizeVerificationSession(nextSession),
    };
  });
}

export async function invalidateUserVerification(uid, reason) {
  if (!uid) {
    return null;
  }

  return withStore((store) => {
    const existingProfile = normalizeProfilePatch(store.profiles[uid]);

    return mergeUserProfilePatch(store, uid, {
      ...existingProfile,
      isVerified: false,
      verificationStatus: "failed",
      verificationNote: reason,
      verificationVideoPath: null,
      verificationVideoUrl: null,
      updatedAt: new Date().toISOString(),
    });
  });
}

export async function rememberPendingOrder(orderId, orderMeta) {
  if (!orderId) {
    return null;
  }

  return withStore((store) => {
    store.pendingOrders[orderId] = {
      ...orderMeta,
      createdAt: orderMeta?.createdAt ?? new Date().toISOString(),
      status: "created",
    };

    return store.pendingOrders[orderId];
  });
}

export async function getPendingOrder(orderId) {
  if (!orderId) {
    return null;
  }

  const store = await readStore();
  const nextPendingOrder = store.pendingOrders[orderId];
  return nextPendingOrder && typeof nextPendingOrder === "object" ? nextPendingOrder : null;
}

export async function activatePremiumPlan(orderId, paymentId) {
  return withStore((store) => {
    const pendingOrder = store.pendingOrders[orderId];

    if (!pendingOrder || typeof pendingOrder !== "object") {
      throw new Error("Pending order not found.");
    }

    const previousState = normalizeGovernanceState(store.users[pendingOrder.uid]);
    const activatedState = buildActivatedPlanState(pendingOrder.planId, {
      moderationStatus: previousState.moderationStatus,
      moderationSummary: previousState.moderationSummary,
      verificationSuspendedAt: previousState.verificationSuspendedAt,
      bannedAt: previousState.bannedAt,
      identityReportCount: previousState.identityReportCount,
      identityStrikeCount: previousState.identityStrikeCount,
      lastPaymentId: paymentId,
      lastOrderId: orderId,
      activatedAt: new Date().toISOString(),
    });

    store.users[pendingOrder.uid] = activatedState;
    store.pendingOrders[orderId] = {
      ...pendingOrder,
      status: "paid",
      paymentId,
      paidAt: new Date().toISOString(),
    };
    store.payments.push({
      uid: pendingOrder.uid,
      planId: pendingOrder.planId,
      orderId,
      paymentId,
      amount: pendingOrder.amount,
      paidAt: new Date().toISOString(),
    });

    return {
      uid: pendingOrder.uid,
      planId: pendingOrder.planId,
      state: toPublicGovernancePatch(activatedState),
    };
  });
}

export async function recordPremiumReport(reportInput) {
  const {
    reporterUid,
    targetUid,
    mode,
    reason,
    details = "",
    context = "",
  } = reportInput ?? {};

  if (!reporterUid || !targetUid) {
    throw new Error("Reporter and target are required.");
  }

  if (reporterUid === targetUid) {
    throw new Error("You cannot report your own account.");
  }

  return withStore((store) => {
    const targetReportBucket = store.reports[targetUid] ?? { reportsByReporter: {} };
    targetReportBucket.reportsByReporter[reporterUid] = {
      reporterUid,
      targetUid,
      mode,
      reason,
      details,
      context,
      updatedAt: new Date().toISOString(),
    };
    store.reports[targetUid] = targetReportBucket;

    const reports = Object.values(targetReportBucket.reportsByReporter);
    const distinctIdentityReporters = reports
      .filter((report) => isIdentitySensitiveReason(report.reason))
      .map((report) => report.reporterUid);
    const uniqueIdentityReporterCount = new Set(distinctIdentityReporters).size;

    const previousState = normalizeGovernanceState(store.users[targetUid]);
    const { action, nextState } = applyModerationThresholds(previousState, uniqueIdentityReporterCount);
    store.users[targetUid] = nextState;

    if (action === "verification_suspended" || action === "account_banned") {
      const existingProfile = normalizeProfilePatch(store.profiles[targetUid]);

      mergeUserProfilePatch(store, targetUid, {
        ...existingProfile,
        isVerified: false,
        verificationStatus: "failed",
        verificationNote: nextState.moderationSummary,
        verificationVideoPath: null,
        verificationVideoUrl: null,
        updatedAt: new Date().toISOString(),
      });
    }

    return {
      action,
      targetUid,
      totalDistinctReporters: new Set(reports.map((report) => report.reporterUid)).size,
      distinctIdentityReporterCount: uniqueIdentityReporterCount,
      state: toPublicGovernancePatch(nextState),
    };
  });
}
