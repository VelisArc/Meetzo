package online.meetzo.app.networking.apis

import retrofit2.Retrofit

import kotlinx.serialization.json.JsonElement

import retrofit2.http.*

/**
 * AI Relationship Coach API Service for Android app
 * 
 * Provides endpoints for:
 * - Coaching sessions (compatibility, conversation, conflict, planning, wellness, growth)
 * - Real-time AI coaching messages
 * - Conversation analysis
 * - Relationship success predictions
 * - Personalized coaching plans
 */

data class CoachingSessionDto(
    val id: String,
    val uid: String,
    val type: String, // "compatibility" | "conversation" | "conflict" | "planning" | "wellness" | "growth"
    val status: String, // "active" | "completed" | "archived"
    val context: Map<String, JsonElement> = emptyMap(),
    val messages: List<CoachMessageDto> = emptyList(),
    val insights: List<CoachInsightDto> = emptyList(),
    val createdAt: String,
    val updatedAt: String,
)


data class CoachInsightDto(
    val id: String,
    val category: String, // "communication" | "compatibility" | "conflict" | "growth" | "intimacy" | "trust" | "values" | "goals"
    val title: String,
    val description: String,
    val severity: String, // "low" | "medium" | "high"
    val actionable: Boolean,
    val suggestedActions: List<String> = emptyList(),
    val confidence: Float,
    val createdAt: String,
)


data class SendMessageRequest(
    val content: String,
    val type: String = "text",
)

data class ConversationGuidanceDto(
    val uid: String,
    val matchUid: String,
    val suggestions: List<ConversationSuggestionDto>,
    val analysis: ConversationAnalysisDto,
    val generatedAt: String,
)

data class ConversationSuggestionDto(
    val id: String,
    val type: String, // "icebreaker" | "deepen" | "repair" | "escalate" | "pause" | "celebrate"
    val text: String,
    val context: String,
    val confidence: Float,
    val reasoning: String,
)


data class RelationshipPredictionDto(
    val uid: String,
    val matchUid: String,
    val successProbability: Int,
    val timeframe: String, // "short" | "medium" | "long"
    val keyFactors: List<PredictionFactorDto>,
    val risks: List<PredictionRiskDto>,
    val recommendations: List<String> = emptyList(),
    val confidence: Float,
    val generatedAt: String,
)

data class PredictionFactorDto(
    val factor: String,
    val impact: String, // "positive" | "negative" | "neutral"
    val weight: Float,
    val description: String,
)

data class PredictionRiskDto(
    val risk: String,
    val probability: Float,
    val severity: String, // "low" | "medium" | "high"
    val mitigation: List<String> = emptyList(),
)

data class CoachingPlanDto(
    val id: String,
    val uid: String,
    val goals: List<CoachingGoalDto>,
    val milestones: List<CoachingMilestoneDto>,
    val dailyPractices: List<DailyPracticeDto>,
    val progress: CoachingProgressDto,
    val createdAt: String,
    val updatedAt: String,
)

data class CoachingGoalDto(
    val id: String,
    val title: String,
    val description: String,
    val category: String, // "communication" | "intimacy" | "trust" | "conflict" | "growth" | "shared_values"
    val priority: Int,
    val targetDate: String,
    val status: String, // "not_started" | "in_progress" | "completed" | "paused"
    val progress: Float,
)

data class CoachingMilestoneDto(
    val id: String,
    val goalId: String,
    val title: String,
    val description: String,
    val targetDate: String,
    val completed: Boolean,
    val completedAt: String? = null,
)

data class DailyPracticeDto(
    val id: String,
    val title: String,
    val description: String,
    val category: String,
    val durationMinutes: Int,
    val frequency: String, // "daily" | "weekly" | "custom"
    val completedDates: List<String> = emptyList(),
)

data class CoachingProgressDto(
    val overallScore: Float,
    val categoryScores: Map<String, Float> = emptyMap(),
    val completedGoals: Int,
    val totalGoals: Int,
    val streakDays: Int,
    val lastActivity: String,
)

data class CreatePlanRequest(
    val goals: List<CoachingGoalRequest> = emptyList(),
)

data class CoachingGoalRequest(
    val title: String,
    val description: String = "",
    val category: String = "growth",
    val priority: Int = 1,
    val targetDate: String? = null,
)

interface AIRelationshipCoachApiService {
    // Coaching Sessions
    @POST("api/ai/coach/session")
    suspend fun createSession(
        @Body request: CreateSessionRequest
    ): CoachingSessionDto

    @POST("api/ai/coach/session/{sessionId}/message")
    suspend fun sendMessage(
        @Path("sessionId") sessionId: String,
        @Body request: SendMessageRequest
    ): Map<String, JsonElement> // { session, response }

    @GET("api/ai/coach/session/{sessionId}")
    suspend fun getSession(
        @Path("sessionId") sessionId: String
    ): CoachingSessionDto

    @GET("api/ai/coach/sessions")
    suspend fun listSessions(): List<Map<String, JsonElement>>

    // Conversation Analysis
    @GET("api/ai/coach/conversation/{matchUid}")
    suspend fun analyzeConversation(
        @Path("matchUid") matchUid: String
    ): ConversationGuidanceDto

    // Relationship Prediction
    @GET("api/ai/coach/prediction/{matchUid}")
    suspend fun predictRelationship(
        @Path("matchUid") matchUid: String
    ): RelationshipPredictionDto

    // Coaching Plans
    @POST("api/ai/coach/plan")
    suspend fun createPlan(
        @Body request: CreatePlanRequest
    ): CoachingPlanDto

    @GET("api/ai/coach/plan")
    suspend fun getPlan(): CoachingPlanDto?
}

// Companion object for API service creation
object AIRelationshipCoachApiServiceFactory {
    fun create(retrofit: Retrofit): AIRelationshipCoachApiService {
        return retrofit.create(AIRelationshipCoachApiService::class.java)
    }
}
