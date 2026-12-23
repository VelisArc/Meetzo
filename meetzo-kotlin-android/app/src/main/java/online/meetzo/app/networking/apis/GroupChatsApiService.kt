package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Group Chat endpoints matching `meetzo-server/src/server/groupChats.ts`.
 *
 * The web client (`meetzo-web/src/lib/groupChats.ts`) is the reference for the
 * request/response shapes; this service mirrors the same routes so both clients
 * stay on one backend contract.
 */
interface GroupChatsApiService {

    @GET("api/group-chats")
    @Headers("Content-Type: application/json")
    suspend fun list(
        @Query("type") type: String? = null,
        @Query("archived") archived: Boolean? = null,
        @Query("limit") limit: Int = 50,
        @Query("offset") offset: Int = 0
    ): Response<GroupChatListResponse>

    @GET("api/group-chats/discover")
    @Headers("Content-Type: application/json")
    suspend fun discover(
        @Query("q") q: String? = null,
        @Query("type") type: String? = null,
        @Query("limit") limit: Int = 50,
        @Query("offset") offset: Int = 0
    ): Response<GroupChatListResponse>

    @POST("api/group-chats")
    @Headers("Content-Type: application/json")
    suspend fun create(@Body request: CreateGroupChatRequest): Response<GroupChatDto>

    @GET("api/group-chats/{id}")
    @Headers("Content-Type: application/json")
    suspend fun detail(@Path("id") id: String): Response<GroupChatDto>

    @PATCH("api/group-chats/{id}")
    @Headers("Content-Type: application/json")
    suspend fun update(
        @Path("id") id: String,
        @Body request: UpdateGroupChatRequest
    ): Response<GroupChatDto>

    @DELETE("api/group-chats/{id}")
    @Headers("Content-Type: application/json")
    suspend fun delete(@Path("id") id: String): Response<OkResponse>

    @POST("api/group-chats/{id}/join")
    @Headers("Content-Type: application/json")
    suspend fun join(@Path("id") id: String): Response<GroupChatDto>

    @POST("api/group-chats/{id}/leave")
    @Headers("Content-Type: application/json")
    suspend fun leave(@Path("id") id: String): Response<OkResponse>

    @GET("api/group-chats/{id}/members")
    @Headers("Content-Type: application/json")
    suspend fun members(
        @Path("id") id: String,
        @Query("role") role: String? = null,
        @Query("status") status: String? = null,
        @Query("search") search: String? = null,
        @Query("limit") limit: Int = 200,
        @Query("offset") offset: Int = 0
    ): Response<GroupChatMemberListResponse>

    @POST("api/group-chats/{id}/invite")
    @Headers("Content-Type: application/json")
    suspend fun invite(
        @Path("id") id: String,
        @Body request: GroupChatInviteRequest
    ): Response<GroupChatInviteResponse>

    @POST("api/group-chats/invites/{code}/accept")
    @Headers("Content-Type: application/json")
    suspend fun acceptInvite(@Path("code") code: String): Response<GroupChatInviteAcceptResponse>

    @DELETE("api/group-chats/{id}/members/{uid}")
    @Headers("Content-Type: application/json")
    suspend fun kick(
        @Path("id") id: String,
        @Path("uid") uid: String
    ): Response<OkResponse>

    @POST("api/group-chats/{id}/members/{uid}/ban")
    @Headers("Content-Type: application/json")
    suspend fun ban(
        @Path("id") id: String,
        @Path("uid") uid: String,
        @Body request: GroupChatBanRequest
    ): Response<OkResponse>

    @DELETE("api/group-chats/{id}/members/{uid}/ban")
    @Headers("Content-Type: application/json")
    suspend fun unban(
        @Path("id") id: String,
        @Path("uid") uid: String
    ): Response<OkResponse>

    @PATCH("api/group-chats/{id}/members/{uid}/role")
    @Headers("Content-Type: application/json")
    suspend fun setRole(
        @Path("id") id: String,
        @Path("uid") uid: String,
        @Body request: GroupChatRoleRequest
    ): Response<OkResponse>

    @POST("api/group-chats/{id}/members/{uid}/mute")
    @Headers("Content-Type: application/json")
    suspend fun mute(
        @Path("id") id: String,
        @Path("uid") uid: String,
        @Body request: GroupChatMuteRequest
    ): Response<OkResponse>

    @GET("api/group-chats/{id}/messages")
    @Headers("Content-Type: application/json")
    suspend fun messages(
        @Path("id") id: String,
        @Query("before") before: String? = null,
        @Query("limit") limit: Int = 50
    ): Response<GroupChatMessageListResponse>

    @GET("api/group-chats/{id}/search")
    @Headers("Content-Type: application/json")
    suspend fun searchMessages(
        @Path("id") id: String,
        @Query("q") query: String,
        @Query("limit") limit: Int = 50
    ): Response<GroupChatSearchResponse>

    @GET("api/group-chats/{id}/pinned")
    @Headers("Content-Type: application/json")
    suspend fun pinnedMessages(@Path("id") id: String): Response<GroupChatPinnedMessagesResponse>

    @POST("api/group-chats/{id}/messages")
    @Headers("Content-Type: application/json")
    suspend fun sendMessage(
        @Path("id") id: String,
        @Body request: SendGroupChatMessageRequest
    ): Response<GroupChatMessageDto>

    @POST("api/group-chats/{id}/messages/{messageId}/{action}")
    @Headers("Content-Type: application/json")
    suspend fun messageAction(
        @Path("id") id: String,
        @Path("messageId") messageId: String,
        @Path("action") action: String,
        @Body request: GroupChatMessageActionRequest = GroupChatMessageActionRequest()
    ): Response<OkResponse>

    @POST("api/group-chats/{id}/read")
    @Headers("Content-Type: application/json")
    suspend fun markRead(@Path("id") id: String): Response<OkResponse>

    @GET("api/group-chats/{id}/polls")
    @Headers("Content-Type: application/json")
    suspend fun polls(@Path("id") id: String): Response<GroupChatPollListResponse>

    @POST("api/group-chats/{id}/polls")
    @Headers("Content-Type: application/json")
    suspend fun createPoll(
        @Path("id") id: String,
        @Body request: CreateGroupChatPollRequest
    ): Response<GroupChatPollCreateResponse>

    @POST("api/group-chats/{id}/polls/{pollId}/vote")
    @Headers("Content-Type: application/json")
    suspend fun votePoll(
        @Path("id") id: String,
        @Path("pollId") pollId: String,
        @Body request: GroupChatPollVoteRequest
    ): Response<OkResponse>

    @POST("api/group-chats/{id}/polls/{pollId}/close")
    @Headers("Content-Type: application/json")
    suspend fun closePoll(
        @Path("id") id: String,
        @Path("pollId") pollId: String
    ): Response<OkResponse>

    @GET("api/group-chats/{id}/media")
    @Headers("Content-Type: application/json")
    suspend fun media(
        @Path("id") id: String,
        @Query("limit") limit: Int = 60
    ): Response<GroupChatMediaListResponse>

    @GET("api/group-chats/{id}/links")
    @Headers("Content-Type: application/json")
    suspend fun links(
        @Path("id") id: String,
        @Query("limit") limit: Int = 60
    ): Response<GroupChatLinkListResponse>

    @GET("api/group-chats/{id}/calls")
    @Headers("Content-Type: application/json")
    suspend fun calls(@Path("id") id: String): Response<GroupChatCallListResponse>

    @POST("api/group-chats/{id}/calls")
    @Headers("Content-Type: application/json")
    suspend fun scheduleCall(
        @Path("id") id: String,
        @Body request: ScheduleGroupChatCallRequest
    ): Response<ScheduleGroupChatCallResponse>

    @POST("api/group-chats/{id}/calls/{callId}/join")
    @Headers("Content-Type: application/json")
    suspend fun joinCall(
        @Path("id") id: String,
        @Path("callId") callId: String
    ): Response<JoinGroupChatCallResponse>

    @POST("api/group-chats/{id}/calls/{callId}/leave")
    @Headers("Content-Type: application/json")
    suspend fun leaveCall(
        @Path("id") id: String,
        @Path("callId") callId: String
    ): Response<OkResponse>

    @POST("api/group-chats/{id}/calls/{callId}/end")
    @Headers("Content-Type: application/json")
    suspend fun endCall(
        @Path("id") id: String,
        @Path("callId") callId: String
    ): Response<OkResponse>

    @GET("api/group-chats/{id}/notifications")
    @Headers("Content-Type: application/json")
    suspend fun notificationLevel(@Path("id") id: String): Response<GroupChatNotificationLevelResponse>

    @PATCH("api/group-chats/{id}/notifications")
    @Headers("Content-Type: application/json")
    suspend fun setNotificationLevel(
        @Path("id") id: String,
        @Body request: GroupChatNotificationLevelRequest
    ): Response<GroupChatNotificationLevelResponse>

    @POST("api/group-chats/{id}/report")
    @Headers("Content-Type: application/json")
    suspend fun report(
        @Path("id") id: String,
        @Body request: GroupChatReportRequest
    ): Response<GroupChatReportResponse>
}

@Serializable
data class GroupChatDto(
    @SerialName("id") val id: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("description") val description: String? = null,
    @SerialName("avatarUrl") val avatarUrl: String? = null,
    @SerialName("bannerUrl") val bannerUrl: String? = null,
    @SerialName("type") val type: String = "general",
    @SerialName("creatorUid") val creatorUid: String = "",
    @SerialName("circleId") val circleId: String? = null,
    @SerialName("eventId") val eventId: String? = null,
    @SerialName("visibility") val visibility: String = "private",
    @SerialName("status") val status: String = "active",
    @SerialName("maxMembers") val maxMembers: Int = 500,
    @SerialName("memberCount") val memberCount: Int = 0,
    @SerialName("messageCount") val messageCount: Int = 0,
    @SerialName("lastMessageAt") val lastMessageAt: String? = null,
    @SerialName("lastMessagePreview") val lastMessagePreview: String? = null,
    @SerialName("unreadCount") val unreadCount: Int = 0,
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("updatedAt") val updatedAt: String = "",
    @SerialName("myRole") val myRole: String? = null,
    @SerialName("myStatus") val myStatus: String? = null,
    @SerialName("myNotificationLevel") val myNotificationLevel: String? = null,
    @SerialName("myMutedUntil") val myMutedUntil: String? = null,
    @SerialName("myCustomNickname") val myCustomNickname: String? = null,
    @SerialName("isPinned") val isPinned: Boolean = false,
    @SerialName("settings") val settings: GroupChatSettingsDto = GroupChatSettingsDto()
) {
    val isPublic: Boolean get() = visibility == "public"
    val canModerate: Boolean get() = myRole in listOf("owner", "admin", "moderator")
    val isOwner: Boolean get() = myRole == "owner"
}

@Serializable
data class GroupChatSettingsDto(
    @SerialName("allowInvites") val allowInvites: Boolean = true,
    @SerialName("allowMedia") val allowMedia: Boolean = true,
    @SerialName("allowPolls") val allowPolls: Boolean = true,
    @SerialName("allowVoice") val allowVoice: Boolean = true,
    @SerialName("muteNotifications") val muteNotifications: Boolean = false,
    @SerialName("requireApproval") val requireApproval: Boolean = false,
    @SerialName("ephemeralMessages") val ephemeralMessages: Boolean = false,
    @SerialName("ephemeralDuration") val ephemeralDuration: Int = 86400
)

@Serializable
data class GroupChatListResponse(
    @SerialName("groupChats") val groupChats: List<GroupChatDto> = emptyList(),
    @SerialName("hasMore") val hasMore: Boolean = false
)

@Serializable
data class GroupChatMemberProfileDto(
    @SerialName("uid") val uid: String = "",
    @SerialName("fullName") val fullName: String? = null,
    @SerialName("avatarUrl") val avatarUrl: String? = null,
    @SerialName("verified") val verified: JsonElement? = null
) {
    val isVerified: Boolean
        get() {
            val raw = verified?.toString()?.trim('"')?.lowercase() ?: return false
            return raw == "verified" || raw == "1" || raw == "true"
        }
}

@Serializable
data class GroupChatMemberDto(
    @SerialName("id") val id: String = "",
    @SerialName("groupChatId") val groupChatId: String = "",
    @SerialName("uid") val uid: String = "",
    @SerialName("role") val role: String = "member",
    @SerialName("status") val status: String = "active",
    @SerialName("joinedAt") val joinedAt: String? = null,
    @SerialName("leftAt") val leftAt: String? = null,
    @SerialName("mutedUntil") val mutedUntil: String? = null,
    @SerialName("notificationLevel") val notificationLevel: String = "all",
    @SerialName("customNickname") val customNickname: String? = null,
    @SerialName("isPinned") val isPinned: Boolean = false,
    @SerialName("profile") val profile: GroupChatMemberProfileDto? = null
) {
    val displayName: String get() = customNickname ?: profile?.fullName ?: uid
    val isMuted: Boolean
        get() = !mutedUntil.isNullOrBlank() &&
            (runCatching { java.time.Instant.parse(mutedUntil) }.getOrNull()?.toEpochMilli() ?: 0L) > System.currentTimeMillis()
}

@Serializable
data class GroupChatMemberListResponse(
    @SerialName("members") val members: List<GroupChatMemberDto> = emptyList(),
    @SerialName("hasMore") val hasMore: Boolean = false
)

@Serializable
data class GroupChatMessageDto(
    @SerialName("id") val id: String = "",
    @SerialName("groupChatId") val groupChatId: String = "",
    @SerialName("senderUid") val senderUid: String = "",
    @SerialName("content") val content: String = "",
    @SerialName("contentType") val contentType: String = "text",
    @SerialName("mediaUrl") val mediaUrl: String? = null,
    @SerialName("mediaThumbnailUrl") val mediaThumbnailUrl: String? = null,
    @SerialName("replyToMessageId") val replyToMessageId: String? = null,
    @SerialName("isEdited") val isEdited: Boolean = false,
    @SerialName("isDeleted") val isDeleted: Boolean = false,
    @SerialName("isPinned") val isPinned: Boolean = false,
    @SerialName("expiresAt") val expiresAt: String? = null,
    @SerialName("reactions") val reactions: Map<String, List<String>> = emptyMap(),
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("senderName") val senderName: String? = null,
    @SerialName("senderAvatarUrl") val senderAvatarUrl: String? = null
)

@Serializable
data class GroupChatMessageListResponse(
    @SerialName("messages") val messages: List<GroupChatMessageDto> = emptyList(),
    @SerialName("hasMore") val hasMore: Boolean = false
)

@Serializable
data class GroupChatSearchResponse(
    @SerialName("results") val results: List<GroupChatMessageDto> = emptyList()
)

@Serializable
data class GroupChatPinnedMessagesResponse(
    @SerialName("messages") val messages: List<GroupChatMessageDto> = emptyList()
)

@Serializable
data class GroupChatPollDto(
    @SerialName("id") val id: String = "",
    @SerialName("group_chat_id") val groupChatId: String = "",
    @SerialName("message_id") val messageId: String = "",
    @SerialName("creator_uid") val creatorUid: String = "",
    @SerialName("creator_name") val creatorName: String? = null,
    @SerialName("question") val question: String = "",
    @SerialName("options_json") val optionsJson: String = "[]",
    @SerialName("settings_json") val settingsJson: String = "{}",
    @SerialName("total_votes") val totalVotes: Int = 0,
    @SerialName("status") val status: String = "active",
    @SerialName("expires_at") val expiresAt: String? = null,
    @SerialName("created_at") val createdAt: String = ""
) {
    val isOpen: Boolean get() = status == "active"
}

@Serializable
data class GroupChatPollListResponse(
    @SerialName("polls") val polls: List<GroupChatPollDto> = emptyList()
)

@Serializable
data class GroupChatPollOptionDto(
    @SerialName("id") val id: String = "",
    @SerialName("text") val text: String = "",
    @SerialName("vote_count") val voteCount: Int = 0
)

@Serializable
data class GroupChatPollCreateResponse(
    @SerialName("pollId") val pollId: String = "",
    @SerialName("messageId") val messageId: String = ""
)

@Serializable
data class GroupChatMediaDto(
    @SerialName("id") val id: String = "",
    @SerialName("messageId") val messageId: String = "",
    @SerialName("senderUid") val senderUid: String = "",
    @SerialName("senderName") val senderName: String? = null,
    @SerialName("mediaType") val mediaType: String = "image",
    @SerialName("mediaUrl") val mediaUrl: String = "",
    @SerialName("mediaThumbnailUrl") val mediaThumbnailUrl: String? = null,
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class GroupChatMediaListResponse(
    @SerialName("media") val media: List<GroupChatMediaDto> = emptyList(),
    @SerialName("hasMore") val hasMore: Boolean = false
)

@Serializable
data class GroupChatLinkDto(
    @SerialName("id") val id: String = "",
    @SerialName("messageId") val messageId: String = "",
    @SerialName("senderUid") val senderUid: String = "",
    @SerialName("senderName") val senderName: String? = null,
    @SerialName("url") val url: String = "",
    @SerialName("title") val title: String? = null,
    @SerialName("description") val description: String? = null,
    @SerialName("thumbnailUrl") val thumbnailUrl: String? = null,
    @SerialName("domain") val domain: String? = null,
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class GroupChatLinkListResponse(
    @SerialName("links") val links: List<GroupChatLinkDto> = emptyList(),
    @SerialName("hasMore") val hasMore: Boolean = false
)

@Serializable
data class GroupChatCallDto(
    @SerialName("id") val id: String = "",
    @SerialName("group_chat_id") val groupChatId: String = "",
    @SerialName("host_uid") val hostUid: String = "",
    @SerialName("host_name") val hostName: String? = null,
    @SerialName("call_type") val callType: String = "voice",
    @SerialName("title") val title: String? = null,
    @SerialName("status") val status: String = "scheduled",
    @SerialName("max_participants") val maxParticipants: Int = 50,
    @SerialName("participant_count") val participantCount: Int = 0,
    @SerialName("scheduled_at") val scheduledAt: String? = null,
    @SerialName("started_at") val startedAt: String? = null,
    @SerialName("ended_at") val endedAt: String? = null,
    @SerialName("created_at") val createdAt: String = ""
)

@Serializable
data class GroupChatCallListResponse(
    @SerialName("calls") val calls: List<GroupChatCallDto> = emptyList()
)

@Serializable
data class ScheduleGroupChatCallRequest(
    @SerialName("callType") val callType: String,
    @SerialName("title") val title: String? = null,
    @SerialName("maxParticipants") val maxParticipants: Int = 50
)

@Serializable
data class ScheduleGroupChatCallResponse(
    @SerialName("callId") val callId: String = ""
)

@Serializable
data class GroupChatIceConfig(
    @SerialName("iceServers") val iceServers: List<JsonElement> = emptyList(),
    @SerialName("relayAvailable") val relayAvailable: Boolean = false,
    @SerialName("expiresAt") val expiresAt: Long? = null
)

@Serializable
data class JoinGroupChatCallResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("iceServers") val iceServers: GroupChatIceConfig = GroupChatIceConfig()
)

@Serializable
data class GroupChatInviteResponse(
    @SerialName("id") val id: String = "",
    @SerialName("inviteCode") val inviteCode: String = "",
    @SerialName("expiresAt") val expiresAt: String? = null
)

@Serializable
data class GroupChatInviteAcceptResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("groupChatId") val groupChatId: String = ""
)

@Serializable
data class GroupChatNotificationLevelResponse(
    @SerialName("notificationLevel") val notificationLevel: String = "all"
)

@Serializable
data class GroupChatReportResponse(
    @SerialName("reportId") val reportId: String = ""
)

@Serializable
data class CreateGroupChatRequest(
    @SerialName("name") val name: String,
    @SerialName("description") val description: String? = null,
    @SerialName("type") val type: String = "general",
    @SerialName("visibility") val visibility: String = "private",
    @SerialName("maxMembers") val maxMembers: Int = 500,
    @SerialName("avatarUrl") val avatarUrl: String? = null
)

@Serializable
data class UpdateGroupChatRequest(
    @SerialName("name") val name: String? = null,
    @SerialName("description") val description: String? = null,
    @SerialName("visibility") val visibility: String? = null,
    @SerialName("maxMembers") val maxMembers: Int? = null
)

@Serializable
data class GroupChatInviteRequest(
    @SerialName("inviteeUid") val inviteeUid: String? = null,
    @SerialName("inviteeEmail") val inviteeEmail: String? = null
)

@Serializable
data class GroupChatBanRequest(
    @SerialName("reason") val reason: String? = null
)

@Serializable
data class GroupChatRoleRequest(
    @SerialName("role") val role: String
)

@Serializable
data class GroupChatMuteRequest(
    @SerialName("duration") val duration: Int = 3600
)

@Serializable
data class SendGroupChatMessageRequest(
    @SerialName("content") val content: String,
    @SerialName("contentType") val contentType: String = "text",
    @SerialName("mediaUrl") val mediaUrl: String? = null,
    @SerialName("replyToMessageId") val replyToMessageId: String? = null
)

@Serializable
data class GroupChatMessageActionRequest(
    @SerialName("content") val content: String? = null,
    @SerialName("emoji") val emoji: String? = null
)

@Serializable
data class CreateGroupChatPollRequest(
    @SerialName("question") val question: String,
    @SerialName("options") val options: List<String>,
    @SerialName("allowMultiple") val allowMultiple: Boolean = false
)

@Serializable
data class GroupChatPollVoteRequest(
    @SerialName("optionIds") val optionIds: List<String>
)

@Serializable
data class GroupChatNotificationLevelRequest(
    @SerialName("level") val level: String
)

@Serializable
data class GroupChatReportRequest(
    @SerialName("reportedUid") val reportedUid: String,
    @SerialName("messageId") val messageId: String? = null,
    @SerialName("reason") val reason: String? = null,
    @SerialName("details") val details: String? = null
)
