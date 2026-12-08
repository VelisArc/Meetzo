/**
 * Meetzo Web - Security & Fraud Detection Client
 * 
 * TypeScript client for security features including
 * fraud detection, device fingerprinting, account protection
 */

import { getApiUrl } from "./api";

// ============================================================================
// TYPE DEFINITIONS
// ============================================================================

export type ThreatLevel = "low" | "medium" | "high" | "critical";
export type FraudType = "account_takeover" | "fake_profile" | "scam" | "spam" | "bot_activity" | "credential_stuffing" | "payment_fraud" | "promo_abuse" | "collusion" | "sybil_attack";
export type RiskAction = "allow" | "challenge" | "block" | "review" | "quarantine" | "require_verification" | "force_password_reset" | "terminate_session";

export interface SecurityEvent {
  id: string;
  userId?: string;
  sessionId?: string;
  ip: string;
  userAgent: string;
  deviceFingerprint?: string;
  eventType: "login" | "logout" | "password_change" | "email_change" | "phone_change" | "2fa_change" | "device_register" | "device_remove" | "api_call" | "suspicious_activity" | "policy_violation";
  riskScore: number;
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
  memory: number;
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
  reputationScore: number;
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
  type: "ip_reputation" | "device_reputation" | "behavioral_anomaly" | "known_fraud_pattern" | "credential_leak" | "malware" | "botnet" | "credential_stuffing";
  source: string;
  confidence: number;
  description: string;
  details: Record<string, unknown>;
}

export interface DeviceFingerprint {
  id: string;
  userId?: string;
  fingerprint: string;
  components: FingerprintComponents;
  confidence: number;
  firstSeen: string;
  lastSeen: string;
  seenCount: number;
  isTrusted: boolean;
  trustScore: number;
  labels: string[];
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
  overallRiskScore: number;
  riskLevel: ThreatLevel;
  factors: RiskFactor[];
  trustedDevices: string[];
  suspiciousActivities: SuspiciousActivity[];
  verificationStatus: VerificationStatus;
  accountAge: number;
  lastRiskUpdate: string;
}

export interface RiskFactor {
  type: "device" | "location" | "behavior" | "network" | "credential" | "social" | "transaction";
  score: number;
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
}

export interface FraudEvaluationResult {
  riskScore: number;
  threatLevel: ThreatLevel;
  action: RiskAction;
  signals: TakeoverSignal[];
  rulesTriggered: string[];
}

export interface ModerationQueueItem {
  id: string;
  contentId: string;
  contentType: string;
  content: string;
  userId: string;
  reporterId?: string;
  priority: "low" | "normal" | "high" | "urgent";
  status: "pending" | "in_review" | "resolved" | "escalated";
  assignedTo?: string;
  aiResult?: Record<string, unknown>;
  humanDecision?: ModerationDecision;
  createdAt: string;
  updatedAt: string;
}

export interface ModerationDecision {
  action: RiskAction;
  categories: string[];
  reasoning: string;
  decidedBy: string;
  decidedAt: string;
  notes?: string;
}

export interface ContentPolicy {
  id: string;
  name: string;
  description: string;
  category: string;
  severity: "low" | "medium" | "high" | "critical";
  patterns: string[];
  keywords: string[];
  action: RiskAction;
  threshold: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SecurityChallenge {
  id: string;
  userId: string;
  type: string;
  reason: string;
  status: "pending" | "completed" | "failed";
  createdAt: string;
  completedAt?: string;
}

// ============================================================================
// DEVICE FINGERPRINTING
// ============================================================================

/**
 * Generate device fingerprint components
 */
export function generateDeviceFingerprint(): FingerprintComponents {
  const canvas = getCanvasFingerprint();
  const webgl = getWebGLFingerprint();
  const audio = getAudioFingerprint();
  const fonts = getFontList();
  const plugins = getPluginList();
  const screen = `${window.screen.width}x${window.screen.height}x${window.screen.colorDepth}`;
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const language = navigator.language;
  const hardware = navigator.hardwareConcurrency?.toString() || "unknown";
  const battery = getBatteryInfo();
  const mediaDevices = getMediaDevicesInfo();
  const permissions = getPermissionsInfo();
  
  return {
    canvas,
    webgl,
    audio,
    fonts,
    plugins,
    screen,
    timezone,
    language,
    hardware,
    battery,
    mediaDevices,
    permissions,
    cookies: navigator.cookieEnabled,
    localStorage: !!window.localStorage,
    sessionStorage: !!window.sessionStorage,
    indexedDB: !!window.indexedDB,
    webRTC: getWebRTCInfo(),
    userAgent: navigator.userAgent,
    acceptLanguage: navigator.languages.join(","),
    acceptEncoding: "gzip, deflate, br",
    doNotTrack: navigator.doNotTrack === "1"
  };
}

function getCanvasFingerprint(): string {
  try {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (!ctx) return "no-canvas";
    
    ctx.textBaseline = "top";
    ctx.font = "14px Arial";
    ctx.fillStyle = "#f60";
    ctx.fillRect(125, 1, 62, 20);
    ctx.fillStyle = "#069";
    ctx.fillText("Meetzo Fingerprint 🔐", 2, 15);
    ctx.fillStyle = "rgba(102, 204, 0, 0.7)";
    ctx.fillText("Meetzo Fingerprint 🔐", 4, 17);
    
    return canvas.toDataURL().slice(0, 100);
  } catch {
    return "canvas-error";
  }
}

function getWebGLFingerprint(): string {
  try {
    const canvas = document.createElement("canvas");
    const gl = (canvas.getContext("webgl") ||
      canvas.getContext("experimental-webgl")) as WebGLRenderingContext | null;
    if (!gl) return "no-webgl";
    
    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = debugInfo ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL) : "unknown";
    const vendor = debugInfo ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL) : "unknown";
    
    return `${vendor} ~ ${renderer}`;
  } catch {
    return "webgl-error";
  }
}

function getAudioFingerprint(): string {
  try {
    const AudioContextCtor = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const audioContext = new AudioContextCtor();
    const oscillator = audioContext.createOscillator();
    const analyser = audioContext.createAnalyser();
    const gainNode = audioContext.createGain();
    const scriptProcessor = audioContext.createScriptProcessor(4096, 1, 1);
    
    oscillator.type = "triangle";
    oscillator.frequency.value = 10000;
    gainNode.gain.value = 0;
    
    oscillator.connect(analyser);
    analyser.connect(scriptProcessor);
    scriptProcessor.connect(gainNode);
    gainNode.connect(audioContext.destination);
    
    oscillator.start(0);
    
    const fingerprint = audioContext.sampleRate + "|" + audioContext.state;
    audioContext.close();
    
    return fingerprint;
  } catch {
    return "audio-error";
  }
}

function getFontList(): string[] {
  const baseFonts = [
    "Arial", "Helvetica", "Times New Roman", "Courier New",
    "Verdana", "Georgia", "Palatino", "Garamond", "Bookman",
    "Comic Sans MS", "Trebuchet MS", "Arial Black", "Impact"
  ];
  
  const detected: string[] = [];
  const testString = "mmmmmmmmmmlli";
  const testSize = "72px";
  const h = document.getElementsByTagName("body")[0];
  
  const s = document.createElement("span");
  s.style.fontSize = testSize;
  s.innerHTML = testString;
  const defaultWidth: { [key: string]: number } = {};
  const defaultHeight: { [key: string]: number } = {};
  
  for (const font of baseFonts) {
    s.style.fontFamily = font;
    h.appendChild(s);
    defaultWidth[font] = s.offsetWidth;
    defaultHeight[font] = s.offsetHeight;
    h.removeChild(s);
  }
  
  // Test extended fonts
  const extendedFonts = [
    "Roboto", "Open Sans", "Lato", "Montserrat", "Source Sans Pro",
    "Raleway", "Oswald", "PT Sans", "Ubuntu", "Merriweather"
  ];
  
  for (const font of [...baseFonts, ...extendedFonts]) {
    s.style.fontFamily = font;
    h.appendChild(s);
    if (s.offsetWidth !== defaultWidth[font] || s.offsetHeight !== defaultHeight[font]) {
      detected.push(font);
    }
    h.removeChild(s);
  }
  
  return detected;
}

function getPluginList(): string[] {
  const plugins: string[] = [];
  for (let i = 0; i < navigator.plugins.length; i++) {
    plugins.push(navigator.plugins[i].name);
  }
  return plugins;
}

function getBatteryInfo(): string {
  if (!("getBattery" in navigator)) return "no-battery-api";
  return "battery-api-available";
}

function getMediaDevicesInfo(): string {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) {
    return "no-media-devices";
  }
  return "media-devices-available";
}

function getPermissionsInfo(): string {
  if (!navigator.permissions) return "no-permissions-api";
  return "permissions-api-available";
}

function getWebRTCInfo(): string {
  if (!window.RTCPeerConnection) return "no-webrtc";
  return "webrtc-available";
}

/**
 * Register device fingerprint with server
 */
export async function registerDeviceFingerprint(components: FingerprintComponents): Promise<DeviceFingerprint> {
  const url = getApiUrl("/api/security/fingerprint");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ components })
  });
  
  if (!response.ok) throw new Error(`Failed to register fingerprint: ${response.status}`);
  const data = await response.json();
  return data.fingerprint;
}

/**
 * Get current device fingerprint
 */
export async function getCurrentDeviceFingerprint(): Promise<DeviceFingerprint | null> {
  const components = generateDeviceFingerprint();
  return registerDeviceFingerprint(components);
}

// ============================================================================
// FRAUD DETECTION
// ============================================================================

/**
 * Evaluate fraud risk for an action
 */
export async function evaluateFraudRisk(action: string, metadata: Record<string, unknown> = {}): Promise<FraudEvaluationResult> {
  const url = getApiUrl("/api/security/fraud/evaluate");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ action, metadata })
  });
  
  if (!response.ok) throw new Error(`Failed to evaluate fraud risk: ${response.status}`);
  return response.json();
}

/**
 * Detect account takeover
 */
export async function detectAccountTakeover(): Promise<AccountTakeoverSignal> {
  const url = getApiUrl("/api/security/ato/detect");
  const response = await fetch(url, {
    method: "POST",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to detect ATO: ${response.status}`);
  return response.json();
}

/**
 * Enforce account security action
 */
export async function enforceAccountSecurity(action: RiskAction, reason: string): Promise<{ success: boolean; message: string }> {
  const url = getApiUrl("/api/security/ato/enforce");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ action, reason })
  });
  
  if (!response.ok) throw new Error(`Failed to enforce security: ${response.status}`);
  return response.json();
}

/**
 * Get user risk profile
 */
export async function getRiskProfile(): Promise<UserRiskProfile> {
  const url = getApiUrl("/api/security/risk/profile");
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) throw new Error(`Failed to get risk profile: ${response.status}`);
  const data = await response.json();
  return data.profile;
}

// ============================================================================
// CONTENT MODERATION
// ============================================================================

/**
 * Moderate content
 */
export async function moderateContent(contentId: string, content: string, contentType: string, options: { safetyLevel?: "strict" | "moderate" | "permissive"; checkPII?: boolean } = {}): Promise<Record<string, unknown>> {
  const url = getApiUrl("/api/ai/moderate");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ contentId, content, contentType, options })
  });
  
  if (!response.ok) throw new Error(`Failed to moderate content: ${response.status}`);
  return response.json();
}

// ============================================================================
// COMPLIANCE
// ============================================================================

/**
 * Log compliance event
 */
export async function logComplianceEvent(data: {
  framework: "gdpr" | "ccpa" | "lgpd" | "pdpa" | "pipeda" | "hipaa" | "soc2" | "iso27001";
  eventType: "data_access" | "data_modification" | "data_deletion" | "consent_given" | "consent_withdrawn" | "data_export" | "data_rectification" | "breach_notification";
  details: Record<string, unknown>;
  legalBasis: string;
  processedBy: string;
  retentionDays?: number;
}): Promise<void> {
  const url = getApiUrl("/api/security/compliance/log");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify(data)
  });
  
  if (!response.ok) throw new Error(`Failed to log compliance event: ${response.status}`);
}

/**
 * Create data subject request
 */
export async function createDataSubjectRequest(type: "access" | "rectification" | "erasure" | "portability" | "restriction" | "objection" | "withdraw_consent", requestDetails: Record<string, unknown>): Promise<Record<string, unknown>> {
  const url = getApiUrl("/api/security/compliance/dsr");
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    credentials: "include",
    body: JSON.stringify({ type, requestDetails })
  });
  
  if (!response.ok) throw new Error(`Failed to create DSR: ${response.status}`);
  return response.json();
}

// ============================================================================
// SECURITY EVENTS
// ============================================================================

/**
 * Get security events
 */
export async function getSecurityEvents(limit: number = 50): Promise<SecurityEvent[]> {
  const url = getApiUrl(`/api/security/events?limit=${limit}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.events || [];
}

/**
 * Get security audit logs (admin)
 */
export async function getAuditLogs(limit: number = 50): Promise<Record<string, unknown>[]> {
  const url = getApiUrl(`/api/security/audit?limit=${limit}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.logs || [];
}

// ============================================================================
// THREAT INTELLIGENCE
// ============================================================================

/**
 * Check threat indicators
 */
export async function checkThreatIndicators(ip: string, domain?: string, hash?: string): Promise<ThreatIndicator[]> {
  const params = new URLSearchParams({ ip });
  if (domain) params.set("domain", domain);
  if (hash) params.set("hash", hash);
  
  const url = getApiUrl(`/api/security/threats/check?${params.toString()}`);
  const response = await fetch(url, {
    method: "GET",
    credentials: "include"
  });
  
  if (!response.ok) return [];
  const data = await response.json();
  return data.indicators || [];
}

// ============================================================================
// HELPER FUNCTIONS
// ============================================================================

/**
 * Format threat level for display
 */
export function formatThreatLevel(level: ThreatLevel): { label: string; color: string; icon: string } {
  const styles: Record<ThreatLevel, { label: string; color: string; icon: string }> = {
    low: { label: "Low", color: "text-green-600 bg-green-50", icon: "🟢" },
    medium: { label: "Medium", color: "text-yellow-600 bg-yellow-50", icon: "🟡" },
    high: { label: "High", color: "text-orange-600 bg-orange-50", icon: "🟠" },
    critical: { label: "Critical", color: "text-red-600 bg-red-50", icon: "🔴" }
  };
  return styles[level] || styles.low;
}

/**
 * Format risk action for display
 */
export function formatRiskAction(action: RiskAction): { label: string; color: string } {
  const styles: Record<RiskAction, { label: string; color: string }> = {
    allow: { label: "Allow", color: "text-green-600 bg-green-50" },
    challenge: { label: "Challenge", color: "text-blue-600 bg-blue-50" },
    block: { label: "Block", color: "text-red-600 bg-red-50" },
    review: { label: "Review", color: "text-yellow-600 bg-yellow-50" },
    quarantine: { label: "Quarantine", color: "text-orange-600 bg-orange-50" },
    require_verification: { label: "Require Verification", color: "text-purple-600 bg-purple-50" },
    force_password_reset: { label: "Force Password Reset", color: "text-red-600 bg-red-50" },
    terminate_session: { label: "Terminate Session", color: "text-red-600 bg-red-50" }
  };
  return styles[action] || styles.allow;
}

/**
 * Format fraud type for display
 */
export function formatFraudType(type: FraudType): string {
  const labels: Record<FraudType, string> = {
    account_takeover: "Account Takeover",
    fake_profile: "Fake Profile",
    scam: "Scam",
    spam: "Spam",
    bot_activity: "Bot Activity",
    credential_stuffing: "Credential Stuffing",
    payment_fraud: "Payment Fraud",
    promo_abuse: "Promo Abuse",
    collusion: "Collusion",
    sybil_attack: "Sybil Attack"
  };
  return labels[type] || type;
}

/**
 * Get risk score color
 */
export function getRiskScoreColor(score: number): string {
  if (score >= 80) return "text-red-600";
  if (score >= 60) return "text-orange-600";
  if (score >= 40) return "text-yellow-600";
  if (score >= 20) return "text-blue-600";
  return "text-green-600";
}

/**
 * Get risk level badge
 */
export function getRiskLevelBadge(level: ThreatLevel): string {
  const badges: Record<ThreatLevel, string> = {
    low: "🟢 Low Risk",
    medium: "🟡 Medium Risk",
    high: "🟠 High Risk",
    critical: "🔴 Critical Risk"
  };
  return badges[level] || badges.low;
}

/**
 * Format security event for display
 */
export function formatSecurityEvent(event: SecurityEvent): string {
  return `${event.eventType} • ${formatRiskAction(event.actionTaken).label} • ${event.riskScore}% risk`;
}

/**
 * Check if device is trusted
 */
export function isDeviceTrusted(fingerprint: DeviceFingerprint): boolean {
  return fingerprint.isTrusted && fingerprint.trustScore > 70;
}

/**
 * Get device trust level
 */
export function getDeviceTrustLevel(fingerprint: DeviceFingerprint): string {
  if (fingerprint.trustScore >= 90) return "Highly Trusted";
  if (fingerprint.trustScore >= 70) return "Trusted";
  if (fingerprint.trustScore >= 50) return "Neutral";
  if (fingerprint.trustScore >= 30) return "Suspicious";
  return "Untrusted";
}

/**
 * Check if device has suspicious labels
 */
export function hasSuspiciousLabels(fingerprint: DeviceFingerprint): boolean {
  const suspiciousLabels = ["bot", "emulator", "rooted", "vpn", "proxy", "tor"];
  return fingerprint.labels.some(label => suspiciousLabels.includes(label));
}

/**
 * Get suspicious label descriptions
 */
export function getSuspiciousLabelDescriptions(labels: string[]): string[] {
  const descriptions: Record<string, string> = {
    bot: "Automated bot detected",
    emulator: "Running in emulator",
    rooted: "Device is rooted/jailbroken",
    vpn: "VPN detected",
    proxy: "Proxy detected",
    tor: "Tor network detected"
  };
  return labels.map(l => descriptions[l] || l);
}

/**
 * Check if user needs verification
 */
export function needsVerification(profile: UserRiskProfile): boolean {
  return profile.verificationStatus.level === "unverified" || profile.verificationStatus.level === "basic";
}

/**
 * Get verification status label
 */
export function getVerificationStatusLabel(status: VerificationStatus): string {
  const labels: Record<VerificationStatus["level"], string> = {
    unverified: "Unverified",
    basic: "Basic Verified",
    enhanced: "Enhanced Verified",
    full: "Fully Verified"
  };
  return labels[status.level] || "Unknown";
}

/**
 * Check if account is at risk
 */
export function isAccountAtRisk(profile: UserRiskProfile): boolean {
  return profile.overallRiskScore >= 60;
}

/**
 * Get account protection recommendations
 */
export function getAccountProtectionRecommendations(profile: UserRiskProfile): string[] {
  const recommendations: string[] = [];
  
  if (!profile.verificationStatus.email) recommendations.push("Verify your email address");
  if (!profile.verificationStatus.phone) recommendations.push("Add phone number for 2FA");
  if (!profile.verificationStatus.identity) recommendations.push("Complete identity verification");
  if (profile.trustedDevices.length === 0) recommendations.push("Register your trusted devices");
  if (profile.suspiciousActivities.length > 0) recommendations.push("Review recent suspicious activities");
  
  return recommendations;
}

export type {
};