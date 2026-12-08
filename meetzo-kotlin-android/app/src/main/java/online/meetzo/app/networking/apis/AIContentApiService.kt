package online.meetzo.app.networking.apis

import retrofit2.Response
import retrofit2.http.*

/**
 * AI Content Generation & Moderation API Service
 * Provides access to AI-powered content creation, profile optimization, conversation assistance
 */
interface AIContentApiService {

    // Content Generation
    @POST("/api/ai/generate")
    suspend fun generateContent(
        @Body request: GenerateContentRequest
    ): Response<GenerateContentResponse>

    @GET("/api/ai/generate/history")
    suspend fun getGenerationHistory(
        @Query("limit") limit: Int = 20
    ): Response<GenerationHistoryResponse>

    // Content Moderation
    @POST("/api/ai/moderate")
    suspend fun moderateContent(
        @Body request: ModerateContentRequest
    ): Response<ModerateContentResponse>

    // Profile Optimization
    @POST("/api/ai/profile/optimize")
    suspend fun optimizeProfile(): Response<ProfileOptimizationResponse>

    // Conversation Assistant
    @GET("/api/ai/conversation/{matchId}")
    suspend fun getConversationSuggestions(
        @Path("matchId") matchId: String
    ): Response<ConversationAssistantResponse>

    // Icebreakers
    @POST("/api/ai/icebreakers")
    suspend fun generateIcebreakers(
        @Body request: IcebreakersGenerateRequest
    ): Response<IcebreakersResponse>

    // Date Ideas
    @POST("/api/ai/date-ideas")
    suspend fun generateDateIdeas(
        @Body request: DateIdeasGenerateRequest
    ): Response<DateIdeasResponse>

    // Moderation Queue (admin)
    @GET("/api/admin/moderation/queue")
    suspend fun getModerationQueue(
        @Query("status") status: String? = null,
        @Query("priority") priority: String? = null,
        @Query("limit") limit: Int = 50
    ): Response<ModerationQueueResponse>

    @POST("/api/admin/moderation/queue/{id}/resolve")
    suspend fun resolveModerationItem(
        @Path("id") id: String,
        @Body request: ModerationQueueResolveRequest
    ): Response<ModerationQueueResolveResponse>

    // Models (admin)
    @POST("/api/admin/ai/models")
    suspend fun createAIModel(
        @Body request: AIModelCreateRequest
    ): Response<OkResponse>

    @GET("/api/admin/ai/models")
    suspend fun getAIModels(): Response<AIModelsResponse>
}

data class ModerationQueueResolveRequest(
    val decision: ModerationDecision
)

// Re-export models from AIContentModels.kt
typealias GeneratedContent = online.meetzo.app.model.AIContentModels.GeneratedContent
typealias GenerationParameters = online.meetzo.app.model.AIContentModels.GenerationParameters
typealias GenerationMetadata = online.meetzo.app.model.AIContentModels.GenerationMetadata
typealias SafetyScores = online.meetzo.app.model.AIContentModels.SafetyScores
typealias ContentModerationResult = online.meetzo.app.model.AIContentModels.ContentModerationResult
typealias FlaggedSegment = online.meetzo.app.model.AIContentModels.FlaggedSegment
typealias ProfileOptimization = online.meetzo.app.model.AIContentModels.ProfileOptimization
typealias ProfileSuggestion = online.meetzo.app.model.AIContentModels.ProfileSuggestion
typealias ConversationAssistant = online.meetzo.app.model.AIContentModels.ConversationAssistant
typealias ConversationContext = online.meetzo.app.model.AIContentModels.ConversationContext
typealias UserProfileSummary = online.meetzo.app.model.AIContentModels.UserProfileSummary
typealias PromptSummary = online.meetzo.app.model.AIContentModels.PromptSummary
typealias MessageSummary = online.meetzo.app.model.AIContentModels.MessageSummary
typealias ConversationSuggestion = online.meetzo.app.model.AIContentModels.ConversationSuggestion
typealias ConversationAnalysis = online.meetzo.app.model.AIContentModels.ConversationAnalysis
typealias Icebreaker = online.meetzo.app.model.AIContentModels.Icebreaker
typealias DateIdea = online.meetzo.app.model.AIContentModels.DateIdea
typealias ModerationQueue = online.meetzo.app.model.AIContentModels.ModerationQueue
typealias ModerationDecision = online.meetzo.app.model.AIContentModels.ModerationDecision
typealias ContentPolicy = online.meetzo.app.model.AIContentModels.ContentPolicy
typealias AIModelConfig = online.meetzo.app.model.AIContentModels.AIModelConfig
typealias ModelParameters = online.meetzo.app.model.AIContentModels.ModelParameters
typealias ModelCapability = online.meetzo.app.model.AIContentModels.ModelCapability
typealias CostPerToken = online.meetzo.app.model.AIContentModels.CostPerToken
typealias RateLimit = online.meetzo.app.model.AIContentModels.RateLimit
typealias GenerateContentRequest = online.meetzo.app.model.AIContentModels.GenerateContentRequest
typealias GenerateContentResponse = online.meetzo.app.model.AIContentModels.GenerateContentResponse
typealias GenerationHistoryResponse = online.meetzo.app.model.AIContentModels.GenerationHistoryResponse
typealias ModerateContentRequest = online.meetzo.app.model.AIContentModels.ModerateContentRequest
typealias ModerateContentOptions = online.meetzo.app.model.AIContentModels.ModerateContentOptions
typealias ModerateContentResponse = online.meetzo.app.model.AIContentModels.ModerateContentResponse
typealias ProfileOptimizationResponse = online.meetzo.app.model.AIContentModels.ProfileOptimizationResponse
typealias ConversationAssistantResponse = online.meetzo.app.model.AIContentModels.ConversationAssistantResponse
typealias IcebreakersResponse = online.meetzo.app.model.AIContentModels.IcebreakersResponse
typealias IcebreakersGenerateRequest = online.meetzo.app.model.AIContentModels.IcebreakersGenerateRequest
typealias DateIdeasResponse = online.meetzo.app.model.AIContentModels.DateIdeasResponse
typealias DateIdeasGenerateRequest = online.meetzo.app.model.AIContentModels.DateIdeasGenerateRequest
typealias DateIdeaFilters = online.meetzo.app.model.AIContentModels.DateIdeaFilters
typealias ModerationQueueResponse = online.meetzo.app.model.AIContentModels.ModerationQueueResponse
typealias ModerationQueueResolveResponse = online.meetzo.app.model.AIContentModels.ModerationQueueResolveResponse
typealias AIModelCreateRequest = online.meetzo.app.model.AIContentModels.AIModelCreateRequest
typealias AIModelsResponse = online.meetzo.app.model.AIContentModels.AIModelsResponse
typealias OkResponse = online.meetzo.app.model.AIContentModels.OkResponse
