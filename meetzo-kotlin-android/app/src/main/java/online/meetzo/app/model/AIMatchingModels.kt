package online.meetzo.app.model

import kotlinx.serialization.Serializable

object AIMatchingModels {

/**
 * AI Matching Engine Models
 * Data classes for AI-powered compatibility scoring and match recommendations
 */

@Serializable
data class CompatibilityFactors(
    val communicationStyle: Int,
    val conflictResolution: Int,
    val valuesAlignment: Int,
    val growthMindset: Int,
    val supportiveness: Int,
    val lifestyleCompatibility: Int,
    val interestOverlap: Int,
    val personalityMatch: Int,
    val attachmentStyle: Int,
    val longTermGoals: Int
)

@Serializable
data class MatchRecommendation(
    val targetUid: String,
    val compatibilityScore: Int,
    val confidence: Int,
    val factors: CompatibilityFactors,
    val reasons: List<String>,
    val conversationStarters: List<String>,
    val predictedResponseRate: Double,
    val predictedMatchLongevity: Int,
    val mutualInterests: List<String>,
    val dealBreakers: List<String>,
    val rankingFeatures: Map<String, Double>
)

@Serializable
data class UserPreferences(
    val uid: String,
    val ageRange: AgeRange,
    val distanceKm: Int,
    val genders: List<String>,
    val relationshipGoals: List<String>,
    val dealBreakers: List<String>,
    val mustHaves: List<String>,
    val weightFactors: WeightFactors,
    val updatedAt: String
)

@Serializable
data class AgeRange(
    val min: Int,
    val max: Int
)

@Serializable
data class WeightFactors(
    val appearance: Double,
    val personality: Double,
    val values: Double,
    val lifestyle: Double,
    val location: Double
)

@Serializable
data class SwipeFeedback(
    val targetUid: String,
    val action: String, // "like" | "pass" | "superlike"
    val matchResult: String? = null, // "matched" | "unmatched" | "pending"
    val conversationStarted: Boolean = false,
    val conversationLength: Int = 0,
    val dateOccurred: Boolean = false,
    val relationshipFormed: Boolean = false
)

@Serializable
data class UserEmbedding(
    val uid: String,
    val embedding: List<Double>,
    val version: Int,
    val updatedAt: String,
    val modelVersion: String
)

@Serializable
data class MatchingModelMetrics(
    val modelVersion: String,
    val accuracy: Double,
    val precision: Double,
    val recall: Double,
    val f1Score: Double,
    val auc: Double,
    val trainingSamples: Int,
    val lastTrained: String,
    val featureImportance: Map<String, Double>
)

@Serializable
data class AgeRangeDto(
    val min: Int,
    val max: Int
)

@Serializable
data class WeightFactorsDto(
    val appearance: Double,
    val personality: Double,
    val values: Double,
    val lifestyle: Double,
    val location: Double
)

@Serializable
data class UserPreferencesDto(
    val uid: String,
    val ageRange: AgeRangeDto,
    val distanceKm: Int,
    val genders: List<String>,
    val relationshipGoals: List<String>,
    val dealBreakers: List<String>,
    val mustHaves: List<String>,
    val weightFactors: WeightFactorsDto,
    val updatedAt: String
)

@Serializable
data class CompatibilityFactorsDto(
    val communicationStyle: Int,
    val conflictResolution: Int,
    val valuesAlignment: Int,
    val growthMindset: Int,
    val supportiveness: Int,
    val lifestyleCompatibility: Int,
    val interestOverlap: Int,
    val personalityMatch: Int,
    val attachmentStyle: Int,
    val longTermGoals: Int
)

@Serializable
data class MatchRecommendationDto(
    val targetUid: String,
    val compatibilityScore: Int,
    val confidence: Int,
    val factors: CompatibilityFactorsDto,
    val reasons: List<String>,
    val conversationStarters: List<String>,
    val predictedResponseRate: Double,
    val predictedMatchLongevity: Int,
    val mutualInterests: List<String>,
    val dealBreakers: List<String>,
    val rankingFeatures: Map<String, Double>
)

@Serializable
data class RecommendationsResponse(
    val recommendations: List<MatchRecommendationDto>
)

@Serializable
data class CompatibilityResponse(
    val compatibility: MatchRecommendationDto
)

@Serializable
data class PreferencesResponse(
    val preferences: UserPreferencesDto?
)

@Serializable
data class EmbeddingResponse(
    val embedding: UserEmbedding
)

@Serializable
data class OkResponse(
    val ok: Boolean = true
)

@Serializable
data class ModelMetricsResponse(
    val metrics: MatchingModelMetrics?
)

@Serializable
data class ModelRetrainResponse(
    val metrics: MatchingModelMetrics,
    val message: String
)

@Serializable
data class MatchingModelMetricsDto(
    val modelVersion: String,
    val accuracy: Double,
    val precision: Double,
    val recall: Double,
    val f1Score: Double,
    val auc: Double,
    val trainingSamples: Int,
    val lastTrained: String,
    val featureImportance: Map<String, Double>
)
}
