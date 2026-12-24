package online.meetzo.app.viewmodel

import androidx.lifecycle.ViewModel
import dagger.hilt.android.lifecycle.HiltViewModel
import online.meetzo.app.networking.apis.CreateCommunityGroupPostRequest
import online.meetzo.app.networking.apis.CreateCommunityGroupRequest
import online.meetzo.app.repository.CommunityGroupsRepository
import javax.inject.Inject

@HiltViewModel
class CommunityGroupsViewModel @Inject constructor(
    private val repo: CommunityGroupsRepository
) : ViewModel() {
    suspend fun list(category: String? = null, search: String? = null, myGroups: Boolean = false) =
        repo.list(category = category, search = search, myGroups = myGroups)

    suspend fun detail(groupId: String) = repo.detail(groupId)
    suspend fun create(request: CreateCommunityGroupRequest) = repo.create(request)
    suspend fun join(groupId: String) = repo.join(groupId)
    suspend fun leave(groupId: String) = repo.leave(groupId)
    suspend fun members(groupId: String) = repo.members(groupId)
    suspend fun setRole(groupId: String, targetUid: String, role: String) = repo.setRole(groupId, targetUid, role)
    suspend fun removeMember(groupId: String, targetUid: String) = repo.removeMember(groupId, targetUid)
    suspend fun posts(groupId: String) = repo.posts(groupId)
    suspend fun createPost(groupId: String, request: CreateCommunityGroupPostRequest) = repo.createPost(groupId, request)
    suspend fun likePost(postId: String) = repo.likePost(postId)
    suspend fun comments(postId: String) = repo.comments(postId)
    suspend fun createComment(postId: String, content: String) = repo.createComment(postId, content)
    suspend fun joinRequests(groupId: String) = repo.joinRequests(groupId)
    suspend fun reviewJoinRequest(groupId: String, targetUid: String, action: String) =
        repo.reviewJoinRequest(groupId, targetUid, action)
    suspend fun invite(groupId: String, inviteeUid: String) = repo.invite(groupId, inviteeUid)
    suspend fun invitations() = repo.invitations()
    suspend fun respondInvitation(invitationId: String, accept: Boolean) = repo.respondInvitation(invitationId, accept)
}
