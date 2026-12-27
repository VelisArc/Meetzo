package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.decodeFromJsonElement
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * AI Coach, Profile Enhancement, Compatibility, Conversation Starters & Smart Matching endpoints
 * matching `meetzo-server/src/server/aiConversation.ts`, `aiFeatures.ts`, `aiMatching.ts`,
 * `insightsEngine.ts`, `advancedMatching.ts`, `integratedFeatures.ts`.
 * 
 * NEW: AI Relationship Coach endpoints matching `meetzo-server/src/server/aiRelationshipCoachRoutes.ts`
 * NEW: AI Profile Optimizer endpoints matching `meetzo-server/src/server/aiProfileOptimizerRoutes.ts`
 */
interface AiApiService {

    @GET("api/coach/insights")
    suspend fun getMemberCoachInsights(@Query("limit") limit: Int = 20): Response<List<MemberCoachInsightDto>>

    @PATCH("api/coach/insights/{id}/read")
    suspend fun markMemberCoachInsightRead(@Path("id") id: String): Response<OkResponse>

    // Existing endpoints
    @GET("api/insights")
    @Headers("Content-Type: application/json")
    suspend fun getAiInsights(): Response<AiInsightsResponse>

    @GET("api/profile/enhancement")
    @Headers("Content-Type: application/json")
    suspend fun getProfileEnhancement(): Response<ProfileEnhancementResponse>

    @POST("api/ai/conversation-starters")
    @Headers("Content-Type: application/json")
    suspend fun getConversationStarters(@Body request: ConversationStartersRequest): Response<ConversationStartersResponse>

    @POST("api/ai/conversation-starters/use")
    @Headers("Content-Type: application/json")
    suspend fun useConversationStarter(@Body request: UseConversationStarterRequest): Response<OkResponse>

    @GET("api/ai/suggestions/{matchId}")
    @Headers("Content-Type: application/json")
    suspend fun getMatchSuggestions(@Path("matchId") matchId: String): Response<AiSuggestionsResponse>

    @GET("api/ai/analyze")
    @Headers("Content-Type: application/json")
    suspend fun analyzeMatch(@Query("matchId") matchId: String): Response<MatchAnalysisDto>

    @GET("api/advanced/compatibility")
    @Headers("Content-Type: application/json")
    suspend fun getAdvancedCompatibility(@Query("target_uid") targetUid: String): Response<AdvancedCompatibilityWrapper>

    @GET("api/ai/smart-matches")
    @Headers("Content-Type: application/json")
    suspend fun getSmartMatches(): Response<SmartMatchesResponse>

    @GET("api/discovery/recommendations")
    @Headers("Content-Type: application/json")
    suspend fun getDiscoveryRecommendations(@Query("limit") limit: Int = 20): Response<DiscoveryRecommendationsResponse>

    @GET("api/recommendations/profiles")
    @Headers("Content-Type: application/json")
    suspend fun getRankedProfileRecommendations(
        @Query("limit") limit: Int = 20,
        @Query("offset") offset: Int = 0,
    ): Response<JsonObject>

    @GET("api/premium/analytics")
    @Headers("Content-Type: application/json")
    suspend fun getPremiumAnalytics(): Response<PremiumAnalyticsResponse>

    // Profile Optimizer endpoints
    @POST("api/ai/profile/analyze")
    @Headers("Content-Type: application/json")
    suspend fun analyzeProfile(): Response<ProfileAnalysisResponse>

    @GET("api/ai/profile/analysis")
    @Headers("Content-Type: application/json")
    suspend fun getProfileAnalysis(): Response<ProfileAnalysisResponse>

    @GET("api/ai/profile/compare")
    @Headers("Content-Type: application/json")
    suspend fun compareProfile(@Query("compareTo") compareTo: String = "top_matches"): Response<ProfileComparisonResponse>

    @GET("api/ai/profile/tips")
    @Headers("Content-Type: application/json")
    suspend fun getProfileTips(): Response<ProfileTipsResponse>

    @POST("api/ai/profile/reanalyze")
    @Headers("Content-Type: application/json")
    suspend fun reanalyzeProfile(): Response<ProfileAnalysisResponse>
}

@Serializable
data class AiRecommendationDto(
    @SerialName("id") val id: String = "",
    @SerialName("type") val type: String = "insight",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("reason") val reason: String = "",
    @SerialName("action") val action: String = "Explore",
    @SerialName("priority") val priority: Int = 0,
    @SerialName("confidence") val confidence: Double? = null
) {
    val resolvedTitle: String get() = title.ifBlank { type.replace('_', ' ').replaceFirstChar { it.uppercase() } }
    val resolvedDescription: String get() = description.ifBlank { reason }
}

@Serializable
data class AiInsightsResponse(
    @SerialName("recommendations") val recommendations: List<AiRecommendationDto> = emptyList(),
    @SerialName("suggestions") val suggestions: JsonElement? = null
) {
    val allItems: List<AiRecommendationDto>
        get() {
            if (recommendations.isNotEmpty()) return recommendations
            val parsed = when (val raw = suggestions) {
                is JsonArray -> runCatching {
                    insightsJson.decodeFromJsonElement<List<AiRecommendationDto>>(raw)
                }.getOrDefault(emptyList())
                is JsonObject -> raw["suggestions"]?.let { inner ->
                    runCatching {
                        insightsJson.decodeFromJsonElement<List<AiRecommendationDto>>(inner)
                    }.getOrDefault(emptyList())
                }.orEmpty()
                else -> emptyList()
            }
            return parsed.map { item ->
                item.copy(
                    title = item.resolvedTitle,
                    description = item.resolvedDescription
                )
            }
        }

    companion object {
        private val insightsJson = Json { ignoreUnknownKeys = true; coerceInputValues = true }
    }
}

@Serializable
data class ProfileEnhancementMissing(
    @SerialName("field") val field: String = "",
    @SerialName("weight") val weight: Int = 0,
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = ""
)

@Serializable
data class ProfileEnhancementQuickWin(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("effort") val effort: String = "low",
    @SerialName("impact") val impact: String = "medium"
)

@Serializable
data class ProfileEnhancementAiSuggestion(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("suggestion") val suggestion: String = ""
)

@Serializable
data class ProfileEnhancementResponse(
    @SerialName("currentScore") val currentScore: Int = 0,
    @SerialName("maxScore") val maxScore: Int = 100,
    @SerialName("completion") val completion: String = "0%",
    @SerialName("missingElements") val missingElements: List<ProfileEnhancementMissing> = emptyList(),
    @SerialName("quickWins") val quickWins: List<ProfileEnhancementQuickWin> = emptyList(),
    @SerialName("aiSuggestions") val aiSuggestions: List<ProfileEnhancementAiSuggestion> = emptyList()
)

@Serializable
data class ConversationStartersRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("count") val count: Int = 3,
    @SerialName("types") val types: List<String>? = null
)

@Serializable
data class ConversationStarterDto(
    @SerialName("id") val id: String = "",
    @SerialName("type") val type: String = "question",
    @SerialName("text") val text: String = ""
)

@Serializable
data class ConversationStartersResponse(
    @SerialName("starters") val starters: List<ConversationStarterDto> = emptyList(),
    @SerialName("detectedLanguage") val detectedLanguage: String? = null
)

@Serializable
data class UseConversationStarterRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("starterId") val starterId: String
)

@Serializable
data class AiSuggestionsResponse(
    @SerialName("suggestions") val suggestions: List<String> = emptyList()
)

@Serializable
data class MatchAnalysisDto(
    @SerialName("matchId") val matchId: String = "",
    @SerialName("compatibility") val compatibility: Int = 0,
    @SerialName("healthScore") val healthScore: Int = 0,
    @SerialName("suggestions") val suggestions: List<String> = emptyList()
)

@Serializable
data class AdvancedCompatibilityDto(
    @SerialName("overallScore") val overallScore: Int = 0,
    @SerialName("dimensions") val dimensions: Map<String, JsonElement> = emptyMap(),
    @SerialName("modelVersion") val modelVersion: String = ""
)

@Serializable
data class AdvancedCompatibilityWrapper(
    @SerialName("compatibility") val compatibility: AdvancedCompatibilityDto? = null
)

@Serializable
data class SmartMatchesResponse(
    @SerialName("matches") val matches: List<ProfileUserData> = emptyList()
)

@Serializable
data class DiscoveryRecommendationsResponse(
    @SerialName("recommendations") val recommendations: List<ProfileUserData> = emptyList()
)

@Serializable
data class PremiumAnalyticsData(
    @SerialName("totalMatches") val totalMatches: Int = 0,
    @SerialName("totalLikesSent") val totalLikesSent: Int = 0,
    @SerialName("totalMessagesSent") val totalMessagesSent: Int = 0,
    @SerialName("activeConversations") val activeConversations: Int = 0,
    @SerialName("superLikesGiven") val superLikesGiven: Int = 0,
    @SerialName("totalSwipes") val totalSwipes: Int = 0,
    @SerialName("engagementScore") val engagementScore: Int = 0,
    @SerialName("profileBoostActive") val profileBoostActive: Boolean = false
)

@Serializable
data class PremiumAnalyticsResponse(
    @SerialName("analytics") val analytics: PremiumAnalyticsData? = null
)

// ============================================================================
// NEW: AI Relationship Coach Data Classes
// ============================================================================

@Serializable
data class ConversationAnalysisResponse(
    @SerialName("analysis") val analysis: ConversationAnalysisDto? = null
)

@Serializable
data class ConversationAnalysisDto(
    @SerialName("matchId") val matchId: String = "",
    @SerialName("periodDays") val periodDays: Int = 0,
    @SerialName("messageCount") val messageCount: Int = 0,
    @SerialName("avgResponseTimeMinutes") val avgResponseTimeMinutes: Int = 0,
    @SerialName("sentimentScore") val sentimentScore: Int = 0,
    @SerialName("topicsDiscussed") val topicsDiscussed: List<String> = emptyList(),
    @SerialName("communicationStyle") val communicationStyle: String = "",
    @SerialName("emotionalTone") val emotionalTone: String = "",
    @SerialName("suggestedTopics") val suggestedTopics: List<String> = emptyList(),
    @SerialName("redFlags") val redFlags: List<String> = emptyList(),
    @SerialName("greenFlags") val greenFlags: List<String> = emptyList(),
    @SerialName("compatibilityIndicators") val compatibilityIndicators: Map<String, Int> = emptyMap()
)

@Serializable
data class DateRecommendationsResponse(
    @SerialName("recommendations") val recommendations: List<DateRecommendationDto> = emptyList()
)

@Serializable
data class DateRecommendationDto(
    @SerialName("id") val id: String = "",
    @SerialName("matchId") val matchId: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("estimatedCost") val estimatedCost: String = "",
    @SerialName("estimatedDurationMinutes") val estimatedDurationMinutes: Int = 0,
    @SerialName("locationType") val locationType: String = "",
    @SerialName("suitabilityScore") val suitabilityScore: Int = 0,
    @SerialName("reasons") val reasons: List<String> = emptyList(),
    @SerialName("tips") val tips: List<String> = emptyList(),
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class InsightsGenerationResponse(
    @SerialName("insights") val insights: List<RelationshipInsightDto> = emptyList(),
    @SerialName("count") val count: Int = 0
)

@Serializable
data class InsightsListResponse(
    @SerialName("insights") val insights: List<RelationshipInsightDto> = emptyList(),
    @SerialName("count") val count: Int = 0
)

@Serializable
data class RelationshipInsightDto(
    @SerialName("id") val id: String = "",
    @SerialName("uid") val uid: String = "",
    @SerialName("matchId") val matchId: String = "",
    @SerialName("type") val type: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("actionableAdvice") val actionableAdvice: List<String> = emptyList(),
    @SerialName("priority") val priority: String = "",
    @SerialName("confidence") val confidence: Int = 0,
    @SerialName("metadataJson") val metadataJson: String = "",
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("readAt") val readAt: String? = null,
    @SerialName("dismissedAt") val dismissedAt: String? = null
)

@Serializable
data class CommunicationPatternsResponse(
    @SerialName("patterns") val patterns: CommunicationPatternsDto? = null
)

@Serializable
data class CommunicationPatternsDto(
    @SerialName("matchId") val matchId: String = "",
    @SerialName("pattern") val pattern: String = "",
    @SerialName("metrics") val metrics: CommunicationMetricsDto? = null,
    @SerialName("insights") val insights: List<String> = emptyList(),
    @SerialName("recommendations") val recommendations: List<String> = emptyList(),
    @SerialName("analyzedAt") val analyzedAt: String = ""
)

@Serializable
data class CommunicationMetricsDto(
    @SerialName("responseTimeBalance") val responseTimeBalance: Int = 0,
    @SerialName("messageLengthBalance") val messageLengthBalance: Int = 0,
    @SerialName("initiationBalance") val initiationBalance: Int = 0,
    @SerialName("emotionalReciprocity") val emotionalReciprocity: Int = 0,
    @SerialName("conflictResolutionScore") val conflictResolutionScore: Int = 0,
    @SerialName("deepConversationRatio") val deepConversationRatio: Int = 0
)

@Serializable
data class MilestonesResponse(
    @SerialName("milestones") val milestones: List<RelationshipMilestoneDto> = emptyList()
)

@Serializable
data class RelationshipMilestoneDto(
    @SerialName("id") val id: String = "",
    @SerialName("matchId") val matchId: String = "",
    @SerialName("type") val type: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("achievedAt") val achievedAt: String? = null,
    @SerialName("targetDate") val targetDate: String? = null,
    @SerialName("isAchieved") val isAchieved: Boolean = false,
    @SerialName("celebrationIdeas") val celebrationIdeas: List<String> = emptyList(),
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class MilestoneUpdateRequest(
    @SerialName("achievedAt") val achievedAt: String? = null,
    @SerialName("targetDate") val targetDate: String? = null,
    @SerialName("isAchieved") val isAchieved: Boolean? = null,
    @SerialName("celebrationIdeas") val celebrationIdeas: List<String>? = null
)

@Serializable
data class CoachDashboardResponse(
    @SerialName("dashboard") val dashboard: CoachDashboardDto? = null
)

@Serializable
data class CoachDashboardDto(
    @SerialName("matchId") val matchId: String = "",
    @SerialName("partnerName") val partnerName: String = "",
    @SerialName("insights") val insights: CoachDashboardInsightsDto? = null,
    @SerialName("milestones") val milestones: List<RelationshipMilestoneDto> = emptyList(),
    @SerialName("patterns") val patterns: CommunicationPatternsDto? = null,
    @SerialName("recommendations") val recommendations: List<DateRecommendationDto> = emptyList(),
    @SerialName("matchCreatedAt") val matchCreatedAt: String = "",
    @SerialName("lastMessageAt") val lastMessageAt: String? = null
)

@Serializable
data class CoachDashboardInsightsDto(
    @SerialName("all") val all: List<RelationshipInsightDto> = emptyList(),
    @SerialName("unread") val unread: Int = 0,
    @SerialName("byType") val byType: Map<String, Int> = emptyMap()
)

@Serializable
data class WeeklyCheckinResponse(
    @SerialName("checkIn") val checkIn: WeeklyCheckinDto? = null
)

@Serializable
data class WeeklyCheckinDto(
    @SerialName("period") val period: String = "",
    @SerialName("matchId") val matchId: String = "",
    @SerialName("generatedAt") val generatedAt: String = "",
    @SerialName("summary") val summary: Map<String, JsonElement> = emptyMap(),
    @SerialName("highlights") val highlights: List<String> = emptyList(),
    @SerialName("concerns") val concerns: List<String> = emptyList(),
    @SerialName("suggestedActions") val suggestedActions: List<String> = emptyList(),
    @SerialName("recommendedDates") val recommendedDates: List<RecommendedDateDto> = emptyList()
)

@Serializable
data class RecommendedDateDto(
    @SerialName("title") val title: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("suitability") val suitability: Int = 0
)

// ============================================================================
// NEW: AI Profile Optimizer Data Classes
// ============================================================================

@Serializable
data class ProfileAnalysisResponse(
    @SerialName("analysis") val analysis: ProfileAnalysisDto? = null
)

@Serializable
data class ProfileAnalysisDto(
    @SerialName("uid") val uid: String = "",
    @SerialName("overallScore") val overallScore: Int = 0,
    @SerialName("completeness") val completeness: Int = 0,
    @SerialName("qualityScore") val qualityScore: Int = 0,
    @SerialName("attractivenessScore") val attractivenessScore: Int = 0,
    @SerialName("trustScore") val trustScore: Int = 0,
    @SerialName("categories") val categories: List<ProfileCategoryAnalysisDto> = emptyList(),
    @SerialName("recommendations") val recommendations: List<ProfileRecommendationDto> = emptyList(),
    @SerialName("strengths") val strengths: List<String> = emptyList(),
    @SerialName("weaknesses") val weaknesses: List<String> = emptyList(),
    @SerialName("analyzedAt") val analyzedAt: String = ""
)

@Serializable
data class ProfileCategoryAnalysisDto(
    @SerialName("category") val category: String = "",
    @SerialName("score") val score: Int = 0,
    @SerialName("weight") val weight: Int = 0,
    @SerialName("status") val status: String = "",
    @SerialName("details") val details: List<String> = emptyList(),
    @SerialName("recommendations") val recommendations: List<String> = emptyList()
)

@Serializable
data class ProfileRecommendationDto(
    @SerialName("id") val id: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("priority") val priority: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("actionableSteps") val actionableSteps: List<String> = emptyList(),
    @SerialName("estimatedImpact") val estimatedImpact: Int = 0,
    @SerialName("effort") val effort: String = "",
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class ProfileComparisonResponse(
    @SerialName("comparison") val comparison: ProfileComparisonDto? = null
)

@Serializable
data class ProfileComparisonDto(
    @SerialName("uid") val uid: String = "",
    @SerialName("comparedTo") val comparedTo: String = "",
    @SerialName("percentile") val percentile: Int = 0,
    @SerialName("betterThan") val betterThan: List<String> = emptyList(),
    @SerialName("worseThan") val worseThan: List<String> = emptyList(),
    @SerialName("similarTo") val similarTo: List<String> = emptyList(),
    @SerialName("generatedAt") val generatedAt: String = ""
)

@Serializable
data class ProfileTipsResponse(
    @SerialName("overallScore") val overallScore: Int = 0,
    @SerialName("completeness") val completeness: Int = 0,
    @SerialName("topTips") val topTips: List<ProfileTipDto> = emptyList(),
    @SerialName("categoryScores") val categoryScores: List<CategoryScoreDto> = emptyList(),
    @SerialName("strengths") val strengths: List<String> = emptyList(),
    @SerialName("weaknesses") val weaknesses: List<String> = emptyList()
)

@Serializable
data class ProfileTipDto(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("priority") val priority: String = "",
    @SerialName("effort") val effort: String = "",
    @SerialName("impact") val impact: Int = 0
)

@Serializable
data class CategoryScoreDto(
    @SerialName("category") val category: String = "",
    @SerialName("score") val score: Int = 0,
    @SerialName("status") val status: String = ""
)


@Serializable
data class MemberCoachInsightDto(
    val id: String,
    @SerialName("insight_type") val insightType: String = "",
    val title: String = "",
    val content: String = "",
    val strength: String = "",
    @SerialName("is_read") val isRead: Int = 0,
    @SerialName("created_at") val createdAt: String = ""
)
