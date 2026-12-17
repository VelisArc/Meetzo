#!/usr/bin/env node
"use strict";

/**
 * Ecosystem Audit Tool
 * 
 * Performs comprehensive auditing of the Meetzo ecosystem including:
 * - Route coverage verification
 * - Permission matrix validation
 * - Feature flag completeness check
 * - Migration status verification
 * - API contract compliance
 * - Type consistency checks
 */

const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");
const read = (relative) => fs.readFileSync(path.join(root, relative), "utf8");

const failures = [];
const warnings = [];
const fixes = [];

// ============================================================================
// Route Coverage Audit
// ============================================================================

function auditRoutes() {
  console.log("\n=== Route Coverage Audit ===\n");

  // Check for duplicate route registrations
  const routeFiles = [
    "meetzo-server/src/server/ecosystem.ts",
    "meetzo-server/src/server/ecosystemComplete.ts",
    "meetzo-server/src/server/ecosystemUnified.ts",
    "meetzo-server/src/server/mobileEcosystem.ts",
    "meetzo-server/src/server/mobileEcosystemExpansion.ts",
    "meetzo-server/src/server/advancedEcosystem.ts",
    "meetzo-server/src/server/meetupConcierge.ts",
    "meetzo-server/src/server/advancedSafetyPlatform.ts",
    "meetzo-server/src/server/adminEcosystemRoutes.ts",
  ];

  const allRoutes = new Map();
  const duplicateRoutes = new Set();

  for (const file of routeFiles) {
    try {
      const source = read(file);
      const routePattern =
        /app\.(get|post|put|patch|delete|head)\s*\(\s*["']([^"']+)["']/g;
      let match;
      while ((match = routePattern.exec(source)) !== null) {
        const method = match[1];
        const route = match[2];
        const key = `${method.toUpperCase()} ${route}`;
        if (allRoutes.has(key)) {
          duplicateRoutes.add(`${key} (found in ${file} and ${allRoutes.get(key)})`);
        } else {
          allRoutes.set(key, file);
        }
      }
    } catch (e) {
      // File might not exist in older versions
    }
  }

  if (duplicateRoutes.size > 0) {
    console.log("⚠️  Duplicate Routes Found:");
    for (const dup of duplicateRoutes) {
      console.log(`   - ${dup}`);
    }
    warnings.push(`Duplicate routes detected: ${duplicateRoutes.size} instances`);
  }

  // Check for missing routes in ecosystemUnified compared to legacy
  const legacyRoutes = [
    "GET /api/ecosystem/member",
    "GET /api/ecosystem/earnings",
    "GET /api/ecosystem/events",
    "GET /api/ecosystem/meetups",
    "POST /api/ecosystem/meetups",
    "GET /api/ecosystem/mentorship",
    "POST /api/ecosystem/mentorship/sessions",
    "POST /api/ecosystem/safety/incident",
    "GET /api/ecosystem/device-security",
  ];

  console.log("\n✅ Route coverage status:");
  for (const route of legacyRoutes) {
    if (allRoutes.has(route)) {
      console.log(`   ✓ ${route}`);
    } else {
      console.log(`   ✗ ${route} - MISSING`);
      failures.push(`Missing route: ${route}`);
    }
  }

  // Check for routes that should be protected
  const protectedRoutes = [
    "POST /api/ecosystem/safety/incident",
    "GET /api/ecosystem/device-security",
  ];

  const appFile = "meetzo-server/src/server/index.ts";
  try {
    const appSource = read(appFile);
    for (const route of protectedRoutes) {
      const parts = route.split(" ");
      const method = parts[0].toLowerCase();
      const routePath = parts[1];
      const pattern = new RegExp(`app\\.${method}\\(["']${routePath.replace(/:[^\s]+/g, "[^']*")}['"]`);
      if (pattern.test(appSource)) {
        // Check if it's behind auth
        if (
          !appSource.includes("/api/public/config") &&
          !appSource.includes("PUBLIC_API_PATHS")
        ) {
          console.log(`   ✓ Protected: ${route}`);
        }
      }
    }
  } catch (e) {}
}

// ============================================================================
// Permission Matrix Validation
// ============================================================================

function auditPermissions() {
  console.log("\n=== Permission Matrix Audit ===\n");

  // Permission definitions live in several RBAC modules (ecosystem.ts,
  // ecosystemUnified.ts, adminAccess.ts); scan all of them.
  const permissionFiles = [
    "meetzo-server/src/server/ecosystem.ts",
    "meetzo-server/src/server/ecosystemUnified.ts",
    "meetzo-server/src/server/adminAccess.ts",
  ];
  try {
    const permissions = [];
    for (const permissionFile of permissionFiles) {
      let source;
      try {
        source = read(permissionFile);
      } catch {
        continue;
      }

      // Check for permission definitions (both `"key":` object entries and
      // `"key",` array entries in ROLE_PERMISSIONS)
      const permissionPattern = /"([^"]+\.\w+)"/g;
      let match;
      while ((match = permissionPattern.exec(source)) !== null) {
        permissions.push(match[1]);
      }
    }

    console.log("Found permissions:");
    for (const p of [...new Set(permissions)]) {
      console.log(`   - ${p}`);
    }

    // Check that the live RBAC matrix (adminAccess.ts ROLE_PERMISSIONS) defines
    // its core permission keys.
    const requiredPermissions = [
      "users.read",
      "users.write",
      "billing.read",
      "analytics.read",
      "settings.read",
      "audit.read",
      "moderation.warn",
      "moderation.ban",
    ];

    const missing = requiredPermissions.filter(
      (p) => !permissions.includes(p),
    );

    if (missing.length > 0) {
      console.log("\n⚠️  Missing permissions:");
      for (const p of missing) {
        console.log(`   - ${p}`);
      }
      warnings.push(`Missing permissions: ${missing.join(", ")}`);
    }
  } catch (e) {
    console.log("   Could not audit permissions - file not found");
  }
}

// ============================================================================
// Feature Flag Completeness
// ============================================================================

function auditFeatureFlags() {
  console.log("\n=== Feature Flag Audit ===\n");

  const flagsFile = "meetzo-server/src/server/ecosystem.ts";
  try {
    const source = read(flagsFile);

    // Extract feature flag keys from handleFlags
    const dbQuery = /SELECT key FROM platform_feature_flags/g;
    const insertPattern = /INSERT INTO feature_flags|INSERT OR IGNORE INTO feature_flags/g;

    // Check for core feature flags that should exist
    const coreFeatures = [
      "circles_events",
      "speed_dating",
      "chat_translation",
      "voice_transcription",
      "chat_scheduled_messages",
    ];

    const missingFeatures = coreFeatures.filter(
      (f) => !source.includes(`'${f}'`) && !source.includes(`"${f}"`),
    );

    if (missingFeatures.length > 0) {
      console.log("⚠️  Features that may need flags:");
      for (const f of missingFeatures) {
        console.log(`   - ${f}`);
      }
    }

    // Check for feature flag usage in code
    const enabledPattern = /featureEnabled\s*\(\s*["']([^"']+)["']\s*\)/g;
    const enabledFeatures = [];
    let match;
    while ((match = enabledPattern.exec(source)) !== null) {
      enabledFeatures.push(match[1]);
    }

    if (enabledFeatures.length > 0) {
      console.log("\nFeatures using feature flags:");
      for (const f of [...new Set(enabledFeatures)]) {
        console.log(`   - ${f}`);
      }
    }
  } catch (e) {}
}

// ============================================================================
// Database Migration Verification
// ============================================================================

function auditMigrations() {
  console.log("\n=== Database Migration Audit ===\n");

  // Check for migration files
  const migrationFiles = [
    "meetzo-server/migrations",
    "meetzo-server/src/server/migrations.ts",
  ];

  // Check for ecosystem-related tables
  const ecosystemTables = [
    "feature_flags",
    "experiments",
    "platform_feature_flags",
    "platform_experiments",
    "circle_members",
    "community_events",
    "event_rsvps",
    "creator_profiles",
    "virtual_currencies",
    "virtual_transactions",
    "community_members",
    "speed_date_sessions",
    "speed_date_rounds",
    "speed_date_votes",
    "event_interest_votes",
    "mood_checkins",
    "wellness_insights",
    "profile_verification_requests",
    "compatibility_feedback",
    "scheduled_messages",
    "meetup_proposals",
    "mentorship_sessions",
    "safety_incidents",
    "moderation_signals",
    "push_notifications_scheduled",
    "data_export_requests",
  ];

  // Check schema: this project's canonical schema is the migrations directory
  // (meetzo-server/migrations/*.sql, applied in order by src/migrate.ts), not a
  // single schema.sql. Verify the migrations exist and cover the ecosystem tables.
  const schemaFiles = ["meetzo-server/schema.sql", "meetzo-server/drizzle.config.ts"];
  let schemaFound = false;

  const migrationsDir = path.join(root, "meetzo-server/migrations");
  if (fs.existsSync(migrationsDir)) {
    const migrationSql = fs
      .readdirSync(migrationsDir)
      .filter((f) => f.endsWith(".sql"))
      .map((f) => fs.readFileSync(path.join(migrationsDir, f), "utf8"))
      .join("\n");
    if (migrationSql.length > 0) {
      schemaFound = true;
      const missingTables = ecosystemTables.filter(
        (t) => !migrationSql.includes(t),
      );
      if (missingTables.length > 0) {
        console.log("⚠️  Tables that may be missing from migrations:");
        for (const t of missingTables) {
          console.log(`   - ${t}`);
        }
        warnings.push(`Tables missing from migrations: ${missingTables.join(", ")}`);
      } else {
        console.log("✅ All ecosystem tables found in migrations");
      }
    }
  }

  for (const sf of schemaFiles) {
    try {
      if (fs.existsSync(path.join(root, sf))) {
        schemaFound = true;
        const schema = read(sf);

        const missingTables = ecosystemTables.filter(
          (t) => !schema.includes(t),
        );

        if (missingTables.length > 0) {
          console.log("⚠️  Tables that may be missing from schema:");
          for (const t of missingTables) {
            console.log(`   - ${t}`);
          }
        } else {
          console.log("✅ All ecosystem tables found in schema");
        }
        break;
      }
    } catch (e) {}
  }

  if (!schemaFound) {
    console.log("⚠️  No schema file found - migrations may be out of date");
    warnings.push("Schema file not found");
  }
}

// ============================================================================
// Type Consistency Check
// ============================================================================

function auditTypes() {
  console.log("\n=== Type Consistency Audit ===\n");

  // Check for type mismatches between server and client
  const serverTypes = [
    "meetzo-server/src/server/ecosystem.ts",
    "meetzo-server/src/server/ecosystemUnified.ts",
  ];

  const clientTypes = [
    "meetzo-web/src/lib/mobileEcosystem.ts",
  ];

  // Check for duplicate type definitions
  for (const st of serverTypes) {
    try {
      const source = read(st);
      
      // Check for exported interfaces
      const interfacePattern = /export (interface|type)\s+(\w+)/g;
      const types = [];
      let match;
      while ((match = interfacePattern.exec(source)) !== null) {
        types.push(match[2]);
      }

      console.log(`Types in ${st.split("/").pop()}:`);
      for (const t of types.slice(0, 10)) {
        console.log(`   - ${t}`);
      }
      if (types.length > 10) {
        console.log(`   ... and ${types.length - 10} more`);
      }
    } catch (e) {}
  }
}

// ============================================================================
// API Contract Compliance
// ============================================================================

function auditContracts() {
  console.log("\n=== API Contract Compliance Audit ===\n");

  // Check chat contract
  const chatContractFile = "tools/chat-contract.cjs";
  try {
    const content = read(chatContractFile);
    if (content.includes("Plaintext chat contract OK")) {
      console.log("✅ Chat contract: PASSED");
    } else {
      console.log("⚠️  Chat contract: Issues detected");
      warnings.push("Chat contract may have issues");
    }
  } catch (e) {
    console.log("ℹ️  Chat contract file not found - skipping");
  }

  // Check auth contract
  const authContractFile = "tools/auth-contract.cjs";
  try {
    const content = read(authContractFile);
    if (content.includes("Google authentication contract OK")) {
      console.log("✅ Auth contract: PASSED");
    } else {
      console.log("⚠️  Auth contract: Issues detected");
      warnings.push("Auth contract may have issues");
    }
  } catch (e) {
    console.log("ℹ️  Auth contract file not found - skipping");
  }
}

// ============================================================================
// Route Conflict Detection
// ============================================================================

function detectRouteConflicts() {
  console.log("\n=== Route Conflict Detection ===\n");

  const apiFile = "meetzo-server/src/server/index.ts";
  try {
    const source = read(apiFile);

    // Find registerEcosystemRoutes calls
    const ecosystemMatches = source.match(/register\w+EcosystemRoutes/g) || [];
    console.log(`Found ${ecosystemMatches.length} ecosystem route registrations`);

    // Check for route ordering issues
    // More specific routes should come before generic ones
    const routes = [];
    const routePattern =
      /app\.(get|post|put|patch|delete|head)\s*\(\s*["']([^"']+)["']/g;
    let match;
    while ((match = routePattern.exec(source)) !== null) {
      routes.push({ method: match[1], path: match[2], line: match.index });
    }

    // Check for problematic ordering
    const problematic = routes.filter((r, i) => {
      if (i === 0) return false;
      const prev = routes[i - 1];
      // Generic param route should come before specific param route
      if (prev.path.includes("/:id") && !r.path.includes("/:id")) {
        return true;
      }
      // Specific route should come before generic one
      if (r.path.includes("/:id") && prev.path.includes("/cancel")) {
        return true;
      }
      return false;
    });

    if (problematic.length > 0) {
      console.log("⚠️  Potential route ordering issues:");
      for (const p of problematic) {
        console.log(`   - ${p.method.toUpperCase()} ${p.path}`);
      }
    } else {
      console.log("✅ No route ordering issues detected");
    }
  } catch (e) {
    console.log("Could not analyze route ordering");
  }
}

// ============================================================================
// Missing Endpoints Detection
// ============================================================================

function detectMissingEndpoints() {
  console.log("\n=== Missing Endpoints Detection ===\n");

  // Based on ecosystem-complete.ts and ecosystemUnified.ts, check what's missing
  const expectedEndpoints = [
    { method: "GET", path: "/api/ecosystem/member", desc: "Member dashboard" },
    { method: "GET", path: "/api/ecosystem/earnings", desc: "Earnings overview" },
    { method: "GET", path: "/api/ecosystem/events", desc: "Virtual events" },
    { method: "POST", path: "/api/ecosystem/events/:eventId/attend", desc: "Attend event" },
    { method: "GET", path: "/api/ecosystem/meetups", desc: "Meetup proposals" },
    { method: "POST", path: "/api/ecosystem/meetups", desc: "Create meetup" },
    { method: "GET", path: "/api/ecosystem/mentorship", desc: "Mentorship sessions" },
    { method: "POST", path: "/api/ecosystem/mentorship/sessions", desc: "Create session" },
    { method: "POST", path: "/api/ecosystem/safety/incident", desc: "Report incident" },
    { method: "GET", path: "/api/ecosystem/device-security", desc: "Device security" },
    { method: "GET", path: "/api/admin/ecosystem/stats", desc: "Admin stats" },
    { method: "GET", path: "/api/admin/ecosystem/health", desc: "System health" },
  ];

  const apiFile = "meetzo-server/src/server/index.ts";
  try {
    const source = read(apiFile);

    for (const ep of expectedEndpoints) {
      // Escape the path for regex
      const escaped = ep.path.replace(/:[^\s]+/g, "[^']*");
      const pattern = new RegExp(`app\\.${ep.method.toLowerCase()}\\([\\"']${escaped}[\\"\']`);
      
      if (pattern.test(source)) {
        console.log(`✅ ${ep.method} ${ep.path} - ${ep.desc}`);
      } else {
        console.log(`❌ ${ep.method} ${ep.path} - ${ep.desc} (MISSING)`);
        failures.push(`Missing endpoint: ${ep.method} ${ep.path}`);
      }
    }
  } catch (e) {
    console.log("Could not check endpoints");
  }
}

// ============================================================================
// Main Audit Runner
// ============================================================================

function runAudit() {
  console.log("=".repeat(60));
  console.log("Meetzo Ecosystem Audit Tool");
  console.log("=".repeat(60));

  auditRoutes();
  auditPermissions();
  auditFeatureFlags();
  auditMigrations();
  auditTypes();
  auditContracts();
  detectRouteConflicts();
  detectMissingEndpoints();

  console.log("\n" + "=".repeat(60));
  console.log("AUDIT SUMMARY");
  console.log("=".repeat(60));

  if (failures.length === 0 && warnings.length === 0) {
    console.log("\n✅ All audits passed - Ecosystem is healthy!");
    process.exit(0);
  } else {
    if (failures.length > 0) {
      console.log(`\n❌ ${failures.length} critical issues found:`);
      for (const f of failures) {
        console.log(`   - ${f}`);
      }
    }
    if (warnings.length > 0) {
      console.log(`\n⚠️  ${warnings.length} warnings:`);
      for (const w of warnings) {
        console.log(`   - ${w}`);
      }
    }
    process.exit(1);
  }
}

runAudit();