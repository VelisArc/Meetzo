package online.meetzo.app.model

import kotlinx.serialization.json.JsonElement

import kotlinx.serialization.Serializable

object ExperimentationModels {

/**
 * Experimentation & Feature Flags Models
 * Data classes for A/B testing, feature flags, gradual rollouts
 */

@Serializable
data class Experiment(
    val id: String,
    val name: String,
    val description: String,
    val type: String, // "ab_test" | "multivariate" | "feature_flag" | "gradual_rollout" | "holdback"
    val status: String, // "draft" | "running" | "paused" | "completed" | "archived"
    val hypothesis: String,
    val ownerId: String,
    val variants: List<ExperimentVariant>,
    val targeting: TargetingRules,
    val allocation: AllocationConfig,
    val metrics: List<ExperimentMetric>,
    val schedule: ExperimentSchedule,
    val statisticalConfig: StatisticalConfig,
    val results: ExperimentResults? = null,
    val createdAt: String,
    val updatedAt: String,
    val startedAt: String? = null,
    val completedAt: String? = null
)

@Serializable
data class ExperimentVariant(
    val id: String,
    val name: String,
    val description: String,
    val type: String, // "control" | "treatment"
    val weight: Int,
    val config: Map<String, JsonElement>,
    val isDefault: Boolean
)

@Serializable
data class TargetingRules(
    val include: List<TargetingRule>,
    val exclude: List<TargetingRule>,
    val percentage: Int
)

@Serializable
data class TargetingRule(
    val attribute: String,
    val operator: String, // "equals" | "not_equals" | "in" | "not_in" | "greater_than" | "less_than" | "contains" | "exists"
    val value: JsonElement
)

@Serializable
data class AllocationConfig(
    val method: String, // "random" | "user_id_hash" | "session_id_hash" | "attribute_based"
    val seed: String? = null,
    val stickyAssignment: Boolean,
    val reallocateOnConfigChange: Boolean
)

@Serializable
data class ExperimentMetric(
    val id: String,
    val name: String,
    val type: String, // "conversion" | "revenue" | "engagement" | "retention" | "custom"
    val eventName: String,
    val eventProperty: String? = null,
    val aggregation: String, // "count" | "sum" | "average" | "count_unique" | "proportion"
    val isPrimary: Boolean,
    val direction: String, // "increase" | "decrease" | "any"
    val minimumDetectableEffect: Double
)

@Serializable
data class ExperimentSchedule(
    val startDate: String? = null,
    val endDate: String? = null,
    val maxDurationDays: Int? = null,
    val minSampleSizePerVariant: Int,
    val autoStopOnSignificance: Boolean,
    val significanceThreshold: Double,
    val powerThreshold: Double
)

@Serializable
data class StatisticalConfig(
    val method: String, // "frequentist" | "bayesian" | "sequential"
    val confidenceLevel: Double,
    val minimumSampleSize: Int,
    val maximumSampleSize: Int,
    val peekingAdjustment: Boolean
)

@Serializable
data class ExperimentResults(
    val variantResults: List<VariantResult>,
    val primaryMetricResult: MetricComparison,
    val secondaryMetricResults: List<MetricComparison>,
    val conclusion: String, // "variant_wins" | "control_wins" | "inconclusive" | "no_difference"
    val winningVariantId: String? = null,
    val confidenceLevel: Double,
    val pValue: Double,
    val lift: Double,
    val sampleSize: Int,
    val durationDays: Int,
    val analyzedAt: String
)

@Serializable
data class VariantResult(
    val variantId: String,
    val variantName: String,
    val sampleSize: Int,
    val conversions: Int,
    val conversionRate: Double,
    val revenue: Double,
    val averageValue: Double,
    val confidenceInterval: List<Double>,
    val standardError: Double
)

@Serializable
data class MetricComparison(
    val metricId: String,
    val metricName: String,
    val controlValue: Double,
    val treatmentValue: Double,
    val absoluteDifference: Double,
    val relativeDifference: Double,
    val pValue: Double,
    val confidenceInterval: List<Double>,
    val isSignificant: Boolean,
    val power: Double
)

@Serializable
data class FeatureFlag(
    val id: String,
    val key: String,
    val name: String,
    val description: String,
    val type: String, // "boolean" | "string" | "number" | "json"
    val defaultValue: JsonElement,
    val variants: List<FeatureFlagVariant>,
    val targeting: TargetingRules,
    val environments: List<FeatureFlagEnvironment>,
    val tags: List<String>,
    val ownerId: String,
    val isActive: Boolean,
    val createdAt: String,
    val updatedAt: String
)

@Serializable
data class FeatureFlagVariant(
    val id: String,
    val name: String,
    val value: JsonElement,
    val weight: Int,
    val targeting: TargetingRules? = null
)

@Serializable
data class FeatureFlagEnvironment(
    val name: String,
    val isActive: Boolean,
    val variants: List<FeatureFlagVariant>,
    val targeting: TargetingRules? = null
)

@Serializable
data class ExperimentAssignment(
    val id: String,
    val experimentId: String,
    val userId: String,
    val variantId: String,
    val assignedAt: String,
    val attributes: Map<String, JsonElement>
)

@Serializable
data class ExperimentEvent(
    val id: String,
    val experimentId: String,
    val userId: String,
    val variantId: String,
    val eventName: String,
    val eventValue: Double? = null,
    val eventProperties: Map<String, JsonElement>? = null,
    val timestamp: String,
    val sessionId: String? = null
)

@Serializable
data class ExperimentSegment(
    val id: String,
    val experimentId: String,
    val name: String,
    val definition: TargetingRules,
    val size: Int,
    val createdAt: String
)

@Serializable
data class HoldbackExperiment(
    val id: String,
    val experimentId: String,
    val holdbackPercentage: Double,
    val holdbackVariantId: String,
    val startDate: String,
    val endDate: String? = null,
    val isActive: Boolean
)

// Response DTOs
@Serializable
data class ExperimentsResponse(
    val experiments: List<Experiment>,
    val total: Int
)

@Serializable
data class ExperimentResponse(
    val experiment: Experiment
)

@Serializable
data class ExperimentAssignmentResponse(
    val assigned: Boolean,
    val variant: ExperimentVariant? = null,
    val isNewAssignment: Boolean = false
)

@Serializable
data class ExperimentAnalysisResponse(
    val results: ExperimentResults
)

@Serializable
data class FeatureFlagValueResponse(
    val value: JsonElement
)

@Serializable
data class FeatureFlagEvaluateResponse(
    val values: Map<String, JsonElement>
)

@Serializable
data class ExperimentSegmentsResponse(
    val segments: List<ExperimentSegment>
)

@Serializable
data class HoldbackExperimentResponse(
    val holdback: HoldbackExperiment
)

@Serializable
data class OkResponse(
    val ok: Boolean = true
)

// Request DTOs
@Serializable
data class ExperimentCreateRequest(
    val name: String,
    val description: String,
    val type: String,
    val hypothesis: String,
    val variants: List<ExperimentVariantCreateRequest>,
    val targeting: TargetingRules? = null,
    val allocation: AllocationConfig? = null,
    val metrics: List<ExperimentMetricCreateRequest>,
    val schedule: ExperimentSchedule? = null,
    val statisticalConfig: StatisticalConfig? = null
)

@Serializable
data class ExperimentVariantCreateRequest(
    val name: String,
    val description: String,
    val type: String, // "control" | "treatment"
    val weight: Int? = null,
    val config: Map<String, JsonElement>? = null,
    val isDefault: Boolean? = null
)

@Serializable
data class ExperimentMetricCreateRequest(
    val name: String,
    val type: String, // "conversion" | "revenue" | "engagement" | "retention" | "custom"
    val eventName: String,
    val eventProperty: String? = null,
    val aggregation: String, // "count" | "sum" | "average" | "count_unique" | "proportion"
    val isPrimary: Boolean,
    val direction: String, // "increase" | "decrease" | "any"
    val minimumDetectableEffect: Double
)

@Serializable
data class ExperimentUpdateRequest(
    val name: String? = null,
    val description: String? = null,
    val hypothesis: String? = null,
    val variants: List<ExperimentVariantCreateRequest>? = null,
    val targeting: TargetingRules? = null,
    val allocation: AllocationConfig? = null,
    val metrics: List<ExperimentMetricCreateRequest>? = null,
    val schedule: ExperimentSchedule? = null,
    val statisticalConfig: StatisticalConfig? = null,
    val status: String? = null
)

@Serializable
data class ExperimentAssignmentRequest(
    val attributes: Map<String, JsonElement>? = null
)

@Serializable
data class ExperimentEventRequest(
    val eventName: String,
    val eventValue: Double? = null,
    val eventProperties: Map<String, JsonElement>? = null,
    val sessionId: String? = null
)

@Serializable
data class FeatureFlagCreateRequest(
    val key: String,
    val name: String,
    val description: String,
    val type: String, // "boolean" | "string" | "number" | "json"
    val defaultValue: JsonElement,
    val variants: List<FeatureFlagVariantCreateRequest>,
    val targeting: TargetingRules? = null,
    val environments: List<FeatureFlagEnvironment>? = null,
    val tags: List<String>? = null
)

@Serializable
data class FeatureFlagVariantCreateRequest(
    val name: String,
    val value: JsonElement,
    val weight: Int? = null,
    val targeting: TargetingRules? = null
)

@Serializable
data class FeatureFlagEvaluateRequest(
    val keys: List<String>,
    val environment: String? = null,
    val attributes: Map<String, JsonElement>? = null
)

@Serializable
data class ExperimentSegmentCreateRequest(
    val name: String,
    val definition: TargetingRules
)

@Serializable
data class HoldbackExperimentCreateRequest(
    val holdbackPercentage: Double,
    val holdbackVariantId: String,
    val durationDays: Int? = null
)
}
