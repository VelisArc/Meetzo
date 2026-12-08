package online.meetzo.app.networking.apis

import retrofit2.Response
import retrofit2.http.*

/**
 * Security & Fraud Detection API Service
 * Provides access to fraud detection, device fingerprinting, account protection
 */
interface SecurityApiService {

    // Device Fingerprinting
    @POST("/api/security/fingerprint")
    suspend fun registerFingerprint(
        @Body request: FingerprintRegisterRequest
    ): Response<FingerprintRegisterResponse>

    // Fraud Detection
    @POST("/api/security/fraud/evaluate")
    suspend fun evaluateFraudRisk(
        @Body request: FraudEvaluationRequest
    ): Response<FraudEvaluationResponse>

    // Account Takeover
    @POST("/api/security/ato/detect")
    suspend fun detectAccountTakeover(): Response<AccountTakeoverResponse>

    @POST("/api/security/ato/enforce")
    suspend fun enforceAccountSecurity(
        @Body request: SecurityEnforcementRequest
    ): Response<SecurityEnforcementResponse>

    // Risk Profile
    @GET("/api/security/risk/profile")
    suspend fun getRiskProfile(): Response<RiskProfileResponse>

    // Content Moderation
    @POST("/api/ai/moderate")
    suspend fun moderateContent(
        @Body request: ModerationRequest
    ): Response<ModerationResponse>

    // Compliance
    @POST("/api/security/compliance/log")
    suspend fun logComplianceEvent(
        @Body request: ComplianceEventRequest
    ): Response<OkResponse>

    @POST("/api/security/compliance/dsr")
    suspend fun createDataSubjectRequest(
        @Body request: DataSubjectRequestRequest
    ): Response<DataSubjectRequestResponse>

    // Security Events
    @GET("/api/security/events")
    suspend fun getSecurityEvents(
        @Query("limit") limit: Int = 50
    ): Response<SecurityEventsResponse>

    // Audit Logs (admin)
    @GET("/api/security/audit")
    suspend fun getAuditLogs(
        @Query("limit") limit: Int = 50
    ): Response<AuditLogsResponse>

    // Threat Intelligence
    @GET("/api/security/threats/check")
    suspend fun checkThreatIndicators(
        @Query("ip") ip: String,
        @Query("domain") domain: String? = null,
        @Query("hash") hash: String? = null
    ): Response<ThreatIndicatorsResponse>

    // Fraud Rules (admin)
    @POST("/api/security/fraud/rules")
    suspend fun createFraudRule(
        @Body request: FraudRuleCreateRequest
    ): Response<OkResponse>

    @GET("/api/security/fraud/rules")
    suspend fun listFraudRules(): Response<FraudRulesResponse>
}


data class ModerationOptions(
    val safetyLevel: String? = null, // "strict" | "moderate" | "permissive"
    val checkPII: Boolean? = null
)

data class ModerationResponse(
    val contentId: String,
    val action: String,
    val categories: List<String>,
    val confidence: Double,
    val reasoning: String,
    val flaggedSegments: List<FlaggedSegment>,
    val safetyScores: SafetyScores,
    val requiresHumanReview: Boolean,
    val autoActionTaken: Boolean,
    val processedAt: String
)



data class FraudRulesResponse(
    val rules: List<FraudRule>
)

data class FraudRule(
    val id: String,
    val name: String,
    val description: String,
    val type: String,
    val severity: String,
    val conditions: List<FraudCondition>,
    val action: String,
    val isActive: Boolean,
    val priority: Int,
    val tags: List<String>,
    val createdAt: String,
    val updatedAt: String
)

// Re-export models from SecurityModels.kt
typealias SecurityEvent = online.meetzo.app.model.SecurityModels.SecurityEvent
typealias EventMetadata = online.meetzo.app.model.SecurityModels.EventMetadata
typealias GeoLocation = online.meetzo.app.model.SecurityModels.GeoLocation
typealias DeviceInfo = online.meetzo.app.model.SecurityModels.DeviceInfo
typealias NetworkInfo = online.meetzo.app.model.SecurityModels.NetworkInfo
typealias BehavioralFlags = online.meetzo.app.model.SecurityModels.BehavioralFlags
typealias ThreatIndicator = online.meetzo.app.model.SecurityModels.ThreatIndicator
typealias DeviceFingerprint = online.meetzo.app.model.SecurityModels.DeviceFingerprint
typealias FingerprintComponents = online.meetzo.app.model.SecurityModels.FingerprintComponents
typealias UserRiskProfile = online.meetzo.app.model.SecurityModels.UserRiskProfile
typealias RiskFactor = online.meetzo.app.model.SecurityModels.RiskFactor
typealias SuspiciousActivity = online.meetzo.app.model.SecurityModels.SuspiciousActivity
typealias VerificationStatus = online.meetzo.app.model.SecurityModels.VerificationStatus
typealias AccountTakeoverSignal = online.meetzo.app.model.SecurityModels.AccountTakeoverSignal
typealias TakeoverSignal = online.meetzo.app.model.SecurityModels.TakeoverSignal
typealias FraudEvaluationResult = online.meetzo.app.model.SecurityModels.FraudEvaluationResult
typealias ModerationQueueItem = online.meetzo.app.model.SecurityModels.ModerationQueueItem
typealias SecurityChallenge = online.meetzo.app.model.SecurityModels.SecurityChallenge
typealias FingerprintRegisterRequest = online.meetzo.app.model.SecurityModels.FingerprintRegisterRequest
typealias FingerprintRegisterResponse = online.meetzo.app.model.SecurityModels.FingerprintRegisterResponse
typealias FraudEvaluationRequest = online.meetzo.app.model.SecurityModels.FraudEvaluationRequest
typealias FraudEvaluationResponse = online.meetzo.app.model.SecurityModels.FraudEvaluationResponse
typealias AccountTakeoverResponse = online.meetzo.app.model.SecurityModels.AccountTakeoverResponse
typealias SecurityEnforcementRequest = online.meetzo.app.model.SecurityModels.SecurityEnforcementRequest
typealias SecurityEnforcementResponse = online.meetzo.app.model.SecurityModels.SecurityEnforcementResponse
typealias RiskProfileResponse = online.meetzo.app.model.SecurityModels.RiskProfileResponse
typealias SecurityEventsResponse = online.meetzo.app.model.SecurityModels.SecurityEventsResponse
typealias AuditLogsResponse = online.meetzo.app.model.SecurityModels.AuditLogsResponse
typealias SecurityAuditLog = online.meetzo.app.model.SecurityModels.SecurityAuditLog
typealias ThreatIndicatorsResponse = online.meetzo.app.model.SecurityModels.ThreatIndicatorsResponse
typealias ComplianceEventRequest = online.meetzo.app.model.SecurityModels.ComplianceEventRequest
typealias DataSubjectRequestRequest = online.meetzo.app.model.SecurityModels.DataSubjectRequestRequest
typealias DataSubjectRequestResponse = online.meetzo.app.model.SecurityModels.DataSubjectRequestResponse
typealias FraudRuleCreateRequest = online.meetzo.app.model.SecurityModels.FraudRuleCreateRequest
typealias FraudCondition = online.meetzo.app.model.SecurityModels.FraudCondition
