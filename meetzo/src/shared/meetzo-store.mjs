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
  reports: {},
  pendingOrders: {},
  payments: [],
});

let writeQueue = Promise.resolve();

async function ensureStoreFile() {
  try {
    await fs.access(storePath);
  } catch {
    await fs.writeFile(storePath, JSON.stringify(defaultStore, null, 2), "utf8");
  }
}

async function readStore() {
  await ensureStoreFile();

  try {
    const raw = await fs.readFile(storePath, "utf8");
    const parsed = JSON.parse(raw);

    return {
      users: typeof parsed?.users === "object" && parsed.users ? parsed.users : {},
      reports: typeof parsed?.reports === "object" && parsed.reports ? parsed.reports : {},
      pendingOrders: typeof parsed?.pendingOrders === "object" && parsed.pendingOrders ? parsed.pendingOrders : {},
      payments: Array.isArray(parsed?.payments) ? parsed.payments : [],
    };
  } catch {
    return {
      users: {},
      reports: {},
      pendingOrders: {},
      payments: [],
    };
  }
}

async function writeStore(nextStore) {
  await fs.writeFile(storePath, JSON.stringify(nextStore, null, 2), "utf8");
}

async function withStore(mutator) {
  const nextOperation = writeQueue.catch(() => undefined).then(async () => {
    const store = await readStore();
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

    return {
      action,
      targetUid,
      totalDistinctReporters: new Set(reports.map((report) => report.reporterUid)).size,
      distinctIdentityReporterCount: uniqueIdentityReporterCount,
      state: toPublicGovernancePatch(nextState),
    };
  });
}
