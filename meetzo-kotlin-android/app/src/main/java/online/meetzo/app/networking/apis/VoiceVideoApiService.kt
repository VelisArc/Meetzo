package online.meetzo.app.networking.apis

import online.meetzo.app.networking.models.VoiceVideoModels.*
import retrofit2.Response
import retrofit2.http.*

interface VoiceVideoApiService {

    // ==================== VOICE MESSAGES ====================
    @POST("/api/voice-messages")
    suspend fun sendVoiceMessage(@Body request: SendVoiceMessageRequest): Response<ApiResponse<VoiceMessage>>

    @GET("/api/voice-messages/{matchId}")
    suspend fun getVoiceMessages(
        @Path("matchId") matchId: String,
        @Query("limit") limit: Int? = null,
        @Query("before") before: String? = null
    ): Response<ApiResponse<VoiceMessagesResponse>>

    @POST("/api/voice-messages/{messageId}/view")
    suspend fun markVoiceMessageViewed(@Path("messageId") messageId: String): Response<ApiResponse<Unit>>

    // ==================== VIDEO MESSAGES ====================
    @POST("/api/video-messages")
    suspend fun sendVideoMessage(@Body request: SendVideoMessageRequest): Response<ApiResponse<VideoMessage>>

    @GET("/api/video-messages/{matchId}")
    suspend fun getVideoMessages(
        @Path("matchId") matchId: String,
        @Query("limit") limit: Int? = null,
        @Query("before") before: String? = null
    ): Response<ApiResponse<VideoMessagesResponse>>

    @POST("/api/video-messages/{messageId}/view")
    suspend fun markVideoMessageViewed(@Path("messageId") messageId: String): Response<ApiResponse<Unit>>

    // ==================== REACTIONS ====================
    @POST("/api/voice-video-messages/{messageId}/reactions")
    suspend fun addReaction(
        @Path("messageId") messageId: String,
        @Body request: ReactionRequest
    ): Response<ApiResponse<Unit>>

    @DELETE("/api/voice-video-messages/{messageId}/reactions")
    suspend fun removeReaction(
        @Path("messageId") messageId: String,
        @Body request: ReactionRequest
    ): Response<ApiResponse<Unit>>

    // ==================== REPLIES ====================
    @POST("/api/voice-video-messages/{messageId}/replies")
    suspend fun replyToMessage(
        @Path("messageId") messageId: String,
        @Body request: ReplyRequest
    ): Response<ApiResponse<ReplyResponse>>

    // ==================== CALLS ====================
    @POST("/api/calls/initiate")
    suspend fun initiateCall(@Body request: InitiateCallRequest): Response<ApiResponse<CallSession>>

    @POST("/api/calls/{sessionId}/answer")
    suspend fun answerCall(
        @Path("sessionId") sessionId: String,
        @Body request: AnswerCallRequest
    ): Response<ApiResponse<CallSession>>

    @POST("/api/calls/{sessionId}/end")
    suspend fun endCall(
        @Path("sessionId") sessionId: String,
        @Body request: EndCallRequest
    ): Response<ApiResponse<Unit>>

    @GET("/api/calls/{sessionId}")
    suspend fun getCallSession(@Path("sessionId") sessionId: String): Response<ApiResponse<CallSessionResponse>>

    @POST("/api/calls/{sessionId}/quality")
    suspend fun updateCallQuality(
        @Path("sessionId") sessionId: String,
        @Body request: CallQualityRequest
    ): Response<ApiResponse<Unit>>

    // ==================== TRANSCRIPTION ====================
    @POST("/api/voice-video-messages/{messageId}/transcribe")
    suspend fun requestTranscription(
        @Path("messageId") messageId: String,
        @Body request: TranscriptionRequest
    ): Response<ApiResponse<TranscriptionJob>>

    // ==================== TRANSLATION ====================
    @POST("/api/voice-video-messages/{messageId}/translate")
    suspend fun requestTranslation(
        @Path("messageId") messageId: String,
        @Body request: TranslationRequest
    ): Response<ApiResponse<TranslationJob>>

    // ==================== SETTINGS ====================
    @GET("/api/voice-video/settings")
    suspend fun getSettings(): Response<ApiResponse<VoiceVideoSettings>>

    @PATCH("/api/voice-video/settings")
    suspend fun updateSettings(@Body request: UpdateSettingsRequest): Response<ApiResponse<VoiceVideoSettings>>
}

// ==================== REQUEST/RESPONSE MODELS ====================
// Defined in VoiceVideoModels.kt (separate file for organization)