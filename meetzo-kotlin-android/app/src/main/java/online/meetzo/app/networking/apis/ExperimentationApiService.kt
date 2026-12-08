package online.meetzo.app.networking.apis

import retrofit2.Response
import retrofit2.http.*

/**
 * Experimentation & Feature Flags API Service
 * Provides access to A/B testing, feature flags, gradual rollouts
 */
interface ExperimentationApiService {

    // Experiments
    @POST("/api/experiments")
    suspend fun createExperiment(
        @Body request: ExperimentCreateRequest
    ): Response<ExperimentResponse>

    @GET("/api/experiments")
    suspend fun listExperiments(
        @Query("status") status: String? = null,
        @Query("type") type: String? = null,
        @Query("limit") limit: Int = 20,
        @Query("offset") offset: Int = 0
    ): Response<ExperimentsResponse>

    @GET("/api/experiments/{id}")
    suspend fun getExperiment(
        @Path("id") id: String
    ): Response<ExperimentResponse>

    @PATCH("/api/experiments/{id}")
    suspend fun updateExperiment(
        @Path("id") id: String,
        @Body request: ExperimentUpdateRequest
    ): Response<ExperimentResponse>

    @POST("/api/experiments/{id}/start")
    suspend fun startExperiment(
        @Path("id") id: String
    ): Response<ExperimentResponse>

    @POST("/api/experiments/{id}/pause")
    suspend fun pauseExperiment(
        @Path("id") id: String
    ): Response<ExperimentResponse>

    @POST("/api/experiments/{id}/complete")
    suspend fun completeExperiment(
        @Path("id") id: String
    ): Response<ExperimentResponse>

    @GET("/api/experiments/{id}/analyze")
    suspend fun analyzeExperiment(
        @Path("id") id: String
    ): Response<ExperimentAnalysisResponse>

    // Assignments
    @GET("/api/experiments/{id}/assignment")
    suspend fun getMyAssignment(
        @Path("id") id: String,
        @Query("attributes") attributes: String? = null
    ): Response<ExperimentAssignmentResponse>

    @POST("/api/experiments/{id}/events")
    suspend fun trackEvent(
        @Path("id") id: String,
        @Body request: ExperimentEventRequest
    ): Response<OkResponse>

    // Feature Flags
    @POST("/api/feature-flags")
    suspend fun createFeatureFlag(
        @Body request: FeatureFlagCreateRequest
    ): Response<ExperimentResponse> // Reusing ExperimentResponse for flag

    @GET("/api/feature-flags/{key}")
    suspend fun getFeatureFlagValue(
        @Path("key") key: String,
        @Query("environment") environment: String = "production",
        @Query("attributes") attributes: String? = null
    ): Response<FeatureFlagValueResponse>

    @POST("/api/feature-flags/evaluate")
    suspend fun evaluateFeatureFlags(
        @Body request: FeatureFlagEvaluateRequest
    ): Response<FeatureFlagEvaluateResponse>

    // Segments
    @POST("/api/experiments/{id}/segments")
    suspend fun createSegment(
        @Path("id") id: String,
        @Body request: ExperimentSegmentCreateRequest
    ): Response<ExperimentSegmentsResponse>

    @GET("/api/experiments/{id}/segments")
    suspend fun getSegments(
        @Path("id") id: String
    ): Response<ExperimentSegmentsResponse>

    // Holdback
    @POST("/api/experiments/{id}/holdback")
    suspend fun createHoldback(
        @Path("id") id: String,
        @Body request: HoldbackExperimentCreateRequest
    ): Response<HoldbackExperimentResponse>
}

// Re-export models from ExperimentationModels.kt
typealias Experiment = online.meetzo.app.model.ExperimentationModels.Experiment
typealias ExperimentVariant = online.meetzo.app.model.ExperimentationModels.ExperimentVariant
typealias TargetingRules = online.meetzo.app.model.ExperimentationModels.TargetingRules
typealias TargetingRule = online.meetzo.app.model.ExperimentationModels.TargetingRule
typealias AllocationConfig = online.meetzo.app.model.ExperimentationModels.AllocationConfig
typealias ExperimentMetric = online.meetzo.app.model.ExperimentationModels.ExperimentMetric
typealias ExperimentSchedule = online.meetzo.app.model.ExperimentationModels.ExperimentSchedule
typealias StatisticalConfig = online.meetzo.app.model.ExperimentationModels.StatisticalConfig
typealias ExperimentResults = online.meetzo.app.model.ExperimentationModels.ExperimentResults
typealias VariantResult = online.meetzo.app.model.ExperimentationModels.VariantResult
typealias MetricComparison = online.meetzo.app.model.ExperimentationModels.MetricComparison
typealias FeatureFlag = online.meetzo.app.model.ExperimentationModels.FeatureFlag
typealias FeatureFlagVariant = online.meetzo.app.model.ExperimentationModels.FeatureFlagVariant
typealias FeatureFlagEnvironment = online.meetzo.app.model.ExperimentationModels.FeatureFlagEnvironment
typealias ExperimentAssignment = online.meetzo.app.model.ExperimentationModels.ExperimentAssignment
typealias ExperimentEvent = online.meetzo.app.model.ExperimentationModels.ExperimentEvent
typealias ExperimentSegment = online.meetzo.app.model.ExperimentationModels.ExperimentSegment
typealias HoldbackExperiment = online.meetzo.app.model.ExperimentationModels.HoldbackExperiment
typealias ExperimentsResponse = online.meetzo.app.model.ExperimentationModels.ExperimentsResponse
typealias ExperimentResponse = online.meetzo.app.model.ExperimentationModels.ExperimentResponse
typealias ExperimentAssignmentResponse = online.meetzo.app.model.ExperimentationModels.ExperimentAssignmentResponse
typealias ExperimentAnalysisResponse = online.meetzo.app.model.ExperimentationModels.ExperimentAnalysisResponse
typealias FeatureFlagValueResponse = online.meetzo.app.model.ExperimentationModels.FeatureFlagValueResponse
typealias FeatureFlagEvaluateResponse = online.meetzo.app.model.ExperimentationModels.FeatureFlagEvaluateResponse
typealias ExperimentSegmentsResponse = online.meetzo.app.model.ExperimentationModels.ExperimentSegmentsResponse
typealias HoldbackExperimentResponse = online.meetzo.app.model.ExperimentationModels.HoldbackExperimentResponse
typealias ExperimentCreateRequest = online.meetzo.app.model.ExperimentationModels.ExperimentCreateRequest
typealias ExperimentVariantCreateRequest = online.meetzo.app.model.ExperimentationModels.ExperimentVariantCreateRequest
typealias ExperimentMetricCreateRequest = online.meetzo.app.model.ExperimentationModels.ExperimentMetricCreateRequest
typealias ExperimentUpdateRequest = online.meetzo.app.model.ExperimentationModels.ExperimentUpdateRequest
typealias ExperimentAssignmentRequest = online.meetzo.app.model.ExperimentationModels.ExperimentAssignmentRequest
typealias ExperimentEventRequest = online.meetzo.app.model.ExperimentationModels.ExperimentEventRequest
typealias FeatureFlagCreateRequest = online.meetzo.app.model.ExperimentationModels.FeatureFlagCreateRequest
typealias FeatureFlagVariantCreateRequest = online.meetzo.app.model.ExperimentationModels.FeatureFlagVariantCreateRequest
typealias FeatureFlagEvaluateRequest = online.meetzo.app.model.ExperimentationModels.FeatureFlagEvaluateRequest
typealias ExperimentSegmentCreateRequest = online.meetzo.app.model.ExperimentationModels.ExperimentSegmentCreateRequest
typealias HoldbackExperimentCreateRequest = online.meetzo.app.model.ExperimentationModels.HoldbackExperimentCreateRequest
