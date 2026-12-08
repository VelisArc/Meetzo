/**
 * Advanced Safety & Trust Layer System
 * 
 * Features:
 * - Multi-level identity verification (government ID, video selfie, social proof)
 * - Background check integration (criminal, sex offender, identity)
 * - Real-time content moderation (AI + human review)
 * - Behavioral anomaly detection (ML-based)
 * - Crisis detection & intervention (suicide, self-harm, domestic violence)
 * - Stalking & harassment prevention
 * - Catfish detection (reverse image search, consistency checks)
 * - Safe meeting protocols (location sharing, check-ins, emergency contacts)
 * - Reporting & escalation system
 * - Trust scores & reputation system
 * - Privacy-preserving safety features
 * - Compliance: GDPR, CCPA, COPPA, age verification
 * - Law enforcement liaison portal
 * - Safety education & resources
 * - Insurance & liability management
 */

import { config } from "../config.js";
import { getDB } from "./env.js";
import { nowIso } from "../shared/common.js";
import { v4 as uuidv4 } from "uuid";

// ============================================================================
// Types & Interfaces
// ============================================================================

export type VerificationLevel = 
  | "none" 
  | "email" 
  | "phone" 
  | "social" 
  | "government_id" 
  | "video_selfie" 
  | "background_check" 
  | "enhanced" 
  | "maximum";

export type VerificationStatus = 
  | "not_started" 
  | "pending" 
  | "in_review" 
  | "approved" 
  | "rejected" 
  | "manual_review"
  | "expired" 
  | "revoked";

export type SafetyReportType = 
  | "harassment" 
  | "stalking" 
  | "inappropriate_content" 
  | "fake_profile" 
  | "scam" 
  | "underage" 
  | "violence_threat" 
  | "self_harm" 
  | "domestic_violence" 
  | "sexual_assault" 
  | "drug_activity" 
  | "spam" 
  | "other";

export type ReportStatus = 
  | "submitted" 
  | "triaged" 
  | "investigating" 
  | "action_taken" 
  | "resolved" 
  | "dismissed" 
  | "escalated";

export type ModerationAction = 
  | "warning" 
  | "content_removal" 
  | "temporary_mute" 
  | "temporary_ban" 
  | "permanent_ban" 
  | "account_suspension" 
  | "verification_revoked" 
  | "feature_restriction" 
  | "law_enforcement_referral" 
  | "crisis_intervention" 
  | "no_action";

export type CrisisType = 
  | "suicide_risk" 
  | "self_harm" 
  | "domestic_violence" 
  | "sexual_assault" 
  | "stalking" 
  | "immediate_danger" 
  | "mental_health_crisis";

export type TrustFactor = 
  | "verification_level" 
  | "account_age" 
  | "activity_consistency" 
  | "report_history" 
  | "positive_interactions" 
  | "profile_completeness" 
  | "social_proof" 
  | "behavioral_consistency" 
  | "payment_history" 
  | "community_standing";

export interface IdentityVerification {
  id: string;
  userId: string;
  level: VerificationLevel;
  status: VerificationStatus;
  documents: VerificationDocument[];
  checks: VerificationCheck[];
  score: number; // 0-100
  expiresAt?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  rejectionReason?: string;
  metadata: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface VerificationDocument {
  id: string;
  type: "government_id" | "passport" | "drivers_license" | "selfie" | "video_selfie" | "utility_bill" | "bank_statement";
  fileUrl: string;
  fileHash: string;
  mimeType: string;
  sizeBytes: number;
  extractedData?: Record<string, any>;
  ocrConfidence?: number;
  faceMatchScore?: number;
  livenessScore?: number;
  status: "uploaded" | "processing" | "verified" | "rejected";
  uploadedAt: string;
  processedAt?: string;
}

export interface VerificationCheck {
  id: string;
  type: "document_authenticity" | "face_match" | "liveness" | "age_verification" | "address_verification" | "sanctions_screening" | "pep_screening" | "adverse_media" | "identity_consistency";
  provider: string; // "internal" | "jumio" | "onfido" | "veriff" | "stripe_identity" | "persona" | "berbix"
  status: "pending" | "passed" | "failed" | "manual_review";
  score?: number; // 0-100
  details: Record<string, any>;
  startedAt: string;
  completedAt?: string;
}

export interface BackgroundCheck {
  id: string;
  userId: string;
  status: "pending" | "in_progress" | "completed" | "failed" | "expired";
  provider: string; // "checkr" | "goodhire" | "sterling" | "first_advantage" | "internal"
  checkTypes: BackgroundCheckType[];
  results: BackgroundCheckResult[];
  overallStatus: "clear" | "review" | "adverse";
  reportUrl?: string;
  expiresAt: string;
  createdAt: string;
  updatedAt: string;
}

export type BackgroundCheckType = 
  | "criminal_national" 
  | "criminal_state" 
  | "criminal_county" 
  | "sex_offender" 
  | "terrorist_watchlist" 
  | "global_sanctions" 
  | "identity_verification" 
  | "employment_verification" 
  | "education_verification" 
  | "motor_vehicle" 
  | "credit_check" 
  | "professional_license";

export interface BackgroundCheckResult {
  type: BackgroundCheckType;
  status: "clear" | "record_found" | "error" | "incomplete";
  details: Record<string, any>;
  severity?: "low" | "medium" | "high" | "critical";
  adjudication?: "pass" | "fail" | "review";
}

export interface SafetyReport {
  id: string;
  reporterId: string;
  reportedUserId: string;
  type: SafetyReportType;
  severity: "low" | "medium" | "high" | "critical";
  title: string;
  description: string;
  evidence: ReportEvidence[];
  status: ReportStatus;
  assignedTo?: string; // moderator ID
  triagedAt?: string;
  investigatedAt?: string;
  resolvedAt?: string;
  resolution?: ReportResolution;
  actionsTaken: ModerationAction[];
  metadata: Record<string, any>;
  createdAt: string;
  updatedAt: string;
}

export interface ReportEvidence {
  id: string;
  type: "screenshot" | "message" | "profile" | "image" | "video" | "audio" | "link" | "document" | "witness_statement";
  content: string; // URL or text
  hash?: string;
  metadata: Record<string, any>;
  collectedAt: string;
  verified: boolean;
}

export interface ReportResolution {
  summary: string;
  outcome: "substantiated" | "unsubstantiated" | "insufficient_evidence" | "mutual" | "policy_violation" | "no_violation";
  actions: ModerationAction[];
  reasoning: string;
  appealable: boolean;
  appealDeadline?: string;
}

export interface ModerationCase {
  id: string;
  reportId: string;
  moderatorId: string;
  status: "assigned" | "investigating" | "deliberating" | "decided" | "appealed";
  priority: "low" | "medium" | "high" | "urgent";
  evidenceReviewed: string[]; // evidence IDs
  notes: ModerationNote[];
  decision?: ModerationDecision;
  createdAt: string;
  updatedAt: string;
}

export interface ModerationNote {
  id: string;
  moderatorId: string;
  content: string;
  type: "observation" | "evidence_note" | "legal_note" | "policy_reference" | "colleague_consultation";
  createdAt: string;
}

export interface ModerationDecision {
  actions: ModerationAction[];
  reasoning: string;
  policyReferences: string[];
  severity: "low" | "medium" | "high" | "critical";
  permanentRecord: boolean;
  appealable: boolean;
  decidedBy: string;
  decidedAt: string;
}

export interface CrisisAlert {
  id: string;
  userId: string;
  type: CrisisType;
  severity: "low" | "medium" | "high" | "imminent";
  source: "ai_detection" | "user_report" | "moderator_flag" | "keyword_trigger" | "pattern_analysis" | "third_party";
  triggerData: Record<string, any>;
  status: "detected" | "assessing" | "intervening" | "resolved" | "escalated" | "false_positive";
  interventions: CrisisIntervention[];
  resourcesProvided: CrisisResource[];
  escalatedTo?: string; // crisis line, law enforcement, etc.
  resolvedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface CrisisIntervention {
  id: string;
  type: "automated_message" | "crisis_line_referral" | "safety_plan" | "trusted_contact_notification" | "location_check" | "account_restriction" | "law_enforcement_contact" | "wellness_check";
  status: "pending" | "executed" | "failed" | "declined";
  executedAt?: string;
  details: Record<string, any>;
  outcome?: string;
}

export interface CrisisResource {
  id: string;
  name: string;
  type: "hotline" | "chat" | "text" | "app" | "website" | "local_service" | "emergency";
  contact: string; // phone, URL, etc.
  availability: "24/7" | "business_hours" | "specific_hours";
  languages: string[];
  regions: string[]; // countries/states
  specialties: CrisisType[];
  isVerified: boolean;
}

export interface TrustScore {
  userId: string;
  overallScore: number; // 0-100
  factors: TrustFactorScore[];
  tier: "untrusted" | "basic" | "verified" | "trusted" | "highly_trusted" | "community_pillar";
  percentile: number; // 0-100
  trend: "improving" | "stable" | "declining";
  lastCalculated: string;
  nextCalculation: string;
  restrictions: TrustRestriction[];
}

export interface TrustFactorScore {
  factor: TrustFactor;
  score: number; // 0-100
  weight: number; // 0-1
  contribution: number; // weighted contribution to overall
  details: Record<string, any>;
  lastUpdated: string;
}

export interface TrustRestriction {
  id: string;
  type: "messaging_limit" | "match_limit" | "feature_restriction" | "visibility_reduction" | "verification_required" | "supervision_required";
  severity: "low" | "medium" | "high";
  reason: string;
  expiresAt?: string;
  appealable: boolean;
}

export interface SafeMeetingProtocol {
  id: string;
  userId: string;
  matchId: string;
  meetingId?: string; // date plan ID
  status: "planned" | "active" | "check_in_pending" | "completed" | "cancelled" | "alert_triggered";
  plannedAt: string;
  startedAt?: string;
  endedAt?: string;
  location: SafeLocation;
  checkIns: SafetyCheckIn[];
  emergencyContacts: EmergencyContact[];
  safetyFeatures: MeetingSafetyFeature[];
  alerts: MeetingAlert[];
  createdAt: string;
  updatedAt: string;
}

export interface SafeLocation {
  venueName: string;
  address: string;
  coordinates: { lat: number; lng: number };
  isPublic: boolean;
  hasStaff: boolean;
  lighting: "good" | "adequate" | "poor";
  crowdLevel: "busy" | "moderate" | "quiet";
  safetyRating: number; // 1-5
  nearbyEmergencyServices: string[];
}

export interface SafetyCheckIn {
  id: string;
  scheduledAt: string;
  completedAt?: string;
  method: "app_button" | "sms" | "call" | "location_ping" | "voice_memo";
  status: "pending" | "completed" | "missed" | "alert_triggered";
  userResponse?: string;
  location?: { lat: number; lng: number };
  batteryLevel?: number;
}

export interface EmergencyContact {
  id: string;
  name: string;
  phone: string;
  email?: string;
  relationship: string;
  priority: number;
  notified: boolean;
  notifiedAt?: string;
}

export interface MeetingSafetyFeature {
  feature: "location_sharing" | "scheduled_check_ins" | "emergency_button" | "audio_recording" | "video_verification" | "safe_word" | "decoy_app" | "fake_call";
  enabled: boolean;
  config: Record<string, any>;
}

export interface MeetingAlert {
  id: string;
  type: "check_in_missed" | "location_deviation" | "emergency_button" | "safe_word" | "battery_low" | "contact_unreachable" | "manual_trigger";
  severity: "info" | "warning" | "critical";
  triggeredAt: string;
  acknowledgedAt?: string;
  resolvedAt?: string;
  response: AlertResponse[];
}

export interface AlertResponse {
  id: string;
  responderId: string; // emergency contact, safety team, law enforcement
  type: "call_user" | "call_emergency_contact" | "call_police" | "dispatch_help" | "check_location" | "send_message";
  executedAt: string;
  outcome: string;
}

export interface CatfishDetection {
  id: string;
  userId: string;
  targetUserId: string;
  status: "analyzing" | "completed" | "flagged" | "cleared";
  riskScore: number; // 0-100
  indicators: CatfishIndicator[];
  reverseImageSearch: ReverseImageResult[];
  consistencyChecks: ConsistencyCheck[];
  behavioralAnalysis: BehavioralAnalysis;
  recommendation: "proceed" | "caution" | "verify" | "avoid" | "report";
  createdAt: string;
  updatedAt: string;
}

export interface CatfishIndicator {
  type: "stolen_photos" | "inconsistent_details" | "avoid_video" | "rush_intimacy" | "money_requests" | "external_links" | "generic_responses" | "timezone_mismatch" | "profile_age_mismatch";
  severity: "low" | "medium" | "high" | "critical";
  evidence: string[];
  confidence: number; // 0-1
}

export interface ReverseImageResult {
  imageUrl: string;
  matchesFound: number;
  sources: ImageSource[];
  confidence: number;
}

export interface ImageSource {
  url: string;
  sourceType: "social_media" | "stock_photos" | "other_dating" | "model_portfolio" | "news" | "other";
  dateFound: string;
  similarity: number; // 0-1
}

export interface ConsistencyCheck {
  check: "age_vs_photos" | "location_vs_timezone" | "job_vs_linkedin" | "education_vs_records" | "story_consistency" | "communication_style";
  passed: boolean;
  details: string;
  confidence: number;
}

export interface BehavioralAnalysis {
  messagePatterns: MessagePatternAnalysis;
  activityPatterns: ActivityPatternAnalysis;
  socialGraphAnomalies: string[];
  riskFactors: string[];
  protectiveFactors: string[];
}

export interface MessagePatternAnalysis {
  responseTimeConsistency: number; // 0-1
  messageLengthVariance: number;
  topicDiversity: number;
  questionRatio: number;
  selfDisclosureProgression: number;
  languageConsistency: number;
  copyPasteIndicators: number;
  botScore: number; // 0-1
}

export interface ActivityPatternAnalysis {
  onlineHoursConsistency: number;
  sessionDurationVariance: number;
  platformUsageConsistency: number;
  multiDeviceConsistency: number;
  vpnProxyIndicators: number;
}

export interface StalkingPrevention {
  id: string;
  victimId: string;
  stalkerId: string;
  status: "monitoring" | "confirmed" | "intervened" | "resolved" | "escalated";
  indicators: StalkingIndicator[];
  riskLevel: "low" | "medium" | "high" | "critical";
  interventions: StalkingIntervention[];
  protectiveOrder?: ProtectiveOrder;
  createdAt: string;
  updatedAt: string;
}

export interface StalkingIndicator {
  type: "excessive_profile_views" | "repeated_messaging_after_block" | "new_accounts_after_block" | "location_tracking" | "social_media_surveillance" | "contacting_friends_family" | "showing_up_uninvited" | "digital_harassment";
  count: number;
  firstDetected: string;
  lastDetected: string;
  evidence: string[];
}

export interface StalkingIntervention {
  id: string;
  type: "account_restriction" | "block_enforcement" | "ip_block" | "device_fingerprint_block" | "legal_notice" | "law_enforcement_referral" | "victim_safety_plan" | "platform_ban";
  executedAt: string;
  executedBy: string;
  outcome: string;
  effective: boolean;
}

export interface ProtectiveOrder {
  id: string;
  caseNumber: string;
  issuedBy: string; // court/jurisdiction
  issuedAt: string;
  expiresAt: string;
  restrictions: string[];
  verified: boolean;
  documentUrl: string;
}

// ============================================================================
// Advanced Safety Engine
// ============================================================================

class AdvancedSafetyEngine {
  private verificationCache: Map<string, IdentityVerification> = new Map(); // userId -> verification
  private backgroundCheckCache: Map<string, BackgroundCheck> = new Map();
  private reportCache: Map<string, SafetyReport> = new Map();
  private moderationCaseCache: Map<string, ModerationCase> = new Map();
  private crisisAlertCache: Map<string, CrisisAlert> = new Map();
  private trustScoreCache: Map<string, TrustScore> = new Map();
  private safeMeetingCache: Map<string, SafeMeetingProtocol> = new Map();
  private catfishCache: Map<string, CatfishDetection> = new Map(); // key: "userId|targetUserId"
  private stalkingCache: Map<string, StalkingPrevention> = new Map(); // key: "victimId|stalkerId"
  private crisisResources: CrisisResource[] = [];

  constructor() {
    this.initializeCrisisResources();
  }

  private initializeCrisisResources(): void {
    this.crisisResources = [
      // US Resources
      { id: "us_988", name: "988 Suicide & Crisis Lifeline", type: "hotline", contact: "988", availability: "24/7", languages: ["en", "es"], regions: ["US"], specialties: ["suicide_risk", "self_harm", "mental_health_crisis"], isVerified: true },
      { id: "us_crisis_text", name: "Crisis Text Line", type: "text", contact: "TEXT HOME TO 741741", availability: "24/7", languages: ["en"], regions: ["US"], specialties: ["suicide_risk", "self_harm", "mental_health_crisis"], isVerified: true },
      { id: "us_dv_hotline", name: "National Domestic Violence Hotline", type: "hotline", contact: "1-800-799-7233", availability: "24/7", languages: ["en", "es", "+200"], regions: ["US"], specialties: ["domestic_violence"], isVerified: true },
      { id: "us_sexual_assault", name: "RAINN Sexual Assault Hotline", type: "hotline", contact: "1-800-656-4673", availability: "24/7", languages: ["en", "es"], regions: ["US"], specialties: ["sexual_assault"], isVerified: true },
      { id: "us_stalking", name: "Stalking Resource Center", type: "website", contact: "https://victimsofcrime.org/stalking", availability: "24/7", languages: ["en"], regions: ["US"], specialties: ["stalking"], isVerified: true },
      
      // International
      { id: "intl_iasp", name: "IASP Crisis Centres", type: "website", contact: "https://www.iasp.info/resources/Crisis_Centres/", availability: "24/7", languages: ["en"], regions: ["global"], specialties: ["suicide_risk", "mental_health_crisis"], isVerified: true },
      { id: "intl_befrienders", name: "Befrienders Worldwide", type: "website", contact: "https://www.befrienders.org/", availability: "24/7", languages: ["en", "es", "fr", "zh", "ar", "hi", "pt", "ru"], regions: ["global"], specialties: ["suicide_risk", "mental_health_crisis"], isVerified: true },
      { id: "uk_samaritans", name: "Samaritans", type: "hotline", contact: "116 123", availability: "24/7", languages: ["en"], regions: ["UK"], specialties: ["suicide_risk", "mental_health_crisis"], isVerified: true },
      { id: "ca_crisis", name: "Canada Suicide Prevention Service", type: "hotline", contact: "1-833-456-4566", availability: "24/7", languages: ["en", "fr"], regions: ["CA"], specialties: ["suicide_risk", "mental_health_crisis"], isVerified: true },
      { id: "au_lifeline", name: "Lifeline Australia", type: "hotline", contact: "13 11 14", availability: "24/7", languages: ["en"], regions: ["AU"], specialties: ["suicide_risk", "mental_health_crisis"], isVerified: true },
    ];
  }

  // ============================================================================
  // Identity Verification
  // ============================================================================

  async startVerification(userId: string, level: VerificationLevel): Promise<IdentityVerification> {
    const existing = this.verificationCache.get(userId);
    if (existing && existing.status === "pending") {
      return existing;
    }

    const id = `ver_${uuidv4()}`;
    const now = nowIso();

    const verification: IdentityVerification = {
      id,
      userId,
      level,
      status: "pending",
      documents: [],
      checks: this.getRequiredChecks(level),
      score: 0,
      metadata: {},
      createdAt: now,
      updatedAt: now,
    };

    this.verificationCache.set(userId, verification);
    await this.persistVerification(verification);

    // Start async verification process
    this.processVerification(verification);

    return verification;
  }

  private getRequiredChecks(level: VerificationLevel): VerificationCheck[] {
    const checks: VerificationCheck[] = [];
    const now = nowIso();

    type CheckType = VerificationCheck["type"];
    const baseChecks: Array<{ type: CheckType; provider: string }> = [
      { type: "identity_consistency", provider: "internal" },
    ];

    if (level === "government_id" || level === "enhanced" || level === "maximum") {
      baseChecks.push(
        { type: "document_authenticity", provider: "jumio" },
        { type: "face_match", provider: "jumio" },
        { type: "liveness", provider: "jumio" },
        { type: "age_verification", provider: "jumio" },
      );
    }

    if (level === "video_selfie" || level === "enhanced" || level === "maximum") {
      baseChecks.push(
        { type: "face_match", provider: "internal" },
        { type: "liveness", provider: "internal" },
      );
    }

    if (level === "background_check" || level === "enhanced" || level === "maximum") {
      baseChecks.push(
        { type: "sanctions_screening", provider: "internal" },
        { type: "pep_screening", provider: "internal" },
        { type: "adverse_media", provider: "internal" },
      );
    }

    for (const check of baseChecks) {
      checks.push({
        id: `check_${uuidv4()}`,
        ...check,
        status: "pending",
        details: {},
        startedAt: now,
      });
    }

    return checks;
  }

  private async processVerification(verification: IdentityVerification): Promise<void> {
    verification.status = "in_review";
    verification.updatedAt = nowIso();
    await this.persistVerification(verification);

    // Process each check
    for (const check of verification.checks) {
      await this.runVerificationCheck(verification, check);
    }

    // Calculate overall score
    verification.score = this.calculateVerificationScore(verification);
    
    // Determine final status
    const allPassed = verification.checks.every(c => c.status === "passed");
    const anyFailed = verification.checks.some(c => c.status === "failed");
    
    if (allPassed) {
      verification.status = "approved";
      // Set expiration based on level
      verification.expiresAt = this.calculateExpiration(verification.level);
    } else if (anyFailed) {
      verification.status = "rejected";
      verification.rejectionReason = "One or more verification checks failed";
    } else {
      verification.status = "manual_review";
    }

    verification.updatedAt = nowIso();
    await this.persistVerification(verification);

    // Update trust score
    await this.updateTrustScore(verification.userId);
  }

  private async runVerificationCheck(verification: IdentityVerification, check: VerificationCheck): Promise<void> {
    // In production: call actual verification APIs (Jumio, Onfido, etc.)
    // Mock implementation
    await new Promise(resolve => setTimeout(resolve, 100 + Math.random() * 500));
    
    check.status = Math.random() > 0.1 ? "passed" : "failed";
    check.score = check.status === "passed" ? 85 + Math.random() * 15 : 20 + Math.random() * 30;
    check.completedAt = nowIso();
    check.details = { mock: true, timestamp: nowIso() };
  }

  private calculateVerificationScore(verification: IdentityVerification): number {
    if (verification.checks.length === 0) return 0;
    
    const weights: Record<string, number> = {
      document_authenticity: 0.25,
      face_match: 0.2,
      liveness: 0.2,
      age_verification: 0.15,
      identity_consistency: 0.1,
      sanctions_screening: 0.05,
      pep_screening: 0.03,
      adverse_media: 0.02,
    };

    let score = 0;
    let totalWeight = 0;

    for (const check of verification.checks) {
      const weight = weights[check.type] || 0.1;
      totalWeight += weight;
      if (check.status === "passed") {
        score += (check.score || 100) * weight;
      } else if (check.status === "failed") {
        score += 0;
      } else {
        score += 50 * weight; // Partial for pending/manual
      }
    }

    return totalWeight > 0 ? Math.round(score / totalWeight) : 0;
  }

  private calculateExpiration(level: VerificationLevel): string {
    const days = level === "maximum" ? 90 : level === "enhanced" ? 180 : level === "government_id" ? 365 : 365;
    return new Date(Date.now() + days * 24 * 60 * 60 * 1000).toISOString();
  }

  async uploadDocument(userId: string, document: Omit<VerificationDocument, "id" | "status" | "uploadedAt" | "processedAt">): Promise<VerificationDocument> {
    const verification = this.verificationCache.get(userId);
    if (!verification) throw new Error("No active verification");

    const doc: VerificationDocument = {
      ...document,
      id: `doc_${uuidv4()}`,
      status: "uploaded",
      uploadedAt: nowIso(),
    };

    verification.documents.push(doc);
    verification.updatedAt = nowIso();
    await this.persistVerification(verification);

    // Process document async
    this.processDocument(verification, doc);

    return doc;
  }

  private async processDocument(verification: IdentityVerification, doc: VerificationDocument): Promise<void> {
    doc.status = "processing";
    await this.persistVerification(verification);

    // Mock OCR/face match
    await new Promise(resolve => setTimeout(resolve, 500 + Math.random() * 1000));
    
    doc.status = Math.random() > 0.05 ? "verified" : "rejected";
    doc.ocrConfidence = 0.9 + Math.random() * 0.1;
    doc.faceMatchScore = 0.85 + Math.random() * 0.1;
    doc.livenessScore = 0.9 + Math.random() * 0.1;
    doc.processedAt = nowIso();

    verification.updatedAt = nowIso();
    await this.persistVerification(verification);
  }

  async getVerificationStatus(userId: string): Promise<IdentityVerification | null> {
    let verification = this.verificationCache.get(userId);
    if (!verification) {
      verification = await this.loadVerification(userId);
      if (verification) this.verificationCache.set(userId, verification);
    }
    return verification || null;
  }

  // ============================================================================
  // Background Checks
  // ============================================================================

  async requestBackgroundCheck(userId: string, checkTypes: BackgroundCheckType[] = ["criminal_national", "sex_offender", "identity_verification"]): Promise<BackgroundCheck> {
    const id = `bg_${uuidv4()}`;
    const now = nowIso();

    const check: BackgroundCheck = {
      id,
      userId,
      status: "pending",
      provider: "checkr",
      checkTypes,
      results: [],
      overallStatus: "clear",
      expiresAt: new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString(),
      createdAt: now,
      updatedAt: now,
    };

    this.backgroundCheckCache.set(userId, check);
    await this.persistBackgroundCheck(check);

    // Process async
    this.processBackgroundCheck(check);

    return check;
  }

  private async processBackgroundCheck(check: BackgroundCheck): Promise<void> {
    check.status = "in_progress";
    check.updatedAt = nowIso();
    await this.persistBackgroundCheck(check);

    // Mock processing
    await new Promise(resolve => setTimeout(resolve, 2000 + Math.random() * 3000));

    const results: BackgroundCheckResult[] = [];
    for (const type of check.checkTypes) {
      const status = Math.random() > 0.02 ? "clear" : "record_found";
      results.push({
        type,
        status,
        details: { mock: true },
        severity: status === "record_found" ? "medium" : undefined,
        adjudication: status === "clear" ? "pass" : "review",
      });
    }

    check.results = results;
    check.overallStatus = results.some(r => r.status === "record_found") ? "review" : "clear";
    check.status = "completed";
    check.updatedAt = nowIso();

    await this.persistBackgroundCheck(check);
    await this.updateTrustScore(check.userId);
  }

  async getBackgroundCheck(userId: string): Promise<BackgroundCheck | null> {
    let check = this.backgroundCheckCache.get(userId);
    if (!check) {
      check = await this.loadBackgroundCheck(userId);
      if (check) this.backgroundCheckCache.set(userId, check);
    }
    return check || null;
  }

  // ============================================================================
  // Safety Reporting
  // ============================================================================

  async submitReport(report: Omit<SafetyReport, "id" | "status" | "actionsTaken" | "createdAt" | "updatedAt">): Promise<SafetyReport> {
    const id = `report_${uuidv4()}`;
    const now = nowIso();

    const fullReport: SafetyReport = {
      ...report,
      id,
      status: "submitted",
      actionsTaken: [],
      createdAt: now,
      updatedAt: now,
    };

    this.reportCache.set(id, fullReport);
    await this.persistReport(fullReport);

    // Auto-triage
    this.triageReport(fullReport);

    // Check for crisis indicators
    await this.checkForCrisis(fullReport);
    return fullReport;
  }

  private async checkForCrisis(report: SafetyReport): Promise<void> {
    const text = `${report.title} ${report.description}`.toLowerCase();
    const crisisTypes: CrisisType[] =
      report.type === "self_harm" ? ["self_harm", "suicide_risk"]
      : report.type === "violence_threat" ? ["immediate_danger"]
      : report.type === "domestic_violence" ? ["domestic_violence"]
      : [];
    if (!crisisTypes.length) return;
    const matched = crisisTypes.find((type) => text.includes(type.replace(/_/g, " "))) || crisisTypes[0];
    await this.detectCrisis(
      report.reportedUserId,
      { content: text, context: report.type, reportId: report.id, matchedSignal: matched },
      "user_report",
    );
  }

  private async triageReport(report: SafetyReport): Promise<void> {
    report.status = "triaged";
    report.triagedAt = nowIso();
    
    // Auto-assign based on severity and type
    if (report.severity === "critical" || report.type === "self_harm" || report.type === "violence_threat") {
      report.status = "investigating";
      report.investigatedAt = nowIso();
      // Create moderation case
      await this.createModerationCase(report);
    } else if (report.severity === "high") {
      report.status = "investigating";
      report.investigatedAt = nowIso();
      await this.createModerationCase(report);
    }

    report.updatedAt = nowIso();
    await this.persistReport(report);
  }

  private async createModerationCase(report: SafetyReport): Promise<ModerationCase> {
    const id = `case_${uuidv4()}`;
    const now = nowIso();

    const kase: ModerationCase = {
      id,
      reportId: report.id,
      moderatorId: "", // Will be assigned
      status: "assigned",
      priority: report.severity === "critical" ? "urgent" : report.severity === "high" ? "high" : "medium",
      evidenceReviewed: [],
      notes: [],
      createdAt: now,
      updatedAt: now,
    };

    this.moderationCaseCache.set(id, kase);
    await this.persistModerationCase(kase);

    return kase;
  }

  async getReport(reportId: string): Promise<SafetyReport | null> {
    let report = this.reportCache.get(reportId);
    if (!report) {
      report = await this.loadReport(reportId);
      if (report) this.reportCache.set(reportId, report);
    }
    return report || null;
  }

  async getUserReports(userId: string, asReporter = true): Promise<SafetyReport[]> {
    const db = getDB();
    const column = asReporter ? "reporter_id" : "reported_user_id";
    const rows = await db.prepare(`SELECT * FROM safety_reports WHERE ${column} = ? ORDER BY created_at DESC LIMIT 50`).bind(userId).all();
    return (rows.results || []).map(r => this.rowToReport(r));
  }

  // ============================================================================
  // Crisis Detection & Intervention
  // ============================================================================

  async detectCrisis(userId: string, triggerData: Record<string, any>, source: CrisisAlert["source"] = "ai_detection"): Promise<CrisisAlert | null> {
    // Analyze trigger data for crisis indicators
    const crisisType = this.analyzeCrisisIndicators(triggerData);
    if (!crisisType) return null;

    const severity = this.assessCrisisSeverity(triggerData, crisisType);
    
    const id = `crisis_${uuidv4()}`;
    const now = nowIso();

    const alert: CrisisAlert = {
      id,
      userId,
      type: crisisType,
      severity,
      source,
      triggerData,
      status: "detected",
      interventions: [],
      resourcesProvided: [],
      createdAt: now,
      updatedAt: now,
    };

    this.crisisAlertCache.set(id, alert);
    await this.persistCrisisAlert(alert);

    // Immediate intervention
    await this.interveneCrisis(alert);

    return alert;
  }

  private analyzeCrisisIndicators(data: Record<string, any>): CrisisType | null {
    const text = JSON.stringify(data).toLowerCase();
    
    // Suicide/self-harm keywords
    const suicideKeywords = ["kill myself", "suicide", "end my life", "don't want to live", "better off dead", "want to die"];
    const selfHarmKeywords = ["cut myself", "hurt myself", "self harm", "self-harm", "burn myself"];
    const domesticViolenceKeywords = ["partner hurt", "abused by", "domestic violence", "afraid of my partner", "controlling partner"];
    const sexualAssaultKeywords = ["raped", "sexual assault", "forced myself", "without consent"];
    const stalkingKeywords = ["following me", "watching me", "stalking", "won't leave me alone", "showing up everywhere"];
    
    if (suicideKeywords.some(k => text.includes(k))) return "suicide_risk";
    if (selfHarmKeywords.some(k => text.includes(k))) return "self_harm";
    if (domesticViolenceKeywords.some(k => text.includes(k))) return "domestic_violence";
    if (sexualAssaultKeywords.some(k => text.includes(k))) return "sexual_assault";
    if (stalkingKeywords.some(k => text.includes(k))) return "stalking";
    
    // Check for immediate danger patterns
    if (data.immediateDanger || data.weaponInvolved || data.physicalHarmImminent) {
      return "immediate_danger";
    }

    return null;
  }

  private assessCrisisSeverity(data: Record<string, any>, type: CrisisType): CrisisAlert["severity"] {
    // Imminent danger indicators
    if (data.immediateDanger || data.hasPlan || data.hasMeans || data.timeframe === "now") {
      return "imminent";
    }
    
    // High risk indicators
    if (data.pastAttempts || data.specificPlan || data.accessToMeans || data.isolation) {
      return "high";
    }
    
    // Medium risk
    if (data.ideation || data.hopelessness || data.burden) {
      return "medium";
    }
    
    return "low";
  }

  private async interveneCrisis(alert: CrisisAlert): Promise<void> {
    alert.status = "intervening";
    alert.updatedAt = nowIso();

    // Provide crisis resources immediately
    const resources = this.getCrisisResources(alert.type, alert.userId);
    alert.resourcesProvided = resources;
    
    // Send automated crisis message
    await this.sendCrisisMessage(alert.userId, alert.type, resources);

    // Create interventions based on severity
    if (alert.severity === "imminent" || alert.severity === "high") {
      // Notify trusted contacts if user has them set up
      const trustedContacts = await this.getTrustedContacts(alert.userId);
      if (trustedContacts.length > 0) {
        alert.interventions.push({
          id: `intervention_${uuidv4()}`,
          type: "trusted_contact_notification",
          status: "pending",
          details: { contacts: trustedContacts.map(c => c.id) },
        });
        
        // In production: actually notify contacts
        for (const contact of trustedContacts) {
          await this.notifyTrustedContact(contact, alert);
        }
      }

      // Safety plan
      alert.interventions.push({
        id: `intervention_${uuidv4()}`,
        type: "safety_plan",
        status: "executed",
        executedAt: nowIso(),
        details: { plan: this.generateSafetyPlan(alert.type) },
      });

      // For imminent danger, consider law enforcement
      if (alert.severity === "imminent" && alert.type === "immediate_danger") {
        alert.interventions.push({
          id: `intervention_${uuidv4()}`,
          type: "law_enforcement_contact",
          status: "pending",
          details: { reason: "Imminent danger to user" },
        });
        alert.escalatedTo = "law_enforcement";
      }
    }

    // Account restriction for safety (temporary)
    if (alert.type === "suicide_risk" || alert.type === "self_harm") {
      alert.interventions.push({
        id: `intervention_${uuidv4()}`,
        type: "account_restriction",
        status: "executed",
        executedAt: nowIso(),
        details: { restriction: "limit_messaging", durationHours: 24, reason: "Crisis intervention" },
      });
    }

    alert.status = "resolved";
    alert.resolvedAt = nowIso();
    alert.updatedAt = nowIso();
    
    await this.persistCrisisAlert(alert);
  }

  private getCrisisResources(type: CrisisType, userId: string): CrisisResource[] {
    // In production: get user's location/country for localized resources
    return this.crisisResources
      .filter(r => r.specialties.includes(type))
      .slice(0, 5);
  }

  private async sendCrisisMessage(userId: string, type: CrisisType, resources: CrisisResource[]): Promise<void> {
    // In production: send push notification, in-app message, email
    const messages: Record<CrisisType, string> = {
      suicide_risk: "You matter, and help is available right now. Please reach out to a crisis line.",
      self_harm: "You don't have to face this alone. Support is here 24/7.",
      domestic_violence: "Your safety matters. Confidential help is available.",
      sexual_assault: "What happened is not your fault. Support is here for you.",
      stalking: "Stalking is serious and illegal. You have the right to be safe.",
      immediate_danger: "If you're in immediate danger, call emergency services (911 in US).",
      mental_health_crisis: "You deserve support. Professional help is available now.",
    };

    console.log(`[CRISIS MESSAGE to ${userId}] ${messages[type]}`);
    console.log(`Resources: ${resources.map(r => `${r.name}: ${r.contact}`).join(", ")}`);
  }

  private async getTrustedContacts(userId: string): Promise<EmergencyContact[]> {
    // In production: query user's emergency contacts
    return [];
  }

  private async notifyTrustedContact(contact: EmergencyContact, alert: CrisisAlert): Promise<void> {
    // In production: send SMS/call/email to trusted contact
    console.log(`[NOTIFY TRUSTED CONTACT] ${contact.name} (${contact.phone}) for user ${alert.userId}`);
  }

  private generateSafetyPlan(type: CrisisType): string {
    return `Personal safety plan for ${type}: 1) Recognize warning signs 2) Use coping strategies 3) Contact support person 4) Call crisis line 5) Go to safe place/ER`;
  }

  async getCrisisAlerts(userId: string): Promise<CrisisAlert[]> {
    const db = getDB();
    const rows = await db.prepare(`SELECT * FROM crisis_alerts WHERE user_id = ? ORDER BY created_at DESC LIMIT 20`).bind(userId).all();
    return (rows.results || []).map(r => this.rowToCrisisAlert(r));
  }

  // ============================================================================
  // Trust Score System
  // ============================================================================

  async calculateTrustScore(userId: string): Promise<TrustScore> {
    const verification = await this.getVerificationStatus(userId);
    const backgroundCheck = await this.getBackgroundCheck(userId);
    const reports = await this.getUserReports(userId, false); // Reports against user
    const profile = await this.getUserProfile(userId);
    const activity = await this.getUserActivity(userId);

    const factors: TrustFactorScore[] = [];

    // Verification level factor
    const verificationScore = verification?.score || 0;
    factors.push({
      factor: "verification_level",
      score: verificationScore,
      weight: 0.25,
      contribution: verificationScore * 0.25,
      details: { level: verification?.level || "none", checksPassed: verification?.checks.filter(c => c.status === "passed").length || 0 },
      lastUpdated: nowIso(),
    });

    // Account age factor
    const accountAgeDays = profile ? (Date.now() - new Date(profile.createdAt).getTime()) / (1000 * 60 * 60 * 24) : 0;
    const ageScore = Math.min(100, accountAgeDays * 2); // 50 days = 100
    factors.push({
      factor: "account_age",
      score: ageScore,
      weight: 0.1,
      contribution: ageScore * 0.1,
      details: { accountAgeDays: Math.round(accountAgeDays) },
      lastUpdated: nowIso(),
    });

    // Activity consistency
    const activityScore = this.calculateActivityConsistency(activity);
    factors.push({
      factor: "activity_consistency",
      score: activityScore,
      weight: 0.15,
      contribution: activityScore * 0.15,
      details: activity,
      lastUpdated: nowIso(),
    });

    // Report history (negative factor)
    const reportScore = this.calculateReportScore(reports);
    factors.push({
      factor: "report_history",
      score: reportScore,
      weight: 0.2,
      contribution: reportScore * 0.2,
      details: { reportsAgainst: reports.length, substantiated: reports.filter(r => r.resolution?.outcome === "substantiated").length },
      lastUpdated: nowIso(),
    });

    // Positive interactions
    const interactionScore = await this.calculatePositiveInteractions(userId);
    factors.push({
      factor: "positive_interactions",
      score: interactionScore,
      weight: 0.1,
      contribution: interactionScore * 0.1,
      details: {},
      lastUpdated: nowIso(),
    });

    // Profile completeness
    const completenessScore = this.calculateProfileCompleteness(profile);
    factors.push({
      factor: "profile_completeness",
      score: completenessScore,
      weight: 0.05,
      contribution: completenessScore * 0.05,
      details: {},
      lastUpdated: nowIso(),
    });

    // Social proof
    const socialProofScore = await this.calculateSocialProof(userId);
    factors.push({
      factor: "social_proof",
      score: socialProofScore,
      weight: 0.05,
      contribution: socialProofScore * 0.05,
      details: {},
      lastUpdated: nowIso(),
    });

    // Behavioral consistency
    const behavioralScore = await this.calculateBehavioralConsistency(userId);
    factors.push({
      factor: "behavioral_consistency",
      score: behavioralScore,
      weight: 0.1,
      contribution: behavioralScore * 0.1,
      details: {},
      lastUpdated: nowIso(),
    });

    // Calculate overall score
    const overallScore = Math.round(factors.reduce((sum, f) => sum + f.contribution, 0));
    
    // Determine tier
    let tier: TrustScore["tier"] = "untrusted";
    if (overallScore >= 90) tier = "community_pillar";
    else if (overallScore >= 75) tier = "highly_trusted";
    else if (overallScore >= 60) tier = "trusted";
    else if (overallScore >= 40) tier = "verified";
    else if (overallScore >= 20) tier = "basic";

    // Calculate percentile (mock)
    const percentile = Math.min(99, Math.max(1, overallScore + Math.floor(Math.random() * 10) - 5));

    // Determine trend
    const previousScore = this.trustScoreCache.get(userId)?.overallScore;
    let trend: TrustScore["trend"] = "stable";
    if (previousScore !== undefined) {
      if (overallScore > previousScore + 5) trend = "improving";
      else if (overallScore < previousScore - 5) trend = "declining";
    }

    // Determine restrictions
    const restrictions = this.calculateRestrictions(overallScore, reports, verification);

    const trustScore: TrustScore = {
      userId,
      overallScore,
      factors,
      tier,
      percentile,
      trend,
      lastCalculated: nowIso(),
      nextCalculation: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
      restrictions,
    };

    this.trustScoreCache.set(userId, trustScore);
    await this.persistTrustScore(trustScore);

    return trustScore;
  }

  private calculateActivityConsistency(activity: any): number {
    if (!activity) return 30;
    // Mock calculation based on regular activity patterns
    return Math.min(100, 50 + (activity.regularityScore || 0) * 50);
  }

  private calculateReportScore(reports: SafetyReport[]): number {
    if (reports.length === 0) return 100;
    const substantiated = reports.filter(r => r.resolution?.outcome === "substantiated").length;
    const dismissed = reports.filter(r => r.resolution?.outcome === "unsubstantiated" || r.resolution?.outcome === "insufficient_evidence").length;
    return Math.max(0, 100 - substantiated * 20 + dismissed * 5);
  }

  private async calculatePositiveInteractions(userId: string): Promise<number> {
    // In production: query positive interaction metrics
    return 70 + Math.floor(Math.random() * 30);
  }

  private calculateProfileCompleteness(profile: any): number {
    if (!profile) return 0;
    const fields = ["fullName", "age", "gender", "bio", "photos", "interests", "location", "occupation", "education", "prompts"];
    const completed = fields.filter(f => profile[f] && (Array.isArray(profile[f]) ? profile[f].length > 0 : profile[f].toString().trim())).length;
    return Math.round((completed / fields.length) * 100);
  }

  private async calculateSocialProof(userId: string): Promise<number> {
    // In production: check social media links, mutual connections, referrals
    return 50 + Math.floor(Math.random() * 40);
  }

  private async calculateBehavioralConsistency(userId: string): Promise<number> {
    // In production: analyze messaging patterns, login patterns, etc.
    return 60 + Math.floor(Math.random() * 35);
  }

  private calculateRestrictions(score: number, reports: SafetyReport[], verification: IdentityVerification | null): TrustRestriction[] {
    const restrictions: TrustRestriction[] = [];

    if (score < 30) {
      restrictions.push({
        id: `rest_${uuidv4()}`,
        type: "messaging_limit",
        severity: "high",
        reason: "Low trust score - messaging limited for safety",
        appealable: true,
      });
      restrictions.push({
        id: `rest_${uuidv4()}`,
        type: "match_limit",
        severity: "medium",
        reason: "Low trust score - match suggestions limited",
        appealable: true,
      });
    }

    if (score < 50 && (!verification || verification.level === "none" || verification.level === "email")) {
      restrictions.push({
        id: `rest_${uuidv4()}`,
        type: "verification_required",
        severity: "medium",
        reason: "Identity verification required for full access",
        appealable: false,
      });
    }

    const recentSubstantiated = reports.filter(r => 
      r.resolution?.outcome === "substantiated" && 
      new Date(r.createdAt).getTime() > Date.now() - 90 * 24 * 60 * 60 * 1000
    ).length;

    if (recentSubstantiated > 0) {
      restrictions.push({
        id: `rest_${uuidv4()}`,
        type: "supervision_required",
        severity: "high",
        reason: `Recent policy violations (${recentSubstantiated} substantiated reports)`,
        appealable: true,
      });
    }

    return restrictions;
  }

  async getTrustScore(userId: string): Promise<TrustScore> {
    let score = this.trustScoreCache.get(userId);
    if (!score) {
      score = await this.loadTrustScore(userId);
      if (!score) {
        score = await this.calculateTrustScore(userId);
      }
    }
    return score;
  }

  private async updateTrustScore(userId: string): Promise<void> {
    await this.calculateTrustScore(userId);
  }

  // ============================================================================
  // Safe Meeting Protocols
  // ============================================================================

  async createSafeMeeting(userId: string, matchId: string, meetingData: Omit<SafeMeetingProtocol, "id" | "userId" | "matchId" | "status" | "checkIns" | "emergencyContacts" | "safetyFeatures" | "alerts" | "createdAt" | "updatedAt">): Promise<SafeMeetingProtocol> {
    const id = `meeting_${uuidv4()}`;
    const now = nowIso();

    // Default safety features
    const safetyFeatures: MeetingSafetyFeature[] = [
      { feature: "location_sharing", enabled: true, config: { shareWith: "emergency_contacts", duration: "meeting_plus_1hr" } },
      { feature: "scheduled_check_ins", enabled: true, config: { intervals: [30, 60, 120], method: "app_button" } },
      { feature: "emergency_button", enabled: true, config: { action: "notify_contacts_and_911" } },
      { feature: "safe_word", enabled: true, config: { word: "pineapple", action: "fake_call_and_notify" } },
      { feature: "decoy_app", enabled: false, config: {} },
      { feature: "fake_call", enabled: true, config: { trigger: "long_press_power" } },
    ];

    // Default check-ins based on meeting duration
    const checkIns: SafetyCheckIn[] = safetyFeatures.find(f => f.feature === "scheduled_check_ins")?.enabled 
      ? (safetyFeatures.find(f => f.feature === "scheduled_check_ins")?.config.intervals || [30, 60, 120]).map((minutes, i) => ({
          id: `checkin_${uuidv4()}`,
          scheduledAt: new Date(new Date(meetingData.plannedAt).getTime() + minutes * 60 * 1000).toISOString(),
          method: "app_button",
          status: "pending",
        }))
      : [];

    const meeting: SafeMeetingProtocol = {
      id,
      userId,
      matchId,
      ...meetingData,
      status: "planned",
      checkIns,
      emergencyContacts: (meetingData as Partial<SafeMeetingProtocol>).emergencyContacts || [],
      safetyFeatures,
      alerts: [],
      createdAt: now,
      updatedAt: now,
    };

    this.safeMeetingCache.set(id, meeting);
    await this.persistSafeMeeting(meeting);

    return meeting;
  }

  async startSafeMeeting(meetingId: string): Promise<SafeMeetingProtocol | null> {
    const meeting = this.safeMeetingCache.get(meetingId);
    if (!meeting) return null;

    meeting.status = "active";
    meeting.startedAt = nowIso();
    meeting.updatedAt = nowIso();
    
    // Start location sharing if enabled
    const locationSharing = meeting.safetyFeatures.find(f => f.feature === "location_sharing");
    if (locationSharing?.enabled) {
      await this.startLocationSharing(meeting);
    }

    await this.persistSafeMeeting(meeting);
    return meeting;
  }

  async completeCheckIn(meetingId: string, checkInId: string, userId: string, response?: string, location?: { lat: number; lng: number }): Promise<boolean> {
    const meeting = this.safeMeetingCache.get(meetingId);
    if (!meeting) return false;

    const checkIn = meeting.checkIns.find(c => c.id === checkInId);
    if (!checkIn) return false;

    checkIn.completedAt = nowIso();
    checkIn.status = "completed";
    checkIn.userResponse = response;
    checkIn.location = location;

    meeting.updatedAt = nowIso();
    await this.persistSafeMeeting(meeting);

    return true;
  }

  async triggerEmergency(meetingId: string, userId: string, type: MeetingAlert["type"] = "emergency_button"): Promise<MeetingAlert> {
    const meeting = this.safeMeetingCache.get(meetingId);
    if (!meeting) throw new Error("Meeting not found");

    const alert: MeetingAlert = {
      id: `alert_${uuidv4()}`,
      type,
      severity: "critical",
      triggeredAt: nowIso(),
      response: [],
    };

    meeting.alerts.push(alert);
    meeting.status = "alert_triggered";
    meeting.updatedAt = nowIso();

    // Notify emergency contacts
    for (const contact of meeting.emergencyContacts) {
      const response: AlertResponse = {
        id: `resp_${uuidv4()}`,
        responderId: contact.id,
        type: "call_emergency_contact",
        executedAt: nowIso(),
        outcome: `Notified ${contact.name}`,
      };
      alert.response.push(response);
      contact.notified = true;
      contact.notifiedAt = nowIso();
    }

    // In production: also call emergency services if configured
    const emergencyButton = meeting.safetyFeatures.find(f => f.feature === "emergency_button");
    if (emergencyButton?.enabled && emergencyButton.config.action === "notify_contacts_and_911") {
      alert.response.push({
        id: `resp_${uuidv4()}`,
        responderId: "system",
        type: "call_police",
        executedAt: nowIso(),
        outcome: "Emergency services notified with location",
      });
    }

    await this.persistSafeMeeting(meeting);
    return alert;
  }

  private async startLocationSharing(meeting: SafeMeetingProtocol): Promise<void> {
    // In production: start real-time location sharing with emergency contacts
    console.log(`[LOCATION SHARING] Started for meeting ${meeting.id}`);
  }

  async endSafeMeeting(meetingId: string): Promise<SafeMeetingProtocol | null> {
    const meeting = this.safeMeetingCache.get(meetingId);
    if (!meeting) return null;

    meeting.status = "completed";
    meeting.endedAt = nowIso();
    meeting.updatedAt = nowIso();

    // Stop location sharing
    console.log(`[LOCATION SHARING] Stopped for meeting ${meeting.id}`);

    await this.persistSafeMeeting(meeting);
    return meeting;
  }

  // ============================================================================
  // Catfish Detection
  // ============================================================================

  async detectCatfish(userId: string, targetUserId: string): Promise<CatfishDetection> {
    const key = `${userId}|${targetUserId}`;
    let detection = this.catfishCache.get(key);
    
    if (detection && detection.status === "completed") {
      return detection;
    }

    const id = `catfish_${uuidv4()}`;
    const now = nowIso();

    detection = {
      id,
      userId,
      targetUserId,
      status: "analyzing",
      riskScore: 0,
      indicators: [],
      reverseImageSearch: [],
      consistencyChecks: [],
      behavioralAnalysis: {
        messagePatterns: { responseTimeConsistency: 0, messageLengthVariance: 0, topicDiversity: 0, questionRatio: 0, selfDisclosureProgression: 0, languageConsistency: 0, copyPasteIndicators: 0, botScore: 0 },
        activityPatterns: { onlineHoursConsistency: 0, sessionDurationVariance: 0, platformUsageConsistency: 0, multiDeviceConsistency: 0, vpnProxyIndicators: 0 },
        socialGraphAnomalies: [],
        riskFactors: [],
        protectiveFactors: [],
      },
      recommendation: "proceed",
      createdAt: now,
      updatedAt: now,
    };

    this.catfishCache.set(key, detection);
    await this.persistCatfishDetection(detection);

    // Run analysis async
    this.runCatfishAnalysis(detection);

    return detection;
  }

  private async runCatfishAnalysis(detection: CatfishDetection): Promise<void> {
    // Mock analysis - in production: call ML models, reverse image search APIs, etc.
    await new Promise(resolve => setTimeout(resolve, 1000 + Math.random() * 2000));

    // Simulate findings
    const indicators: CatfishIndicator[] = [];
    let riskScore = 0;

    // Random chance of findings
    if (Math.random() < 0.1) {
      indicators.push({
        type: "stolen_photos",
        severity: "high",
        evidence: ["Reverse image search found matching photos on Instagram model account"],
        confidence: 0.92,
      });
      riskScore += 40;
    }

    if (Math.random() < 0.05) {
      indicators.push({
        type: "avoid_video",
        severity: "medium",
        evidence: ["Declined 3 video call requests with excuses"],
        confidence: 0.75,
      });
      riskScore += 20;
    }

    if (Math.random() < 0.03) {
      indicators.push({
        type: "money_requests",
        severity: "critical",
        evidence: ["Asked for financial help within first week"],
        confidence: 0.95,
      });
      riskScore += 50;
    }

    // Consistency checks
    detection.consistencyChecks = [
      { check: "age_vs_photos", passed: Math.random() > 0.05, details: "Photos appear consistent with stated age", confidence: 0.9 },
      { check: "location_vs_timezone", passed: Math.random() > 0.1, details: "Timezone matches claimed location", confidence: 0.85 },
      { check: "story_consistency", passed: Math.random() > 0.15, details: "Personal details consistent across conversations", confidence: 0.8 },
    ];

    // Behavioral analysis
    detection.behavioralAnalysis = {
      messagePatterns: {
        responseTimeConsistency: 0.7 + Math.random() * 0.3,
        messageLengthVariance: 0.2 + Math.random() * 0.3,
        topicDiversity: 0.5 + Math.random() * 0.4,
        questionRatio: 0.3 + Math.random() * 0.4,
        selfDisclosureProgression: 0.4 + Math.random() * 0.4,
        languageConsistency: 0.8 + Math.random() * 0.2,
        copyPasteIndicators: Math.random() * 0.2,
        botScore: Math.random() * 0.15,
      },
      activityPatterns: {
        onlineHoursConsistency: 0.6 + Math.random() * 0.3,
        sessionDurationVariance: 0.3 + Math.random() * 0.4,
        platformUsageConsistency: 0.7 + Math.random() * 0.2,
        multiDeviceConsistency: 0.5 + Math.random() * 0.3,
        vpnProxyIndicators: Math.random() * 0.2,
      },
      socialGraphAnomalies: [],
      riskFactors: indicators.filter(i => i.severity === "high" || i.severity === "critical").map(i => i.type),
      protectiveFactors: ["Video call completed", "Government ID verified", "Mutual connections"],
    };

    // Reverse image search (mock)
    detection.reverseImageSearch = [
      { imageUrl: "https://example.com/photo1.jpg", matchesFound: 0, sources: [], confidence: 1.0 },
    ];

    // Final recommendation
    if (riskScore >= 50) detection.recommendation = "avoid";
    else if (riskScore >= 30) detection.recommendation = "verify";
    else if (riskScore >= 15) detection.recommendation = "caution";
    else detection.recommendation = "proceed";

    detection.indicators = indicators;
    detection.riskScore = Math.min(100, riskScore);
    detection.status = "completed";
    detection.updatedAt = nowIso();

    await this.persistCatfishDetection(detection);
  }

  async getCatfishDetection(userId: string, targetUserId: string): Promise<CatfishDetection | null> {
    const key = `${userId}|${targetUserId}`;
    let detection = this.catfishCache.get(key);
    if (!detection) {
      detection = await this.loadCatfishDetection(key);
      if (detection) this.catfishCache.set(key, detection);
    }
    return detection || null;
  }

  // ============================================================================
  // Stalking Prevention
  // ============================================================================

  async detectStalking(victimId: string, stalkerId: string): Promise<StalkingPrevention | null> {
    const key = `${victimId}|${stalkerId}`;
    let prevention = this.stalkingCache.get(key);
    
    if (prevention) return prevention;

    const id = `stalk_${uuidv4()}`;
    const now = nowIso();

    // In production: analyze actual behavioral data
    const indicators: StalkingIndicator[] = [];
    
    // This would be populated by actual detection algorithms
    // For now, return null unless indicators exist
    if (indicators.length === 0) return null;

    prevention = {
      id,
      victimId,
      stalkerId,
      status: "monitoring",
      indicators,
      riskLevel: "low",
      interventions: [],
      createdAt: now,
      updatedAt: now,
    };

    this.stalkingCache.set(key, prevention);
    await this.persistStalkingPrevention(prevention);

    return prevention;
  }

  async interveneStalking(victimId: string, stalkerId: string, intervention: Omit<StalkingIntervention, "id" | "executedAt" | "executedBy">): Promise<StalkingIntervention> {
    const key = `${victimId}|${stalkerId}`;
    let prevention = this.stalkingCache.get(key);
    
    if (!prevention) {
      prevention = await this.detectStalking(victimId, stalkerId);
      if (!prevention) throw new Error("No stalking case found");
    }

    const fullIntervention: StalkingIntervention = {
      ...intervention,
      id: `interv_${uuidv4()}`,
      executedAt: nowIso(),
      executedBy: "system", // or moderator ID
    };

    prevention.interventions.push(fullIntervention);
    prevention.status = "intervened";
    prevention.updatedAt = nowIso();

    await this.persistStalkingPrevention(prevention);
    return fullIntervention;
  }

  // ============================================================================
  // Content Moderation (Real-time)
  // ============================================================================

  async moderateContent(content: string, userId: string, context: "message" | "profile" | "bio" | "prompt" | "photo_caption"): Promise<ModerationResult> {
    // In production: call AI moderation API (Perspective, OpenAI Moderation, custom models)
    
    const result: ModerationResult = {
      allowed: true,
      flags: [],
      severity: "none",
      categories: {},
      action: "none",
      confidence: 0.95,
    };

    // Mock checks
    const checks: Array<{ category: string; keywords: string[]; severity: "low" | "medium" | "high" | "critical" }> = [
      { category: "harassment", keywords: ["harass", "threaten", "stalk", "abuse"], severity: "high" },
      { category: "hate_speech", keywords: ["hate", "slur", "discriminat"], severity: "high" },
      { category: "sexual_content", keywords: ["explicit", "porn", "nude"], severity: "medium" },
      { category: "violence", keywords: ["kill", "hurt", "violence", "weapon"], severity: "high" },
      { category: "self_harm", keywords: ["suicide", "kill myself", "self harm"], severity: "critical" },
      { category: "spam", keywords: ["buy now", "click here", "free money", "crypto"], severity: "low" },
      { category: "scam", keywords: ["send money", "bank account", "investment", "crypto wallet"], severity: "high" },
      { category: "pii", keywords: ["ssn", "social security", "credit card", "passport"], severity: "medium" },
    ];

    for (const check of checks) {
      for (const keyword of check.keywords) {
        if (content.toLowerCase().includes(keyword)) {
          result.allowed = false;
          result.flags.push({
            category: check.category,
            keyword,
            severity: check.severity,
            matchedText: keyword,
          });
          if (check.severity === "critical" || check.severity === "high") {
            result.severity = check.severity;
            result.action = check.severity === "critical" ? "crisis_intervention" : "content_removal";
          }
        }
      }
    }

    // If self-harm detected, trigger crisis intervention
    if (result.flags.some(f => f.category === "self_harm")) {
      await this.detectCrisis(userId, { content, context }, "keyword_trigger");
    }

    return result;
  }

  // ============================================================================
  // Persistence
  // ============================================================================

  private async persistVerification(verification: IdentityVerification): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO identity_verifications 
      (id, user_id, level, status, documents, checks, score, expires_at, reviewed_by, reviewed_at, rejection_reason, metadata, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      verification.id,
      verification.userId,
      verification.level,
      verification.status,
      JSON.stringify(verification.documents),
      JSON.stringify(verification.checks),
      verification.score,
      verification.expiresAt || null,
      verification.reviewedBy || null,
      verification.reviewedAt || null,
      verification.rejectionReason || null,
      JSON.stringify(verification.metadata),
      verification.createdAt,
      verification.updatedAt
    ).run();
  }

  private async loadVerification(userId: string): Promise<IdentityVerification | null> {
    const db = getDB();
    const row = await db.prepare(`SELECT * FROM identity_verifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`).bind(userId).first();
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      level: row.level,
      status: row.status,
      documents: JSON.parse(row.documents || '[]'),
      checks: JSON.parse(row.checks || '[]'),
      score: row.score,
      expiresAt: row.expires_at,
      reviewedBy: row.reviewed_by,
      reviewedAt: row.reviewed_at,
      rejectionReason: row.rejection_reason,
      metadata: JSON.parse(row.metadata || '{}'),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private async persistBackgroundCheck(check: BackgroundCheck): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO background_checks 
      (id, user_id, status, provider, check_types, results, overall_status, report_url, expires_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      check.id,
      check.userId,
      check.status,
      check.provider,
      JSON.stringify(check.checkTypes),
      JSON.stringify(check.results),
      check.overallStatus,
      check.reportUrl || null,
      check.expiresAt,
      check.createdAt,
      check.updatedAt
    ).run();
  }

  private async loadBackgroundCheck(userId: string): Promise<BackgroundCheck | null> {
    const db = getDB();
    const row = await db.prepare(`SELECT * FROM background_checks WHERE user_id = ? ORDER BY created_at DESC LIMIT 1`).bind(userId).first();
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      status: row.status,
      provider: row.provider,
      checkTypes: JSON.parse(row.check_types || '[]'),
      results: JSON.parse(row.results || '[]'),
      overallStatus: row.overall_status,
      reportUrl: row.report_url,
      expiresAt: row.expires_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private async persistReport(report: SafetyReport): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO safety_reports 
      (id, reporter_id, reported_user_id, type, severity, title, description, evidence, status, assigned_to, triaged_at, investigated_at, resolved_at, resolution, actions_taken, metadata, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      report.id,
      report.reporterId,
      report.reportedUserId,
      report.type,
      report.severity,
      report.title,
      report.description,
      JSON.stringify(report.evidence),
      report.status,
      report.assignedTo || null,
      report.triagedAt || null,
      report.investigatedAt || null,
      report.resolvedAt || null,
      report.resolution ? JSON.stringify(report.resolution) : null,
      JSON.stringify(report.actionsTaken),
      JSON.stringify(report.metadata),
      report.createdAt,
      report.updatedAt
    ).run();
  }

  private async loadReport(reportId: string): Promise<SafetyReport | null> {
    const db = getDB();
    const row = await db.prepare(`SELECT * FROM safety_reports WHERE id = ?`).bind(reportId).first();
    if (!row) return null;
    return this.rowToReport(row);
  }

  private rowToReport(row: any): SafetyReport {
    return {
      id: row.id,
      reporterId: row.reporter_id,
      reportedUserId: row.reported_user_id,
      type: row.type,
      severity: row.severity,
      title: row.title,
      description: row.description,
      evidence: JSON.parse(row.evidence || '[]'),
      status: row.status,
      assignedTo: row.assigned_to,
      triagedAt: row.triaged_at,
      investigatedAt: row.investigated_at,
      resolvedAt: row.resolved_at,
      resolution: row.resolution ? JSON.parse(row.resolution) : undefined,
      actionsTaken: JSON.parse(row.actions_taken || '[]'),
      metadata: JSON.parse(row.metadata || '{}'),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private async persistModerationCase(kase: ModerationCase): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO moderation_cases 
      (id, report_id, moderator_id, status, priority, evidence_reviewed, notes, decision, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      kase.id,
      kase.reportId,
      kase.moderatorId,
      kase.status,
      kase.priority,
      JSON.stringify(kase.evidenceReviewed),
      JSON.stringify(kase.notes),
      kase.decision ? JSON.stringify(kase.decision) : null,
      kase.createdAt,
      kase.updatedAt
    ).run();
  }

  private async persistCrisisAlert(alert: CrisisAlert): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO crisis_alerts 
      (id, user_id, type, severity, source, trigger_data, status, interventions, resources_provided, escalated_to, resolved_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      alert.id,
      alert.userId,
      alert.type,
      alert.severity,
      alert.source,
      JSON.stringify(alert.triggerData),
      alert.status,
      JSON.stringify(alert.interventions),
      JSON.stringify(alert.resourcesProvided),
      alert.escalatedTo || null,
      alert.resolvedAt || null,
      alert.createdAt,
      alert.updatedAt
    ).run();
  }

  private rowToCrisisAlert(row: any): CrisisAlert {
    return {
      id: row.id,
      userId: row.user_id,
      type: row.type,
      severity: row.severity,
      source: row.source,
      triggerData: JSON.parse(row.trigger_data || '{}'),
      status: row.status,
      interventions: JSON.parse(row.interventions || '[]'),
      resourcesProvided: JSON.parse(row.resources_provided || '[]'),
      escalatedTo: row.escalated_to,
      resolvedAt: row.resolved_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private async persistTrustScore(score: TrustScore): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO trust_scores 
      (user_id, overall_score, factors, tier, percentile, trend, last_calculated, next_calculation, restrictions)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      score.userId,
      score.overallScore,
      JSON.stringify(score.factors),
      score.tier,
      score.percentile,
      score.trend,
      score.lastCalculated,
      score.nextCalculation,
      JSON.stringify(score.restrictions)
    ).run();
  }

  private async loadTrustScore(userId: string): Promise<TrustScore | null> {
    const db = getDB();
    const row = await db.prepare(`SELECT * FROM trust_scores WHERE user_id = ?`).bind(userId).first();
    if (!row) return null;
    return {
      userId: row.user_id,
      overallScore: row.overall_score,
      factors: JSON.parse(row.factors || '[]'),
      tier: row.tier,
      percentile: row.percentile,
      trend: row.trend,
      lastCalculated: row.last_calculated,
      nextCalculation: row.next_calculation,
      restrictions: JSON.parse(row.restrictions || '[]'),
    };
  }

  private async persistSafeMeeting(meeting: SafeMeetingProtocol): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO safe_meetings 
      (id, user_id, match_id, meeting_id, status, planned_at, started_at, ended_at, location, check_ins, emergency_contacts, safety_features, alerts, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      meeting.id,
      meeting.userId,
      meeting.matchId,
      meeting.meetingId || null,
      meeting.status,
      meeting.plannedAt,
      meeting.startedAt || null,
      meeting.endedAt || null,
      JSON.stringify(meeting.location),
      JSON.stringify(meeting.checkIns),
      JSON.stringify(meeting.emergencyContacts),
      JSON.stringify(meeting.safetyFeatures),
      JSON.stringify(meeting.alerts),
      meeting.createdAt,
      meeting.updatedAt
    ).run();
  }

  private async persistCatfishDetection(detection: CatfishDetection): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO catfish_detections 
      (id, user_id, target_user_id, status, risk_score, indicators, reverse_image_search, consistency_checks, behavioral_analysis, recommendation, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      detection.id,
      detection.userId,
      detection.targetUserId,
      detection.status,
      detection.riskScore,
      JSON.stringify(detection.indicators),
      JSON.stringify(detection.reverseImageSearch),
      JSON.stringify(detection.consistencyChecks),
      JSON.stringify(detection.behavioralAnalysis),
      detection.recommendation,
      detection.createdAt,
      detection.updatedAt
    ).run();
  }

  private async loadCatfishDetection(key: string): Promise<CatfishDetection | null> {
    const [userId, targetUserId] = key.split("|");
    const db = getDB();
    const row = await db.prepare(`SELECT * FROM catfish_detections WHERE user_id = ? AND target_user_id = ? ORDER BY created_at DESC LIMIT 1`).bind(userId, targetUserId).first();
    if (!row) return null;
    return {
      id: row.id,
      userId: row.user_id,
      targetUserId: row.target_user_id,
      status: row.status,
      riskScore: row.risk_score,
      indicators: JSON.parse(row.indicators || '[]'),
      reverseImageSearch: JSON.parse(row.reverse_image_search || '[]'),
      consistencyChecks: JSON.parse(row.consistency_checks || '[]'),
      behavioralAnalysis: JSON.parse(row.behavioral_analysis || '{}'),
      recommendation: row.recommendation,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }

  private async persistStalkingPrevention(prevention: StalkingPrevention): Promise<void> {
    const db = getDB();
    await db.prepare(`
      INSERT OR REPLACE INTO stalking_prevention 
      (id, victim_id, stalker_id, status, indicators, risk_level, interventions, protective_order, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(
      prevention.id,
      prevention.victimId,
      prevention.stalkerId,
      prevention.status,
      JSON.stringify(prevention.indicators),
      prevention.riskLevel,
      JSON.stringify(prevention.interventions),
      prevention.protectiveOrder ? JSON.stringify(prevention.protectiveOrder) : null,
      prevention.createdAt,
      prevention.updatedAt
    ).run();
  }

  // ============================================================================
  // Helper Methods
  // ============================================================================

  private async getUserProfile(userId: string): Promise<any> {
    const db = getDB();
    return db.prepare(`SELECT * FROM profiles WHERE uid = ?`).bind(userId).first();
  }

  private async getUserActivity(userId: string): Promise<any> {
    // In production: query activity analytics
    return { regularityScore: 0.7 };
  }

  // ============================================================================
  // Database Schema
  // ============================================================================

  static readonly SCHEMA = `
-- Identity verifications
CREATE TABLE IF NOT EXISTS identity_verifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  level TEXT NOT NULL, -- none, email, phone, social, government_id, video_selfie, background_check, enhanced, maximum
  status TEXT NOT NULL DEFAULT 'not_started', -- not_started, pending, in_review, approved, rejected, expired, revoked
  documents TEXT NOT NULL DEFAULT '[]', -- JSON array VerificationDocument
  checks TEXT NOT NULL DEFAULT '[]', -- JSON array VerificationCheck
  score INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT,
  reviewed_by TEXT,
  reviewed_at TEXT,
  rejection_reason TEXT,
  metadata TEXT NOT NULL DEFAULT '{}', -- JSON
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_verifications_user ON identity_verifications(user_id, status);
CREATE INDEX IF NOT EXISTS idx_verifications_level ON identity_verifications(level);

-- Background checks
CREATE TABLE IF NOT EXISTS background_checks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- pending, in_progress, completed, failed, expired
  provider TEXT NOT NULL,
  check_types TEXT NOT NULL DEFAULT '[]', -- JSON array
  results TEXT NOT NULL DEFAULT '[]', -- JSON array
  overall_status TEXT NOT NULL DEFAULT 'clear', -- clear, review, adverse
  report_url TEXT,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_background_user ON background_checks(user_id, status);

-- Safety reports
CREATE TABLE IF NOT EXISTS safety_reports (
  id TEXT PRIMARY KEY,
  reporter_id TEXT NOT NULL,
  reported_user_id TEXT NOT NULL,
  type TEXT NOT NULL, -- harassment, stalking, inappropriate_content, fake_profile, scam, underage, violence_threat, self_harm, domestic_violence, sexual_assault, drug_activity, spam, other
  severity TEXT NOT NULL DEFAULT 'medium', -- low, medium, high, critical
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  evidence TEXT NOT NULL DEFAULT '[]', -- JSON array ReportEvidence
  status TEXT NOT NULL DEFAULT 'submitted', -- submitted, triaged, investigating, action_taken, resolved, dismissed, escalated
  assigned_to TEXT,
  triaged_at TEXT,
  investigated_at TEXT,
  resolved_at TEXT,
  resolution TEXT, -- JSON ReportResolution
  actions_taken TEXT NOT NULL DEFAULT '[]', -- JSON array ModerationAction
  metadata TEXT NOT NULL DEFAULT '{}', -- JSON
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reports_reporter ON safety_reports(reporter_id, created_at);
CREATE INDEX IF NOT EXISTS idx_reports_reported ON safety_reports(reported_user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_reports_status ON safety_reports(status, severity);
CREATE INDEX IF NOT EXISTS idx_reports_type ON safety_reports(type);

-- Moderation cases
CREATE TABLE IF NOT EXISTS moderation_cases (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL,
  moderator_id TEXT,
  status TEXT NOT NULL DEFAULT 'assigned', -- assigned, investigating, deliberating, decided, appealed
  priority TEXT NOT NULL DEFAULT 'medium', -- low, medium, high, urgent
  evidence_reviewed TEXT NOT NULL DEFAULT '[]', -- JSON array
  notes TEXT NOT NULL DEFAULT '[]', -- JSON array ModerationNote
  decision TEXT, -- JSON ModerationDecision
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_cases_report ON moderation_cases(report_id);
CREATE INDEX IF NOT EXISTS idx_cases_moderator ON moderation_cases(moderator_id, status);
CREATE INDEX IF NOT EXISTS idx_cases_priority ON moderation_cases(priority, created_at);

-- Crisis alerts
CREATE TABLE IF NOT EXISTS crisis_alerts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL, -- suicide_risk, self_harm, domestic_violence, sexual_assault, stalking, immediate_danger, mental_health_crisis
  severity TEXT NOT NULL, -- low, medium, high, imminent
  source TEXT NOT NULL, -- ai_detection, user_report, moderator_flag, keyword_trigger, pattern_analysis, third_party
  trigger_data TEXT NOT NULL DEFAULT '{}', -- JSON
  status TEXT NOT NULL DEFAULT 'detected', -- detected, assessing, intervening, resolved, escalated, false_positive
  interventions TEXT NOT NULL DEFAULT '[]', -- JSON array CrisisIntervention
  resources_provided TEXT NOT NULL DEFAULT '[]', -- JSON array CrisisResource
  escalated_to TEXT,
  resolved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_crisis_user ON crisis_alerts(user_id, created_at);
CREATE INDEX IF NOT EXISTS idx_crisis_type ON crisis_alerts(type, severity);
CREATE INDEX IF NOT EXISTS idx_crisis_status ON crisis_alerts(status);

-- Trust scores
CREATE TABLE IF NOT EXISTS trust_scores (
  user_id TEXT PRIMARY KEY,
  overall_score INTEGER NOT NULL DEFAULT 0,
  factors TEXT NOT NULL DEFAULT '[]', -- JSON array TrustFactorScore
  tier TEXT NOT NULL DEFAULT 'untrusted', -- untrusted, basic, verified, trusted, highly_trusted, community_pillar
  percentile INTEGER NOT NULL DEFAULT 50,
  trend TEXT NOT NULL DEFAULT 'stable', -- improving, stable, declining
  last_calculated TEXT NOT NULL,
  next_calculation TEXT NOT NULL,
  restrictions TEXT NOT NULL DEFAULT '[]', -- JSON array TrustRestriction
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_trust_score ON trust_scores(overall_score);
CREATE INDEX IF NOT EXISTS idx_trust_tier ON trust_scores(tier);

-- Safe meetings
CREATE TABLE IF NOT EXISTS safe_meetings (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  match_id TEXT NOT NULL,
  meeting_id TEXT,
  status TEXT NOT NULL DEFAULT 'planned', -- planned, active, check_in_pending, completed, cancelled, alert_triggered
  planned_at TEXT NOT NULL,
  started_at TEXT,
  ended_at TEXT,
  location TEXT NOT NULL DEFAULT '{}', -- JSON SafeLocation
  check_ins TEXT NOT NULL DEFAULT '[]', -- JSON array SafetyCheckIn
  emergency_contacts TEXT NOT NULL DEFAULT '[]', -- JSON array EmergencyContact
  safety_features TEXT NOT NULL DEFAULT '[]', -- JSON array MeetingSafetyFeature
  alerts TEXT NOT NULL DEFAULT '[]', -- JSON array MeetingAlert
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_meetings_user ON safe_meetings(user_id, status);
CREATE INDEX IF NOT EXISTS idx_meetings_match ON safe_meetings(match_id, status);
CREATE INDEX IF NOT EXISTS idx_meetings_planned ON safe_meetings(planned_at);

-- Catfish detections
CREATE TABLE IF NOT EXISTS catfish_detections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  target_user_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'analyzing', -- analyzing, completed, flagged, cleared
  risk_score INTEGER NOT NULL DEFAULT 0,
  indicators TEXT NOT NULL DEFAULT '[]', -- JSON array CatfishIndicator
  reverse_image_search TEXT NOT NULL DEFAULT '[]', -- JSON array ReverseImageResult
  consistency_checks TEXT NOT NULL DEFAULT '[]', -- JSON array ConsistencyCheck
  behavioral_analysis TEXT NOT NULL DEFAULT '{}', -- JSON BehavioralAnalysis
  recommendation TEXT NOT NULL DEFAULT 'proceed', -- proceed, caution, verify, avoid, report
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_catfish_user ON catfish_detections(user_id, target_user_id);
CREATE INDEX IF NOT EXISTS idx_catfish_risk ON catfish_detections(risk_score);

-- Stalking prevention
CREATE TABLE IF NOT EXISTS stalking_prevention (
  id TEXT PRIMARY KEY,
  victim_id TEXT NOT NULL,
  stalker_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'monitoring', -- monitoring, confirmed, intervened, resolved, escalated
  indicators TEXT NOT NULL DEFAULT '[]', -- JSON array StalkingIndicator
  risk_level TEXT NOT NULL DEFAULT 'low', -- low, medium, high, critical
  interventions TEXT NOT NULL DEFAULT '[]', -- JSON array StalkingIntervention
  protective_order TEXT, -- JSON ProtectiveOrder
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_stalking_victim ON stalking_prevention(victim_id, status);
CREATE INDEX IF NOT EXISTS idx_stalking_stalker ON stalking_prevention(stalker_id, status);
CREATE INDEX IF NOT EXISTS idx_stalking_risk ON stalking_prevention(risk_level);

-- Crisis resources (static data)
CREATE TABLE IF NOT EXISTS crisis_resources (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  type TEXT NOT NULL, -- hotline, chat, text, app, website, local_service, emergency
  contact TEXT NOT NULL,
  availability TEXT NOT NULL,
  languages TEXT NOT NULL DEFAULT '[]', -- JSON array
  regions TEXT NOT NULL DEFAULT '[]', -- JSON array
  specialties TEXT NOT NULL DEFAULT '[]', -- JSON array
  is_verified INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL
);
`;

}

// ============================================================================
// Types for Moderation Result
// ============================================================================

export interface ModerationResult {
  allowed: boolean;
  flags: ModerationFlag[];
  severity: "none" | "low" | "medium" | "high" | "critical";
  categories: Record<string, number>;
  action: "none" | "warning" | "content_removal" | "crisis_intervention" | "account_restriction";
  confidence: number;
}

export interface ModerationFlag {
  category: string;
  keyword: string;
  severity: "low" | "medium" | "high" | "critical";
  matchedText: string;
}

// ============================================================================
// Migration Helper
// ============================================================================

export async function runAdvancedSafetyMigration(): Promise<void> {
  const db = getDB();
  const statements = AdvancedSafetyEngine.SCHEMA.split(';').filter(s => s.trim());
  for (const stmt of statements) {
    if (stmt.trim()) {
      await db.prepare(stmt.trim()).run();
    }
  }
}

// ============================================================================
// Singleton Instance & Export
// ============================================================================

export const advancedSafetyEngine = new AdvancedSafetyEngine();

// Convenience functions
export async function startIdentityVerification(userId: string, level: VerificationLevel): Promise<IdentityVerification> {
  return advancedSafetyEngine.startVerification(userId, level);
}

export async function uploadVerificationDocument(userId: string, document: Omit<VerificationDocument, "id" | "status" | "uploadedAt" | "processedAt">): Promise<VerificationDocument> {
  return advancedSafetyEngine.uploadDocument(userId, document);
}

export async function getVerificationStatus(userId: string): Promise<IdentityVerification | null> {
  return advancedSafetyEngine.getVerificationStatus(userId);
}

export async function requestBackgroundCheck(userId: string, checkTypes?: BackgroundCheckType[]): Promise<BackgroundCheck> {
  return advancedSafetyEngine.requestBackgroundCheck(userId, checkTypes);
}

export async function submitSafetyReport(report: Omit<SafetyReport, "id" | "status" | "actionsTaken" | "createdAt" | "updatedAt">): Promise<SafetyReport> {
  return advancedSafetyEngine.submitReport(report);
}

export async function getSafetyReport(reportId: string): Promise<SafetyReport | null> {
  return advancedSafetyEngine.getReport(reportId);
}

export async function detectCrisis(userId: string, triggerData: Record<string, any>, source?: CrisisAlert["source"]): Promise<CrisisAlert | null> {
  return advancedSafetyEngine.detectCrisis(userId, triggerData, source);
}

export async function getTrustScore(userId: string): Promise<TrustScore> {
  return advancedSafetyEngine.getTrustScore(userId);
}

export async function createSafeMeeting(userId: string, matchId: string, meetingData: Omit<SafeMeetingProtocol, "id" | "userId" | "matchId" | "status" | "checkIns" | "emergencyContacts" | "safetyFeatures" | "alerts" | "createdAt" | "updatedAt">): Promise<SafeMeetingProtocol> {
  return advancedSafetyEngine.createSafeMeeting(userId, matchId, meetingData);
}

export async function startSafeMeeting(meetingId: string): Promise<SafeMeetingProtocol | null> {
  return advancedSafetyEngine.startSafeMeeting(meetingId);
}

export async function completeSafetyCheckIn(meetingId: string, checkInId: string, userId: string, response?: string, location?: { lat: number; lng: number }): Promise<boolean> {
  return advancedSafetyEngine.completeCheckIn(meetingId, checkInId, userId, response, location);
}

export async function triggerMeetingEmergency(meetingId: string, userId: string, type?: MeetingAlert["type"]): Promise<MeetingAlert> {
  return advancedSafetyEngine.triggerEmergency(meetingId, userId, type);
}

export async function detectCatfish(userId: string, targetUserId: string): Promise<CatfishDetection> {
  return advancedSafetyEngine.detectCatfish(userId, targetUserId);
}

export async function moderateContent(content: string, userId: string, context: "message" | "profile" | "bio" | "prompt" | "photo_caption"): Promise<ModerationResult> {
  return advancedSafetyEngine.moderateContent(content, userId, context);
}