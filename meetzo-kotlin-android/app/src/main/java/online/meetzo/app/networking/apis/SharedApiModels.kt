package online.meetzo.app.networking.apis

import kotlinx.serialization.Serializable

// Shared top-level names used by Retrofit contracts and view models.
typealias OkResponse = online.meetzo.app.model.AIContentModels.OkResponse
typealias CoachMessageDto = AiCoachApiService.CoachMessageDto
typealias CreateSessionRequest = AiCoachApiService.CreateSessionRequest
typealias VerificationStatusResponse = SocialProofApiService.VerificationStatusResponse

@Serializable
data class EmptyResponse(val success: Boolean = true)
