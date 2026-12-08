package online.meetzo.app.networking.apis

import retrofit2.Response
import retrofit2.http.*

/**
 * Live Streaming API Service
 * Provides access to streams, viewers, chat, donations, clips, and analytics
 */
interface LiveStreamingApiService {

    // Stream CRUD
    @POST("/api/streams")
    suspend fun createStream(
        @Body request: StreamCreateRequest
    ): Response<StreamResponse>

    @GET("/api/streams")
    suspend fun listStreams(
        @Query("status") status: String? = null,
        @Query("type") type: String? = null,
        @Query("category") category: String? = null,
        @Query("search") search: String? = null,
        @Query("isLive") isLive: Boolean? = null,
        @Query("limit") limit: Int = 20,
        @Query("offset") offset: Int = 0,
        @Query("sortBy") sortBy: String? = null
    ): Response<StreamsResponse>

    @GET("/api/streams/me")
    suspend fun getMyStreams(): Response<StreamsResponse>

    @GET("/api/streams/{id}")
    suspend fun getStream(
        @Path("id") id: String
    ): Response<StreamResponse>

    @PATCH("/api/streams/{id}")
    suspend fun updateStream(
        @Path("id") id: String,
        @Body request: StreamUpdateRequest
    ): Response<StreamResponse>

    @POST("/api/streams/{id}/start")
    suspend fun startStream(
        @Path("id") id: String
    ): Response<StreamResponse>

    @POST("/api/streams/{id}/end")
    suspend fun endStream(
        @Path("id") id: String
    ): Response<StreamResponse>

    @POST("/api/streams/{id}/cancel")
    suspend fun cancelStream(
        @Path("id") id: String
    ): Response<OkResponse>

    @DELETE("/api/streams/{id}")
    suspend fun deleteStream(
        @Path("id") id: String
    ): Response<OkResponse>

    // Co-hosts
    @POST("/api/streams/{id}/cohosts")
    suspend fun addCoHost(
        @Path("id") id: String,
        @Body request: CoHostRequest
    ): Response<StreamResponse>

    @DELETE("/api/streams/{id}/cohosts/{coHostId}")
    suspend fun removeCoHost(
        @Path("id") id: String,
        @Path("coHostId") coHostId: String
    ): Response<StreamResponse>

    // Viewer tracking
    @POST("/api/streams/{id}/viewers/join")
    suspend fun joinViewer(
        @Path("id") id: String,
        @Body request: ViewerJoinRequest
    ): Response<OkResponse>

    @POST("/api/streams/{id}/viewers/leave")
    suspend fun leaveViewer(
        @Path("id") id: String,
        @Body request: ViewerLeaveRequest
    ): Response<OkResponse>

    @GET("/api/streams/{id}/viewers")
    suspend fun getCurrentViewers(
        @Path("id") id: String
    ): Response<ViewersResponse>

    @GET("/api/streams/{id}/viewers/stats")
    suspend fun getViewerStats(
        @Path("id") id: String
    ): Response<ViewerStatsResponse>

    // Chat
    @POST("/api/streams/{id}/chat")
    suspend fun sendChatMessage(
        @Path("id") id: String,
        @Body request: ChatMessageRequest
    ): Response<ChatMessageResponse>

    @GET("/api/streams/{id}/chat")
    suspend fun getChatMessages(
        @Path("id") id: String,
        @Query("limit") limit: Int = 100,
        @Query("before") before: String? = null
    ): Response<ChatMessagesResponse>

    @DELETE("/api/streams/{id}/chat/{messageId}")
    suspend fun deleteChatMessage(
        @Path("id") id: String,
        @Path("messageId") messageId: String
    ): Response<OkResponse>

    @POST("/api/streams/{id}/moderate")
    suspend fun moderateChat(
        @Path("id") id: String,
        @Body request: ModerationRequest
    ): Response<OkResponse>

    // Donations
    @POST("/api/streams/{id}/donations")
    suspend fun createDonation(
        @Path("id") id: String,
        @Body request: DonationRequest
    ): Response<ChatMessageResponse> // Returns the donation chat message

    @GET("/api/streams/{id}/donations")
    suspend fun getDonations(
        @Path("id") id: String,
        @Query("limit") limit: Int = 50
    ): Response<DonationsResponse>

    // Subscriptions
    @POST("/api/streams/{id}/subscribe")
    suspend fun subscribe(
        @Path("id") id: String,
        @Body request: SubscribeRequest
    ): Response<OkResponse>

    // Clips
    @POST("/api/streams/{id}/clips")
    suspend fun createClip(
        @Path("id") id: String,
        @Body request: ClipCreateRequest
    ): Response<ClipResponse>

    @GET("/api/streams/{id}/clips")
    suspend fun getClips(
        @Path("id") id: String,
        @Query("limit") limit: Int = 20
    ): Response<ClipsResponse>

    // Recording
    @GET("/api/streams/{id}/recording")
    suspend fun getRecording(
        @Path("id") id: String
    ): Response<RecordingResponse>

    // Analytics
    @GET("/api/streams/{id}/analytics")
    suspend fun getAnalytics(
        @Path("id") id: String
    ): Response<AnalyticsResponse>

    // Schedules
    @POST("/api/streams/schedules")
    suspend fun createSchedule(
        @Body request: ScheduleCreateRequest
    ): Response<ScheduleResponse>

    @GET("/api/streams/schedules")
    suspend fun getUpcomingSchedules(
        @Query("limit") limit: Int = 10
    ): Response<SchedulesResponse>

    // Raids
    @POST("/api/streams/{id}/raid")
    suspend fun startRaid(
        @Path("id") id: String,
        @Body request: RaidRequest
    ): Response<RaidResponse>

    @POST("/api/raids/{id}/complete")
    suspend fun completeRaid(
        @Path("id") id: String
    ): Response<RaidResponse>
}

data class SubscribeRequest(
    val tier: String, // "tier1" | "tier2" | "tier3"
    val paymentMethodId: String
)

// Re-export models from LiveStreamingModels.kt
typealias Stream = online.meetzo.app.model.LiveStreamingModels.Stream
typealias StreamSettings = online.meetzo.app.model.LiveStreamingModels.StreamSettings
typealias ModerationSettings = online.meetzo.app.model.LiveStreamingModels.ModerationSettings
typealias StreamViewer = online.meetzo.app.model.LiveStreamingModels.StreamViewer
typealias StreamChatMessage = online.meetzo.app.model.LiveStreamingModels.StreamChatMessage
typealias Donation = online.meetzo.app.model.LiveStreamingModels.Donation
typealias StreamClip = online.meetzo.app.model.LiveStreamingModels.StreamClip
typealias StreamAnalytics = online.meetzo.app.model.LiveStreamingModels.StreamAnalytics
typealias StreamSchedule = online.meetzo.app.model.LiveStreamingModels.StreamSchedule
typealias Raid = online.meetzo.app.model.LiveStreamingModels.Raid
typealias StreamsResponse = online.meetzo.app.model.LiveStreamingModels.StreamsResponse
typealias StreamResponse = online.meetzo.app.model.LiveStreamingModels.StreamResponse
typealias ViewersResponse = online.meetzo.app.model.LiveStreamingModels.ViewersResponse
typealias ViewerStatsResponse = online.meetzo.app.model.LiveStreamingModels.ViewerStatsResponse
typealias ViewerStats = online.meetzo.app.model.LiveStreamingModels.ViewerStats
typealias ChatMessagesResponse = online.meetzo.app.model.LiveStreamingModels.ChatMessagesResponse
typealias ChatMessageResponse = online.meetzo.app.model.LiveStreamingModels.ChatMessageResponse
typealias DonationsResponse = online.meetzo.app.model.LiveStreamingModels.DonationsResponse
typealias ClipsResponse = online.meetzo.app.model.LiveStreamingModels.ClipsResponse
typealias ClipResponse = online.meetzo.app.model.LiveStreamingModels.ClipResponse
typealias RecordingResponse = online.meetzo.app.model.LiveStreamingModels.RecordingResponse
typealias AnalyticsResponse = online.meetzo.app.model.LiveStreamingModels.AnalyticsResponse
typealias SchedulesResponse = online.meetzo.app.model.LiveStreamingModels.SchedulesResponse
typealias ScheduleResponse = online.meetzo.app.model.LiveStreamingModels.ScheduleResponse
typealias RaidResponse = online.meetzo.app.model.LiveStreamingModels.RaidResponse
typealias StreamCreateRequest = online.meetzo.app.model.LiveStreamingModels.StreamCreateRequest
typealias StreamUpdateRequest = online.meetzo.app.model.LiveStreamingModels.StreamUpdateRequest
typealias CoHostRequest = online.meetzo.app.model.LiveStreamingModels.CoHostRequest
typealias ViewerJoinRequest = online.meetzo.app.model.LiveStreamingModels.ViewerJoinRequest
typealias ViewerLeaveRequest = online.meetzo.app.model.LiveStreamingModels.ViewerLeaveRequest
typealias ChatMessageRequest = online.meetzo.app.model.LiveStreamingModels.ChatMessageRequest
typealias ModerationRequest = online.meetzo.app.model.LiveStreamingModels.ModerationRequest
typealias DonationRequest = online.meetzo.app.model.LiveStreamingModels.DonationRequest
typealias ClipCreateRequest = online.meetzo.app.model.LiveStreamingModels.ClipCreateRequest
typealias ScheduleCreateRequest = online.meetzo.app.model.LiveStreamingModels.ScheduleCreateRequest
typealias RaidRequest = online.meetzo.app.model.LiveStreamingModels.RaidRequest
