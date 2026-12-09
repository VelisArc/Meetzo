package online.meetzo.app.networking.apis

import retrofit2.Retrofit

import kotlinx.serialization.json.JsonElement

import retrofit2.http.*

/**
 * Advanced API Service for Android app
 * 
 * Provides endpoints for:
 * - Feature flags and experiments
 * - API key management
 * - Creator economy
 * - Virtual economy
 * - Compatibility scoring
 * - Community recommendations
 * - User insights
 */

data class FeatureFlagDto(
    val id: String,
    val name: String,
    val key: String,
    val enabled: Boolean,
    val targeting: TargetingDto? = null,
    val startDate: String? = null,
    val endDate: String? = null,
    val percentage: Int? = null
)

data class TargetingDto(
    val users: List<String>? = null,
    val cohorts: List<String>? = null
)

data class CreatorProfileDto(
    val id: String,
    val uid: String,
    val displayName: String,
    val bio: String? = null,
    val specialties: List<String> = emptyList(),
    val rating: Float = 0f,
    val reviewCount: Int = 0,
    val monthlyEarnings: Double = 0.0,
    val sessionCount: Int = 0,
    val verified: Boolean = false
)

data class CompatibilityScoreDto(
    val total: Float,
    val factors: CompatibilityFactorsDto,
    val confidence: Float,
    val recommendations: List<String> = emptyList()
)

data class CompatibilityFactorsDto(
    val communicationStyle: Float,
    val conflictResolution: Float,
    val valuesAlignment: Float,
    val growthMindset: Float,
    val supportiveness: Float
)

data class CommunityRecommendationDto(
    val id: String,
    val name: String,
    val description: String? = null,
    val category: String,
    val memberCount: Int,
    val activityScore: Float,
    val tags: List<String> = emptyList(),
    val joined: Boolean = false,
    val recommendedReasons: List<String> = emptyList()
)

@kotlinx.serialization.Serializable
data class VirtualCurrencyDto(
    val id: String = "",
    val name: String = "",
    val symbol: String = "",
    val balance: Long = 0L,
    val type: String = "virtual",
    val source: String = "system"
)

data class TransactionDto(
    val id: String,
    val currencyId: String,
    val amount: Long,
    val type: String,
    val referenceId: String,
    val description: String,
    val createdAt: String
)

data class UserInsightDto(
    val id: String,
    val type: String,
    val title: String,
    val description: String? = null,
    val strength: String,
    val createdAt: String,
    val expiresAt: String? = null,
    val actionSuggested: String? = null
)

data class FunnelStepDto(
    val step: Int,
    val name: String,
    val count: Int,
    val conversionRate: Float,
    val dropoff: Int
)

data class FunnelAnalysisDto(
    val funnelName: String,
    val steps: List<FunnelStepDto>,
    val startDate: String,
    val endDate: String,
    val totalParticipants: Int,
    val completionRate: Float
)

data class ABTestDto(
    val id: String,
    val name: String,
    val key: String,
    val enabled: Boolean,
    val variants: List<ABTestVariantDto>,
    val startDate: String,
    val endDate: String? = null
)

data class ABTestVariantDto(
    val id: String,
    val name: String,
    val weight: Int,
    val config: Map<String, JsonElement>? = null
)

interface AdvancedApiApiService {
    // Feature Flags
    @GET("api/features")
    suspend fun getFeatureFlags(
        @Query("keys") keys: String? = null
    ): List<FeatureFlagDto>

    @GET("api/features/{key}")
    suspend fun isFeatureEnabled(
        @Path("key") key: String
    ): Map<String, JsonElement>

    // API Keys Management
    @GET("api/integration/keys")
    suspend fun listApiKeys(): List<Map<String, JsonElement>>

    @POST("api/integration/keys")
    suspend fun createApiKey(
        @Body body: Map<String, JsonElement>
    ): Map<String, JsonElement>

    @DELETE("api/integration/keys/{id}")
    suspend fun revokeApiKey(
        @Path("id") keyId: String
    ): Map<String, JsonElement>

    // Creators Marketplace
    @GET("api/advanced/creators")
    suspend fun searchCreators(
        @Query("specialty") specialty: String? = null,
        @Query("minRating") minRating: Float? = null,
        @Query("limit") limit: Int = 20,
        @Query("offset") offset: Int = 0
    ): List<CreatorProfileDto>

    // Virtual Economy
    @GET("api/advanced/currencies")
    suspend fun getVirtualCurrencies(
        @Query("uid") uid: String
    ): List<VirtualCurrencyDto>

    @POST("api/advanced/transactions")
    suspend fun recordTransaction(
        @Body body: Map<String, JsonElement>
    ): Map<String, JsonElement>

    // Compatibility Scoring
    @GET("api/advanced/compatibility/{uidA}/{uidB}")
    suspend fun calculateCompatibility(
        @Path("uidA") uidA: String,
        @Path("uidB") uidB: String
    ): CompatibilityScoreDto?

    // Community Recommendations
    @GET("api/advanced/communities/recommendations")
    suspend fun getCommunityRecommendations(
        @Query("uid") uid: String,
        @Query("limit") limit: Int = 20
    ): List<CommunityRecommendationDto>

    // User Insights
    @GET("api/advanced/insights/{uid}")
    suspend fun getUserInsights(
        @Path("uid") uid: String
    ): List<UserInsightDto>

    // Funnel Analysis
    @GET("api/analytics/funnel/{name}")
    suspend fun analyzeFunnel(
        @Path("name") name: String,
        @Query("steps") steps: String,
        @Query("start") start: String,
        @Query("end") end: String
    ): FunnelAnalysisDto

    // Experiments
    @GET("api/experiments/{key}")
    suspend fun getExperiment(
        @Path("key") key: String
    ): ABTestDto?

    @POST("api/experiments/{key}/assign")
    suspend fun assignExperimentVariant(
        @Path("key") key: String,
        @Body body: Map<String, String>
    ): Map<String, String?>

    // Advanced Health Check
    @GET("api/health/advanced")
    suspend fun getAdvancedHealth(): Map<String, JsonElement>
}

// Companion object for API service creation
object AdvancedApiApiServiceFactory {
    fun create(retrofit: Retrofit): AdvancedApiApiService {
        return retrofit.create(AdvancedApiApiService::class.java)
    }
}
