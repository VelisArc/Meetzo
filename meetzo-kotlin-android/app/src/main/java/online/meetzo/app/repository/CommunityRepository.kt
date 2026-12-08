package online.meetzo.app.repository

import online.meetzo.app.networking.apis.*
import kotlinx.serialization.json.JsonElement
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for Community Feed, Communities/Circles, Challenges & Mutual Connections.
 */
@Singleton
class CommunityRepository @Inject constructor() : BaseRepository() {

    private val api: CommunityApiService = apiClient.communityApi()

    suspend fun getFeed(limit: Int = 30, tag: String? = null): Result<List<CommunityPostDto>> =
        safeApiCall("Failed to load community feed") { api.getFeed(limit, tag) }.map { it.posts }

    suspend fun createPost(title: String, content: String, tags: List<String> = emptyList()): Result<CommunityPostDto?> =
        safeApiCall("Failed to create post") {
            api.createPost(CreateCommunityPostRequest(title, content, tags))
        }.map { it.post }

    suspend fun likePost(postId: String): Result<CommunityLikeResponse> =
        safeApiCall("Failed to like post") { api.likePost(postId) }

    suspend fun getCommunities(): Result<List<CommunityDto>> =
        safeApiCall("Failed to load communities") { api.getCommunities() }.map { it.communities }

    suspend fun getCommunitiesPage(
        limit: Int = 20,
        offset: Int = 0,
        search: String? = null,
        type: String? = null,
        visibility: String? = null
    ): Result<CommunitiesResponse> = safeApiCall("Failed to load communities") {
        api.getCommunities(limit, offset, search, type, visibility)
    }

    suspend fun createCommunity(name: String, description: String, category: String = "general"): Result<CommunityDto?> =
        safeApiCall("Failed to create community") {
            api.createCommunity(CreateCommunityRequest(name, description, category))
        }.map<CommunityDto?> { it }

    suspend fun getCommunity(id: String): Result<CommunityDto> =
        safeApiCall("Failed to load community") { api.getCommunity(id) }

    suspend fun getCommunityMembers(id: String): Result<JsonElement> =
        safeApiCall("Failed to load community members") { api.getCommunityMembers(id) }

    suspend fun updateCommunity(id: String, request: JsonElement): Result<JsonElement> =
        safeApiCall("Failed to update community") { api.updateCommunity(id, request) }

    suspend fun archiveCommunity(id: String): Result<JsonElement> =
        safeApiCall("Failed to archive community") {
            api.archiveCommunity(id, ArchiveCommunityRequest())
        }

    suspend fun moderateCommunityMember(id: String, uid: String, action: String): Result<JsonElement> =
        safeApiCall("Failed to update community membership") {
            api.moderateCommunityMember(id, uid, ModerateCommunityMemberRequest(action))
        }

    suspend fun getCircleMembers(id: String, role: String? = null, limit: Int? = null): Result<JsonElement> =
        safeApiCall("Failed to load circle members") { api.getCircleMembers(id, id, role, limit) }

    suspend fun getCircleMetrics(id: String): Result<JsonElement> =
        safeApiCall("Failed to load circle metrics") { api.getCircleMetrics(id) }

    suspend fun getCirclePosts(id: String, limit: Int = 20, after: String? = null): Result<List<CommunityPostDto>> =
        safeApiCall("Failed to load circle posts") { api.getCirclePosts(id, id, limit, after) }.map { it.posts }

    suspend fun createCirclePost(id: String, content: String): Result<CommunityPostDto?> =
        createCirclePost(id, CreateCirclePostRequest(content))

    suspend fun createCirclePost(id: String, request: CreateCirclePostRequest): Result<CommunityPostDto?> =
        safeApiCall("Failed to create circle post") {
            api.createCirclePost(id, id, request)
        }.map { it.post }

    suspend fun createCircleEvent(id: String, request: JsonElement): Result<JsonElement> =
        safeApiCall("Failed to create circle event") { api.createCircleEvent(id, id, request) }

    suspend fun rsvpToCircleEvent(eventId: String, status: String = "interested"): Result<JsonElement> =
        safeApiCall("Failed to RSVP to circle event") {
            api.rsvpToCircleEvent(eventId, CircleEventRsvpRequest(status))
        }

    suspend fun joinCommunity(id: String): Result<Unit> =
        safeUnitCall("Failed to join community") { api.joinCommunity(id) }

    suspend fun leaveCommunity(id: String): Result<Unit> =
        safeUnitCall("Failed to leave community") { api.leaveCommunity(id) }

    suspend fun getChallenges(): Result<List<CommunityChallengeDto>> =
        safeApiCall("Failed to load challenges") { api.getCommunityChallenges() }.map { it.challenges }

    suspend fun joinChallenge(id: String): Result<Unit> =
        safeUnitCall("Failed to join challenge") {
            api.joinCommunityChallenge(id, ChallengeMembershipRequest())
        }

    suspend fun leaveChallenge(id: String): Result<Unit> =
        safeUnitCall("Failed to leave challenge") {
            api.joinCommunityChallenge(id, ChallengeMembershipRequest(action = "leave"))
        }

    suspend fun createChallenge(request: JsonElement): Result<JsonElement> =
        safeApiCall("Failed to create challenge") { api.createCommunityChallenge(request) }

    suspend fun updateChallengeProgress(id: String, request: JsonElement): Result<JsonElement> =
        safeApiCall("Failed to update challenge progress") { api.updateCommunityChallengeProgress(id, request) }

    suspend fun getCommunityActivity(id: String): Result<JsonElement> =
        safeApiCall("Failed to load community activity") { api.getCommunityActivity(id) }

    suspend fun getCommunityEventMatches(id: String): Result<JsonElement> =
        safeApiCall("Failed to load community event matches") { api.getCommunityEventMatches(id) }

    suspend fun getMutualConnections(targetUid: String): Result<MutualConnectionsResponse> =
        safeApiCall("Failed to load mutual connections") { api.getMutualConnections(targetUid) }
}
