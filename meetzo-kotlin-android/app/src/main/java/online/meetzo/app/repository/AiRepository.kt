package online.meetzo.app.repository

import online.meetzo.app.networking.apis.*
import kotlinx.serialization.json.JsonObject
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for AI Insights, Profile Coach/Enhancement, Conversation Starters,
 * Match Analysis & Advanced Compatibility.
 * 
 * NEW: AI Relationship Coach & AI Profile Optimizer endpoints.
 */
@Singleton
class AiRepository @Inject constructor() : BaseRepository() {

    private val api: AiApiService = apiClient.aiApi()

    // ============================================================================
    suspend fun getMemberCoachInsights(): Result<List<MemberCoachInsightDto>> =
        safeApiCall("Failed to load coach insights") { api.getMemberCoachInsights() }

    suspend fun markMemberCoachInsightRead(id: String): Result<Unit> =
        safeUnitCall("Failed to mark insight read") { api.markMemberCoachInsightRead(id) }

    // Existing Methods
    // ============================================================================
    suspend fun getInsights(): Result<List<AiRecommendationDto>> =
        safeApiCall("Failed to load AI insights") { api.getAiInsights() }.map { it.allItems }

    suspend fun getProfileEnhancement(): Result<ProfileEnhancementResponse> =
        safeApiCall("Failed to load profile coach") { api.getProfileEnhancement() }

    suspend fun getConversationStarters(matchId: String, count: Int = 3): Result<List<ConversationStarterDto>> =
        safeApiCall("Failed to generate starters") {
            api.getConversationStarters(ConversationStartersRequest(matchId, count))
        }.map { it.starters }

    suspend fun markStarterUsed(matchId: String, starterId: String): Result<Unit> =
        safeUnitCall("Failed to mark starter used") {
            api.useConversationStarter(UseConversationStarterRequest(matchId, starterId))
        }

    suspend fun analyzeMatch(matchId: String): Result<MatchAnalysisDto> =
        safeApiCall("Failed to analyze match") { api.analyzeMatch(matchId) }

    suspend fun getAdvancedCompatibility(targetUid: String): Result<AdvancedCompatibilityDto?> =
        safeApiCall("Failed to load compatibility") { api.getAdvancedCompatibility(targetUid) }
            .map { it.compatibility }

    suspend fun getSmartMatches(): Result<List<ProfileUserData>> =
        safeApiCall("Failed to load smart matches") { api.getSmartMatches() }.map { it.matches }

    suspend fun getRecommendations(limit: Int = 20): Result<List<ProfileUserData>> =
        safeApiCall("Failed to load recommendations") { api.getDiscoveryRecommendations(limit) }
            .map { it.recommendations }

    suspend fun getRankedProfileRecommendations(limit: Int = 20, offset: Int = 0): Result<JsonObject> =
        safeApiCall("Failed to load ranked profile recommendations") {
            api.getRankedProfileRecommendations(limit, offset)
        }

    // AI Profile Optimizer Methods
    
    suspend fun analyzeProfile(): Result<ProfileAnalysisDto?> =
        safeApiCall("Failed to analyze profile") {
            api.analyzeProfile()
        }.map { it.analysis }

    suspend fun getProfileAnalysis(): Result<ProfileAnalysisDto?> =
        safeApiCall("Failed to load profile analysis") {
            api.getProfileAnalysis()
        }.map { it.analysis }

    suspend fun compareProfile(compareTo: String = "top_matches"): Result<ProfileComparisonDto?> =
        safeApiCall("Failed to compare profile") {
            api.compareProfile(compareTo)
        }.map { it.comparison }

    suspend fun getProfileTips(): Result<ProfileTipsResponse?> =
        safeApiCall("Failed to load profile tips") {
            api.getProfileTips()
        }

    suspend fun reanalyzeProfile(): Result<ProfileAnalysisDto?> =
        safeApiCall("Failed to re-analyze profile") {
            api.reanalyzeProfile()
        }.map { it.analysis }
}
