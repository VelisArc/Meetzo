import type { Context } from "hono";
import { constants } from "node:fs";
import fs from "node:fs/promises";
import { config } from "../config.js";
import { getDB, type AppVariables } from "./env.js";

type ReadinessCheck = {
  status: "ok" | "error";
  durationMs: number;
  detail?: string | string[];
};

type ReadinessReport = {
  ok: boolean;
  service: "meetzo-api";
  version: string;
  checkedAt: string;
  durationMs: number;
  checks: Record<string, ReadinessCheck>;
};

type Ctx = Context<{ Variables: AppVariables }>;

async function measure(
  operation: () => Promise<{ ok: boolean; detail?: string | string[] }>,
): Promise<ReadinessCheck> {
  const startedAt = Date.now();
  try {
    const result = await operation();
    return {
      status: result.ok ? "ok" : "error",
      durationMs: Date.now() - startedAt,
      ...(result.detail === undefined ? {} : { detail: result.detail }),
    };
  } catch {
    return { status: "error", durationMs: Date.now() - startedAt, detail: "probe_failed" };
  }
}

async function collectReadiness(): Promise<ReadinessReport> {
  const startedAt = Date.now();
  const checks: Record<string, ReadinessCheck> = {};

  checks.database = await measure(async () => {
    await getDB().prepare("SELECT 1 AS ready").first<{ ready: number }>();
    return { ok: true };
  });

  checks.migrations = await measure(async () => {
    const [files, rows] = await Promise.all([
      fs.readdir(config.migrationsDir),
      getDB().prepare("SELECT name FROM _cf_migrations").all<{ name: string }>(),
    ]);
    const applied = new Set((rows.results || []).map((row) => String(row.name)));
    const pending = files.filter((file) => file.endsWith(".sql") && !applied.has(file)).sort();
    return pending.length
      ? { ok: false, detail: pending }
      : { ok: true };
  });

  checks.mediaStorage = await measure(async () => {
    await Promise.all([
      fs.access(config.photosDir, constants.R_OK),
      fs.access(config.photosDir, constants.W_OK),
    ]);
    return { ok: true };
  });

  return {
    ok: Object.values(checks).every((check) => check.status === "ok"),
    service: "meetzo-api",
    version: process.env.APP_VERSION || "unknown",
    checkedAt: new Date().toISOString(),
    durationMs: Date.now() - startedAt,
    checks,
  };
}

/**
 * Liveness stays cheap and does not depend on storage. Readiness checks the
 * dependencies required to serve normal API traffic and media uploads.
 */
export function registerReadinessRoutes(app: any): void {
  app.get("/readyz", async (c: Ctx) => {
    const report = await collectReadiness();
    return c.json(
      {
        ok: report.ok,
        service: report.service,
        version: report.version,
        checkedAt: report.checkedAt,
      },
      report.ok ? 200 : 503,
      { "Cache-Control": "no-store", ...(report.ok ? {} : { "Retry-After": "10" }) },
    );
  });

  // This route is mounted beneath the existing /internal/* secret middleware.
  // It intentionally returns probe names and pending migration filenames only;
  // raw errors, paths, and environment values never leave the process.
  app.get("/internal/readyz", async (c: Ctx) => {
    const report = await collectReadiness();
    return c.json(report, report.ok ? 200 : 503, {
      "Cache-Control": "no-store",
      ...(report.ok ? {} : { "Retry-After": "10" }),
    });
  });
}
