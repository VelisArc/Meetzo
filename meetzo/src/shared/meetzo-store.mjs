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

const defaultStore = Object.freeze({
  users: {},
  profiles: {},
  reports: {},
  pendingOrders: {},
  payments: [],
  matches: {},
  likes: {},
});

let writeQueue = Promise.resolve();
let storeCache = null;
let storeCacheLoadedAt = 0;
let storeCacheTtlMs = 1000 * 2;
let storePersistenceMode = "filesystem";

function cloneStore(store) {
  return structuredClone(store);
}

function getMemoryStore() {
  const globalKey = "__MEETZO_MEMORY_STORE__";
  const scope = globalThis;
  if (!scope[globalKey]) {
    scope[globalKey] = cloneStore(defaultStore);
  }
  return scope[globalKey];
}

function normalizeProfilePatch(input = {}) {
  const patch = typeof input === "object" && input ? input : {};
  return {
    ...(typeof patch.fullName === "string" ? { fullName: patch.fullName } : {}),
    ...(typeof patch.age === "number" ? { age: patch.age } : {}),
    ...((patch.gender === "woman" || patch.gender === "man" || patch.gender === "non_binary" || patch.gender === "prefer_not_to_say") ? { gender: patch.gender } : {}),
    ...((patch.lookingFor === "woman" || patch.lookingFor === "man" || patch.lookingFor === "everyone") ? { lookingFor: patch.lookingFor } : {}),
    ...(typeof patch.bio === "string" ? { bio: patch.bio } : {}),
    ...(typeof patch.location === "string" ? { location: patch.location } : {}),
    ...(typeof patch.height === "number" ? { height: patch.height } : {}),
    ...(typeof patch.occupation === "string" ? { occupation: patch.occupation } : {}),
    ...(typeof patch.education === "string" ? { education: patch.education } : {}),
    ...(Array.isArray(patch.interests) ? { interests: patch.interests } : {}),
    ...(Array.isArray(patch.photos) ? { photos: patch.photos } : {}),
    ...((patch.smoking === "no" || patch.smoking === "yes_occasionally" || patch.smoking === "yes_regularly" || patch.smoking === "prefer_not_to_say") ? { smoking: patch.smoking } : {}),
    ...((patch.drinking === "no" || patch.drinking === "socially" || patch.drinking === "regularly" || patch.drinking === "prefer_not_to_say") ? { drinking: patch.drinking } : {}),
    ...((patch.verified === "unverified" || patch.verified === "pending" || patch.verified === "verified" || patch.verified === "rejected") ? { verified: patch.verified } : {}),
    ...(typeof patch.publicKey === "string" ? { publicKey: patch.publicKey } : {}),
    ...(typeof patch.likesRemaining === "number" ? { likesRemaining: patch.likesRemaining } : {}),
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

async function ensureStoreFile() {
  if (storePersistenceMode === "memory") return;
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
      matches: typeof parsed?.matches === "object" && parsed.matches ? parsed.matches : {},
      likes: typeof parsed?.likes === "object" && parsed.likes ? parsed.likes : {},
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
  writeQueue = nextOperation.then(() => undefined, () => undefined);
  return nextOperation;
}

export async function getUserGovernanceState(uid) {
  if (!uid) return normalizeGovernanceState();
  const store = await readStore();
  return normalizeGovernanceState(store.users[uid]);
}

export async function getUserGovernancePatch(uid) {
  return toPublicGovernancePatch(await getUserGovernanceState(uid));
}

export async function getUserProfilePatch(uid) {
  if (!uid) return {};
  const store = await readStore();
  const storedPatch = store.profiles[uid];
  return storedPatch ? normalizeProfilePatch(storedPatch) : {};
}

export async function upsertUserProfilePatch(uid, patch = {}) {
  if (!uid) return null;
  return withStore((store) => mergeUserProfilePatch(store, uid, patch));
}

export async function rememberPendingOrder(orderId, orderMeta) {
  if (!orderId) return null;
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
  if (!orderId) return null;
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
  const { reporterUid, targetUid, reason, details = "" } = reportInput ?? {};
  if (!reporterUid || !targetUid) throw new Error("Reporter and target are required.");
  if (reporterUid === targetUid) throw new Error("You cannot report your own account.");
  return withStore((store) => {
    const targetReportBucket = store.reports[targetUid] ?? { reportsByReporter: {} };
    targetReportBucket.reportsByReporter[reporterUid] = {
      reporterUid,
      targetUid,
      reason,
      details,
      updatedAt: new Date().toISOString(),
    };
    store.reports[targetUid] = targetReportBucket;
    const reports = Object.values(targetReportBucket.reportsByReporter);
    const distinctIdentityReporters = reports.filter((r) => isIdentitySensitiveReason(r.reason)).map((r) => r.reporterUid);
    const uniqueIdentityReporterCount = new Set(distinctIdentityReporters).size;
    const previousState = normalizeGovernanceState(store.users[targetUid]);
    const { action, nextState } = applyModerationThresholds(previousState, uniqueIdentityReporterCount);
    store.users[targetUid] = nextState;
    return {
      action,
      targetUid,
      totalDistinctReporters: new Set(reports.map((r) => r.reporterUid)).size,
      distinctIdentityReporterCount: uniqueIdentityReporterCount,
      state: toPublicGovernancePatch(nextState),
    };
  });
}
