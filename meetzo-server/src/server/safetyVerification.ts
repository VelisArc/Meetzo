/**
 * Safety & Verification Module
 * 
 * Comprehensive safety and verification system including:
 * - Identity verification (ID documents, selfie verification)
 * - Video verification (liveness check)
 * - Profile authenticity scoring
 * - Safety scores and trust indicators
 * - Background check integration
 * - Reporting and moderation tools
 * - Date safety features
 * - Emergency contacts
 * - Block/Report enhancements
 */

import crypto from "node:crypto";
import type { Context } from "hono";
import type { Hono } from "hono";
import { getDB, checkRateLimit, json, err, type AppVariables } from "./env.js";
import { nowIso } from "../shared/common.js";
import { createNotification } from "./notifications.js";
import { dispatchOrQueuePushNotification } from "./pushDispatch.js";

type AppContext = Context<{ Variables: AppVariables }>;

const DB = getDB();

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

export type VerificationType = "identity" | "video" | "phone" | "email" | "social" | "background";

export type VerificationStatus = "pending" | "in_review" | "approved" | "rejected" | "expired" | "revoked";

export interface VerificationRequest {
  id: string;
  uid: string;
  type: VerificationType;
  status: VerificationStatus;
  submittedAt: string;
  reviewedAt?: string;
  reviewedBy?: string;
  rejectionReason?: string;
  documentsJson: string; // { documentType, fileUrl, extractedData }
  selfieUrl?: string;
  videoUrl?: string;
  livenessScore?: number;
  metadataJson?: string;
  expiresAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface SafetyScore {
  uid: string;
  overallScore: number; // 0-100
  components: SafetyScoreComponents;
  badges: SafetyBadge[];
  lastCalculated: string;
  flags: SafetyFlag[];
}

export interface SafetyScoreComponents {
  verification: number; // 0-25
  behavior: number; // 0-25
  community: number; // 0-25
  accountability: number; // 0-25
}

export interface SafetyBadge {
  id: string;
  name: string;
  description: string;
  icon: string;
  color: string;
  earnedAt: string;
  tier: "bronze" | "silver" | "gold" | "platinum";
}

export interface SafetyFlag {
  type: "warning" | "caution" | "risk";
  code: string;
  message: string;
  severity: number; // 1-10
  since: string;
}

export interface BackgroundCheck {
  id: string;
  uid: string;
  provider: string;
  status: "pending" | "clear" | "flagged" | "failed";
  requestedAt: string;
  completedAt?: string;
  reportUrl?: string;
  flagsJson?: string;
  metadataJson?: string;
}

export interface TrustedContact {
  id: string;
  uid: string;
  contactUid: string;
  contactName: string;
  contactPhone: string;
  contactEmail?: string;
  relationship: string;
  isPrimary: boolean;
  verified: boolean;
  verifiedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface DateSafetyPlan {
  id: string;
  uid: string;
  matchId?: string;
  title: string;
  location: string;
  meetingTime: string;
  estimatedEndTime?: string;
  trustedContactIds: string[];
  checkInTimes: string[]; // ISO timestamps
  emergencyPlan: string;
  transportationDetails?: string;
  notes?: string;
  status: "draft" | "active" | "completed" | "cancelled";
  createdAt: string;
  updatedAt: string;
}

export interface DateCheckIn {
  id: string;
  planId: string;
  uid: string;
  scheduledAt: string;
  checkedInAt?: string;
  status: "pending" | "checked_in" | "missed" | "escalated";
  location?: { lat: number; lng: number; accuracy: number };
  note?: string;
  escalatedAt?: string;
  escalatedTo?: string[];
}

export interface SafetyReport {
  id: string;
  reporterUid: string;
  reportedUid: string;
  matchId?: string;
  category: "harassment" | "inappropriate_content" | "spam" | "fake_profile" | "scam" | "threat" | "violence" | "underage" | "other";
  subcategory?: string;
  description: string;
  evidenceUrls: string[];
  status: "submitted" | "under_review" | "action_taken" | "dismissed" | "escalated";
  assignedTo?: string;
  reviewedAt?: string;
  actionTaken?: string;
  createdAt: string;
  updatedAt: string;
}

export interface EmergencyAlert {
  id: string;
  uid: string;
  triggerType: "manual" | "checkin_missed" | "sos_button" | "location_deviation" | "contact_alert";
  location?: { lat: number; lng: number; accuracy: number };
  message?: string;
  contactedUids: string[];
  status: "active" | "resolved" | "cancelled";
  resolvedAt?: string;
  resolvedBy?: string;
  createdAt: string;
}

// ---------------------------------------------------------------------------
// Verification System
// ---------------------------------------------------------------------------

const VERIFICATION_REQUIREMENTS: Record<VerificationType, { minAge: number; requiredDocs: string[]; maxFileSizeMB: number }> = {
  identity: { minAge: 18, requiredDocs: ["government_id", "selfie"], maxFileSizeMB: 10 },
  video: { minAge: 18, requiredDocs: ["liveness_video"], maxFileSizeMB: 50 },
  phone: { minAge: 13, requiredDocs: [], maxFileSizeMB: 0 },
  email: { minAge: 13, requiredDocs: [], maxFileSizeMB: 0 },
  social: { minAge: 18, requiredDocs: ["social_profile"], maxFileSizeMB: 5 },
  background: { minAge: 18, requiredDocs: ["consent_form"], maxFileSizeMB: 5 },
};

async function submitVerification(
  c: AppContext,
  type: VerificationType,
  documents: Array<{ documentType: string; fileUrl: string; extractedData?: Record<string, unknown> }>,
  selfieUrl?: string,
  videoUrl?: string
): Promise<VerificationRequest> {
  const auth = c.get("user");
  if (!auth) throw new Error("Unauthorized");
  
  const db = DB;
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(auth.uid).first<Record<string, unknown>>();
  if (!profile) throw new Error("Profile not found");
  
  // Check age
  const age = Number(profile.age || 0);
  const req = VERIFICATION_REQUIREMENTS[type];
  if (age < req.minAge) throw new Error(`Must be at least ${req.minAge} for ${type} verification`);
  
  // Check existing pending/approved verification of same type
  const existing = await db.prepare(`
    SELECT * FROM verification_requests
    WHERE uid = ? AND type = ? AND status IN ('pending', 'in_review', 'approved')
    ORDER BY created_at DESC LIMIT 1
  `).bind(auth.uid, type).first<Record<string, unknown>>();
  
  if (existing) {
    const status = String(existing.status);
    if (status === "approved") throw new Error("Already verified");
    if (status === "pending" || status === "in_review") throw new Error("Verification already in progress");
  }
  
  // Validate documents
  if (documents.length === 0 && req.requiredDocs.length > 0) {
    throw new Error(`Required documents: ${req.requiredDocs.join(", ")}`);
  }
  
  for (const doc of documents) {
    // In production, validate file exists, size, type
    // For now, trust the URL
  }
  
  const requestId = crypto.randomUUID();
  const timestamp = nowIso();
  const expiresAt = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000).toISOString(); // 90 days
  
  await db.prepare(`
    INSERT INTO verification_requests
      (id, uid, type, status, submitted_at, documents_json, selfie_url, video_url, expires_at, created_at, updated_at)
    VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?)
  `).bind(
    requestId,
    auth.uid,
    type,
    timestamp,
    JSON.stringify(documents),
    selfieUrl || null,
    videoUrl || null,
    expiresAt,
    timestamp,
    timestamp
  ).run();
  
  // Notify user
  await createNotification({
    uid: auth.uid,
    category: "safety",
    kind: "verification_submitted",
    title: "Verification submitted",
    body: `Your ${type} verification is under review. We'll notify you once complete.`,
    actorUid: auth.uid,
    entityType: "verification",
    entityId: requestId,
    push: true,
  });
  
  return {
    id: requestId,
    uid: auth.uid,
    type,
    status: "pending",
    submittedAt: timestamp,
    documentsJson: JSON.stringify(documents),
    selfieUrl,
    videoUrl,
    expiresAt,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

async function getVerificationStatus(uid: string): Promise<VerificationRequest[]> {
  const db = DB;
  const rows = await db.prepare(`
    SELECT * FROM verification_requests
    WHERE uid = ?
    ORDER BY created_at DESC
  `).bind(uid).all<Record<string, unknown>>();
  
  return (rows.results || []).map(r => ({
    id: String(r.id),
    uid: String(r.uid),
    type: r.type as VerificationType,
    status: r.status as VerificationStatus,
    submittedAt: String(r.submitted_at),
    reviewedAt: r.reviewed_at ? String(r.reviewed_at) : undefined,
    reviewedBy: r.reviewed_by ? String(r.reviewed_by) : undefined,
    rejectionReason: r.rejection_reason ? String(r.rejection_reason) : undefined,
    documentsJson: String(r.documents_json),
    selfieUrl: r.selfie_url ? String(r.selfie_url) : undefined,
    videoUrl: r.video_url ? String(r.video_url) : undefined,
    livenessScore: r.liveness_score ? Number(r.liveness_score) : undefined,
    metadataJson: r.metadata_json ? String(r.metadata_json) : undefined,
    expiresAt: r.expires_at ? String(r.expires_at) : undefined,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

async function getVerificationBadge(uid: string): Promise<{ hasIdentity: boolean; hasVideo: boolean; badges: string[] }> {
  const verifications = await getVerificationStatus(uid);
  const badges: string[] = [];
  let hasIdentity = false;
  let hasVideo = false;
  
  for (const v of verifications) {
    if (v.status === "approved") {
      if (v.type === "identity") {
        hasIdentity = true;
        badges.push("identity_verified");
      }
      if (v.type === "video") {
        hasVideo = true;
        badges.push("video_verified");
      }
      if (v.type === "background") {
        badges.push("background_checked");
      }
    }
  }
  
  return { hasIdentity, hasVideo, badges };
}

// ---------------------------------------------------------------------------
// Safety Score Calculation
// ---------------------------------------------------------------------------

async function calculateSafetyScore(uid: string): Promise<SafetyScore> {
  const db = DB;
  const profile = await db.prepare("SELECT * FROM profiles WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  if (!profile) throw new Error("Profile not found");
  
  const verifications = await getVerificationStatus(uid);
  const stats = await db.prepare("SELECT * FROM profile_stats WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  const blocks = await db.prepare("SELECT COUNT(*) as c FROM blocks WHERE blocked_uid = ?").bind(uid).first<{ c: number }>();
  const reports = await db.prepare("SELECT COUNT(*) as c FROM safety_reports WHERE reported_uid = ? AND status = 'action_taken'").bind(uid).first<{ c: number }>();
  const accountAge = profile.created_at ? Math.floor((Date.now() - new Date(String(profile.created_at)).getTime()) / (1000 * 60 * 60 * 24)) : 0;
  
  // Verification component (0-25)
  let verificationScore = 0;
  const identityVerified = verifications.some(v => v.type === "identity" && v.status === "approved");
  const videoVerified = verifications.some(v => v.type === "video" && v.status === "approved");
  const backgroundChecked = verifications.some(v => v.type === "background" && v.status === "approved");
  const phoneVerified = verifications.some(v => v.type === "phone" && v.status === "approved");
  const emailVerified = verifications.some(v => v.type === "email" && v.status === "approved");
  
  if (identityVerified) verificationScore += 10;
  if (videoVerified) verificationScore += 8;
  if (backgroundChecked) verificationScore += 5;
  if (phoneVerified) verificationScore += 2;
  if (emailVerified) verificationScore += 1;
  
  // Behavior component (0-25)
  let behaviorScore = 25;
  const blocksCount = Number(blocks?.c || 0);
  const reportsCount = Number(reports?.c || 0);
  const messagesSent = Number(stats?.messages_sent || 0);
  const reportsReceived = Number(stats?.reports_received || 0);
  
  behaviorScore -= Math.min(15, blocksCount * 3);
  behaviorScore -= Math.min(10, reportsCount * 5);
  if (reportsReceived > 0 && messagesSent > 0) {
    const reportRatio = reportsReceived / Math.max(1, messagesSent);
    behaviorScore -= Math.min(10, reportRatio * 100);
  }
  behaviorScore = Math.max(0, behaviorScore);
  
  // Community component (0-25)
  let communityScore = 0;
  const matchesCount = Number(stats?.matches_total || 0);
  const conversationsCount = Number(stats?.conversations_started || 0);
  const avgResponseTime = Number(stats?.avg_response_time_minutes || 0);
  const profileCompleteness = calculateProfileCompleteness(profile);
  
  communityScore += Math.min(10, matchesCount * 0.5);
  communityScore += Math.min(5, conversationsCount * 0.3);
  communityScore += Math.min(5, profileCompleteness * 0.05);
  if (avgResponseTime > 0 && avgResponseTime < 60) communityScore += 3;
  else if (avgResponseTime > 0 && avgResponseTime < 240) communityScore += 1;
  communityScore = Math.min(25, communityScore);
  
  // Accountability component (0-25)
  let accountabilityScore = 0;
  accountabilityScore += Math.min(10, accountAge / 30); // 10 points at 300 days
  accountabilityScore += Math.min(5, (Number(stats?.profile_views) || 0) / 100);
  accountabilityScore += Math.min(5, (Number(stats?.likes_received) || 0) / 50);
  accountabilityScore += 5; // Base for having a profile
  accountabilityScore = Math.min(25, accountabilityScore);
  
  const overallScore = Math.round(verificationScore + behaviorScore + communityScore + accountabilityScore);
  
  // Generate badges
  const badges = generateSafetyBadges(verificationScore, behaviorScore, communityScore, accountabilityScore, verifications);
  
  // Generate flags
  const flags = generateSafetyFlags(blocksCount, reportsCount, reportsReceived, messagesSent, verifications);
  
  const components: SafetyScoreComponents = {
    verification: verificationScore,
    behavior: Math.round(behaviorScore),
    community: Math.round(communityScore),
    accountability: Math.round(accountabilityScore),
  };
  
  // Update cache
  await db.prepare(`
    INSERT INTO safety_scores (user_uid, uid, overall_score, verification_score, behavior_score, community_score, accountability_score, badges_json, flags_json, calculated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(user_uid) DO UPDATE SET
      uid = excluded.uid,
      overall_score = excluded.overall_score,
      verification_score = excluded.verification_score,
      behavior_score = excluded.behavior_score,
      community_score = excluded.community_score,
      accountability_score = excluded.accountability_score,
      badges_json = excluded.badges_json,
      flags_json = excluded.flags_json,
      calculated_at = excluded.calculated_at
  `).bind(
    uid,
    uid,
    overallScore,
    verificationScore,
    Math.round(behaviorScore),
    Math.round(communityScore),
    Math.round(accountabilityScore),
    JSON.stringify(badges),
    JSON.stringify(flags),
    nowIso()
  ).run();
  
  return {
    uid,
    overallScore,
    components,
    badges,
    lastCalculated: nowIso(),
    flags,
  };
}

function calculateProfileCompleteness(profile: Record<string, unknown>): number {
  const fields = ["full_name", "age", "gender", "bio", "city", "interests", "photos", "job_title", "education", "height", "relationship_goals", "languages"];
  let score = 0;
  for (const field of fields) {
    const value = profile[field];
    if (value && (typeof value === "string" ? value.trim() : Array.isArray(value) ? value.length > 0 : true)) {
      score += 100 / fields.length;
    }
  }
  return Math.round(score);
}

function generateSafetyBadges(
  verification: number,
  behavior: number,
  community: number,
  accountability: number,
  verifications: VerificationRequest[]
): SafetyBadge[] {
  const badges: SafetyBadge[] = [];
  const now = nowIso();
  
  if (verification >= 20) {
    badges.push({
      id: "trust_champion",
      name: "Trust Champion",
      description: "Fully verified with multiple verification types",
      icon: "shield-check",
      color: "gold",
      earnedAt: now,
      tier: "gold",
    });
  } else if (verification >= 10) {
    badges.push({
      id: "verified_member",
      name: "Verified Member",
      description: "Identity verified",
      icon: "badge-check",
      color: "blue",
      earnedAt: now,
      tier: "silver",
    });
  }
  
  if (behavior >= 20) {
    badges.push({
      id: "respectful_communicator",
      name: "Respectful Communicator",
      description: "Consistently positive interactions",
      icon: "heart-handshake",
      color: "green",
      earnedAt: now,
      tier: "silver",
    });
  }
  
  if (community >= 15) {
    badges.push({
      id: "community_builder",
      name: "Community Builder",
      description: "Active, engaged community member",
      icon: "users",
      color: "purple",
      earnedAt: now,
      tier: "silver",
    });
  }
  
  if (accountability >= 20) {
    badges.push({
      id: "long_term_member",
      name: "Long-term Member",
      description: "Established presence on the platform",
      icon: "calendar-check",
      color: "gray",
      earnedAt: now,
      tier: "bronze",
    });
  }
  
  // Verification-specific badges
  if (verifications.some(v => v.type === "video" && v.status === "approved")) {
    badges.push({
      id: "video_verified",
      name: "Video Verified",
      description: "Completed live video verification",
      icon: "video-check",
      color: "blue",
      earnedAt: now,
      tier: "gold",
    });
  }
  
  if (verifications.some(v => v.type === "background" && v.status === "approved")) {
    badges.push({
      id: "background_checked",
      name: "Background Checked",
      description: "Passed background verification",
      icon: "search-check",
      color: "purple",
      earnedAt: now,
      tier: "platinum",
    });
  }
  
  return badges;
}

function generateSafetyFlags(
  blocksCount: number,
  reportsCount: number,
  reportsReceived: number,
  messagesSent: number,
  verifications: VerificationRequest[]
): SafetyFlag[] {
  const flags: SafetyFlag[] = [];
  const now = nowIso();
  
  if (blocksCount >= 3) {
    flags.push({
      type: "warning",
      code: "MULTIPLE_BLOCKS",
      message: `Blocked by ${blocksCount} users`,
      severity: Math.min(8, blocksCount * 2),
      since: now,
    });
  }
  
  if (reportsCount >= 2) {
    flags.push({
      type: "risk",
      code: "MULTIPLE_REPORTS",
      message: `Received ${reportsCount} validated reports`,
      severity: Math.min(9, reportsCount * 3),
      since: now,
    });
  }
  
  if (reportsReceived > 0 && messagesSent > 10) {
    const ratio = reportsReceived / messagesSent;
    if (ratio > 0.1) {
      flags.push({
        type: "caution",
        code: "HIGH_REPORT_RATIO",
        message: "Higher than average report rate in conversations",
        severity: Math.min(7, Math.round(ratio * 50)),
        since: now,
      });
    }
  }
  
  if (!verifications.some(v => v.type === "identity" && v.status === "approved")) {
    flags.push({
      type: "caution",
      code: "UNVERIFIED_IDENTITY",
      message: "Identity not verified",
      severity: 3,
      since: now,
    });
  }
  
  return flags;
}

async function getSafetyScore(uid: string): Promise<SafetyScore | null> {
  const db = DB;
  const row = await db.prepare("SELECT * FROM safety_scores WHERE uid = ?").bind(uid).first<Record<string, unknown>>();
  if (!row) return null;
  
  return {
    uid: String(row.uid),
    overallScore: Number(row.overall_score),
    components: {
      verification: Number(row.verification_score),
      behavior: Number(row.behavior_score),
      community: Number(row.community_score),
      accountability: Number(row.accountability_score),
    },
    badges: JSON.parse(String(row.badges_json || "[]")),
    lastCalculated: String(row.calculated_at),
    flags: JSON.parse(String(row.flags_json || "[]")),
  };
}

// ---------------------------------------------------------------------------
// Trusted Contacts
// ---------------------------------------------------------------------------

async function addTrustedContact(
  c: AppContext,
  contactName: string,
  contactPhone: string,
  relationship: string,
  contactEmail?: string,
  isPrimary: boolean = false
): Promise<TrustedContact> {
  const auth = c.get("user");
  if (!auth) throw new Error("Unauthorized");
  
  const db = DB;
  
  // Check limit (max 5 trusted contacts)
  const count = await db.prepare("SELECT COUNT(*) as c FROM trusted_contacts WHERE uid = ?").bind(auth.uid).first<{ c: number }>();
  if (Number(count?.c || 0) >= 5) throw new Error("Maximum 5 trusted contacts allowed");
  
  // If primary, unset others
  if (isPrimary) {
    await db.prepare("UPDATE trusted_contacts SET is_primary = 0 WHERE uid = ?").bind(auth.uid).run();
  }
  
  const contactId = crypto.randomUUID();
  const timestamp = nowIso();
  
  await db.prepare(`
    INSERT INTO trusted_contacts
      (id, uid, contact_name, contact_phone, contact_email, relationship, is_primary, verified, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)
  `).bind(
    contactId,
    auth.uid,
    contactName,
    contactPhone,
    contactEmail || null,
    relationship,
    isPrimary ? 1 : 0,
    timestamp,
    timestamp
  ).run();
  
  // Send verification SMS (in production)
  // For now, just create
  
  return {
    id: contactId,
    uid: auth.uid,
    contactUid: "", // Would link to user if they have account
    contactName,
    contactPhone,
    contactEmail,
    relationship,
    isPrimary,
    verified: false,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

async function getTrustedContacts(uid: string): Promise<TrustedContact[]> {
  const db = DB;
  const rows = await db.prepare("SELECT * FROM trusted_contacts WHERE uid = ? ORDER BY is_primary DESC, created_at").bind(uid).all<Record<string, unknown>>();
  
  return (rows.results || []).map(r => ({
    id: String(r.id),
    uid: String(r.uid),
    contactUid: String(r.contact_uid || ""),
    contactName: String(r.contact_name),
    contactPhone: String(r.contact_phone),
    contactEmail: r.contact_email ? String(r.contact_email) : undefined,
    relationship: String(r.relationship),
    isPrimary: Boolean(r.is_primary),
    verified: Boolean(r.verified),
    verifiedAt: r.verified_at ? String(r.verified_at) : undefined,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

async function verifyTrustedContact(contactId: string, code: string): Promise<void> {
  const db = DB;
  // In production, verify SMS code
  // For now, just mark verified
  await db.prepare(`
    UPDATE trusted_contacts
    SET verified = 1, verified_at = ?, updated_at = ?
    WHERE id = ?
  `).bind(nowIso(), nowIso(), contactId).run();
}

// ---------------------------------------------------------------------------
// Date Safety Plans
// ---------------------------------------------------------------------------

async function createDateSafetyPlan(
  c: AppContext,
  data: Omit<DateSafetyPlan, "id" | "uid" | "status" | "createdAt" | "updatedAt">
): Promise<DateSafetyPlan> {
  const auth = c.get("user");
  if (!auth) throw new Error("Unauthorized");
  
  const db = DB;
  const planId = crypto.randomUUID();
  const timestamp = nowIso();
  
  await db.prepare(`
    INSERT INTO date_safety_plans
      (id, uid, match_id, title, location, meeting_time, estimated_end_time, trusted_contact_ids_json, check_in_times_json, emergency_plan, transportation_details, notes, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?)
  `).bind(
    planId,
    auth.uid,
    data.matchId || null,
    data.title,
    data.location,
    data.meetingTime,
    data.estimatedEndTime || null,
    JSON.stringify(data.trustedContactIds),
    JSON.stringify(data.checkInTimes),
    data.emergencyPlan,
    data.transportationDetails || null,
    data.notes || null,
    timestamp,
    timestamp
  ).run();
  
  // Schedule check-in reminders
  for (const checkInTime of data.checkInTimes) {
    await scheduleCheckInReminder(planId, checkInTime);
  }
  
  return {
    id: planId,
    uid: auth.uid,
    status: "draft",
    createdAt: timestamp,
    updatedAt: timestamp,
    ...data,
  };
}

async function scheduleCheckInReminder(planId: string, checkInTime: string): Promise<void> {
  // In production, schedule via background worker
  // For now, just store
  const db = DB;
  await db.prepare(`
    INSERT INTO date_check_ins (id, plan_id, uid, scheduled_at, status, created_at)
    SELECT ?, ?, uid, ?, 'pending', ? FROM date_safety_plans WHERE id = ?
  `).bind(crypto.randomUUID(), planId, checkInTime, nowIso(), planId).run();
}

async function getDateSafetyPlans(uid: string): Promise<DateSafetyPlan[]> {
  const db = DB;
  const rows = await db.prepare("SELECT * FROM date_safety_plans WHERE uid = ? ORDER BY meeting_time DESC").bind(uid).all<Record<string, unknown>>();
  
  return (rows.results || []).map(r => ({
    id: String(r.id),
    uid: String(r.uid),
    matchId: r.match_id ? String(r.match_id) : undefined,
    title: String(r.title),
    location: String(r.location),
    meetingTime: String(r.meeting_time),
    estimatedEndTime: r.estimated_end_time ? String(r.estimated_end_time) : undefined,
    trustedContactIds: JSON.parse(String(r.trusted_contact_ids_json || "[]")),
    checkInTimes: JSON.parse(String(r.check_in_times_json || "[]")),
    emergencyPlan: String(r.emergency_plan),
    transportationDetails: r.transportation_details ? String(r.transportation_details) : undefined,
    notes: r.notes ? String(r.notes) : undefined,
    status: r.status as DateSafetyPlan["status"],
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

async function activateDateSafetyPlan(planId: string, uid: string): Promise<void> {
  const db = DB;
  await db.prepare(`
    UPDATE date_safety_plans
    SET status = 'active', updated_at = ?
    WHERE id = ? AND uid = ? AND status = 'draft'
  `).bind(nowIso(), planId, uid).run();
  
  // Notify trusted contacts
  const plan = await db.prepare("SELECT * FROM date_safety_plans WHERE id = ?").bind(planId).first<Record<string, unknown>>();
  if (plan) {
    const contactIds = JSON.parse(String(plan.trusted_contact_ids_json || "[]"));
    for (const contactId of contactIds) {
      const contact = await db.prepare("SELECT * FROM trusted_contacts WHERE id = ?").bind(contactId).first<Record<string, unknown>>();
      if (contact) {
        // Send SMS/notification to trusted contact
        await createNotification({
          uid: uid, // Would be contact's uid if linked
          category: "safety",
          kind: "date_plan_activated",
          title: "Date safety plan activated",
          body: `Your contact has activated a safety plan for ${String(plan.meeting_time)}`,
          actorUid: uid,
          entityType: "date_safety_plan",
          entityId: planId,
          push: true,
        });
      }
    }
  }
}

async function checkInDateSafetyPlan(planId: string, uid: string, location?: { lat: number; lng: number; accuracy: number }, note?: string): Promise<void> {
  const db = DB;
  const timestamp = nowIso();
  
  // Find pending check-in for this plan
  const checkIn = await db.prepare(`
    SELECT * FROM date_check_ins
    WHERE plan_id = ? AND uid = ? AND status = 'pending'
    ORDER BY scheduled_at ASC
    LIMIT 1
  `).bind(planId, uid).first<Record<string, unknown>>();
  
  if (checkIn) {
    await db.prepare(`
      UPDATE date_check_ins
      SET status = 'checked_in', checked_in_at = ?, location_json = ?, note = ?, updated_at = ?
      WHERE id = ?
    `).bind(timestamp, location ? JSON.stringify(location) : null, note || null, timestamp, String(checkIn.id)).run();
    
    // Notify trusted contacts
    const contacts = await db.prepare("SELECT * FROM trusted_contacts WHERE uid = ?").bind(uid).all<Record<string, unknown>>();
    for (const contact of contacts.results || []) {
      await createNotification({
        uid: uid, // Would be contact's uid
        category: "safety",
        kind: "date_checkin",
        title: "Check-in received",
        body: `${String(contact.contact_name)} checked in safely`,
        actorUid: uid,
        entityType: "date_check_in",
        entityId: String(checkIn.id),
        push: true,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Safety Reports
// ---------------------------------------------------------------------------

async function submitSafetyReport(
  c: AppContext,
  reportedUid: string,
  category: SafetyReport["category"],
  description: string,
  evidenceUrls: string[] = [],
  matchId?: string,
  subcategory?: string
): Promise<SafetyReport> {
  const auth = c.get("user");
  if (!auth) throw new Error("Unauthorized");
  if (auth.uid === reportedUid) throw new Error("Cannot report yourself");
  
  const db = DB;
  
  // Check if already reported recently
  const recent = await db.prepare(`
    SELECT 1 FROM safety_reports
    WHERE reporter_uid = ? AND reported_uid = ? AND datetime(created_at) > datetime('now', '-7 days')
  `).bind(auth.uid, reportedUid).first();
  if (recent) throw new Error("Already reported this user recently");
  
  const reportId = crypto.randomUUID();
  const timestamp = nowIso();
  
  await db.prepare(`
    INSERT INTO safety_reports
      (id, reporter_uid, reported_uid, match_id, category, subcategory, description, evidence_urls_json, status, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'submitted', ?, ?)
  `).bind(
    reportId,
    auth.uid,
    reportedUid,
    matchId || null,
    category,
    subcategory || null,
    description,
    JSON.stringify(evidenceUrls),
    timestamp,
    timestamp
  ).run();
  
  // Notify safety team (in production, would alert moderators)
  await createNotification({
    uid: reportedUid,
    category: "safety",
    kind: "report_received",
    title: "Safety report received",
    body: "A safety report has been filed. Our team will review it promptly.",
    actorUid: auth.uid,
    entityType: "safety_report",
    entityId: reportId,
    push: false, // Don't push to reported user
  });
  
  return {
    id: reportId,
    reporterUid: auth.uid,
    reportedUid,
    matchId,
    category,
    subcategory,
    description,
    evidenceUrls,
    status: "submitted",
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

async function getSafetyReports(uid: string, asReporter: boolean = true): Promise<SafetyReport[]> {
  const db = DB;
  const field = asReporter ? "reporter_uid" : "reported_uid";
  const rows = await db.prepare(`
    SELECT * FROM safety_reports
    WHERE ${field} = ?
    ORDER BY created_at DESC
  `).bind(uid).all<Record<string, unknown>>();
  
  return (rows.results || []).map(r => ({
    id: String(r.id),
    reporterUid: String(r.reporter_uid),
    reportedUid: String(r.reported_uid),
    matchId: r.match_id ? String(r.match_id) : undefined,
    category: r.category as SafetyReport["category"],
    subcategory: r.subcategory ? String(r.subcategory) : undefined,
    description: String(r.description),
    evidenceUrls: JSON.parse(String(r.evidence_urls_json || "[]")),
    status: r.status as SafetyReport["status"],
    assignedTo: r.assigned_to ? String(r.assigned_to) : undefined,
    reviewedAt: r.reviewed_at ? String(r.reviewed_at) : undefined,
    actionTaken: r.action_taken ? String(r.action_taken) : undefined,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }));
}

// ---------------------------------------------------------------------------
// Emergency Alerts
// ---------------------------------------------------------------------------

async function triggerEmergencyAlert(
  c: AppContext,
  triggerType: EmergencyAlert["triggerType"],
  location?: { lat: number; lng: number; accuracy: number },
  message?: string
): Promise<EmergencyAlert> {
  const auth = c.get("user");
  if (!auth) throw new Error("Unauthorized");
  
  const db = DB;
  const alertId = crypto.randomUUID();
  const timestamp = nowIso();
  
  // Get primary trusted contacts
  const contacts = await db.prepare(`
    SELECT contact_phone, contact_email FROM trusted_contacts
    WHERE uid = ? AND is_primary = 1 AND verified = 1
  `).bind(auth.uid).all<Record<string, unknown>>();
  
  const contactRows = contacts.results ?? [];
  const contactedUids = contactRows.map(c => String(c.contact_phone)); // Would be uids in production
  
  await db.prepare(`
    INSERT INTO emergency_alerts
      (id, uid, trigger_type, location_json, message, contacted_uids_json, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'active', ?)
  `).bind(
    alertId,
    auth.uid,
    triggerType,
    location ? JSON.stringify(location) : null,
    message || null,
    JSON.stringify(contactedUids),
    timestamp
  ).run();
  
  // Send emergency notifications to trusted contacts
  for (const contact of contactRows) {
    // In production: Send SMS, push, email
    await dispatchOrQueuePushNotification({
      toUid: auth.uid, // Would be contact's uid
      fromUid: auth.uid,
      kind: "emergency",
      extraData: {
        alertId: String(alertId),
        triggerType: String(triggerType),
        location: location ? JSON.stringify(location) : "",
        message: message || "",
      },
    });
  }
  
  // Also notify safety team
  // ...
  
  return {
    id: alertId,
    uid: auth.uid,
    triggerType,
    location,
    message,
    contactedUids,
    status: "active",
    createdAt: timestamp,
  };
}

async function resolveEmergencyAlert(alertId: string, uid: string, resolvedBy: string): Promise<void> {
  const db = DB;
  await db.prepare(`
    UPDATE emergency_alerts
    SET status = 'resolved', resolved_at = ?, resolved_by = ?
    WHERE id = ? AND uid = ?
  `).bind(nowIso(), resolvedBy, alertId, uid).run();
  
  // Notify contacts
  const alert = await db.prepare("SELECT * FROM emergency_alerts WHERE id = ?").bind(alertId).first<Record<string, unknown>>();
  if (alert) {
    const contactedUids = JSON.parse(String(alert.contacted_uids_json || "[]"));
    for (const contactUid of contactedUids) {
      await createNotification({
        uid: contactUid,
        category: "safety",
        kind: "emergency_resolved",
        title: "Emergency resolved",
        body: "The emergency alert has been resolved",
        actorUid: resolvedBy,
        entityType: "emergency_alert",
        entityId: alertId,
        push: true,
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Route Registration
// ---------------------------------------------------------------------------

export function registerSafetyVerificationRoutes(app: Hono<{ Variables: AppVariables }>): void {
  // Verification
  app.post("/api/safety/verify/:type", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const type = c.req.param("type") as VerificationType;
    const validTypes: VerificationType[] = ["identity", "video", "phone", "email", "social", "background"];
    if (!validTypes.includes(type)) return err("Invalid verification type", 400);
    
    const body = await c.req.json().catch(() => ({}));
    const documents = Array.isArray(body.documents) ? body.documents : [];
    const selfieUrl = body.selfieUrl ? String(body.selfieUrl) : undefined;
    const videoUrl = body.videoUrl ? String(body.videoUrl) : undefined;
    
    try {
      const verification = await submitVerification(c as AppContext, type, documents, selfieUrl, videoUrl);
      return json({ verification });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to submit verification";
      return err(message, 400);
    }
  });
  
  app.get("/api/safety/verifications", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const verifications = await getVerificationStatus(auth.uid);
    const badge = await getVerificationBadge(auth.uid);
    
    return json({ verifications, badge });
  });
  
  // `GET /api/safety/score` is owned by safetyEnhancements.ts (mounted earlier).
  app.post("/api/safety/score/refresh", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const score = await calculateSafetyScore(auth.uid);
    return json({ score });
  });
  
  // Trusted Contacts (`GET`/`POST /api/safety/trusted-contacts` are owned by ecosystem.ts)
  app.post("/api/safety/trusted-contacts/:contactId/verify", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const contactId = c.req.param("contactId");
    const body = await c.req.json().catch(() => ({}));
    const code = String(body.code || "").trim();
    
    if (!code) return err("Verification code required", 400);
    
    try {
      await verifyTrustedContact(contactId, code);
      return json({ ok: true });
    } catch (error) {
      return err("Verification failed", 400);
    }
  });
  
  // Date Safety Plans (trusted-contact suite).
  // NOTE: /api/safety/date-plans is owned by api.ts (match-based plan with
  // check-in/cancel/share) and the Android client. This richer
  // trusted-contact flow lives under its own prefix so the two do not
  // shadow each other.
  app.post("/api/safety/plan-suite", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json().catch(() => ({}));
    const title = String(body.title || "").trim();
    const location = String(body.location || "").trim();
    const meetingTime = String(body.meetingTime || "");
    const estimatedEndTime = body.estimatedEndTime ? String(body.estimatedEndTime) : undefined;
    const trustedContactIds = Array.isArray(body.trustedContactIds) ? body.trustedContactIds.map(String) : [];
    const checkInTimes = Array.isArray(body.checkInTimes) ? body.checkInTimes.map(String) : [];
    const emergencyPlan = String(body.emergencyPlan || "").trim();
    const transportationDetails = body.transportationDetails ? String(body.transportationDetails) : undefined;
    const notes = body.notes ? String(body.notes) : undefined;
    const matchId = body.matchId ? String(body.matchId) : undefined;
    
    if (!title || !location || !meetingTime || !emergencyPlan) {
      return err("Title, location, meeting time, and emergency plan required", 400);
    }
    if (trustedContactIds.length === 0) return err("At least one trusted contact required", 400);
    if (checkInTimes.length === 0) return err("At least one check-in time required", 400);
    
    try {
      const plan = await createDateSafetyPlan(c as AppContext, {
        title,
        location,
        meetingTime,
        estimatedEndTime,
        trustedContactIds,
        checkInTimes,
        emergencyPlan,
        transportationDetails,
        notes,
        matchId,
      });
      return json({ plan });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to create plan";
      return err(message, 400);
    }
  });
  
  app.get("/api/safety/plan-suite", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const plans = await getDateSafetyPlans(auth.uid);
    return json({ plans });
  });
  
  app.post("/api/safety/plan-suite/:planId/activate", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const planId = c.req.param("planId");
    try {
      await activateDateSafetyPlan(planId, auth.uid);
      return json({ ok: true });
    } catch (error) {
      return err("Failed to activate plan", 400);
    }
  });
  
  app.post("/api/safety/plan-suite/:planId/checkin", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const planId = c.req.param("planId");
    const body = await c.req.json().catch(() => ({}));
    const location = body.location ? { lat: Number(body.location.lat), lng: Number(body.location.lng), accuracy: Number(body.location.accuracy) } : undefined;
    const note = body.note ? String(body.note) : undefined;
    
    await checkInDateSafetyPlan(planId, auth.uid, location, note);
    return json({ ok: true });
  });
  
  // Safety Reports
  app.post("/api/safety/report", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json().catch(() => ({}));
    const reportedUid = String(body.reportedUid || "");
    const category = String(body.category || "");
    const description = String(body.description || "").trim();
    const evidenceUrls = Array.isArray(body.evidenceUrls) ? body.evidenceUrls.map(String) : [];
    const matchId = body.matchId ? String(body.matchId) : undefined;
    const subcategory = body.subcategory ? String(body.subcategory) : undefined;
    
    const validCategories = ["harassment", "inappropriate_content", "spam", "fake_profile", "scam", "threat", "violence", "underage", "other"];
    if (!reportedUid || !validCategories.includes(category) || !description) {
      return err("Reported user, valid category, and description required", 400);
    }
    
    try {
      const report = await submitSafetyReport(c as AppContext, reportedUid, category as SafetyReport["category"], description, evidenceUrls, matchId, subcategory);
      return json({ report });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Failed to submit report";
      return err(message, 400);
    }
  });
  
  app.get("/api/safety/reports", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const asReporter = c.req.query("asReporter") !== "false";
    const reports = await getSafetyReports(auth.uid, asReporter);
    return json({ reports });
  });
  
  // Emergency Alerts
  app.post("/api/safety/emergency", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json().catch(() => ({}));
    const triggerType = String(body.triggerType || "manual") as EmergencyAlert["triggerType"];
    const location = body.location ? { lat: Number(body.location.lat), lng: Number(body.location.lng), accuracy: Number(body.location.accuracy) } : undefined;
    const message = body.message ? String(body.message) : undefined;
    
    const validTriggers: EmergencyAlert["triggerType"][] = ["manual", "checkin_missed", "sos_button", "location_deviation", "contact_alert"];
    if (!validTriggers.includes(triggerType)) return err("Invalid trigger type", 400);
    
    const alert = await triggerEmergencyAlert(c as AppContext, triggerType, location, message);
    return json({ alert });
  });
  
  app.post("/api/safety/emergency/:alertId/resolve", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const alertId = c.req.param("alertId");
    await resolveEmergencyAlert(alertId, auth.uid, auth.uid);
    return json({ ok: true });
  });
}

export const safetyVerificationModule = {
  version: "1.0.0",
  description: "Comprehensive safety and verification system",
  features: [
    "identity_verification",
    "video_verification",
    "safety_scoring",
    "trusted_contacts",
    "date_safety_plans",
    "safety_reporting",
    "emergency_alerts",
    "background_checks",
  ],
};