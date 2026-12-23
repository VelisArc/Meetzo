package online.meetzo.app.viewmodel

import androidx.lifecycle.ViewModel
import dagger.hilt.android.lifecycle.HiltViewModel
import online.meetzo.app.networking.apis.CreateGroupChatRequest
import online.meetzo.app.networking.apis.GroupChatPollDto
import online.meetzo.app.networking.apis.UpdateGroupChatRequest
import online.meetzo.app.repository.GroupChatsRepository
import javax.inject.Inject

@HiltViewModel
class GroupChatsViewModel @Inject constructor(
    private val repo: GroupChatsRepository
) : ViewModel() {
    suspend fun list(limit: Int = 50) = repo.list(limit)
    suspend fun discover(query: String) = repo.discover(query)
    suspend fun create(request: CreateGroupChatRequest) = repo.create(request)
    suspend fun detail(id: String) = repo.detail(id)
    suspend fun update(id: String, request: UpdateGroupChatRequest) = repo.update(id, request)
    suspend fun delete(id: String) = repo.delete(id)
    suspend fun join(id: String) = repo.join(id)
    suspend fun leave(id: String) = repo.leave(id)
    suspend fun members(id: String) = repo.members(id)
    suspend fun invite(id: String, inviteeUid: String) = repo.invite(id, inviteeUid)
    suspend fun acceptInvite(code: String) = repo.acceptInvite(code)
    suspend fun kick(id: String, uid: String) = repo.kick(id, uid)
    suspend fun ban(id: String, uid: String) = repo.ban(id, uid)
    suspend fun unban(id: String, uid: String) = repo.unban(id, uid)
    suspend fun setRole(id: String, uid: String, role: String) = repo.setRole(id, uid, role)
    suspend fun mute(id: String, uid: String) = repo.mute(id, uid)
    suspend fun messages(id: String) = repo.messages(id)
    suspend fun searchMessages(id: String, query: String) = repo.searchMessages(id, query)
    suspend fun pinnedMessages(id: String) = repo.pinnedMessages(id)
    suspend fun sendMessage(id: String, content: String, mediaUrl: String? = null, contentType: String = "text") =
        repo.sendMessage(id, content, contentType, mediaUrl)
    suspend fun editMessage(id: String, messageId: String, content: String) = repo.editMessage(id, messageId, content)
    suspend fun deleteMessage(id: String, messageId: String) = repo.deleteMessage(id, messageId)
    suspend fun pinMessage(id: String, messageId: String, pinned: Boolean) = repo.pinMessage(id, messageId, pinned)
    suspend fun react(id: String, messageId: String, emoji: String, remove: Boolean = false) =
        repo.react(id, messageId, emoji, remove)
    suspend fun markRead(id: String) = repo.markRead(id)
    suspend fun polls(id: String) = repo.polls(id)
    suspend fun createPoll(id: String, question: String, options: List<String>, allowMultiple: Boolean) =
        repo.createPoll(id, question, options, allowMultiple)
    suspend fun votePoll(id: String, pollId: String, optionIds: List<String>) = repo.votePoll(id, pollId, optionIds)
    suspend fun closePoll(id: String, pollId: String) = repo.closePoll(id, pollId)
    suspend fun media(id: String) = repo.media(id)
    suspend fun links(id: String) = repo.links(id)
    suspend fun calls(id: String) = repo.calls(id)
    suspend fun scheduleCall(id: String, callType: String, title: String?) = repo.scheduleCall(id, callType, title)
    suspend fun joinCall(id: String, callId: String) = repo.joinCall(id, callId)
    suspend fun leaveCall(id: String, callId: String) = repo.leaveCall(id, callId)
    suspend fun endCall(id: String, callId: String) = repo.endCall(id, callId)
    suspend fun notificationLevel(id: String) = repo.notificationLevel(id)
    suspend fun setNotificationLevel(id: String, level: String) = repo.setNotificationLevel(id, level)
    suspend fun report(id: String, reportedUid: String, messageId: String?, reason: String) =
        repo.report(id, reportedUid, messageId, reason)

    fun parsePollOptions(poll: GroupChatPollDto) = repo.parsePollOptions(poll)
    fun pollAllowsMultiple(poll: GroupChatPollDto) = repo.pollAllowsMultiple(poll)
}
