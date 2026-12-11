@file:OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)

package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNames
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.intOrNull
import okhttp3.RequestBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query
import retrofit2.http.QueryMap

/**
 * Stories / Moments, Highlights, Close Friends, Video Profiles & Live Streams API endpoints
 * matching `meetzo-server/src/server/videoProfiles.ts` & `api.ts`.
 */
interface MomentsApiService {

    @GET("api/stories")
    @Headers("Content-Type: application/json")
    suspend fun getStories(): Response<StoriesResponse>

    @POST("api/story-media")
    suspend fun uploadStoryMedia(
        @Body mediaBody: RequestBody,
        @QueryMap edits: Map<String, String> = emptyMap()
    ): Response<StoryMediaUploadResponse>

    @POST("api/stories")
    @Headers("Content-Type: application/json")
    suspend fun createStory(@Body request: CreateStoryRequest): Response<OkResponse>

    @PATCH("api/stories/{storyId}")
    @Headers("Content-Type: application/json")
    suspend fun updateStory(
        @Path("storyId") storyId: String,
        @Body request: UpdateStoryRequest
    ): Response<OkResponse>

    @DELETE("api/stories/{storyId}")
    @Headers("Content-Type: application/json")
    suspend fun deleteStory(@Path("storyId") storyId: String): Response<OkResponse>

    @POST("api/stories/{storyId}/view")
    @Headers("Content-Type: application/json")
    suspend fun viewStory(@Path("storyId") storyId: String): Response<OkResponse>

    @GET("api/stories/{storyId}/views")
    @Headers("Content-Type: application/json")
    suspend fun getStoryViews(@Path("storyId") storyId: String): Response<StoryViewsResponse>

    @POST("api/stories/{storyId}/reply")
    @Headers("Content-Type: application/json")
    suspend fun replyToStory(
        @Path("storyId") storyId: String,
        @Body request: StoryReplyRequest
    ): Response<StoryReplyResponse>

    @GET("api/stories/{storyId}/replies")
    @Headers("Content-Type: application/json")
    suspend fun getStoryReplies(@Path("storyId") storyId: String): Response<StoryRepliesResponse>

    @GET("api/stories/close-friends")
    @Headers("Content-Type: application/json")
    suspend fun getCloseFriends(): Response<CloseFriendsResponse>

    @PUT("api/stories/close-friends")
    @Headers("Content-Type: application/json")
    suspend fun saveCloseFriends(@Body request: SaveCloseFriendsRequest): Response<CloseFriendsResponse>

    @GET("api/story-highlights")
    @Headers("Content-Type: application/json")
    suspend fun getStoryHighlights(@Query("uid") uid: String? = null): Response<StoryHighlightsResponse>

    @POST("api/story-highlights")
    @Headers("Content-Type: application/json")
    suspend fun createStoryHighlight(@Body request: CreateStoryHighlightRequest): Response<OkResponse>

    @DELETE("api/story-highlights/{highlightId}")
    @Headers("Content-Type: application/json")
    suspend fun deleteStoryHighlight(@Path("highlightId") highlightId: String): Response<OkResponse>

    // Video Profiles
    @GET("api/video-profiles")
    @Headers("Content-Type: application/json")
    suspend fun getVideoProfiles(@Query("uid") uid: String? = null): Response<VideoProfilesResponse>

    @POST("api/video-profiles")
    @Headers("Content-Type: application/json")
    suspend fun createVideoProfile(@Body request: CreateVideoProfileRequest): Response<OkResponse>

    @DELETE("api/video-profiles/{videoId}")
    @Headers("Content-Type: application/json")
    suspend fun deleteVideoProfile(@Path("videoId") videoId: String): Response<OkResponse>

    @POST("api/video-profiles/{videoId}/like")
    @Headers("Content-Type: application/json")
    suspend fun likeVideoProfile(@Path("videoId") videoId: String): Response<OkResponse>

    @DELETE("api/video-profiles/{videoId}/like")
    @Headers("Content-Type: application/json")
    suspend fun unlikeVideoProfile(@Path("videoId") videoId: String): Response<OkResponse>

    // Live Streams
    @GET("api/live-streams")
    @Headers("Content-Type: application/json")
    suspend fun getLiveStreams(): Response<LiveStreamsResponse>

    @POST("api/live-streams")
    @Headers("Content-Type: application/json")
    suspend fun createLiveStream(@Body request: CreateLiveStreamRequest): Response<LiveStreamResponse>

    @POST("api/live-streams/{streamId}/join")
    @Headers("Content-Type: application/json")
    suspend fun joinLiveStream(@Path("streamId") streamId: String): Response<OkResponse>

    @POST("api/live-streams/{streamId}/leave")
    @Headers("Content-Type: application/json")
    suspend fun leaveLiveStream(@Path("streamId") streamId: String): Response<OkResponse>

    @GET("api/live-streams/{streamId}/chat")
    @Headers("Content-Type: application/json")
    suspend fun getLiveChat(@Path("streamId") streamId: String): Response<LiveStreamChatResponse>

    @POST("api/live-streams/{streamId}/chat")
    @Headers("Content-Type: application/json")
    suspend fun sendLiveChat(
        @Path("streamId") streamId: String,
        @Body request: LiveChatRequest
    ): Response<OkResponse>
}

@Serializable
data class StoriesResponse(
    @SerialName("stories") val stories: List<MomentStoryDto> = emptyList()
)

@Serializable
data class StoryMediaUploadResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("url") val url: String = "",
    @SerialName("key") val key: String? = null
)

@Serializable
data class StoryTextOverlay(
    @SerialName("text") val text: String = "",
    @SerialName("x") val x: Double = 50.0,
    @SerialName("y") val y: Double = 50.0,
    @SerialName("color") val color: String = "#ffffff",
    @SerialName("font") val font: String = "classic",
    @SerialName("size") val size: String = "md",
    @SerialName("animation") val animation: String = "none"
)

@Serializable
data class StorySticker(
    @SerialName("stickerId") val stickerId: String = "",
    @SerialName("x") val x: Double = 50.0,
    @SerialName("y") val y: Double = 50.0,
    @SerialName("scale") val scale: Double = 1.0,
    @SerialName("rotation") val rotation: Double = 0.0
)

@Serializable
data class MomentStoryDto(
    @SerialName("id") val id: String = "",
    @SerialName("uid") val uid: String = "",
    @SerialName("media_url") val mediaUrl: String = "",
    @SerialName("media_type") val mediaType: String = "image",
    @SerialName("thumbnail_url") val thumbnailUrl: String? = null,
    @SerialName("duration_seconds") val durationSeconds: Double? = null,
    @SerialName("caption") val caption: String = "",
    @SerialName("background_color") val backgroundColor: String? = null,
    @SerialName("visibility") val visibility: String = "matches",
    @SerialName("view_count") val viewCount: Int = 0,
    @SerialName("reply_count") val replyCount: Int = 0,
    @SerialName("created_at") val createdAt: String = "",
    @SerialName("expires_at") val expiresAt: String = "",
    @SerialName("user_name") val userName: String = "",
    @SerialName("user_photos") val userPhotos: JsonElement? = null,
    @SerialName("textOverlays") val textOverlays: List<StoryTextOverlay> = emptyList(),
    @SerialName("stickers") val stickers: List<StorySticker> = emptyList(),
    @SerialName("viewed") val viewed: JsonElement? = null
) {
    val isViewed: Boolean
        get() {
            val raw = viewed?.toString()?.trim('"') ?: return false
            return raw == "true" || raw == "1"
        }

    val authorAvatar: String?
        get() {
            val raw = userPhotos ?: return null
            val txt = raw.toString().trim()
            if (txt.startsWith("[")) {
                return runCatching {
                    val idx = txt.indexOf("\"http")
                    if (idx >= 0) {
                        val end = txt.indexOf('"', idx + 1)
                        if (end > idx) txt.substring(idx + 1, end) else null
                    } else null
                }.getOrNull()
            }
            return txt.trim('"').takeIf { it.startsWith("http") || it.startsWith("/") }
        }
}

@Serializable
data class CreateStoryRequest(
    @SerialName("mediaUrl") val mediaUrl: String,
    @SerialName("mediaType") val mediaType: String = "image",
    @SerialName("durationSeconds") val durationSeconds: Double? = null,
    @SerialName("thumbnailUrl") val thumbnailUrl: String? = null,
    @SerialName("caption") val caption: String = "",
    @SerialName("visibility") val visibility: String = "matches",
    @SerialName("textOverlays") val textOverlays: List<StoryTextOverlay> = emptyList(),
    @SerialName("stickers") val stickers: List<StorySticker> = emptyList()
)

@Serializable
data class UpdateStoryRequest(
    @SerialName("caption") val caption: String? = null,
    @SerialName("visibility") val visibility: String? = null
)

@Serializable
data class StoryViewerDto(
    @SerialName("viewer_uid") val viewerUid: String = "",
    @SerialName("viewer_name") val viewerName: String = "",
    @SerialName("viewer_age") val viewerAge: Int? = null,
    @SerialName("viewer_location") val viewerLocation: String = "",
    @SerialName("viewer_verified") val viewerVerifiedRaw: JsonElement? = null,
    @SerialName("viewed_at") val viewedAt: String = ""
) {
    val viewerVerified: Boolean
        get() {
            val p = viewerVerifiedRaw as? JsonPrimitive ?: return false
            p.booleanOrNull?.let { return it }
            p.intOrNull?.let { return it != 0 }
            val text = p.content.trim().lowercase()
            return text == "true" || text == "1" || text == "verified" || text == "yes"
        }
}

@Serializable
data class StoryViewsResponse(
    @SerialName("views") val views: List<StoryViewerDto> = emptyList(),
    @SerialName("viewers") val viewers: List<StoryViewerDto> = emptyList()
) {
    val allViewers: List<StoryViewerDto> get() = if (views.isNotEmpty()) views else viewers
}

@Serializable
data class StoryReplyRequest(
    @SerialName("messageText") val messageText: String,
    @SerialName("messageType") val messageType: String = "text",
    @SerialName("mediaUrl") val mediaUrl: String? = null
)

@Serializable
data class StoryReplyPayload(
    @SerialName("matchId") val matchId: String? = null
)

@Serializable
data class StoryReplyResponse(
    @SerialName("matchId") val directMatchId: String? = null,
    @SerialName("reply") val reply: StoryReplyPayload? = null
) {
    val matchId: String? get() = reply?.matchId ?: directMatchId
}

@Serializable
data class StoryReplyDto(
    @SerialName("id") val id: String = "",
    @SerialName("sender_uid") val senderUid: String = "",
    @SerialName("sender_name") val senderName: String = "",
    @SerialName("message_text") val messageText: String = "",
    @SerialName("message_type") val messageType: String = "text",
    @SerialName("created_at") val createdAt: String = "",
    @JsonNames("match_id") @SerialName("matchId") val matchId: String? = null
)

@Serializable
data class StoryRepliesResponse(
    @SerialName("replies") val replies: List<StoryReplyDto> = emptyList()
)

@Serializable
data class CloseFriendCandidate(
    @SerialName("uid") val uid: String = "",
    @SerialName("fullName") val fullName: String = "",
    @SerialName("photos") val photos: String? = null
)

@Serializable
data class CloseFriendsResponse(
    @SerialName("candidates") val candidates: List<CloseFriendCandidate> = emptyList(),
    @SerialName("friendUids") val friendUids: List<String> = emptyList(),
    @SerialName("maxFriends") val maxFriends: Int = 100
)

@Serializable
data class SaveCloseFriendsRequest(
    @SerialName("friendUids") val friendUids: List<String>
)

@Serializable
data class StoryHighlightDto(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @JsonNames("cover_media_url") @SerialName("coverUrl") val coverUrl: String? = null,
    @SerialName("storyIds") val storyIds: List<String> = emptyList()
)

@Serializable
data class StoryHighlightsResponse(
    @SerialName("highlights") val highlights: List<StoryHighlightDto> = emptyList()
)

@Serializable
data class CreateStoryHighlightRequest(
    @SerialName("title") val title: String,
    @SerialName("storyIds") val storyIds: List<String>,
    @SerialName("coverMediaUrl") val coverUrl: String? = null
)

@Serializable
data class VideoProfileDto(
    @SerialName("id") val id: String = "",
    @SerialName("uid") val uid: String = "",
    @JsonNames("video_url") @SerialName("videoUrl") val videoUrl: String = "",
    @JsonNames("thumbnail_url") @SerialName("thumbnailUrl") val thumbnailUrl: String? = null,
    @JsonNames("caption") @SerialName("title") val title: String = "",
    @JsonNames("likes_count") @SerialName("likesCount") val likesCount: Int = 0,
    @SerialName("liked") val liked: Boolean = false
)

@Serializable
data class VideoProfilesResponse(
    @JsonNames("videoProfiles") @SerialName("videos") val videos: List<VideoProfileDto> = emptyList()
)

@Serializable
data class CreateVideoProfileRequest(
    @SerialName("videoUrl") val videoUrl: String,
    @SerialName("title") val title: String = "",
    @SerialName("thumbnailUrl") val thumbnailUrl: String? = null
)

@Serializable
data class LiveStreamDto(
    @SerialName("id") val id: String = "",
    @JsonNames("host_uid") @SerialName("hostUid") val hostUid: String = "",
    @JsonNames("host_name") @SerialName("hostName") val hostName: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("status") val status: String = "live",
    @JsonNames("current_viewers") @SerialName("viewerCount") val viewerCount: Int = 0
)

@Serializable
data class LiveStreamsResponse(
    @JsonNames("liveStreams") @SerialName("streams") val streams: List<LiveStreamDto> = emptyList()
)

@Serializable
data class LiveStreamResponse(
    @JsonNames("liveStream") @SerialName("stream") val stream: LiveStreamDto? = null
)

@Serializable
data class CreateLiveStreamRequest(
    @SerialName("title") val title: String,
    @SerialName("category") val category: String = "social",
    @SerialName("scheduledAt") val scheduledAt: String? = null
)

@Serializable
data class LiveChatMessage(
    @SerialName("id") val id: String = "",
    @JsonNames("sender_uid") @SerialName("uid") val uid: String = "",
    @JsonNames("sender_name") @SerialName("name") val name: String = "",
    @SerialName("message") val message: String = "",
    @JsonNames("created_at") @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class LiveStreamChatResponse(
    @SerialName("messages") val messages: List<LiveChatMessage> = emptyList()
)

@Serializable
data class LiveChatRequest(
    @SerialName("message") val message: String
)
