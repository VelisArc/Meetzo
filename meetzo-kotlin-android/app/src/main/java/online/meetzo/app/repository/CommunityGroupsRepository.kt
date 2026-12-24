package online.meetzo.app.repository

import online.meetzo.app.networking.apis.CommunityGroupCommentDto
import online.meetzo.app.networking.apis.CommunityGroupDto
import online.meetzo.app.networking.apis.CommunityGroupJoinResponse
import online.meetzo.app.networking.apis.CommunityGroupMemberDto
import online.meetzo.app.networking.apis.CommunityGroupPostDto
import online.meetzo.app.networking.apis.CreateCommunityGroupCommentRequest
import online.meetzo.app.networking.apis.CreateCommunityGroupPostRequest
import online.meetzo.app.networking.apis.CreateCommunityGroupRequest
import online.meetzo.app.networking.apis.CommunityGroupRoleRequest
import online.meetzo.app.networking.apis.InviteCommunityGroupRequest
import online.meetzo.app.networking.apis.RespondCommunityGroupInvitationRequest
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Community Groups: interest groups with posts, polls, events, members,
 * join requests and invitations.
 *
 * Every method maps to a route in
 * `meetzo-server/src/server/advancedCommunityRoutes.ts`; the web client
 * (`meetzo-web/src/components/CommunityGroups.tsx`) keeps the same contract.
 */
@Singleton
class CommunityGroupsRepository @Inject constructor() : BaseRepository() {

    private val api = apiClient.communityApi()

    suspend fun list(
        category: String? = null,
        search: String? = null,
        limit: Int = 20,
        offset: Int = 0,
        myGroups: Boolean = false
    ): Result<List<CommunityGroupDto>> =
        safeApiCall("Failed to load groups") {
            api.listCommunityGroups(
                category = category?.takeIf { it.isNotBlank() },
                search = search?.takeIf { it.isNotBlank() },
                limit = limit,
                offset = offset,
                myGroups = if (myGroups) "true" else null
            )
        }.map { it.groups }

    suspend fun detail(groupId: String): Result<Pair<CommunityGroupDto?, CommunityGroupMemberDto?>> =
        safeApiCall("Failed to load group") { api.getCommunityGroup(groupId) }
            .map { it.group to it.userMember }

    suspend fun create(request: CreateCommunityGroupRequest): Result<CommunityGroupDto?> =
        safeApiCall("Failed to create group") { api.createCommunityGroup(request) }.map { it.group }

    suspend fun join(groupId: String): Result<CommunityGroupJoinResponse> =
        safeApiCall("Failed to join group") { api.joinCommunityGroup(groupId) }

    suspend fun leave(groupId: String): Result<Unit> =
        safeUnitCall("Failed to leave group") { api.leaveCommunityGroup(groupId) }

    suspend fun members(groupId: String, limit: Int = 50): Result<List<CommunityGroupMemberDto>> =
        safeApiCall("Failed to load members") { api.getCommunityGroupMembers(groupId, limit = limit) }
            .map { it.members }

    suspend fun setRole(groupId: String, targetUid: String, role: String): Result<Unit> =
        safeUnitCall("Failed to change role") {
            api.setCommunityGroupMemberRole(groupId, targetUid, CommunityGroupRoleRequest(role))
        }

    suspend fun removeMember(groupId: String, targetUid: String): Result<Unit> =
        safeUnitCall("Failed to remove member") { api.removeCommunityGroupMember(groupId, targetUid) }

    suspend fun posts(groupId: String, limit: Int = 20): Result<List<CommunityGroupPostDto>> =
        safeApiCall("Failed to load posts") { api.getCommunityGroupPosts(groupId, limit = limit) }
            .map { it.posts }

    suspend fun createPost(groupId: String, request: CreateCommunityGroupPostRequest): Result<CommunityGroupPostDto?> =
        safeApiCall("Failed to create post") { api.createCommunityGroupPost(groupId, request) }
            .map { it.post }

    suspend fun likePost(postId: String): Result<Pair<Boolean, Int>> =
        safeApiCall("Failed to update like") { api.likeCommunityGroupPost(postId) }
            .map { it.liked to it.count }

    suspend fun comments(postId: String): Result<List<CommunityGroupCommentDto>> =
        safeApiCall("Failed to load comments") { api.getCommunityGroupPostComments(postId) }
            .map { it.comments }

    suspend fun createComment(postId: String, content: String): Result<CommunityGroupCommentDto?> =
        safeApiCall("Failed to post comment") {
            api.createCommunityGroupComment(postId, CreateCommunityGroupCommentRequest(content))
        }.map { it.comment }

    suspend fun joinRequests(groupId: String, limit: Int = 50, offset: Int = 0): Result<Pair<List<CommunityGroupMemberDto>, Boolean>> =
        safeApiCall("Failed to load join requests") {
            api.getCommunityGroupJoinRequests(groupId, limit = limit, offset = offset)
        }.map { it.requests to it.hasMore }

    suspend fun reviewJoinRequest(groupId: String, targetUid: String, action: String): Result<Unit> =
        safeUnitCall("Failed to update request") {
            api.reviewCommunityGroupJoinRequest(groupId, targetUid, action)
        }

    suspend fun invite(groupId: String, inviteeUid: String, message: String? = null): Result<Unit> =
        safeUnitCall("Failed to send invitation") {
            api.inviteToCommunityGroup(groupId, InviteCommunityGroupRequest(inviteeUid, message))
        }

    suspend fun invitations() = safeApiCall("Failed to load invitations") {
        api.getCommunityGroupInvitations()
    }.map { it.invitations }

    suspend fun respondInvitation(invitationId: String, accept: Boolean): Result<Unit> =
        safeUnitCall("Failed to respond to invitation") {
            api.respondToCommunityGroupInvitation(invitationId, RespondCommunityGroupInvitationRequest(accept))
        }
}
