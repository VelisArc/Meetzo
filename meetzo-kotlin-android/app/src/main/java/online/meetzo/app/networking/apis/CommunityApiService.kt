package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.Transient
import kotlinx.serialization.json.JsonElement
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.HTTP
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Community Feed, Communities, Circles, Challenges & Mutual Connections API endpoints
 * matching `meetzo-server/src/server/mentorship.ts`, `ecosystem.ts`, `communityEngagement.ts`,
 * `integratedFeatures.ts`.
 */
interface CommunityApiService {

    @GET("api/community/feed")
    @Headers("Content-Type: application/json")
    suspend fun getFeed(
        @Query("limit") limit: Int? = 30,
        @Query("tag") tag: String? = null
    ): Response<CommunityFeedResponse>

    @POST("api/community/post")
    @Headers("Content-Type: application/json")
    suspend fun createPost(@Body request: CreateCommunityPostRequest): Response<CommunityPostResponse>

    @POST("api/community/post/{postId}/like")
    @Headers("Content-Type: application/json")
    suspend fun likePost(@Path("postId") postId: String): Response<CommunityLikeResponse>

    // Communities & Circles
    @GET("api/communities")
    @Headers("Content-Type: application/json")
    suspend fun getCommunities(
        @Query("limit") limit: Int? = 20,
        @Query("offset") offset: Int? = 0,
        @Query("search") search: String? = null,
        @Query("type") type: String? = null,
        @Query("visibility") visibility: String? = null
    ): Response<CommunitiesResponse>

    @POST("api/communities")
    @Headers("Content-Type: application/json")
    suspend fun createCommunity(@Body request: CreateCommunityRequest): Response<CommunityDto>

    @GET("api/communities/{id}")
    @Headers("Content-Type: application/json")
    suspend fun getCommunity(@Path("id") id: String): Response<CommunityDto>

    @PATCH("api/communities/{id}")
    @Headers("Content-Type: application/json")
    suspend fun updateCommunity(
        @Path("id") id: String,
        @Body request: JsonElement
    ): Response<JsonElement>

    @HTTP(method = "DELETE", path = "api/communities/{id}", hasBody = true)
    @Headers("Content-Type: application/json")
    suspend fun archiveCommunity(
        @Path("id") id: String,
        @Body request: ArchiveCommunityRequest
    ): Response<JsonElement>

    @POST("api/communities/{id}/join")
    @Headers("Content-Type: application/json")
    suspend fun joinCommunity(@Path("id") id: String): Response<OkResponse>

    @POST("api/communities/{id}/leave")
    @Headers("Content-Type: application/json")
    suspend fun leaveCommunity(@Path("id") id: String): Response<OkResponse>

    @GET("api/communities/{id}/members")
    @Headers("Content-Type: application/json")
    suspend fun getCommunityMembers(@Path("id") id: String): Response<JsonElement>

    @POST("api/communities/{id}/members/{uid}")
    @Headers("Content-Type: application/json")
    suspend fun moderateCommunityMember(
        @Path("id") id: String,
        @Path("uid") uid: String,
        @Body request: ModerateCommunityMemberRequest
    ): Response<JsonElement>

    @GET("api/circles/{id}/members")
    @Headers("Content-Type: application/json")
    suspend fun getCircleMembers(
        @Path("id") id: String,
        @Query("circleId") circleId: String,
        @Query("role") role: String? = null,
        @Query("limit") limit: Int? = null
    ): Response<JsonElement>

    @GET("api/circles/{id}/metrics")
    @Headers("Content-Type: application/json")
    suspend fun getCircleMetrics(@Path("id") id: String): Response<JsonElement>

    @GET("api/circles/{id}/posts")
    @Headers("Content-Type: application/json")
    suspend fun getCirclePosts(
        @Path("id") id: String,
        @Query("circleId") circleId: String,
        @Query("limit") limit: Int = 20,
        @Query("after") after: String? = null
    ): Response<CommunityFeedResponse>

    @POST("api/circles/{id}/posts")
    @Headers("Content-Type: application/json")
    suspend fun createCirclePost(
        @Path("id") id: String,
        @Query("circleId") circleId: String,
        @Body request: CreateCirclePostRequest
    ): Response<CommunityPostResponse>

    @POST("api/circles/{id}/events")
    @Headers("Content-Type: application/json")
    suspend fun createCircleEvent(
        @Path("id") id: String,
        @Query("circleId") circleId: String,
        @Body request: JsonElement
    ): Response<JsonElement>

    @POST("api/circles/events/{id}/rsvp")
    @Headers("Content-Type: application/json")
    suspend fun rsvpToCircleEvent(
        @Path("id") eventId: String,
        @Body request: CircleEventRsvpRequest
    ): Response<JsonElement>

    @GET("api/community/challenges")
    @Headers("Content-Type: application/json")
    suspend fun getCommunityChallenges(): Response<CommunityChallengesResponse>

    @POST("api/community/challenges")
    @Headers("Content-Type: application/json")
    suspend fun createCommunityChallenge(@Body request: JsonElement): Response<JsonElement>

    @POST("api/community/challenges/{id}/join")
    @Headers("Content-Type: application/json")
    suspend fun joinCommunityChallenge(
        @Path("id") id: String,
        @Body request: ChallengeMembershipRequest
    ): Response<OkResponse>

    @POST("api/community/challenges/{id}/progress")
    @Headers("Content-Type: application/json")
    suspend fun updateCommunityChallengeProgress(
        @Path("id") id: String,
        @Body request: JsonElement
    ): Response<JsonElement>

    @GET("api/community/{id}/activity")
    @Headers("Content-Type: application/json")
    suspend fun getCommunityActivity(@Path("id") id: String): Response<JsonElement>

    @GET("api/community/{id}/events/matches")
    @Headers("Content-Type: application/json")
    suspend fun getCommunityEventMatches(@Path("id") id: String): Response<JsonElement>

    @GET("api/social/mutual-connections")
    @Headers("Content-Type: application/json")
    suspend fun getMutualConnections(@Query("uid") targetUid: String): Response<MutualConnectionsResponse>
}

@Serializable
data class CommunityPostDto(
    @SerialName("id") val id: String = "",
    @SerialName("circleId") val circleId: String? = null,
    @SerialName("uid") val uid: String = "",
    @SerialName("authorUid") val authorUid: String? = null,
    @SerialName("authorName") val authorName: String? = null,
    @SerialName("authorPhoto") val authorPhoto: String? = null,
    @SerialName("authorAvatar") val authorAvatar: String? = null,
    @SerialName("title") val title: String = "",
    @SerialName("content") val content: String = "",
    @SerialName("contentType") val contentType: String = "text",
    @SerialName("pollOptions") val pollOptions: List<String>? = null,
    @SerialName("mediaUrl") val mediaUrl: String? = null,
    @SerialName("tags") val tags: List<String> = emptyList(),
    @SerialName("likes") val likes: Int = 0,
    @SerialName("likesCount") val likesCount: Int = 0,
    @SerialName("likeCount") val likeCount: Int = 0,
    @SerialName("comments") val comments: Int = 0,
    @SerialName("commentCount") val commentCount: Int = 0,
    @SerialName("shares") val shares: Int = 0,
    @SerialName("liked") val liked: Boolean = false,
    @SerialName("createdAt") val createdAt: String = ""
) {
    val displayLikes: Int get() = maxOf(likes, likesCount, likeCount)
    val displayPhoto: String? get() = authorPhoto ?: authorAvatar
}

@Serializable
data class CommunityFeedResponse(
    @SerialName("posts") val posts: List<CommunityPostDto> = emptyList()
)

@Serializable
data class CreateCommunityPostRequest(
    @SerialName("title") val title: String,
    @SerialName("content") val content: String,
    @SerialName("tags") val tags: List<String> = emptyList()
)

@Serializable
data class CommunityPostResponse(
    @SerialName("post") val post: CommunityPostDto? = null
)

@Serializable
data class CommunityLikeResponse(
    @SerialName("liked") val liked: Boolean = false,
    @SerialName("likesCount") val likesCount: Int? = null
)

@Serializable
data class CommunityDto(
    @SerialName("id") val id: String = "",
    @SerialName("slug") val slug: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("topic") val category: String = "",
    @SerialName("memberCount") val memberCount: Int = 0,
    @SerialName("ownerUid") val ownerUid: String = "",
    @SerialName("visibility") val visibility: String = "public",
    @SerialName("status") val status: String = "active",
    @SerialName("type") val type: String = "interest",
    @SerialName("tags") val tags: List<String> = emptyList(),
    @SerialName("location") val location: String? = null,
    @SerialName("rules") val rules: String? = null,
    @SerialName("avatarUrl") val avatarUrl: String? = null,
    @SerialName("bannerUrl") val bannerUrl: String? = null,
    @SerialName("memberLimit") val memberLimit: Int = 500,
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("updatedAt") val updatedAt: String = "",
    @SerialName("myStatus") val myStatus: String? = null,
    @SerialName("myRole") val myRole: String? = null
) {
    val joined: Boolean get() = myStatus == "active"
}

@Serializable
data class CommunitiesResponse(
    @SerialName("circles") val circles: List<CommunityDto> = emptyList(),
    @SerialName("hasMore") val hasMore: Boolean = false
) {
    val communities: List<CommunityDto> get() = circles
}

@Serializable
data class CommunityDetailResponse(
    @SerialName("community") val community: CommunityDto? = null
)

@Serializable
data class CreateCommunityRequest(
    @SerialName("name") val name: String,
    @SerialName("description") val description: String,
    @Transient val category: String = "general",
    @SerialName("topic") val topic: String = category,
    @SerialName("type") val type: String = "interest",
    @SerialName("visibility") val visibility: String = "public",
    @SerialName("memberLimit") val memberLimit: Int = 500,
    @SerialName("tags") val tags: List<String> = emptyList(),
    @SerialName("location") val location: String? = null,
    @SerialName("rules") val rules: String? = null,
    @SerialName("avatarUrl") val avatarUrl: String? = null,
    @SerialName("bannerUrl") val bannerUrl: String? = null
)

@Serializable
data class CreateCirclePostRequest(
    @SerialName("content") val content: String,
    @SerialName("contentType") val contentType: String = "text",
    @SerialName("pollOptions") val pollOptions: List<String>? = null,
    @SerialName("mediaUrl") val mediaUrl: String? = null,
    @SerialName("mediaMimeType") val mediaMimeType: String? = null,
    @SerialName("parentPostId") val parentPostId: String? = null
)

@Serializable
data class ChallengeMembershipRequest(
    @SerialName("action") val action: String = "join"
)

@Serializable
data class ArchiveCommunityRequest(
    @SerialName("confirm") val confirm: Boolean = true
)

@Serializable
data class ModerateCommunityMemberRequest(
    @SerialName("action") val action: String
)

@Serializable
data class CircleEventRsvpRequest(
    @SerialName("status") val status: String = "interested"
)

@Serializable
data class CommunityMemberDto(
    @SerialName("uid") val uid: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("photo") val photo: String? = null,
    @SerialName("role") val role: String = "member"
)

@Serializable
data class CommunityMembersResponse(
    @SerialName("members") val members: List<CommunityMemberDto> = emptyList()
)

@Serializable
data class CommunityChallengeDto(
    @SerialName("id") val id: String = "",
    @SerialName("circle_id") val circleId: String = "",
    @SerialName("created_by") val createdBy: String = "",
    @SerialName("challenge_type") val challengeType: String = "daily_checkin",
    @SerialName("challenge_params") val challengeParams: String = "{}",
    @SerialName("status") val status: String = "active",
    @SerialName("starts_at") val startsAt: String = "",
    @SerialName("ends_at") val endsAt: String = "",
    @SerialName("reward_tier") val rewardTier: String = "bronze",
    @SerialName("participant_count") val participantCount: Int = 0,
    @SerialName("user_rewards_claimed") val userRewardsClaimed: Int = 0,
    @SerialName("joined") val joined: Boolean = false,
    @SerialName("progress") val progress: Int = 0,
    @SerialName("target") val target: Int = 1
) {
    val title: String get() = challengeType.replace('_', ' ').replaceFirstChar { it.uppercase() }
    val description: String get() = ""
}

@Serializable
data class CommunityChallengesResponse(
    @SerialName("challenges") val challenges: List<CommunityChallengeDto> = emptyList()
)

@Serializable
data class MutualMatchDto(
    @SerialName("uid") val uid: String = "",
    @SerialName("fullName") val fullName: String = "",
    @SerialName("photos") val photos: List<String> = emptyList()
)

@Serializable
data class MutualConnectionsResponse(
    @SerialName("count") val count: Int = 0,
    @SerialName("mutualMatches") val mutualMatches: List<MutualMatchDto> = emptyList()
)
