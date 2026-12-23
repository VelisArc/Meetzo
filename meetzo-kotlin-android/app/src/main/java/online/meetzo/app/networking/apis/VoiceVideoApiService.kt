package online.meetzo.app.networking.apis

import online.meetzo.app.networking.models.*
import retrofit2.Response
import retrofit2.http.*

interface VoiceVideoApiService {

    // ==================== VOICE MESSAGES ====================
    @POST("/api/voice-messages")
    suspend fun sendVoiceMessage(@Body request: SendVoiceMessageRequest): Response<VoiceMessageEnvelope>

    @GET("/api/voice-messages/{matchId}")
    suspend fun getVoiceMessages(
        @Path("matchId") matchId: String,
        @Query("limit") limit: Int? = null,
        @Query("before") before: String? = null
    ): Response<VoiceMessagesResponse>

    @POST("/api/voice-messages/{messageId}/view")
    suspend fun markVoiceMessageViewed(@Path("messageId") messageId: String): Response<OkResponse>

    // ==================== VIDEO MESSAGES ====================
    @POST("/api/video-messages")
    suspend fun sendVideoMessage(@Body request: SendVideoMessageRequest): Response<VideoMessageEnvelope>

    @GET("/api/video-messages/{matchId}")
    suspend fun getVideoMessages(
        @Path("matchId") matchId: String,
        @Query("limit") limit: Int? = null,
        @Query("before") before: String? = null
    ): Response<VideoMessagesResponse>

    @POST("/api/video-messages/{messageId}/view")
    suspend fun markVideoMessageViewed(@Path("messageId") messageId: String): Response<OkResponse>

    // ==================== REACTIONS ====================
    @POST("/api/voice-video-messages/{messageId}/reactions")
    suspend fun addReaction(
        @Path("messageId") messageId: String,
        @Body request: ReactionRequest
    ): Response<OkResponse>

    @HTTP(method = "DELETE", path = "/api/voice-video-messages/{messageId}/reactions", hasBody = true)
    suspend fun removeReaction(
        @Path("messageId") messageId: String,
        @Body request: ReactionRequest
    ): Response<OkResponse>

    // ==================== REPLIES ====================
    @POST("/api/voice-video-messages/{messageId}/replies")
    suspend fun replyToMessage(
        @Path("messageId") messageId: String,
        @Body request: ReplyRequest
    ): Response<ReplyEnvelope>

    // ==================== CALLS ====================
    @POST("/api/calls/initiate")
    suspend fun initiateCall(@Body request: InitiateCallRequest): Response<CallSessionEnvelope>

    @POST("/api/calls/{sessionId}/answer")
    suspend fun answerCall(
        @Path("sessionId") sessionId: String,
        @Body request: AnswerCallRequest
    ): Response<CallSessionEnvelope>

    @POST("/api/calls/{sessionId}/end")
    suspend fun endCall(
        @Path("sessionId") sessionId: String,
        @Body request: EndCallRequest
    ): Response<OkResponse>

    @GET("/api/calls/{sessionId}")
    suspend fun getCallSession(@Path("sessionId") sessionId: String): Response<CallSessionResponse>

    @POST("/api/calls/{sessionId}/quality")
    suspend fun updateCallQuality(
        @Path("sessionId") sessionId: String,
        @Body request: CallQualityRequest
    ): Response<OkResponse>

    @POST("/api/calls/{sessionId}/signal")
    suspend fun sendCallSignal(
        @Path("sessionId") sessionId: String,
        @Body request: CallSignalRequest
    ): Response<OkResponse>

    // ==================== TRANSCRIPTION ====================
    @POST("/api/voice-video-messages/{messageId}/transcribe")
    suspend fun requestTranscription(
        @Path("messageId") messageId: String,
        @Body request: TranscriptionRequest
    ): Response<TranscriptionJobEnvelope>

    @GET("/api/voice-video-messages/{messageId}/transcription")
    suspend fun getTranscription(
        @Path("messageId") messageId: String
    ): Response<TranscriptionJobEnvelope>

    // ==================== TRANSLATION ====================
    @POST("/api/voice-video-messages/{messageId}/translate")
    suspend fun requestTranslation(
        @Path("messageId") messageId: String,
        @Body request: TranslationRequest
    ): Response<TranslationJobEnvelope>

    @GET("/api/voice-video-messages/{messageId}/translations")
    suspend fun getTranslations(
        @Path("messageId") messageId: String
    ): Response<TranslationsListEnvelope>

    // ==================== PLAYBACK ANALYTICS ====================
    @POST("/api/voice-video-messages/{messageId}/playback")
    suspend fun recordPlayback(
        @Path("messageId") messageId: String,
        @Body request: PlaybackRequest
    ): Response<OkResponse>

    // ==================== SETTINGS ====================
    @GET("/api/voice-video/settings")
    suspend fun getSettings(): Response<VoiceVideoSettingsResponse>

    @PATCH("/api/voice-video/settings")
    suspend fun updateSettings(@Body request: UpdateSettingsRequest): Response<VoiceVideoSettingsResponse>
}

// ==================== REQUEST/RESPONSE MODELS ====================
// Defined in VoiceVideoModels.kt (separate file for organization)