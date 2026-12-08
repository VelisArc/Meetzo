import { getDB, type D1DatabaseAdapter } from "./env.js";

export interface SafetyScore {
  uid: string;
  overallScore: number; // 0-100
  dimensions: {
    identityVerification: number;
    profileCompleteness: number;
    behavioralTrust: number;
    communityStanding: number;
    safetyPractices: number;
  };
  badges: SafetyBadge[];
  riskFlags: RiskFlag[];
  lastCalculated: string;
  version: number;
}

export interface SafetyBadge {
  id: string;
  name: string;
  description: string;
  icon: string;
  category: "verification" | "behavior" | "community" | "safety";
  tier: "bronze" | "silver" | "gold" | "platinum";
  earnedAt: string;
  expiresAt?: string;
}

export interface RiskFlag {
  id: string;
  type: "moderation" | "report" | "behavioral" | "verification" | "technical";
  severity: "low" | "medium" | "high" | "critical";
  description: string;
  detectedAt: string;
  resolvedAt?: string;
  autoResolved: boolean;
}

export interface VideoVerification {
  id: string;
  uid: string;
  status: "pending" | "in_review" | "approved" | "rejected" | "expired";
  videoUrl: string;
  thumbnailUrl?: string;
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  rejectionReason?: string;
  confidenceScore?: number; // AI confidence
  livenessChecks: LivenessCheck[];
}

export interface LivenessCheck {
  checkType: "blink" | "head_movement" | "smile" | "speech" | "texture";
  passed: boolean;
  confidence: number;
  details?: string;
}

export interface BackgroundCheck {
  id: string;
  uid: string;
  status: "pending" | "completed" | "failed" | "expired";
  provider: string;
  checkTypes: ("criminal" | "identity" | "sex_offender" | "global_watchlist")[];
  results: BackgroundCheckResult[];
  requestedAt: string;
  completedAt?: string;
  expiresAt?: string;
  costCents: number;
}

export interface BackgroundCheckResult {
  checkType: string;
  status: "clear" | "flagged" | "error";
  details?: string;
  severity?: "low" | "medium" | "high";
}

export interface SafetyReport {
  id: string;
  reporterUid: string;
  reportedUid: string;
  type: "harassment" | "inappropriate_content" | "spam" | "fake_profile" | "scam" | "threat" | "underage" | "other";
  severity: "low" | "medium" | "high" | "critical";
  description: string;
  evidenceUrls: string[];
  status: "pending" | "in_review" | "resolved" | "dismissed" | "escalated";
  assignedTo?: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt?: string;
  resolution?: string;
}

export interface TrustedContact {
  id: string;
  uid: string;
  contactUid: string;
  nickname?: string;
  relationship: "friend" | "family" | "colleague" | "other";
  canViewLocation: boolean;
  canReceiveAlerts: boolean;
  addedAt: string;
}

export interface SafetyAlert {
  id: string;
  uid: string;
  type: "location_share" | "check_in_missed" | "sos" | "date_safety" | "trusted_contact_alert";
  severity: "info" | "warning" | "emergency";
  message: string;
  location?: { latitude: number; longitude: number; address?: string };
  metadata: Record<string, any>;
  acknowledgedAt?: string;
  createdAt: string;
}

export interface DateSafetyPlan {
  id: string;
  uid: string;
  title: string;
  dateId?: string; // Reference to a match/date
  location?: string;
  latitude?: number;
  longitude?: number;
  startTime: string;
  endTime?: string;
  trustedContacts: string[]; // UIDs
  checkInIntervals: number[]; // Minutes
  emergencyAction: "alert_contacts" | "call_emergency" | "share_location";
  status: "active" | "completed" | "cancelled";
  createdAt: string;
  updatedAt: string;
}

// Safety Score Calculation
export async function calculateSafetyScore(uid: string): Promise<SafetyScore> {
  const db = getDB();
  
  // Get profile data
  const profile = db.raw.prepare(`
    SELECT * FROM profiles WHERE uid = ?
  `).get(uid) as any;
  
  if (!profile) {
    throw new Error("Profile not found");
  }
  
  // Get verification status
  const verifications = db.raw.prepare(`
    SELECT * FROM verifications WHERE uid = ?
  `).all(uid) as any[];
  
  // Get moderation history
  const moderations = db.raw.prepare(`
    SELECT * FROM moderation_actions WHERE uid = ?
  `).all(uid) as any[];
  
  // Get reports
  const reports = db.raw.prepare(`
    SELECT * FROM safety_reports WHERE reported_uid = ? AND status != 'dismissed'
  `).all(uid) as any[];
  
  // Get behavioral data
  const blocks = db.raw.prepare(`
    SELECT COUNT(*) as count FROM blocks WHERE blocked_uid = ?
  `).get(uid) as any;
  
  const reportsReceived = db.raw.prepare(`
    SELECT COUNT(*) as count FROM safety_reports WHERE reported_uid = ? AND severity IN ('high', 'critical')
  `).get(uid) as any;
  
  // Calculate dimensions
  const identityVerification = calculateIdentityVerification(profile, verifications);
  const profileCompleteness = calculateProfileCompleteness(profile);
  const behavioralTrust = calculateBehavioralTrust(moderations, reports, blocks?.count || 0, reportsReceived?.count || 0);
  const communityStanding = calculateCommunityStanding(uid);
  const safetyPractices = calculateSafetyPractices(uid);
  
  const overallScore = Math.round(
    identityVerification * 0.25 +
    profileCompleteness * 0.15 +
    behavioralTrust * 0.30 +
    communityStanding * 0.15 +
    safetyPractices * 0.15
  );
  
  const badges = await getSafetyBadges(uid);
  const riskFlags = await getRiskFlags(uid, moderations, reports);
  
  return {
    uid,
    overallScore,
    dimensions: {
      identityVerification,
      profileCompleteness,
      behavioralTrust,
      communityStanding,
      safetyPractices,
    },
    badges,
    riskFlags,
    lastCalculated: new Date().toISOString(),
    version: 1,
  };
}

function calculateIdentityVerification(profile: any, verifications: any[]): number {
  let score = 0;
  
  // Email verified
  if (profile.email_verified) score += 20;
  
  // Phone verified
  if (profile.phone_verified) score += 15;
  
  // Photo verification
  const photoVerified = verifications.find(v => v.type === "photo" && v.status === "approved");
  if (photoVerified) score += 25;
  
  // Video verification
  const videoVerified = verifications.find(v => v.type === "video" && v.status === "approved");
  if (videoVerified) score += 25;
  
  // Government ID verification
  const idVerified = verifications.find(v => v.type === "government_id" && v.status === "approved");
  if (idVerified) score += 15;
  
  return Math.min(score, 100);
}

function calculateProfileCompleteness(profile: any): number {
  const fields = [
    "full_name", "age", "gender", "bio", "location", "photos",
    "occupation", "education", "interests", "height", "smoking",
    "drinking", "exercise", "diet", "chronotype", "kids",
    "politics", "religion", "ethnicity", "languages", "zodiac"
  ];
  
  let completed = 0;
  for (const field of fields) {
    const value = profile[field];
    if (value !== null && value !== undefined && value !== "" && 
        !(Array.isArray(value) && value.length === 0)) {
      completed++;
    }
  }
  
  return Math.round((completed / fields.length) * 100);
}

function calculateBehavioralTrust(moderations: any[], reports: any[], blockCount: number, highSeverityReports: number): number {
  let score = 100;
  
  // Moderation actions
  for (const mod of moderations) {
    switch (mod.action) {
      case "warning": score -= 5; break;
      case "temp_ban": score -= 20; break;
      case "perm_ban": score -= 50; break;
      case "content_removal": score -= 10; break;
    }
  }
  
  // Reports
  for (const report of reports) {
    switch (report.severity) {
      case "low": score -= 2; break;
      case "medium": score -= 5; break;
      case "high": score -= 15; break;
      case "critical": score -= 30; break;
    }
  }
  
  // Blocks received
  score -= Math.min(blockCount * 3, 30);
  
  // High severity reports received
  score -= Math.min(highSeverityReports * 10, 40);
  
  return Math.max(score, 0);
}

function calculateCommunityStanding(uid: string): number {
  const db = getDB();
  
  // Positive indicators
  const matches = db.raw.prepare(`
    SELECT COUNT(*) as count FROM matches WHERE (uid_a = ? OR uid_b = ?) AND unmatch_reason IS NULL
  `).get(uid, uid) as any;
  
  const messagesSent = db.raw.prepare(`
    SELECT COUNT(*) as count FROM messages WHERE sender_uid = ?
  `).get(uid) as any;
  
  const reportsMade = db.raw.prepare(`
    SELECT COUNT(*) as count FROM safety_reports WHERE reporter_uid = ? AND status = 'resolved'
  `).get(uid) as any;
  
  const referrals = db.raw.prepare(`
    SELECT COUNT(*) as count FROM referrals WHERE referrer_uid = ? AND status = 'completed'
  `).get(uid) as any;
  
  let score = 50; // Base
  
  score += Math.min((matches?.count || 0) * 2, 20);
  score += Math.min((messagesSent?.count || 0) * 0.1, 15);
  score += Math.min((reportsMade?.count || 0) * 5, 10);
  score += Math.min((referrals?.count || 0) * 3, 5);
  
  return Math.min(score, 100);
}

function calculateSafetyPractices(uid: string): number {
  const db = getDB();
  
  // Check safety features enabled
  const dateSafetyPlans = db.raw.prepare(`
    SELECT COUNT(*) as count FROM date_safety_plans WHERE uid = ? AND status = 'active'
  `).get(uid) as any;
  
  const trustedContacts = db.raw.prepare(`
    SELECT COUNT(*) as count FROM trusted_contacts WHERE uid = ?
  `).get(uid) as any;
  
  const locationSharing = db.raw.prepare(`
    SELECT 1 FROM profiles WHERE uid = ? AND location_sharing_enabled = 1
  `).get(uid);
  
  let score = 30; // Base
  
  if (dateSafetyPlans?.count > 0) score += 25;
  if (trustedContacts?.count > 0) score += 20;
  if (trustedContacts?.count >= 3) score += 10;
  if (locationSharing) score += 15;
  
  return Math.min(score, 100);
}

async function getSafetyBadges(uid: string): Promise<SafetyBadge[]> {
  const db = getDB();
  const rows = db.raw.prepare("SELECT * FROM safety_badges WHERE uid = ? ORDER BY earned_at DESC").all(uid) as any[];
  return rows.map(r => ({
    id: r.id,
    name: r.name,
    description: r.description,
    icon: r.icon,
    category: r.category,
    tier: r.tier,
    earnedAt: r.earned_at,
    expiresAt: r.expires_at,
  }));
}

async function getRiskFlags(uid: string, moderations: any[], reports: any[]): Promise<RiskFlag[]> {
  const flags: RiskFlag[] = [];
  
  for (const mod of moderations) {
    flags.push({
      id: `mod_${mod.id}`,
      type: "moderation",
      severity: mod.action === "perm_ban" ? "critical" : mod.action === "temp_ban" ? "high" : "medium",
      description: `Moderation: ${mod.action} - ${mod.reason}`,
      detectedAt: mod.created_at,
      resolvedAt: mod.resolved_at,
      autoResolved: false,
    });
  }
  
  for (const report of reports) {
    if (report.severity === "high" || report.severity === "critical") {
      flags.push({
        id: `report_${report.id}`,
        type: "report",
        severity: report.severity,
        description: `Report: ${report.type} - ${report.description}`,
        detectedAt: report.created_at,
        resolvedAt: report.resolved_at,
        autoResolved: false,
      });
    }
  }
  
  return flags.sort((a, b) => {
    const severityOrder = { critical: 4, high: 3, medium: 2, low: 1 };
    return severityOrder[b.severity] - severityOrder[a.severity];
  });
}

// Video Verification
export async function submitVideoVerification(uid: string, videoUrl: string, livenessChecks: LivenessCheck[]): Promise<VideoVerification> {
  const db = getDB();
  const id = `vv_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = new Date().toISOString();
  
  const avgConfidence = livenessChecks.reduce((sum, c) => sum + c.confidence, 0) / livenessChecks.length;
  const allPassed = livenessChecks.every(c => c.passed);
  
  db.raw.prepare(`
    INSERT INTO video_verifications (
      id, uid, status, video_url, submitted_at, liveness_checks_json, confidence_score
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    uid,
    allPassed && avgConfidence > 0.8 ? "in_review" : "pending",
    videoUrl,
    now,
    JSON.stringify(livenessChecks),
    avgConfidence
  );
  
  return {
    id,
    uid,
    status: allPassed && avgConfidence > 0.8 ? "in_review" : "pending",
    videoUrl,
    submittedAt: now,
    livenessChecks,
    confidenceScore: avgConfidence,
  };
}

export async function getVideoVerification(uid: string): Promise<VideoVerification | null> {
  const db = getDB();
  const row = db.raw.prepare("SELECT * FROM video_verifications WHERE uid = ? ORDER BY submitted_at DESC LIMIT 1").get(uid) as any;
  if (!row) return null;
  
  return {
    id: row.id,
    uid: row.uid,
    status: row.status,
    videoUrl: row.video_url,
    thumbnailUrl: row.thumbnail_url,
    submittedAt: row.submitted_at,
    reviewedAt: row.reviewed_at,
    reviewedBy: row.reviewed_by,
    rejectionReason: row.rejection_reason,
    confidenceScore: row.confidence_score,
    livenessChecks: JSON.parse(row.liveness_checks_json || "[]"),
  };
}

export async function reviewVideoVerification(verificationId: string, reviewerUid: string, approve: boolean, reason?: string): Promise<boolean> {
  const db = getDB();
  const now = new Date().toISOString();
  const status = approve ? "approved" : "rejected";
  
  const result = db.raw.prepare(`
    UPDATE video_verifications 
    SET status = ?, reviewed_at = ?, reviewed_by = ?, rejection_reason = ?
    WHERE id = ?
  `).run(status, now, reviewerUid, reason || null, verificationId);
  
  if (approve) {
    // Award verification badge
    await awardSafetyBadge(db, String(result.lastInsertRowid), "video_verified", "verification", "gold");
  }
  
  return result.changes > 0;
}

// Background Checks
export async function requestBackgroundCheck(uid: string, checkTypes: BackgroundCheck["checkTypes"], provider: string): Promise<BackgroundCheck> {
  const db = getDB();
  const id = `bg_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = new Date().toISOString();
  
  // Cost calculation (in cents)
  const costs: Record<string, number> = {
    criminal: 1500,
    identity: 1000,
    sex_offender: 800,
    global_watchlist: 1200,
  };
  
  const costCents = checkTypes.reduce((sum, type) => sum + (costs[type] || 0), 0);
  
  db.raw.prepare(`
    INSERT INTO background_checks (
      id, uid, status, provider, check_types_json, requested_at, cost_cents
    ) VALUES (?, ?, 'pending', ?, ?, ?, ?)
  `).run(id, uid, provider, JSON.stringify(checkTypes), now, costCents);
  
  return {
    id,
    uid,
    status: "pending",
    provider,
    checkTypes,
    results: [],
    requestedAt: now,
    costCents,
  };
}

export async function getBackgroundCheck(uid: string): Promise<BackgroundCheck | null> {
  const db = getDB();
  const row = db.raw.prepare("SELECT * FROM background_checks WHERE uid = ? ORDER BY requested_at DESC LIMIT 1").get(uid) as any;
  if (!row) return null;
  
  return {
    id: row.id,
    uid: row.uid,
    status: row.status,
    provider: row.provider,
    checkTypes: JSON.parse(row.check_types_json || "[]"),
    results: JSON.parse(row.results_json || "[]"),
    requestedAt: row.requested_at,
    completedAt: row.completed_at,
    expiresAt: row.expires_at,
    costCents: row.cost_cents,
  };
}

// Safety Reports
export async function createSafetyReport(report: Omit<SafetyReport, "id" | "status" | "createdAt" | "updatedAt">): Promise<SafetyReport> {
  const db = getDB();
  const id = `sr_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = new Date().toISOString();
  
  db.raw.prepare(`
    INSERT INTO safety_reports (
      id, reporter_uid, reported_uid, type, severity, description, evidence_urls_json,
      status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?)
  `).run(
    id,
    report.reporterUid,
    report.reportedUid,
    report.type,
    report.severity,
    report.description,
    JSON.stringify(report.evidenceUrls),
    now,
    now
  );
  
  return { ...report, id, status: "pending", createdAt: now, updatedAt: now };
}

export async function getSafetyReports(uid: string, filters: { status?: string; limit?: number } = {}): Promise<SafetyReport[]> {
  const db = getDB();
  let query = "SELECT * FROM safety_reports WHERE (reporter_uid = ? OR reported_uid = ?)";
  const params: any[] = [uid, uid];
  
  if (filters.status) {
    query += " AND status = ?";
    params.push(filters.status);
  }
  
  query += " ORDER BY created_at DESC";
  
  if (filters.limit) {
    query += " LIMIT ?";
    params.push(filters.limit);
  }
  
  const rows = db.raw.prepare(query).all(...params) as any[];
  return rows.map(mapReportRow);
}

export async function resolveSafetyReport(reportId: string, resolverUid: string, resolution: string, dismiss: boolean = false): Promise<boolean> {
  const db = getDB();
  const now = new Date().toISOString();
  const status = dismiss ? "dismissed" : "resolved";
  
  const result = db.raw.prepare(`
    UPDATE safety_reports 
    SET status = ?, resolved_at = ?, assigned_to = ?, resolution = ?, updated_at = ?
    WHERE id = ?
  `).run(status, now, resolverUid, resolution, now, reportId);
  
  return result.changes > 0;
}

// Trusted Contacts
export async function addTrustedContact(uid: string, contactUid: string, data: Partial<TrustedContact>): Promise<TrustedContact> {
  const db = getDB();
  const id = `tc_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = new Date().toISOString();
  
  db.raw.prepare(`
    INSERT INTO trusted_contacts (
      id, uid, contact_uid, nickname, relationship, can_view_location, can_receive_alerts, added_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    uid,
    contactUid,
    data.nickname || null,
    data.relationship || "friend",
    data.canViewLocation ?? true,
    data.canReceiveAlerts ?? true,
    now
  );
  
  return {
    id,
    uid,
    contactUid,
    nickname: data.nickname,
    relationship: data.relationship || "friend",
    canViewLocation: data.canViewLocation ?? true,
    canReceiveAlerts: data.canReceiveAlerts ?? true,
    addedAt: now,
  };
}

export async function getTrustedContacts(uid: string): Promise<TrustedContact[]> {
  const db = getDB();
  const rows = db.raw.prepare("SELECT * FROM trusted_contacts WHERE uid = ? ORDER BY added_at DESC").all(uid) as any[];
  return rows.map(r => ({
    id: r.id,
    uid: r.uid,
    contactUid: r.contact_uid,
    nickname: r.nickname,
    relationship: r.relationship,
    canViewLocation: Boolean(r.can_view_location),
    canReceiveAlerts: Boolean(r.can_receive_alerts),
    addedAt: r.added_at,
  }));
}

export async function removeTrustedContact(uid: string, contactId: string): Promise<boolean> {
  const db = getDB();
  const result = db.raw.prepare("DELETE FROM trusted_contacts WHERE uid = ? AND id = ?").run(uid, contactId);
  return result.changes > 0;
}

// Safety Alerts
export async function createSafetyAlert(alert: Omit<SafetyAlert, "id" | "createdAt">): Promise<SafetyAlert> {
  const db = getDB();
  const id = `sa_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = new Date().toISOString();
  
  db.raw.prepare(`
    INSERT INTO safety_alerts (
      id, uid, type, severity, message, location_json, metadata_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    alert.uid,
    alert.type,
    alert.severity,
    alert.message,
    JSON.stringify(alert.location || null),
    JSON.stringify(alert.metadata),
    now
  );
  
  // Send push notification if emergency
  if (alert.severity === "emergency") {
    // TODO: Trigger push notification
  }
  
  return { ...alert, id, createdAt: now };
}

export async function getSafetyAlerts(uid: string, filters: { acknowledged?: boolean; limit?: number } = {}): Promise<SafetyAlert[]> {
  const db = getDB();
  let query = "SELECT * FROM safety_alerts WHERE uid = ?";
  const params: any[] = [uid];
  
  if (filters.acknowledged !== undefined) {
    query += filters.acknowledged ? " AND acknowledged_at IS NOT NULL" : " AND acknowledged_at IS NULL";
  }
  
  query += " ORDER BY created_at DESC";
  
  if (filters.limit) {
    query += " LIMIT ?";
    params.push(filters.limit);
  }
  
  const rows = db.raw.prepare(query).all(...params) as any[];
  return rows.map(r => ({
    id: r.id,
    uid: r.uid,
    type: r.type,
    severity: r.severity,
    message: r.message,
    location: JSON.parse(r.location_json || "null"),
    metadata: JSON.parse(r.metadata_json || "{}"),
    acknowledgedAt: r.acknowledged_at,
    createdAt: r.created_at,
  }));
}

export async function acknowledgeSafetyAlert(alertId: string, uid: string): Promise<boolean> {
  const db = getDB();
  const result = db.raw.prepare(`
    UPDATE safety_alerts SET acknowledged_at = ? WHERE id = ? AND uid = ?
  `).run(new Date().toISOString(), alertId, uid);
  return result.changes > 0;
}

// Date Safety Plans
export async function createDateSafetyPlan(plan: Omit<DateSafetyPlan, "id" | "createdAt" | "updatedAt">): Promise<DateSafetyPlan> {
  const db = getDB();
  const id = `dsp_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`;
  const now = new Date().toISOString();
  
  db.raw.prepare(`
    INSERT INTO date_safety_plans (
      id, uid, title, date_id, location, latitude, longitude, start_time, end_time,
      trusted_contacts_json, check_in_intervals_json, emergency_action, status, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
  `).run(
    id,
    plan.uid,
    plan.title,
    plan.dateId || null,
    plan.location || null,
    plan.latitude || null,
    plan.longitude || null,
    plan.startTime,
    plan.endTime || null,
    JSON.stringify(plan.trustedContacts),
    JSON.stringify(plan.checkInIntervals),
    plan.emergencyAction,
    now,
    now
  );
  
  // Schedule check-ins
  // TODO: Implement check-in scheduling
  
  return { ...plan, id, createdAt: now, updatedAt: now };
}

export async function getDateSafetyPlans(uid: string): Promise<DateSafetyPlan[]> {
  const db = getDB();
  const rows = db.raw.prepare("SELECT * FROM date_safety_plans WHERE uid = ? ORDER BY start_time DESC").all(uid) as any[];
  return rows.map(r => ({
    id: r.id,
    uid: r.uid,
    title: r.title,
    dateId: r.date_id,
    location: r.location,
    latitude: r.latitude,
    longitude: r.longitude,
    startTime: r.start_time,
    endTime: r.end_time,
    trustedContacts: JSON.parse(r.trusted_contacts_json || "[]"),
    checkInIntervals: JSON.parse(r.check_in_intervals_json || "[]"),
    emergencyAction: r.emergency_action,
    status: r.status,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }));
}

export async function updateDateSafetyPlan(planId: string, updates: Partial<DateSafetyPlan>, uid: string): Promise<boolean> {
  const db = getDB();
  const allowedFields = ["title", "location", "latitude", "longitude", "start_time", "end_time", "trusted_contacts_json", "check_in_intervals_json", "emergency_action", "status"];
  
  const setClauses: string[] = [];
  const params: any[] = [];
  
  for (const field of allowedFields) {
    if (field in updates) {
      const dbField = field.replace(/([A-Z])/g, "_$1").toLowerCase();
      setClauses.push(`${dbField} = ?`);
      const value = (updates as any)[field];
      params.push(typeof value === "object" ? JSON.stringify(value) : value);
    }
  }
  
  if (setClauses.length === 0) return false;
  
  setClauses.push("updated_at = ?");
  params.push(new Date().toISOString());
  params.push(planId, uid);
  
  const result = db.raw.prepare(`UPDATE date_safety_plans SET ${setClauses.join(", ")} WHERE id = ? AND uid = ?`).run(...params);
  return result.changes > 0;
}

// Badge System
async function awardSafetyBadge(db: any, uid: string, badgeId: string, category: SafetyBadge["category"], tier: SafetyBadge["tier"]): Promise<void> {
  const badgeInfo = BADGE_DEFINITIONS[badgeId];
  if (!badgeInfo) return;
  
  const existing = db.raw.prepare("SELECT 1 FROM safety_badges WHERE uid = ? AND id = ?").get(uid, badgeId);
  if (existing) return;
  
  const id = badgeId;
  const now = new Date().toISOString();
  
  db.raw.prepare(`
    INSERT INTO safety_badges (id, uid, name, description, icon, category, tier, earned_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, uid, badgeInfo.name, badgeInfo.description, badgeInfo.icon, category, tier, now);
}

const BADGE_DEFINITIONS: Record<string, { name: string; description: string; icon: string }> = {
  email_verified: { name: "Email Verified", description: "Verified email address", icon: "mail" },
  phone_verified: { name: "Phone Verified", description: "Verified phone number", icon: "phone" },
  photo_verified: { name: "Photo Verified", description: "Profile photos verified", icon: "camera" },
  video_verified: { name: "Video Verified", description: "Completed video verification", icon: "video" },
  id_verified: { name: "ID Verified", description: "Government ID verified", icon: "badge" },
  background_clear: { name: "Background Clear", description: "Clean background check", icon: "shield-check" },
  trusted_member: { name: "Trusted Member", description: "High community standing", icon: "star" },
  safety_champion: { name: "Safety Champion", description: "Active safety practices", icon: "heart" },
  helpful_reporter: { name: "Helpful Reporter", description: "Quality safety reports", icon: "flag" },
  long_term_member: { name: "Veteran", description: "Member for 1+ year", icon: "calendar" },
};

function mapReportRow(row: any): SafetyReport {
  return {
    id: row.id,
    reporterUid: row.reporter_uid,
    reportedUid: row.reported_uid,
    type: row.type,
    severity: row.severity,
    description: row.description,
    evidenceUrls: JSON.parse(row.evidence_urls_json || "[]"),
    status: row.status,
    assignedTo: row.assigned_to,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at,
    resolution: row.resolution,
  };
}

// Save safety score
export async function saveSafetyScore(score: SafetyScore): Promise<void> {
  const db = getDB();
  db.raw.prepare(`
    INSERT OR REPLACE INTO safety_scores (
      uid, overall_score, dimensions_json, badges_json, risk_flags_json, last_calculated, version
    ) VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    score.uid,
    score.overallScore,
    JSON.stringify(score.dimensions),
    JSON.stringify(score.badges),
    JSON.stringify(score.riskFlags),
    score.lastCalculated,
    score.version
  );
}

export async function getSafetyScore(uid: string): Promise<SafetyScore | null> {
  const db = getDB();
  const row = db.raw.prepare("SELECT * FROM safety_scores WHERE uid = ?").get(uid) as any;
  if (!row) return null;
  
  return {
    uid: row.uid,
    overallScore: row.overall_score,
    dimensions: JSON.parse(row.dimensions_json),
    badges: JSON.parse(row.badges_json),
    riskFlags: JSON.parse(row.risk_flags_json),
    lastCalculated: row.last_calculated,
    version: row.version,
  };
}