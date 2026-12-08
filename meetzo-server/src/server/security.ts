/**
 * Advanced Security & Fraud Detection Platform
 * 
 * Comprehensive security system including fraud detection, account takeover prevention,
 * device fingerprinting, behavioral analysis, threat intelligence, and compliance
 */

import { Context } from "hono";
import { getDB, json, err, clientIp } from "./env.js";
import { nowIso } from "../shared/common.js";
import crypto from "node:crypto";

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export type ThreatLevel = "low" | "medium" | "high" | "critical";
export type FraudType = "account_takeover" | "fake_profile" | "scam" | "spam" | "bot_activity" | "credential_stuffing" | "payment_fraud" | "promo_abuse" | "collusion" | "sybil_attack";
export type RiskAction = "allow" | "challenge" | "block" | "review" | "quarantine" | "require_verification" | "force_password_reset" | "terminate_session";
export type AuthFactor = "password" | "totp" | "sms" | "email" | "push" | "webauthn" | "recovery_code" | "device_trust";
export type ComplianceFramework = "gdpr" | "ccpa" | "lgpd" | "pdpa" | "pipeda" | "hipaa" | "soc2" | "iso27001";

export interface SecurityEvent {
  id: string;
  userId?: string;
  sessionId?: string;
  ip: string;
  userAgent: string;
  deviceFingerprint?: string;
  eventType: "login" | "logout" | "password_change" | "email_change" | "phone_change" | "2fa_change" | "device_register" | "device_remove" | "api_call" | "suspicious_activity" | "policy_violation";
  riskScore: number; // 0-100
  threatLevel: ThreatLevel;
  actionTaken: RiskAction;
  details: Record<string, unknown>;
  metadata: EventMetadata;
  timestamp: string;
  resolved: boolean;
  resolvedBy?: string;
  resolvedAt?: string;
}

export interface EventMetadata {
  geoLocation?: GeoLocation;
  deviceInfo?: DeviceInfo;
  networkInfo?: NetworkInfo;
  behavioralFlags?: BehavioralFlags;
  threatIndicators?: ThreatIndicator[];
}

export interface GeoLocation {
  country: string;
  region: string;
  city: string;
  latitude: number;
  longitude: number;
  isp: string;
  asn: number;
  isVpn: boolean;
  isProxy: boolean;
  isTor: boolean;
  isDatacenter: boolean;
  timezone: string;
}

export interface DeviceInfo {
  fingerprint: string;
  type: "desktop" | "mobile" | "tablet" | "bot" | "unknown";
  os: string;
  osVersion: string;
  browser: string;
  browserVersion: string;
  screenResolution: string;
  language: string;
  timezone: string;
  isRooted: boolean;
  isEmulator: boolean;
  hasTouch: boolean;
  cpuCores: number;
  memory: number; // GB
  battery?: BatteryInfo;
}

export interface BatteryInfo {
  level: number;
  charging: boolean;
  chargingTime: number;
  dischargingTime: number;
}

export interface NetworkInfo {
  ip: string;
  ipVersion: 4 | 6;
  isp: string;
  organization: string;
  asn: number;
  connectionType: "wifi" | "cellular" | "ethernet" | "unknown";
  carrier?: string;
  mobileNetworkCode?: string;
  mobileCountryCode?: string;
  isVpn: boolean;
  isProxy: boolean;
  isTor: boolean;
  isDatacenter: boolean;
  reputationScore: number; // 0-100
}

export interface BehavioralFlags {
  impossibleTravel: boolean;
  newDevice: boolean;
  newLocation: boolean;
  unusualTime: boolean;
  rapidRequests: boolean;
  credentialReuse: boolean;
  automationDetected: boolean;
  anomalousBehavior: boolean;
  sessionHijackAttempt: boolean;
}

export interface ThreatIndicator {
  type: "ip_reputation" | "domain_reputation" | "device_reputation" | "behavioral_anomaly" | "known_fraud_pattern" | "credential_leak" | "malware" | "botnet" | "credential_stuffing";
  source: string;
  confidence: number; // 0-100
  description: string;
  details: Record<string, unknown>;
}

export interface DeviceFingerprint {
  id: string;
  userId?: string;
  fingerprint: string;
  components: FingerprintComponents;
  confidence: number; // 0-100
  firstSeen: string;
  lastSeen: string;
  seenCount: number;
  isTrusted: boolean;
  trustScore: number; // 0-100
  labels: string[]; // "bot", "emulator", "rooted", "vpn", "proxy", "tor"
  metadata: Record<string, unknown>;
}

export interface FingerprintComponents {
  canvas: string;
  webgl: string;
  audio: string;
  fonts: string[];
  plugins: string[];
  screen: string;
  timezone: string;
  language: string;
  hardware: string;
  battery: string;
  mediaDevices: string;
  permissions: string;
  cookies: boolean;
  localStorage: boolean;
  sessionStorage: boolean;
  indexedDB: boolean;
  webRTC: string;
  userAgent: string;
  acceptLanguage: string;
  acceptEncoding: string;
  doNotTrack: boolean;
}

export interface UserRiskProfile {
  userId: string;
  overallRiskScore: number; // 0-100
  riskLevel: ThreatLevel;
  factors: RiskFactor[];
  trustedDevices: string[]; // device fingerprint IDs
  suspiciousActivities: SuspiciousActivity[];
  verificationStatus: VerificationStatus;
  accountAge: number; // days
  lastRiskUpdate: string;
}

export interface RiskFactor {
  type: "device" | "location" | "behavior" | "network" | "credential" | "social" | "transaction";
  score: number; // 0-100
  weight: number;
  description: string;
  evidence: Record<string, unknown>;
}

export interface SuspiciousActivity {
  id: string;
  type: FraudType;
  severity: ThreatLevel;
  description: string;
  detectedAt: string;
  resolved: boolean;
  actionTaken: RiskAction;
}

export interface VerificationStatus {
  email: boolean;
  phone: boolean;
  identity: boolean;
  address: boolean;
  payment: boolean;
  level: "unverified" | "basic" | "enhanced" | "full";
}

export interface FraudRule {
  id: string;
  name: string;
  description: string;
  type: FraudType;
  severity: ThreatLevel;
  conditions: FraudCondition[];
  action: RiskAction;
  isActive: boolean;
  priority: number;
  tags: string[];
  createdAt: string;
  updatedAt: string;
}

export interface FraudCondition {
  field: string;
  operator: "equals" | "not_equals" | "in" | "not_in" | "greater_than" | "less_than" | "contains" | "regex" | "exists";
  value: unknown;
  weight: number;
}

export interface AccountTakeoverSignal {
  userId: string;
  signals: TakeoverSignal[];
  riskScore: number;
  recommendedAction: RiskAction;
  detectedAt: string;
}

export interface TakeoverSignal {
  type: "impossible_travel" | "new_device" | "new_location" | "password_spray" | "credential_stuffing" | "session_anomaly" | "device_fingerprint_change" | "behavioral_deviation";
  severity: ThreatLevel;
  description: string;
  evidence: Record<string, unknown>;
  confidence: number;
  detectedAt: string;
}

export interface ComplianceRecord {
  id: string;
  userId: string;
  framework: ComplianceFramework;
  eventType: "data_access" | "data_modification" | "data_deletion" | "consent_given" | "consent_withdrawn" | "data_export" | "data_rectification" | "breach_notification";
  details: Record<string, unknown>;
  legalBasis: string;
  processedBy: string;
  timestamp: string;
  retentionExpiresAt?: string;
}

export interface DataSubjectRequest {
  id: string;
  userId: string;
  type: "access" | "rectification" | "erasure" | "portability" | "restriction" | "objection" | "withdraw_consent";
  status: "pending" | "in_progress" | "completed" | "rejected" | "expired";
  requestDetails: Record<string, unknown>;
  responseDetails?: Record<string, unknown>;
  requestedAt: string;
  completedAt?: string;
  assignedTo?: string;
}

export interface SecurityAuditLog {
  id: string;
  actorId: string; // user or system
  actorType: "user" | "admin" | "system" | "api";
  action: string;
  resourceType: string;
  resourceId: string;
  oldValues?: Record<string, unknown>;
  newValues?: Record<string, unknown>;
  ip: string;
  userAgent: string;
  result: "success" | "failure" | "partial";
  riskScore: number;
  timestamp: string;
}

export interface ThreatIntelligenceFeed {
  id: string;
  name: string;
  url: string;
  type: "ip_reputation" | "domain_reputation" | "malware_hashes" | "phishing_urls" | "botnet_ips" | "credential_leaks";
  format: "json" | "csv" | "txt" | "stix";
  apiKey?: string;
  updateInterval: number; // hours
  isActive: boolean;
  lastUpdated?: string;
  stats: FeedStats;
}

export interface FeedStats {
  totalIndicators: number;
  newIndicators: number;
  expiredIndicators: number;
  falsePositives: number;
  lastFetchDuration: number; // ms
}

// ============================================================================
// DEVICE FINGERPRINTING
// ============================================================================

/**
 * Process and store device fingerprint
 */
export async function processDeviceFingerprint(
  userId: string | undefined,
  components: FingerprintComponents,
  ip: string,
  userAgent: string
): Promise<DeviceFingerprint> {
  const db = getDB();
  const now = nowIso();
  
  // Generate fingerprint hash
  const fingerprint = generateFingerprintHash(components);
  
  // Check existing
  let existing = await db.prepare("SELECT * FROM device_fingerprints WHERE fingerprint = ?").bind(fingerprint).first<Record<string, unknown>>();
  
  if (existing) {
    // Update existing
    const seenCount = Number(existing.seen_count) + 1;
    const isTrusted = seenCount > 5 && Number(existing.trust_score) > 70;
    
    await db.prepare(`
      UPDATE device_fingerprints SET 
        user_id = COALESCE(user_id, ?),
        components = ?,
        confidence = ?,
        last_seen = ?,
        seen_count = ?,
        is_trusted = ?,
        trust_score = ?,
        metadata = ?
      WHERE fingerprint = ?
    `).bind(
      userId || null,
      JSON.stringify(components),
      calculateFingerprintConfidence(components),
      now,
      seenCount,
      isTrusted ? 1 : 0,
      calculateTrustScore(existing, seenCount),
      JSON.stringify({ lastIp: ip, lastUserAgent: userAgent }),
      fingerprint
    ).run();
    
    return mapRowToFingerprint({ ...existing, user_id: userId || existing.user_id, seen_count: seenCount, last_seen: now, is_trusted: isTrusted ? 1 : 0 });
  }
  
  // Create new
  const confidence = calculateFingerprintConfidence(components);
  const trustScore = calculateInitialTrustScore(components, ip);
  const labels = detectDeviceLabels(components, ip);
  
  const id = `dfp_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  await db.prepare(`
    INSERT INTO device_fingerprints (id, user_id, fingerprint, components, confidence, first_seen, last_seen, seen_count, is_trusted, trust_score, labels, metadata)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
  `).bind(id, userId || null, fingerprint, JSON.stringify(components), confidence, now, now, trustScore > 70 ? 1 : 0, trustScore, JSON.stringify(labels), JSON.stringify({ firstIp: ip, firstUserAgent: userAgent })).run();
  
  return {
    id,
    userId,
    fingerprint,
    components,
    confidence,
    firstSeen: now,
    lastSeen: now,
    seenCount: 1,
    isTrusted: trustScore > 70,
    trustScore,
    labels,
    metadata: { firstIp: ip, firstUserAgent: userAgent }
  };
}

function generateFingerprintHash(components: FingerprintComponents): string {
  const data = [
    components.canvas,
    components.webgl,
    components.audio,
    components.fonts.sort().join(","),
    components.plugins.sort().join(","),
    components.screen,
    components.timezone,
    components.language,
    components.hardware,
    components.battery,
    components.mediaDevices,
    components.permissions,
    components.webRTC
  ].join("|");
  
  return crypto.createHash("sha256").update(data).digest("hex").slice(0, 32);
}

function calculateFingerprintConfidence(components: FingerprintComponents): number {
  let confidence = 50;
  
  // More components = higher confidence
  if (components.canvas) confidence += 10;
  if (components.webgl) confidence += 10;
  if (components.audio) confidence += 5;
  if (components.fonts.length > 10) confidence += 5;
  if (components.plugins.length > 0) confidence += 5;
  if (components.webRTC) confidence += 10;
  if (components.hardware) confidence += 5;
  
  return Math.min(100, confidence);
}

function calculateInitialTrustScore(components: FingerprintComponents, ip: string): number {
  let score = 50;
  
  // Positive signals
  if (components.battery && components.battery !== "unknown") score += 10;
  if (components.mediaDevices && components.mediaDevices !== "unknown") score += 5;
  if (components.permissions && components.permissions !== "unknown") score += 5;
  
  // Negative signals
  if (components.webgl.includes("SwiftShader") || components.webgl.includes("llvmpipe")) score -= 20; // Software rendering
  if (components.plugins.length === 0) score -= 10;
  if (components.fonts.length < 5) score -= 10;
  
  return Math.max(0, Math.min(100, score));
}

function calculateTrustScore(existing: Record<string, unknown>, seenCount: number): number {
  let score = Number(existing.trust_score) || 50;
  
  // Increase trust with more sightings
  if (seenCount > 10) score += 10;
  else if (seenCount > 5) score += 5;
  
  // Check for consistent user association
  if (existing.user_id && seenCount > 3) score += 10;
  
  return Math.max(0, Math.min(100, score));
}

function detectDeviceLabels(components: FingerprintComponents, ip: string): string[] {
  const labels: string[] = [];
  
  // Bot detection
  if (components.webgl.includes("SwiftShader") || components.webgl.includes("llvmpipe")) {
    labels.push("bot");
  }
  if (components.plugins.length === 0 && components.fonts.length < 5) {
    labels.push("bot");
  }
  if (components.userAgent.includes("Headless") || components.userAgent.includes("PhantomJS")) {
    labels.push("bot");
  }
  
  // Emulator detection
  if (components.hardware.includes("goldfish") || components.hardware.includes("ranchu")) {
    labels.push("emulator");
  }
  if (components.screen.includes("1080x1920") && components.userAgent.includes("Android")) {
    labels.push("emulator");
  }
  
  // Rooted/jailbroken
  if (components.permissions.includes("root") || components.permissions.includes("su")) {
    labels.push("rooted");
  }
  
  // VPN/Proxy/Tor would be detected via IP reputation
  
  return [...new Set(labels)];
}

function mapRowToFingerprint(row: Record<string, unknown>): DeviceFingerprint {
  return {
    id: row.id as string,
    userId: row.user_id as string | undefined,
    fingerprint: row.fingerprint as string,
    components: JSON.parse(row.components as string),
    confidence: Number(row.confidence),
    firstSeen: row.first_seen as string,
    lastSeen: row.last_seen as string,
    seenCount: Number(row.seen_count),
    isTrusted: Boolean(row.is_trusted),
    trustScore: Number(row.trust_score),
    labels: JSON.parse(row.labels as string || "[]"),
    metadata: JSON.parse(row.metadata as string || "{}")
  };
}

// ============================================================================
// FRAUD DETECTION
// ============================================================================

/**
 * Evaluate fraud risk for an action
 */
export async function evaluateFraudRisk(
  userId: string,
  action: string,
  context: {
    ip: string;
    userAgent: string;
    deviceFingerprint?: string;
    metadata?: Record<string, unknown>;
  }
): Promise<{ riskScore: number; threatLevel: ThreatLevel; action: RiskAction; signals: TakeoverSignal[]; rulesTriggered: string[] }> {
  const db = getDB();
  
  // Get user risk profile
  const riskProfile = await getUserRiskProfile(userId);
  
  // Get active fraud rules
  const rules = await db.prepare("SELECT * FROM fraud_rules WHERE is_active = 1 ORDER BY priority DESC").all<Record<string, unknown>>();
  
  let riskScore = riskProfile.overallRiskScore;
  const signals: TakeoverSignal[] = [];
  const rulesTriggered: string[] = [];
  let highestSeverity: ThreatLevel = "low";
  let recommendedAction: RiskAction = "allow";
  
  // Evaluate each rule
  for (const rule of rules.results || []) {
    const fraudRule: FraudRule = {
      id: rule.id as string,
      name: rule.name as string,
      description: rule.description as string,
      type: rule.type as FraudType,
      severity: rule.severity as ThreatLevel,
      conditions: JSON.parse(rule.conditions as string),
      action: rule.action as RiskAction,
      isActive: Boolean(rule.is_active),
      priority: Number(rule.priority),
      tags: JSON.parse(rule.tags as string || "[]"),
      createdAt: rule.created_at as string,
      updatedAt: rule.updated_at as string
    };
    
    const matches = evaluateFraudConditions(fraudRule.conditions, { userId, action, ...context, riskProfile });
    
    if (matches.matched) {
      rulesTriggered.push(fraudRule.id);
      riskScore = Math.max(riskScore, matches.score);
      
      // Add signal
      signals.push({
        type: fraudRule.type === "account_takeover" ? "impossible_travel" : "behavioral_deviation",
        severity: fraudRule.severity,
        description: `Rule triggered: ${fraudRule.name}`,
        evidence: { ruleId: fraudRule.id, matchedConditions: matches.matchedConditions },
        confidence: matches.score,
        detectedAt: nowIso()
      });
      
      // Update severity and action
      if (severityWeight(fraudRule.severity) > severityWeight(highestSeverity)) {
        highestSeverity = fraudRule.severity;
        recommendedAction = fraudRule.action;
      }
    }
  }
  
  // Check for impossible travel
  const travelSignal = await checkImpossibleTravel(userId, context.ip);
  if (travelSignal) {
    signals.push(travelSignal);
    riskScore = Math.max(riskScore, 70);
    if (severityWeight("high") > severityWeight(highestSeverity)) highestSeverity = "high";
    recommendedAction = "challenge";
  }
  
  // Check for new device
  const deviceSignal = await checkNewDevice(userId, context.deviceFingerprint);
  if (deviceSignal) {
    signals.push(deviceSignal);
    riskScore = Math.max(riskScore, 50);
  }
  
  // Check for credential stuffing
  const credentialSignal = await checkCredentialStuffing(userId, context.ip);
  if (credentialSignal) {
    signals.push(credentialSignal);
    riskScore = Math.max(riskScore, 80);
    if (severityWeight("critical") > severityWeight(highestSeverity)) highestSeverity = "critical";
    recommendedAction = "block";
  }
  
  // Check behavioral anomalies
  const behavioralSignals = await checkBehavioralAnomalies(userId, action, context);
  signals.push(...behavioralSignals);
  
  // Update risk profile
  await updateUserRiskProfile(userId, riskScore, signals);
  
  return {
    riskScore: Math.min(100, riskScore),
    threatLevel: highestSeverity,
    action: recommendedAction,
    signals,
    rulesTriggered
  };
}

function evaluateFraudConditions(
  conditions: FraudCondition[],
  context: Record<string, unknown>
): { matched: boolean; score: number; matchedConditions: string[] } {
  let totalWeight = 0;
  let matchedWeight = 0;
  const matchedConditions: string[] = [];
  
  for (const condition of conditions) {
    totalWeight += condition.weight;
    const value = getNestedValue(context, condition.field);
    
    let matched = false;
    switch (condition.operator) {
      case "equals":
        matched = value === condition.value;
        break;
      case "not_equals":
        matched = value !== condition.value;
        break;
      case "in":
        matched = Array.isArray(condition.value) && (condition.value as unknown[]).includes(value);
        break;
      case "not_in":
        matched = Array.isArray(condition.value) && !(condition.value as unknown[]).includes(value);
        break;
      case "greater_than":
        matched = Number(value) > Number(condition.value);
        break;
      case "less_than":
        matched = Number(value) < Number(condition.value);
        break;
      case "contains":
        matched = String(value).includes(String(condition.value));
        break;
      case "regex":
        matched = new RegExp(condition.value as string).test(String(value));
        break;
      case "exists":
        matched = value !== undefined && value !== null;
        break;
    }
    
    if (matched) {
      matchedWeight += condition.weight;
      matchedConditions.push(condition.field);
    }
  }
  
  const score = totalWeight > 0 ? (matchedWeight / totalWeight) * 100 : 0;
  return { matched: score > 50, score, matchedConditions };
}

function getNestedValue(obj: Record<string, unknown>, path: string): unknown {
  return path.split(".").reduce((current, key) => (current as Record<string, unknown>)?.[key], obj);
}

function severityWeight(severity: ThreatLevel): number {
  const weights = { low: 1, medium: 2, high: 3, critical: 4 };
  return weights[severity];
}

async function getUserRiskProfile(userId: string): Promise<UserRiskProfile> {
  const db = getDB();
  
  let row = await db.prepare("SELECT * FROM user_risk_profiles WHERE user_id = ?").bind(userId).first<Record<string, unknown>>();
  
  if (!row) {
    // Create default
    const profile: UserRiskProfile = {
      userId,
      overallRiskScore: 10,
      riskLevel: "low",
      factors: [],
      trustedDevices: [],
      suspiciousActivities: [],
      verificationStatus: { email: false, phone: false, identity: false, address: false, payment: false, level: "unverified" },
      accountAge: 0,
      lastRiskUpdate: nowIso()
    };
    
    await db.prepare(`
      INSERT INTO user_risk_profiles (user_id, overall_risk_score, risk_level, factors, trusted_devices, suspicious_activities, verification_status, account_age, last_risk_update)
      VALUES (?, 10, 'low', '[]', '[]', '[]', '{"email":0,"phone":0,"identity":0,"address":0,"payment":0,"level":"unverified"}', 0, ?)
    `).bind(userId, nowIso()).run();
    
    return profile;
  }
  
  return {
    userId: row.user_id as string,
    overallRiskScore: Number(row.overall_risk_score),
    riskLevel: row.risk_level as ThreatLevel,
    factors: JSON.parse(row.factors as string || "[]"),
    trustedDevices: JSON.parse(row.trusted_devices as string || "[]"),
    suspiciousActivities: JSON.parse(row.suspicious_activities as string || "[]"),
    verificationStatus: JSON.parse(row.verification_status as string),
    accountAge: Number(row.account_age),
    lastRiskUpdate: row.last_risk_update as string
  };
}

async function updateUserRiskProfile(userId: string, riskScore: number, signals: TakeoverSignal[]): Promise<void> {
  const db = getDB();
  const now = nowIso();
  
  const riskLevel: ThreatLevel = riskScore >= 80 ? "critical" : riskScore >= 60 ? "high" : riskScore >= 30 ? "medium" : "low";
  
  await db.prepare(`
    UPDATE user_risk_profiles SET overall_risk_score = ?, risk_level = ?, last_risk_update = ?
    WHERE user_id = ?
  `).bind(riskScore, riskLevel, now, userId).run();
  
  // Add suspicious activities
  for (const signal of signals) {
    if (signal.severity === "high" || signal.severity === "critical") {
      const activityId = `sa_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
      await db.prepare(`
        INSERT INTO suspicious_activities (id, user_id, type, severity, description, detected_at, action_taken)
        VALUES (?, ?, ?, ?, ?, ?, 'review')
      `).bind(activityId, userId, signal.type, signal.severity, signal.description, signal.detectedAt).run();
    }
  }
}

async function checkImpossibleTravel(userId: string, ip: string): Promise<TakeoverSignal | null> {
  const db = getDB();
  
  // Get last login location
  const lastLogin = await db.prepare(`
    SELECT ip, timestamp FROM security_events
    WHERE user_id = ? AND event_type = 'login' AND ip != ?
    ORDER BY timestamp DESC LIMIT 1
  `).bind(userId, ip).first<{ ip: string; timestamp: string }>();
  
  if (!lastLogin) return null;
  
  // Get geo locations (would use IP geolocation service)
  const currentGeo = await getGeoLocation(ip);
  const lastGeo = await getGeoLocation(lastLogin.ip);
  
  if (!currentGeo || !lastGeo) return null;
  
  // Calculate distance
  const distance = calculateDistance(currentGeo.latitude, currentGeo.longitude, lastGeo.latitude, lastGeo.longitude);
  const timeDiff = (Date.now() - new Date(lastLogin.timestamp).getTime()) / (1000 * 60 * 60); // hours
  
  // Impossible if distance > 1000km and time < distance/800 (flight speed)
  const maxTravelSpeed = 800; // km/h
  const requiredTime = distance / maxTravelSpeed;
  
  if (timeDiff < requiredTime && distance > 1000) {
    return {
      type: "impossible_travel",
      severity: "high",
      description: `Impossible travel: ${distance.toFixed(0)}km in ${timeDiff.toFixed(1)}h`,
      evidence: { distance, timeDiff, requiredTime, currentLocation: currentGeo, lastLocation: lastGeo },
      confidence: 90,
      detectedAt: nowIso()
    };
  }
  
  return null;
}

async function checkNewDevice(userId: string, deviceFingerprint?: string): Promise<TakeoverSignal | null> {
  if (!deviceFingerprint) return null;
  
  const db = getDB();
  
  const trusted = await db.prepare(`
    SELECT 1 FROM device_fingerprints WHERE user_id = ? AND fingerprint = ? AND is_trusted = 1
  `).bind(userId, deviceFingerprint).first();
  
  if (!trusted) {
    return {
      type: "new_device",
      severity: "medium",
      description: "Login from unrecognized device",
      evidence: { deviceFingerprint },
      confidence: 70,
      detectedAt: nowIso()
    };
  }
  
  return null;
}

async function checkCredentialStuffing(userId: string, ip: string): Promise<TakeoverSignal | null> {
  const db = getDB();
  
  // Check recent failed logins from same IP
  const recentFailures = await db.prepare(`
    SELECT COUNT(*) as count FROM security_events
    WHERE ip = ? AND event_type = 'login' AND json_extract(details, '$.success') = 0
    AND timestamp > datetime('now', '-1 hour')
  `).bind(ip).first<{ count: number }>();
  
  if (recentFailures && recentFailures.count > 10) {
    return {
      type: "credential_stuffing",
      severity: "critical",
      description: `Credential stuffing detected: ${recentFailures.count} failed attempts from IP`,
      evidence: { ip, failedAttempts: recentFailures.count },
      confidence: 95,
      detectedAt: nowIso()
    };
  }
  
  return null;
}

async function checkBehavioralAnomalies(userId: string, action: string, context: Record<string, unknown>): Promise<TakeoverSignal[]> {
  const signals: TakeoverSignal[] = [];
  const db = getDB();
  
  // Get user's typical behavior
  const behavior = await db.prepare(`
    SELECT event_type, COUNT(*) as count, AVG(json_extract(details, '$.duration')) as avg_duration
    FROM security_events WHERE user_id = ? AND timestamp > datetime('now', '-30 days')
    GROUP BY event_type
  `).bind(userId).all<{ event_type: string; count: number; avg_duration: number }>();
  
  // Check for unusual action frequency
  const actionStats = behavior.results?.find(b => b.event_type === action);
  if (actionStats && actionStats.count > 0) {
    // Would need current rate vs historical
  }
  
  return signals;
}

// ============================================================================
// GEO LOCATION
// ============================================================================

async function getGeoLocation(ip: string): Promise<GeoLocation | null> {
  // In production, use MaxMind, IPInfo, or similar service
  // This is a mock implementation
  return {
    country: "US",
    region: "CA",
    city: "San Francisco",
    latitude: 37.7749,
    longitude: -122.4194,
    isp: "Example ISP",
    asn: 12345,
    isVpn: false,
    isProxy: false,
    isTor: false,
    isDatacenter: false,
    timezone: "America/Los_Angeles"
  };
}

function calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371; // Earth radius in km
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat/2) * Math.sin(dLat/2) +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
    Math.sin(dLon/2) * Math.sin(dLon/2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1-a));
  return R * c;
}

// ============================================================================
// ACCOUNT TAKEOVER PROTECTION
// ============================================================================

export async function detectAccountTakeover(userId: string): Promise<AccountTakeoverSignal> {
  const db = getDB();
  const now = nowIso();
  
  const signals: TakeoverSignal[] = [];
  let riskScore = 0;
  
  // Check recent security events
  const events = await db.prepare(`
    SELECT * FROM security_events WHERE user_id = ? AND timestamp > datetime('now', '-7 days')
    ORDER BY timestamp DESC
  `).bind(userId).all<Record<string, unknown>>();
  
  // Multiple device logins
  const deviceFingerprints = new Set(events.results?.map(e => e.device_fingerprint).filter(Boolean) || []);
  if (deviceFingerprints.size > 3) {
    signals.push({
      type: "device_fingerprint_change",
      severity: "high",
      description: `Multiple devices used: ${deviceFingerprints.size}`,
      evidence: { deviceCount: deviceFingerprints.size },
      confidence: 80,
      detectedAt: now
    });
    riskScore += 30;
  }
  
  // Multiple locations
  const ips = new Set(events.results?.map(e => e.ip).filter(Boolean) || []);
  if (ips.size > 5) {
    signals.push({
      type: "new_location",
      severity: "medium",
      description: `Multiple locations: ${ips.size} unique IPs`,
      evidence: { ipCount: ips.size },
      confidence: 60,
      detectedAt: now
    });
    riskScore += 20;
  }
  
  // Password changes
  const passwordChanges = events.results?.filter(e => e.event_type === "password_change").length || 0;
  if (passwordChanges > 1) {
    signals.push({
      type: "credential_stuffing",
      severity: "high",
      description: `Multiple password changes: ${passwordChanges}`,
      evidence: { passwordChanges },
      confidence: 70,
      detectedAt: now
    });
    riskScore += 25;
  }
  
  // Failed logins followed by success
  const recentEvents = events.results || [];
  for (let i = 1; i < recentEvents.length; i++) {
    if (recentEvents[i].event_type === "login" && JSON.parse(recentEvents[i].details as string || "{}").success === true) {
      const prevFailed = recentEvents.slice(Math.max(0, i-5), i).filter(e => e.event_type === "login" && JSON.parse(e.details as string || "{}").success === false);
      if (prevFailed.length > 3) {
        signals.push({
          type: "password_spray",
          severity: "high",
          description: `Successful login after ${prevFailed.length} failures`,
          evidence: { failedBeforeSuccess: prevFailed.length },
          confidence: 85,
          detectedAt: now
        });
        riskScore += 35;
        break;
      }
    }
  }
  
  // Session anomalies
  const sessionEvents = events.results?.filter(e => e.session_id) || [];
  const sessions = new Set(sessionEvents.map(e => e.session_id));
  if (sessions.size > 10) {
    signals.push({
      type: "session_anomaly",
      severity: "medium",
      description: `Unusual number of concurrent sessions: ${sessions.size}`,
      evidence: { sessionCount: sessions.size },
      confidence: 50,
      detectedAt: now
    });
    riskScore += 15;
  }
  
  let recommendedAction: RiskAction = "allow";
  if (riskScore >= 80) recommendedAction = "block";
  else if (riskScore >= 60) recommendedAction = "challenge";
  else if (riskScore >= 40) recommendedAction = "review";
  else if (riskScore >= 20) recommendedAction = "require_verification";
  
  return {
    userId,
    signals,
    riskScore: Math.min(100, riskScore),
    recommendedAction,
    detectedAt: now
  };
}

export async function enforceAccountSecurity(
  userId: string,
  action: RiskAction,
  reason: string
): Promise<{ success: boolean; message: string }> {
  const db = getDB();
  const now = nowIso();
  
  switch (action) {
    case "challenge":
      // Require step-up authentication
      await db.prepare(`
        INSERT INTO security_challenges (id, user_id, type, reason, status, created_at)
        VALUES (?, ?, 'step_up', ?, 'pending', ?)
      `).bind(`chal_${Date.now()}`, userId, reason, now).run();
      return { success: true, message: "Step-up authentication required" };
      
    case "block":
      // Block IP and terminate sessions
      await db.prepare("UPDATE users SET banned = 1, ban_reason = ? WHERE uid = ?").bind(reason, userId).run();
      await db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId).run();
      return { success: true, message: "Account blocked" };
      
    case "force_password_reset":
      await db.prepare("UPDATE users SET must_reset_password = 1 WHERE uid = ?").bind(userId).run();
      await db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId).run();
      return { success: true, message: "Password reset required" };
      
    case "terminate_session":
      await db.prepare("DELETE FROM sessions WHERE user_id = ?").bind(userId).run();
      return { success: true, message: "All sessions terminated" };
      
    case "require_verification":
      await db.prepare("UPDATE users SET requires_verification = 1 WHERE uid = ?").bind(userId).run();
      return { success: true, message: "Additional verification required" };
      
    default:
      return { success: true, message: "No action taken" };
  }
}

// ============================================================================
// COMPLIANCE
// ============================================================================

export async function logComplianceEvent(
  userId: string,
  framework: ComplianceFramework,
  eventType: ComplianceRecord["eventType"],
  details: Record<string, unknown>,
  legalBasis: string,
  processedBy: string,
  retentionDays?: number
): Promise<void> {
  const db = getDB();
  const now = nowIso();
  
  const id = `comp_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  const retentionExpiresAt = retentionDays ? new Date(Date.now() + retentionDays * 24 * 60 * 60 * 1000).toISOString() : undefined;
  
  await db.prepare(`
    INSERT INTO compliance_records (id, user_id, framework, event_type, details, legal_basis, processed_by, timestamp, retention_expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, userId, framework, eventType, JSON.stringify(details), legalBasis, processedBy, now, retentionExpiresAt || null).run();
}

export async function createDataSubjectRequest(
  userId: string,
  type: DataSubjectRequest["type"],
  requestDetails: Record<string, unknown>
): Promise<DataSubjectRequest> {
  const db = getDB();
  const now = nowIso();
  
  const id = `dsr_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  await db.prepare(`
    INSERT INTO data_subject_requests (id, user_id, type, status, request_details, requested_at)
    VALUES (?, ?, ?, 'pending', ?, ?)
  `).bind(id, userId, type, JSON.stringify(requestDetails), now).run();
  
  return {
    id,
    userId,
    type,
    status: "pending",
    requestDetails,
    requestedAt: now
  };
}

export async function processDataSubjectRequest(
  requestId: string,
  assignedTo: string,
  responseDetails: Record<string, unknown>
): Promise<DataSubjectRequest | null> {
  const db = getDB();
  const now = nowIso();
  
  await db.prepare(`
    UPDATE data_subject_requests SET status = 'completed', response_details = ?, completed_at = ?, assigned_to = ?
    WHERE id = ?
  `).bind(JSON.stringify(responseDetails), now, assignedTo, requestId).run();
  
  const row = await db.prepare("SELECT * FROM data_subject_requests WHERE id = ?").bind(requestId).first<Record<string, unknown>>();
  if (!row) return null;
  
  return {
    id: row.id as string,
    userId: row.user_id as string,
    type: row.type as DataSubjectRequest["type"],
    status: row.status as DataSubjectRequest["status"],
    requestDetails: JSON.parse(row.request_details as string),
    responseDetails: JSON.parse(row.response_details as string),
    requestedAt: row.requested_at as string,
    completedAt: row.completed_at as string,
    assignedTo: row.assigned_to as string | undefined
  };
}

// ============================================================================
// THREAT INTELLIGENCE
// ============================================================================

export async function createThreatFeed(
  ownerId: string,
  data: {
    name: string;
    url: string;
    type: ThreatIntelligenceFeed["type"];
    format: ThreatIntelligenceFeed["format"];
    apiKey?: string;
    updateInterval: number;
  }
): Promise<ThreatIntelligenceFeed> {
  const db = getDB();
  const now = nowIso();
  
  const id = `feed_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  
  const feed: ThreatIntelligenceFeed = {
    id,
    name: data.name,
    url: data.url,
    type: data.type,
    format: data.format,
    apiKey: data.apiKey,
    updateInterval: data.updateInterval,
    isActive: true,
    stats: { totalIndicators: 0, newIndicators: 0, expiredIndicators: 0, falsePositives: 0, lastFetchDuration: 0 }
  };
  
  await db.prepare(`
    INSERT INTO threat_intelligence_feeds (id, name, url, type, format, api_key, update_interval, is_active, stats, owner_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `).bind(id, feed.name, feed.url, feed.type, feed.format, feed.apiKey || null, feed.updateInterval, JSON.stringify(feed.stats), ownerId, now).run();
  
  return feed;
}

export async function fetchThreatFeed(feedId: string): Promise<{ added: number; updated: number; errors: string[] }> {
  const db = getDB();
  const now = nowIso();
  const startTime = Date.now();
  
  const row = await db.prepare("SELECT * FROM threat_intelligence_feeds WHERE id = ? AND is_active = 1").bind(feedId).first<Record<string, unknown>>();
  if (!row) throw new Error("Feed not found or inactive");
  
  const feed: ThreatIntelligenceFeed = {
    id: row.id as string,
    name: row.name as string,
    url: row.url as string,
    type: row.type as ThreatIntelligenceFeed["type"],
    format: row.format as ThreatIntelligenceFeed["format"],
    apiKey: row.api_key as string | undefined,
    updateInterval: Number(row.update_interval),
    isActive: Boolean(row.is_active),
    lastUpdated: row.last_updated as string | undefined,
    stats: JSON.parse(row.stats as string)
  };
  
  // Fetch feed data (simplified)
  const errors: string[] = [];
  let added = 0;
  let updated = 0;
  
  try {
    // In production, fetch and parse feed based on format
    // For now, simulate
    await new Promise(r => setTimeout(r, 100));
    added = 100;
    updated = 50;
  } catch (e) {
    errors.push(e instanceof Error ? e.message : String(e));
  }
  
  // Update feed stats
  const newStats = {
    ...feed.stats,
    totalIndicators: feed.stats.totalIndicators + added,
    newIndicators: added,
    lastFetchDuration: Date.now() - startTime
  };
  
  await db.prepare("UPDATE threat_intelligence_feeds SET last_updated = ?, stats = ? WHERE id = ?")
    .bind(now, JSON.stringify(newStats), feedId).run();
  
  return { added, updated, errors };
}

export async function checkThreatIndicators(ip: string, domain?: string, hash?: string): Promise<ThreatIndicator[]> {
  const db = getDB();
  const indicators: ThreatIndicator[] = [];
  
  // Check IP reputation
  const ipThreats = await db.prepare(`
    SELECT * FROM threat_indicators WHERE type = 'ip' AND value = ? AND expires_at > ?
  `).bind(ip, nowIso()).all<Record<string, unknown>>();
  
  for (const threat of ipThreats.results || []) {
    indicators.push({
      type: "ip_reputation",
      source: threat.source as string,
      confidence: Number(threat.confidence),
      description: threat.description as string,
      details: JSON.parse(threat.details as string || "{}")
    });
  }
  
  // Check domain reputation
  if (domain) {
    const domainThreats = await db.prepare(`
      SELECT * FROM threat_indicators WHERE type = 'domain' AND value = ? AND expires_at > ?
    `).bind(domain, nowIso()).all<Record<string, unknown>>();
    
    for (const threat of domainThreats.results || []) {
      indicators.push({
        type: "domain_reputation",
        source: threat.source as string,
        confidence: Number(threat.confidence),
        description: threat.description as string,
        details: JSON.parse(threat.details as string || "{}")
      });
    }
  }
  
  return indicators;
}

// ============================================================================
// SECURITY AUDIT LOG
// ============================================================================

export async function logSecurityAudit(
  actorId: string,
  actorType: SecurityAuditLog["actorType"],
  action: string,
  resourceType: string,
  resourceId: string,
  oldValues?: Record<string, unknown>,
  newValues?: Record<string, unknown>,
  ip?: string,
  userAgent?: string,
  result: SecurityAuditLog["result"] = "success"
): Promise<void> {
  const db = getDB();
  const now = nowIso();
  
  const id = `audit_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
  const riskScore = calculateAuditRiskScore(action, result);
  
  await db.prepare(`
    INSERT INTO security_audit_logs (id, actor_id, actor_type, action, resource_type, resource_id,
                                     old_values, new_values, ip, user_agent, result, risk_score, timestamp)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).bind(id, actorId, actorType, action, resourceType, resourceId,
    JSON.stringify(oldValues || {}), JSON.stringify(newValues || {}),
    ip || "unknown", userAgent || "unknown", result, riskScore, now).run();
}

function calculateAuditRiskScore(action: string, result: SecurityAuditLog["result"]): number {
  let score = 10;
  
  const highRiskActions = ["delete_user", "modify_permissions", "export_data", "change_security_settings", "disable_2fa"];
  if (highRiskActions.includes(action)) score += 40;
  
  if (result === "failure") score += 30;
  else if (result === "partial") score += 15;
  
  return Math.min(100, score);
}

// ============================================================================
// ROUTE REGISTRATION
// ============================================================================

export function registerSecurityRoutes(app: { 
  get: (path: string, handler: (c: Context) => Promise<Response>) => void; 
  post: (path: string, handler: (c: Context) => Promise<Response>) => void;
  patch: (path: string, handler: (c: Context) => Promise<Response>) => void;
  delete: (path: string, handler: (c: Context) => Promise<Response>) => void;
}) {
  // Device Fingerprinting
  app.post("/api/security/fingerprint", async (c) => {
    const auth = c.get("user");
    // Allow unauthenticated for pre-login fingerprinting
    const userId = auth?.uid;
    
    const body = await c.req.json();
    const ip = clientIp(c);
    const userAgent = c.req.header("user-agent") || "unknown";
    
    const fingerprint = await processDeviceFingerprint(userId, body.components, ip, userAgent);
    return json({ fingerprint });
  });
  
  // Fraud Detection
  app.post("/api/security/fraud/evaluate", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const { action, metadata } = body;
    
    const ip = clientIp(c);
    const userAgent = c.req.header("user-agent") || "unknown";
    
    const result = await evaluateFraudRisk(auth.uid, action, {
      ip,
      userAgent,
      deviceFingerprint: metadata?.deviceFingerprint,
      metadata
    });
    
    return json(result);
  });
  
  // Account Takeover
  app.post("/api/security/ato/detect", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const result = await detectAccountTakeover(auth.uid);
    return json(result);
  });
  
  app.post("/api/security/ato/enforce", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const result = await enforceAccountSecurity(auth.uid, body.action, body.reason);
    return json(result);
  });
  
  // Risk Profile
  app.get("/api/security/risk/profile", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const profile = await getUserRiskProfile(auth.uid);
    return json({ profile });
  });
  
  // Compliance
  app.post("/api/security/compliance/log", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    await logComplianceEvent(auth.uid, body.framework, body.eventType, body.details, body.legalBasis, body.processedBy, body.retentionDays);
    return json({ ok: true });
  });
  
  app.post("/api/security/compliance/dsr", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const body = await c.req.json();
    const dsr = await createDataSubjectRequest(auth.uid, body.type, body.requestDetails);
    return json({ request: dsr }, 201);
  });
  
  app.post("/api/security/compliance/dsr/:id/process", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    // Check admin
    const isAdmin = await db.prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const body = await c.req.json();
    const dsr = await processDataSubjectRequest(c.req.param("id"), auth.uid, body.responseDetails);
    return json({ request: dsr });
  });
  
  // Threat Intelligence
  app.post("/api/security/threats/feeds", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const isAdmin = await db.prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const body = await c.req.json();
    const feed = await createThreatFeed(auth.uid, body);
    return json({ feed }, 201);
  });
  
  app.post("/api/security/threats/feeds/:id/fetch", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const isAdmin = await db.prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const result = await fetchThreatFeed(c.req.param("id"));
    return json(result);
  });
  
  app.get("/api/security/threats/check", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const ip = c.req.query("ip") || clientIp(c);
    const domain = c.req.query("domain");
    const hash = c.req.query("hash");
    
    const indicators = await checkThreatIndicators(ip, domain, hash);
    return json({ indicators });
  });
  
  // Security Events
  app.get("/api/security/events", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "50")));
    const events = await db.prepare(`
      SELECT * FROM security_events WHERE user_id = ? ORDER BY timestamp DESC LIMIT ?
    `).bind(auth.uid, limit).all<Record<string, unknown>>();
    
    return json({ events: events.results || [] });
  });
  
  // Audit Logs (admin)
  app.get("/api/security/audit", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const isAdmin = await db.prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const limit = Math.min(100, Math.max(1, parseInt(c.req.query("limit") || "50")));
    const logs = await db.prepare(`
      SELECT * FROM security_audit_logs ORDER BY timestamp DESC LIMIT ?
    `).bind(limit).all<Record<string, unknown>>();
    
    return json({ logs: logs.results || [] });
  });
  
  // Fraud Rules (admin)
  app.post("/api/security/fraud/rules", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const isAdmin = await db.prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const body = await c.req.json();
    const id = `rule_${Date.now()}_${crypto.randomBytes(6).toString("hex")}`;
    const now = nowIso();
    
    await db.prepare(`
      INSERT INTO fraud_rules (id, name, description, type, severity, conditions, action, is_active, priority, tags, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)
    `).bind(id, body.name, body.description, body.type, body.severity, JSON.stringify(body.conditions), body.action, body.priority || 0, JSON.stringify(body.tags || []), now, now).run();
    
    return json({ id }, 201);
  });
  
  app.get("/api/security/fraud/rules", async (c) => {
    const auth = c.get("user");
    if (!auth) return err("Unauthorized", 401);
    
    const isAdmin = await db.prepare("SELECT 1 FROM admin_users WHERE uid = ?").bind(auth.uid).first();
    if (!isAdmin) return err("Forbidden", 403);
    
    const rules = await db.prepare("SELECT * FROM fraud_rules ORDER BY priority DESC").all<Record<string, unknown>>();
    return json({ rules: rules.results || [] });
  });
}

const db = getDB();

