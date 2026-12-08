package online.meetzo.app.networking.apis

import retrofit2.Response
import retrofit2.http.*

/**
 * AI Matching Engine API Service
 * Provides access to AI-powered compatibility scoring and match recommendations
 */
interface AIMatchingApiService {

    /**
     * Get AI-powered match recommendations
     */
    @GET("/api/ai/matches/recommendations")
    suspend fun getRecommendations(
        @Query("limit") limit: Int = 20,
        @Query("offset") offset: Int = 0,
        @Query("minCompat") minCompatibility: Int? = null
    ): Response<RecommendationsResponse>

    /**
     * Get detailed compatibility with a specific user
     */
    @GET("/api/ai/matches/compatibility/{targetUid}")
    suspend fun getCompatibility(
        @Path("targetUid") targetUid: String
    ): Response<CompatibilityResponse>

    /**
     * Get user's matching preferences
     */
    @GET("/api/ai/preferences")
    suspend fun getPreferences(): Response<PreferencesResponse>

    /**
     * Update matching preferences
     */
    @POST("/api/ai/preferences")
    suspend fun updatePreferences(
        @Body preferences: UserPreferences
    ): Response<PreferencesResponse>

    /**
     * Refresh user embedding
     */
    @POST("/api/ai/embeddings/refresh")
    suspend fun refreshEmbedding(): Response<EmbeddingResponse>

    /**
     * Record swipe feedback for ML training
     */
    @POST("/api/ai/feedback/swipe")
    suspend fun recordSwipeFeedback(
        @Body feedback: SwipeFeedback
    ): Response<OkResponse>

    /**
     * Get matching model metrics (admin)
     */
    @GET("/api/ai/model/metrics")
    suspend fun getModelMetrics(): Response<ModelMetricsResponse>

    /**
     * Trigger model retraining (admin)
     */
    @POST("/api/ai/model/retrain")
    suspend fun retrainModel(): Response<ModelRetrainResponse>
}

data class RecommendationsResponse(
    val recommendations: List<MatchRecommendation>
)

data class CompatibilityResponse(
    val compatibility: MatchRecommendation
)

data class PreferencesResponse(
    val preferences: UserPreferences?
)

data class EmbeddingResponse(
    val embedding: UserEmbedding
)


data class ModelMetricsResponse(
    val metrics: MatchingModelMetrics?
)

data class ModelRetrainResponse(
    val metrics: MatchingModelMetrics,
    val message: String
)

// Re-export models from AIMatchingModels.kt
typealias MatchRecommendation = online.meetzo.app.model.AIMatchingModels.MatchRecommendation
typealias UserPreferences = online.meetzo.app.model.AIMatchingModels.UserPreferences
typealias SwipeFeedback = online.meetzo.app.model.AIMatchingModels.SwipeFeedback
typealias UserEmbedding = online.meetzo.app.model.AIMatchingModels.UserEmbedding
typealias MatchingModelMetrics = online.meetzo.app.model.AIMatchingModels.MatchingModelMetrics
typealias CompatibilityFactors = online.meetzo.app.model.AIMatchingModels.CompatibilityFactors
