/**
 * Database Migrations and Schema Management
 * 
 * This module provides utilities for managing database schema evolution
 * and migration tracking for the Meetzo ecosystem.
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import Database from "better-sqlite3";
import { config } from "../config.js";
import { seedPlatformFeatureFlags } from "../platformFeatureFlags.js";

export interface Migration {
  id: string;
  name: string;
  appliedAt: string | null;
  status: "pending" | "applied" | "failed";
  error?: string;
}

export interface MigrationSummary {
  applied: Migration[];
  pending: Migration[];
  failed: Migration[];
}

/**
 * Get all migrations in the migrations directory
 */
export function getMigrations(): Migration[] {
  const migrationsDir = path.resolve(config.migrationsDir);
  
  if (!fs.existsSync(migrationsDir)) {
    return [];
  }

  const files = fs.readdirSync(migrationsDir).filter(f => f.endsWith(".sql")).sort();
  const db = new Database(config.dbPath, { readonly: true });
  
  try {
    const appliedRows = db.prepare("SELECT name, applied_at FROM _cf_migrations").all() as { name: string; applied_at: string | null }[];
    const applied = new Map(appliedRows.map((row) => [String(row.name), row.applied_at]));

    return files.map(file => {
      const appliedAt = applied.get(file);
      
      return {
        id: file,
        name: file,
        appliedAt: appliedAt || null,
        status: applied.has(file) ? "applied" : "pending",
      };
    });
  } finally {
    db.close();
  }
}

/**
 * Apply a single migration file
 */
export function applyMigration(file: string): { success: boolean; error?: string } {
  const migrationsDir = path.resolve(config.migrationsDir);
  if (path.basename(file) !== file || !file.endsWith(".sql")) {
    return { success: false, error: "Invalid migration filename" };
  }
  const filePath = path.join(migrationsDir, file);

  if (!fs.existsSync(filePath)) {
    return { success: false, error: "Migration file not found" };
  }

  const db = new Database(config.dbPath);
  
  try {
    const sql = fs.readFileSync(filePath, "utf8");
    
    const apply = db.transaction(() => {
      if (file === "0084_platform_feature_flag_seed_repair.sql") {
        seedPlatformFeatureFlags(db);
      } else {
        db.exec(sql);
      }
      db.prepare("INSERT OR IGNORE INTO _cf_migrations (name) VALUES (?)").run(file);
    });

    apply();
    return { success: true };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    console.error(`Migration ${file} failed:`, error);
    return { success: false, error };
  } finally {
    db.close();
  }
}

/**
 * Verify all migrations are applied correctly
 */
export async function verifyMigrations(): Promise<{ valid: boolean; missing: string[]; orphaned: string[] }> {
  const migrationsDir = path.resolve(config.migrationsDir);
  const db = new Database(config.dbPath, { readonly: true });
  
  try {
    const files = fs.existsSync(migrationsDir)
      ? fs.readdirSync(migrationsDir).filter(f => f.endsWith(".sql")).sort()
      : [];

    const appliedRows = db.prepare("SELECT name FROM _cf_migrations").all() as { name: string }[];
    const applied = new Set(appliedRows.map((row) => String(row.name)));

    const missing: string[] = [];
    const orphaned: string[] = [];

    // Check for missing migrations (files not in DB)
    for (const file of files) {
      if (!applied.has(file)) {
        missing.push(file);
      }
    }

    // Check for orphaned migrations (in DB but file missing)
    for (const name of applied) {
      if (!files.includes(name)) {
        orphaned.push(name);
      }
    }

    return {
      valid: missing.length === 0 && orphaned.length === 0,
      missing,
      orphaned,
    };
  } finally {
    db.close();
  }
}

/**
 * Create a backup of the database before migration
 */
export async function createMigrationBackup(): Promise<string> {
  const fs = await import("node:fs");
  const timestamp = Date.now();
  const backupPath = path.join(path.dirname(config.dbPath), `meetzo_backup_${timestamp}.db`);
  
  fs.copyFileSync(config.dbPath, backupPath);
  return backupPath;
}

/**
 * Rollback to a specific migration point
 */
export async function rollbackTo(migrationName: string): Promise<{ rolledBack: number; error?: string }> {
  const db = new Database(config.dbPath);
  
  try {
    const sql = fs.readFileSync(path.join(config.migrationsDir, migrationName), "utf8");
    
    // Get all migrations applied after this one
    const toRollback = db.prepare(`
      SELECT name FROM _cf_migrations 
      WHERE applied_at > (SELECT applied_at FROM _cf_migrations WHERE name = ?)
      ORDER BY name
    `).all(migrationName) as { name: string }[];

    // Migration files have no reverse SQL, so report the affected migrations
    // without claiming that the database schema was rolled back.
    if (toRollback.length > 0) {
      return { rolledBack: 0, error: "Automatic rollback is unavailable because migrations have no reverse SQL." };
    }
    return { rolledBack: 0 };
  } catch (e) {
    return { rolledBack: 0, error: e instanceof Error ? e.message : String(e) };
  } finally {
    db.close();
  }
}

/**
 * Run all pending migrations
 */
export function runAllMigrations(): MigrationSummary {
  const migrations = getMigrations();
  const applied: Migration[] = [];
  const failed: Migration[] = [];

  for (const migration of migrations) {
    if (migration.status === "pending") {
      const result = applyMigration(migration.id);
      if (result.success) {
        applied.push({ ...migration, appliedAt: new Date().toISOString() });
      } else {
        failed.push({ ...migration, status: "failed", error: result.error });
      }
    } else {
      applied.push(migration);
    }
  }

  return { applied, pending: getMigrations().filter(m => m.status === "pending"), failed };
}
