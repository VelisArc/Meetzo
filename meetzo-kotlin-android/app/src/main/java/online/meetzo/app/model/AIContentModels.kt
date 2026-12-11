package online.meetzo.app.model

import kotlinx.serialization.json.JsonElement

import kotlinx.serialization.Serializable

object AIContentModels {

/**
 * AI Content Generation & Moderation Models
 * Data classes for AI-powered content creation, profile optimization, conversation assistance
 */

@Serializable
data class GeneratedContent(
    val id: String,
    val userId: String,
    val type: String, // "profile_bio" | "profile_prompt" | "icebreaker" | "message" | "date_idea" | "gift_message" | "event_description" | "community_post" | "review" | "report" | "appeal"
    val prompt: String,
    val content: String,
    val model: String, // "gpt-4" | "gpt-3.5-turbo" | "claude-3" | "llama-3" | "custom"
    val tone: String? = null, // "friendly" | "flirty" | "professional" | "casual" | "romantic" | "humorous" | "thoughtful" | "direct" | "playful" | "sincere"
    val parameters: GenerationParameters,
    val metadata: GenerationMetadata,
    val status: String, // "generated" | "accepted" | "rejected" | "edited" | "flagged"
    val createdAt: String
)

@Serializable
data class GenerationParameters(
    val maxLength: Int,
    val temperature: Double,
    val topP: Double,
    val frequencyPenalty: Double,
    val presencePenalty: Double,
    val stopSequences: List<String>,
    val tone: String? = null,
    val language: String,
    val includeEmojis: Boolean,
    val includeHashtags: Boolean
)

@Serializable
data class GenerationMetadata(
    val tokensUsed: Int,
    val generationTime: Long,
    val modelVersion: String,
    val seed: Long? = null,
    val retryCount: Int,
    val safetyScores: SafetyScores
)

@Serializable
data class SafetyScores(
    val overall: Int,
    val sexual: Int,
    val violence: Int,
    val hate: Int,
    val harassment: Int,
    val selfHarm: Int,
    val pii: Int
)

@Serializable
data class ContentModerationResult(
    val contentId: String,
    val action: String, // "allow" | "flag" | "shadow_ban" | "remove" | "quarantine" | "require_edit" | "warn_user" | "suspend_user" | "ban_user"
    val categories: List<String>, // "spam" | "harassment" | "hate_speech" | "sexual_content" | "violence" | "illegal_activity" | "pii" | "scam" | "misinformation" | "self_harm" | "child_safety" | "copyright" | "impersonation"
    val confidence: Double,
    val reasoning: String,
    val flaggedSegments: List<FlaggedSegment>,
    val safetyScores: SafetyScores,
    val requiresHumanReview: Boolean,
    val autoActionTaken: Boolean,
    val processedAt: String
)

@Serializable
data class FlaggedSegment(
    val start: Int,
    val end: Int,
    val text: String,
    val category: String,
    val confidence: Double,
    val severity: String // "low" | "medium" | "high" | "critical"
)

@Serializable
data class ProfileOptimization(
    val userId: String,
    val originalBio: String,
    val optimizedBio: String,
    val suggestions: List<ProfileSuggestion>,
    val score: Int,
    val improvements: List<String>,
    val generatedAt: String
)

@Serializable
data class ProfileSuggestion(
    val field: String,
    val currentValue: String,
    val suggestedValue: String,
    val reason: String,
    val impact: String, // "high" | "medium" | "low"
    val confidence: Int
)

@Serializable
data class ConversationAssistant(
    val userId: String,
    val matchId: String,
    val context: ConversationContext,
    val suggestions: List<ConversationSuggestion>,
    val analysis: ConversationAnalysis,
    val generatedAt: String
)

@Serializable
data class ConversationContext(
    val userProfile: UserProfileSummary,
    val matchProfile: UserProfileSummary,
    val messageHistory: List<MessageSummary>,
    val userIntent: String, // "casual" | "dating" | "friendship" | "networking" | "unclear"
    val stage: String // "opening" | "building_rapport" | "deepening" | "meeting" | "relationship"
)

@Serializable
data class UserProfileSummary(
    val uid: String,
    val name: String,
    val age: Int,
    val bio: String,
    val interests: List<String>,
    val lookingFor: String,
    val prompts: List<PromptSummary>
)

@Serializable
data class PromptSummary(
    val question: String,
    val answer: String
)

@Serializable
data class MessageSummary(
    val senderId: String,
    val content: String,
    val timestamp: String,
    val type: String // "text" | "image" | "voice" | "video"
)

@Serializable
data class ConversationSuggestion(
    val id: String,
    val type: String, // "opener" | "follow_up" | "question" | "compliment" | "shared_interest" | "date_proposal" | "transition"
    val text: String,
    val reasoning: String,
    val confidence: Int,
    val tone: String // "friendly" | "flirty" | "professional" | "casual" | "romantic" | "humorous" | "thoughtful" | "direct" | "playful" | "sincere"
)

@Serializable
data class ConversationAnalysis(
    val sentiment: String, // "positive" | "neutral" | "negative"
    val engagementLevel: String, // "low" | "medium" | "high"
    val topics: List<String>,
    val userDominance: Double,
    val responseTime: Double,
    val messageLength: Double,
    val rapportScore: Int,
    val redFlags: List<String>,
    val greenFlags: List<String>
)

@Serializable
data class Icebreaker(
    val id: String,
    val question: String,
    val category: String,
    val tone: String, // "friendly" | "flirty" | "professional" | "casual" | "romantic" | "humorous" | "thoughtful" | "direct" | "playful" | "sincere"
    val targetAudience: List<String>,
    val effectiveness: Double,
    val usageCount: Int,
    val createdBy: String, // "ai" | "human"
    val createdAt: String
)

@Serializable
data class DateIdea(
    val id: String,
    val title: String,
    val description: String,
    val category: String,
    val locationType: String, // "indoor" | "outdoor" | "virtual" | "hybrid"
    val budget: String, // "free" | "low" | "medium" | "high" | "luxury"
    val duration: Int,
    val seasonality: List<String>,
    val tags: List<String>,
    val aiGenerated: Boolean,
    val createdAt: String
)

@Serializable
data class ModerationQueue(
    val id: String,
    val contentId: String,
    val contentType: String,
    val content: String,
    val userId: String,
    val reporterId: String? = null,
    val priority: String, // "low" | "normal" | "high" | "urgent"
    val status: String, // "pending" | "in_review" | "resolved" | "escalated"
    val assignedTo: String? = null,
    val aiResult: ContentModerationResult? = null,
    val humanDecision: ModerationDecision? = null,
    val createdAt: String,
    val updatedAt: String
)

@Serializable
data class ModerationDecision(
    val action: String, // "allow" | "flag" | "shadow_ban" | "remove" | "quarantine" | "require_edit" | "warn_user" | "suspend_user" | "ban_user"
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
    val action: String, // "allow" | "flag" | "shadow_ban" | "remove" | "quarantine" | "require_edit" | "warn_user" | "suspend_user" | "ban_user"
    val threshold: Double,
    val isActive: Boolean,
    val createdAt: String,
    val updatedAt: String
)

@Serializable
data class AIModelConfig(
    val id: String,
    val name: String,
    val provider: String, // "openai" | "anthropic" | "google" | "meta" | "custom"
    val modelId: String,
    val apiKey: String,
    val endpoint: String? = null,
    val parameters: ModelParameters,
    val capabilities: List<ModelCapability>,
    val costPerToken: CostPerToken,
    val rateLimit: RateLimit,
    val isActive: Boolean,
    val createdAt: String,
    val updatedAt: String
)

@Serializable
data class ModelParameters(
    val maxTokens: Int,
    val temperature: Double,
    val topP: Double,
    val frequencyPenalty: Double,
    val presencePenalty: Double,
    val stopSequences: List<String>
)

@Serializable
data class ModelCapability(
    val type: String, // "generation" | "moderation" | "embedding" | "classification" | "summarization" | "translation"
    val languages: List<String>,
    val maxContextLength: Int,
    val quality: String // "low" | "medium" | "high" | "premium"
)

@Serializable
data class CostPerToken(
    val input: Double,
    val output: Double
)

@Serializable
data class RateLimit(
    val rpm: Int,
    val tpm: Int
)

// Request DTOs
@Serializable
data class GenerateContentRequest(
    val type: String,
    val prompt: String,
    val tone: String? = null,
    val parameters: GenerationParameters? = null,
    val context: Map<String, JsonElement>? = null
)

@Serializable
data class GenerateContentResponse(
    val content: GeneratedContent
)

@Serializable
data class GenerationHistoryResponse(
    val history: List<GeneratedContent>
)

@Serializable
data class ModerateContentRequest(
    val contentId: String,
    val content: String,
    val contentType: String,
    val options: ModerateContentOptions? = null
)

@Serializable
data class ModerateContentOptions(
    val safetyLevel: String? = null, // "strict" | "moderate" | "permissive"
    val checkPII: Boolean? = null
)

@Serializable
data class ModerateContentResponse(
    val result: ContentModerationResult
)

@Serializable
data class ProfileOptimizationResponse(
    val optimization: ProfileOptimization
)

@Serializable
data class ConversationAssistantResponse(
    val assistant: ConversationAssistant
)

@Serializable
data class IcebreakersResponse(
    val icebreakers: List<Icebreaker>
)

@Serializable
data class IcebreakersGenerateRequest(
    val count: Int? = null,
    val category: String? = null,
    val tone: String? = null
)

@Serializable
data class DateIdeasResponse(
    val ideas: List<DateIdea>
)

@Serializable
data class DateIdeasGenerateRequest(
    val count: Int? = null,
    val filters: DateIdeaFilters? = null
)

@Serializable
data class DateIdeaFilters(
    val locationType: String? = null, // "indoor" | "outdoor" | "virtual" | "hybrid"
    val budget: String? = null, // "free" | "low" | "medium" | "high" | "luxury"
    val category: String? = null
)

@Serializable
data class ModerationQueueResponse(
    val queue: List<ModerationQueue>
)

@Serializable
data class ModerationQueueResolveRequest(
    val decision: ModerationDecision
)

@Serializable
data class ModerationQueueResolveResponse(
    val item: ModerationQueue
)

@Serializable
data class AIModelCreateRequest(
    val name: String,
    val provider: String, // "openai" | "anthropic" | "google" | "meta" | "custom"
    val modelId: String,
    val apiKey: String,
    val endpoint: String? = null,
    val parameters: ModelParameters,
    val capabilities: List<ModelCapability>,
    val costPerToken: CostPerToken,
    val rateLimit: RateLimit
)

@Serializable
data class AIModelsResponse(
    val models: List<AIModelConfig>
)

@Serializable
data class OkResponse(
    val ok: Boolean = true
)
}
