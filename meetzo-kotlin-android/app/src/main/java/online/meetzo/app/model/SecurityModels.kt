package online.meetzo.app.model

import kotlinx.serialization.json.JsonElement

import kotlinx.serialization.Serializable

object SecurityModels {

/**
 * Security & Fraud Detection Models
 * Data classes for fraud detection, device fingerprinting, account protection
 */

@Serializable
data class SecurityEvent(
    val id: String,
    val userId: String? = null,
    val sessionId: String? = null,
    val ip: String,
    val userAgent: String,
    val deviceFingerprint: String? = null,
    val eventType: String, // "login" | "logout" | "password_change" | "email_change" | "phone_change" | "2fa_change" | "device_register" | "device_remove" | "api_call" | "suspicious_activity" | "policy_violation"
    val riskScore: Int,
    val threatLevel: String, // "low" | "medium" | "high" | "critical"
    val actionTaken: String, // "allow" | "challenge" | "block" | "review" | "quarantine" | "require_verification" | "force_password_reset" | "terminate_session"
    val details: Map<String, JsonElement>,
    val metadata: EventMetadata,
    val timestamp: String,
    val resolved: Boolean,
    val resolvedBy: String? = null,
    val resolvedAt: String? = null
)

@Serializable
data class EventMetadata(
    val geoLocation: GeoLocation? = null,
    val deviceInfo: DeviceInfo? = null,
    val networkInfo: NetworkInfo? = null,
    val behavioralFlags: BehavioralFlags? = null,
    val threatIndicators: List<ThreatIndicator>? = null
)

@Serializable
data class GeoLocation(
    val country: String,
    val region: String,
    val city: String,
    val latitude: Double,
    val longitude: Double,
    val isp: String,
    val asn: Int,
    val isVpn: Boolean,
    val isProxy: Boolean,
    val isTor: Boolean,
    val isDatacenter: Boolean,
    val timezone: String
)

@Serializable
data class DeviceInfo(
    val fingerprint: String,
    val type: String, // "desktop" | "mobile" | "tablet" | "bot" | "unknown"
    val os: String,
    val osVersion: String,
    val browser: String,
    val browserVersion: String,
    val screenResolution: String,
    val language: String,
    val timezone: String,
    val isRooted: Boolean,
    val isEmulator: Boolean,
    val hasTouch: Boolean,
    val cpuCores: Int,
    val memory: Int,
    val battery: BatteryInfo? = null
)

@Serializable
data class BatteryInfo(
    val level: Int,
    val charging: Boolean,
    val chargingTime: Int,
    val dischargingTime: Int
)

@Serializable
data class NetworkInfo(
    val ip: String,
    val ipVersion: Int, // 4 | 6
    val isp: String,
    val organization: String,
    val asn: Int,
    val connectionType: String, // "wifi" | "cellular" | "ethernet" | "unknown"
    val carrier: String? = null,
    val mobileNetworkCode: String? = null,
    val mobileCountryCode: String? = null,
    val isVpn: Boolean,
    val isProxy: Boolean,
    val isTor: Boolean,
    val isDatacenter: Boolean,
    val reputationScore: Int
)

@Serializable
data class BehavioralFlags(
    val impossibleTravel: Boolean,
    val newDevice: Boolean,
    val newLocation: Boolean,
    val unusualTime: Boolean,
    val rapidRequests: Boolean,
    val credentialReuse: Boolean,
    val automationDetected: Boolean,
    val anomalousBehavior: Boolean,
    val sessionHijackAttempt: Boolean
)

@Serializable
data class ThreatIndicator(
    val type: String, // "ip_reputation" | "device_reputation" | "behavioral_anomaly" | "known_fraud_pattern" | "credential_leak" | "malware" | "botnet" | "credential_stuffing"
    val source: String,
    val confidence: Int,
    val description: String,
    val details: Map<String, JsonElement>
)

@Serializable
data class DeviceFingerprint(
    val id: String,
    val userId: String? = null,
    val fingerprint: String,
    val components: FingerprintComponents,
    val confidence: Int,
    val firstSeen: String,
    val lastSeen: String,
    val seenCount: Int,
    val isTrusted: Boolean,
    val trustScore: Int,
    val labels: List<String>,
    val metadata: Map<String, JsonElement>
)

@Serializable
data class FingerprintComponents(
    val canvas: String,
    val webgl: String,
    val audio: String,
    val fonts: List<String>,
    val plugins: List<String>,
    val screen: String,
    val timezone: String,
    val language: String,
    val hardware: String,
    val battery: String,
    val mediaDevices: String,
    val permissions: String,
    val cookies: Boolean,
    val localStorage: Boolean,
    val sessionStorage: Boolean,
    val indexedDB: Boolean,
    val webRTC: String,
    val userAgent: String,
    val acceptLanguage: String,
    val acceptEncoding: String,
    val doNotTrack: Boolean
)

@Serializable
data class UserRiskProfile(
    val userId: String,
    val overallRiskScore: Int,
    val riskLevel: String, // "low" | "medium" | "high" | "critical"
    val factors: List<RiskFactor>,
    val trustedDevices: List<String>,
    val suspiciousActivities: List<SuspiciousActivity>,
    val verificationStatus: VerificationStatus,
    val accountAge: Int,
    val lastRiskUpdate: String
)

@Serializable
data class RiskFactor(
    val type: String, // "device" | "location" | "behavior" | "network" | "credential" | "social" | "transaction"
    val score: Int,
    val weight: Int,
    val description: String,
    val evidence: Map<String, JsonElement>
)

@Serializable
data class SuspiciousActivity(
    val id: String,
    val type: String, // "account_takeover" | "fake_profile" | "scam" | "spam" | "bot_activity" | "credential_stuffing" | "payment_fraud" | "promo_abuse" | "collusion" | "sybil_attack"
    val severity: String, // "low" | "medium" | "high" | "critical"
    val description: String,
    val detectedAt: String,
    val resolved: Boolean,
    val actionTaken: String // "allow" | "challenge" | "block" | "review" | "quarantine" | "require_verification" | "force_password_reset" | "terminate_session"
)

@Serializable
data class VerificationStatus(
    val email: Boolean,
    val phone: Boolean,
    val identity: Boolean,
    val address: Boolean,
    val payment: Boolean,
    val level: String // "unverified" | "basic" | "enhanced" | "full"
)

@Serializable
data class AccountTakeoverSignal(
    val userId: String,
    val signals: List<TakeoverSignal>,
    val riskScore: Int,
    val recommendedAction: String, // "allow" | "challenge" | "block" | "review" | "quarantine" | "require_verification" | "force_password_reset" | "terminate_session"
    val detectedAt: String
)

@Serializable
data class TakeoverSignal(
    val type: String, // "impossible_travel" | "new_device" | "new_location" | "password_spray" | "credential_stuffing" | "session_anomaly" | "device_fingerprint_change" | "behavioral_deviation"
    val severity: String, // "low" | "medium" | "high" | "critical"
    val description: String,
    val evidence: Map<String, JsonElement>,
    val confidence: Int
)

@Serializable
data class FraudEvaluationResult(
    val riskScore: Int,
    val threatLevel: String, // "low" | "medium" | "high" | "critical"
    val action: String, // "allow" | "challenge" | "block" | "review" | "quarantine" | "require_verification" | "force_password_reset" | "terminate_session"
    val signals: List<TakeoverSignal>,
    val rulesTriggered: List<String>
)

@Serializable
data class ModerationQueueItem(
    val id: String,
    val contentId: String,
    val contentType: String,
    val content: String,
    val userId: String,
    val reporterId: String? = null,
    val priority: String, // "low" | "normal" | "high" | "urgent"
    val status: String, // "pending" | "in_review" | "resolved" | "escalated"
    val assignedTo: String? = null,
    val aiResult: JsonElement? = null,
    val humanDecision: ModerationDecision? = null,
    val createdAt: String,
    val updatedAt: String
)

@Serializable
data class ModerationDecision(
    val action: String, // "allow" | "challenge" | "block" | "review" | "quarantine" | "require_verification" | "force_password_reset" | "terminate_session"
    val categories: List<String>,
    val reasoning: String,
    val decidedBy: String,
    val decidedAt: String,
    val notes: String? = null
)

@Serializable
data class ContentPolicy(
    val id: String,
    val name: String,
    val description: String,
    val category: String,
    val severity: String, // "low" | "medium" | "high" | "critical"
    val patterns: List<String>,
    val keywords: List<String>,
    val action: String, // "allow" | "challenge" | "block" | "review" | "quarantine" | "require_verification" | "force_password_reset" | "terminate_session"
    val threshold: Double,
    val isActive: Boolean,
    val createdAt: String,
    val updatedAt: String
)

@Serializable
data class SecurityChallenge(
    val id: String,
    val userId: String,
    val type: String,
    val reason: String,
    val status: String, // "pending" | "completed" | "failed"
    val createdAt: String,
    val completedAt: String? = null
)

@Serializable
data class FingerprintRegisterRequest(
    val components: FingerprintComponents
)

@Serializable
data class FingerprintRegisterResponse(
    val fingerprint: DeviceFingerprint
)

@Serializable
data class FraudEvaluationRequest(
    val action: String,
    val metadata: Map<String, JsonElement>? = null
)

@Serializable
data class FraudEvaluationResponse(
    val riskScore: Int,
    val threatLevel: String,
    val action: String,
    val signals: List<TakeoverSignal>,
    val rulesTriggered: List<String>
)

@Serializable
data class AccountTakeoverResponse(
    val userId: String,
    val signals: List<TakeoverSignal>,
    val riskScore: Int,
    val recommendedAction: String,
    val detectedAt: String
)

@Serializable
data class SecurityEnforcementRequest(
    val action: String, // "allow" | "challenge" | "block" | "review" | "quarantine" | "require_verification" | "force_password_reset" | "terminate_session"
    val reason: String
)

@Serializable
data class SecurityEnforcementResponse(
    val success: Boolean,
    val message: String
)

@Serializable
data class RiskProfileResponse(
    val profile: UserRiskProfile
)

@Serializable
data class SecurityEventsResponse(
    val events: List<SecurityEvent>
)

@Serializable
data class AuditLogsResponse(
    val logs: List<SecurityAuditLog>
)

@Serializable
data class SecurityAuditLog(
    val id: String,
    val actorId: String,
    val actorType: String, // "user" | "admin" | "system" | "api"
    val action: String,
    val resourceType: String,
    val resourceId: String,
    val oldValues: Map<String, JsonElement>? = null,
    val newValues: Map<String, JsonElement>? = null,
    val ip: String,
    val userAgent: String,
    val result: String, // "success" | "failure" | "partial"
    val riskScore: Int,
    val timestamp: String
)

@Serializable
data class ThreatIndicatorsResponse(
    val indicators: List<ThreatIndicator>
)

@Serializable
data class ComplianceEventRequest(
    val framework: String, // "gdpr" | "ccpa" | "lgpd" | "pdpa" | "pipeda" | "hipaa" | "soc2" | "iso27001"
    val eventType: String, // "data_access" | "data_modification" | "data_deletion" | "consent_given" | "consent_withdrawn" | "data_export" | "data_rectification" | "breach_notification"
    val details: Map<String, JsonElement>,
    val legalBasis: String,
    val processedBy: String,
    val retentionDays: Int? = null
)

@Serializable
data class DataSubjectRequestRequest(
    val type: String, // "access" | "rectification" | "erasure" | "portability" | "restriction" | "objection" | "withdraw_consent"
    val requestDetails: Map<String, JsonElement>
)

@Serializable
data class DataSubjectRequestResponse(
    val id: String,
    val userId: String,
    val type: String,
    val status: String, // "pending" | "in_progress" | "completed" | "rejected" | "expired"
    val requestDetails: Map<String, JsonElement>,
    val responseDetails: Map<String, JsonElement>? = null,
    val requestedAt: String,
    val completedAt: String? = null,
    val assignedTo: String? = null
)

@Serializable
data class FraudRuleCreateRequest(
    val name: String,
    val description: String,
    val type: String,
    val severity: String,
    val conditions: List<FraudCondition>,
    val action: String,
    val priority: Int? = null,
    val tags: List<String>? = null
)

@Serializable
data class FraudCondition(
    val field: String,
    val operator: String, // "equals" | "not_equals" | "in" | "not_in" | "greater_than" | "less_than" | "contains" | "regex" | "exists"
    val value: JsonElement,
    val weight: Int
)

@Serializable
data class OkResponse(
    val ok: Boolean
)
}
