package online.meetzo.app.repository

import online.meetzo.app.networking.apis.CreateGroupChatPollRequest
import online.meetzo.app.networking.apis.CreateGroupChatRequest
import online.meetzo.app.networking.apis.GroupChatBanRequest
import online.meetzo.app.networking.apis.GroupChatCallDto
import online.meetzo.app.networking.apis.GroupChatDto
import online.meetzo.app.networking.apis.GroupChatInviteRequest
import online.meetzo.app.networking.apis.GroupChatInviteResponse
import online.meetzo.app.networking.apis.GroupChatLinkDto
import online.meetzo.app.networking.apis.GroupChatListResponse
import online.meetzo.app.networking.apis.GroupChatMediaDto
import online.meetzo.app.networking.apis.GroupChatMemberDto
import online.meetzo.app.networking.apis.GroupChatMemberListResponse
import online.meetzo.app.networking.apis.GroupChatMessageActionRequest
import online.meetzo.app.networking.apis.GroupChatMessageDto
import online.meetzo.app.networking.apis.GroupChatMessageListResponse
import online.meetzo.app.networking.apis.GroupChatMuteRequest
import online.meetzo.app.networking.apis.GroupChatPollDto
import online.meetzo.app.networking.apis.GroupChatPollOptionDto
import online.meetzo.app.networking.apis.GroupChatPollVoteRequest
import online.meetzo.app.networking.apis.GroupChatRoleRequest
import online.meetzo.app.networking.apis.GroupChatsApiService
import online.meetzo.app.networking.apis.SendGroupChatMessageRequest
import online.meetzo.app.networking.apis.ScheduleGroupChatCallRequest
import online.meetzo.app.networking.apis.UpdateGroupChatRequest
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonPrimitive
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Group Chats: rooms, membership, moderation, messages, polls and media.
 *
 * Every method maps to a route in `meetzo-server/src/server/groupChats.ts`; the
 * web client (`meetzo-web/src/lib/groupChats.ts`) keeps the same contract.
 */
@Singleton
class GroupChatsRepository @Inject constructor() : BaseRepository() {
    private val api: GroupChatsApiService = apiClient.groupChatsApi()
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    suspend fun list(limit: Int = 50, offset: Int = 0): Result<GroupChatListResponse> =
        safeApiCall("Failed to load group chats") { api.list(limit = limit, offset = offset) }

    suspend fun discover(query: String, limit: Int = 50): Result<GroupChatListResponse> =
        safeApiCall("Failed to search public groups") {
            api.discover(q = query.ifBlank { null }, limit = limit)
        }

    suspend fun create(request: CreateGroupChatRequest): Result<GroupChatDto> =
        safeApiCall("Failed to create group chat") { api.create(request) }

    suspend fun detail(id: String): Result<GroupChatDto> =
        safeApiCall("Failed to load group chat") { api.detail(id) }

    suspend fun update(id: String, request: UpdateGroupChatRequest): Result<GroupChatDto> =
        safeApiCall("Failed to update group chat") { api.update(id, request) }

    suspend fun delete(id: String): Result<Unit> =
        safeUnitCall("Failed to delete group chat") { api.delete(id) }

    suspend fun join(id: String): Result<GroupChatDto> =
        safeApiCall("Failed to join group chat") { api.join(id) }

    suspend fun leave(id: String): Result<Unit> =
        safeUnitCall("Failed to leave group chat") { api.leave(id) }

    suspend fun members(id: String): Result<List<GroupChatMemberDto>> =
        safeApiCall("Failed to load members") { api.members(id) }.map { it.members }

    suspend fun invite(id: String, inviteeUid: String): Result<GroupChatInviteResponse> =
        safeApiCall("Failed to invite member") { api.invite(id, GroupChatInviteRequest(inviteeUid = inviteeUid)) }

    suspend fun acceptInvite(code: String): Result<String> =
        safeApiCall("Invalid or expired invite") { api.acceptInvite(code) }.map { it.groupChatId }

    suspend fun kick(id: String, uid: String): Result<Unit> =
        safeUnitCall("Failed to remove member") { api.kick(id, uid) }

    suspend fun ban(id: String, uid: String, reason: String? = null): Result<Unit> =
        safeUnitCall("Failed to ban member") { api.ban(id, uid, GroupChatBanRequest(reason)) }

    suspend fun unban(id: String, uid: String): Result<Unit> =
        safeUnitCall("Failed to unban member") { api.unban(id, uid) }

    suspend fun setRole(id: String, uid: String, role: String): Result<Unit> =
        safeUnitCall("Failed to change role") { api.setRole(id, uid, GroupChatRoleRequest(role)) }

    suspend fun mute(id: String, uid: String, duration: Int = 3600): Result<Unit> =
        safeUnitCall("Failed to mute member") { api.mute(id, uid, GroupChatMuteRequest(duration)) }

    suspend fun messages(id: String, limit: Int = 50): Result<List<GroupChatMessageDto>> =
        safeApiCall("Failed to load messages") { api.messages(id, limit = limit) }.map { it.messages }

    suspend fun searchMessages(id: String, query: String, limit: Int = 50): Result<List<GroupChatMessageDto>> =
        safeApiCall("Failed to search messages") { api.searchMessages(id, query, limit) }.map { it.results }

    suspend fun pinnedMessages(id: String): Result<List<GroupChatMessageDto>> =
        safeApiCall("Failed to load pinned messages") { api.pinnedMessages(id) }.map { it.messages }

    suspend fun sendMessage(
        id: String,
        content: String,
        contentType: String = "text",
        mediaUrl: String? = null,
        replyToMessageId: String? = null
    ): Result<GroupChatMessageDto> =
        safeApiCall("Message could not be sent") {
            api.sendMessage(
                id,
                SendGroupChatMessageRequest(
                    content = content,
                    contentType = contentType,
                    mediaUrl = mediaUrl,
                    replyToMessageId = replyToMessageId
                )
            )
        }

    suspend fun editMessage(id: String, messageId: String, content: String): Result<Unit> =
        safeUnitCall("Failed to edit message") {
            api.messageAction(id, messageId, "edit", GroupChatMessageActionRequest(content = content))
        }

    suspend fun deleteMessage(id: String, messageId: String): Result<Unit> =
        safeUnitCall("Failed to delete message") { api.messageAction(id, messageId, "delete") }

    suspend fun pinMessage(id: String, messageId: String, pinned: Boolean): Result<Unit> =
        safeUnitCall("Failed to pin message") {
            api.messageAction(id, messageId, if (pinned) "pin" else "unpin")
        }

    suspend fun react(id: String, messageId: String, emoji: String, remove: Boolean = false): Result<Unit> =
        safeUnitCall("Failed to react") {
            api.messageAction(
                id,
                messageId,
                if (remove) "unreact" else "react",
                GroupChatMessageActionRequest(emoji = emoji)
            )
        }

    suspend fun markRead(id: String): Result<Unit> =
        safeUnitCall("Failed to mark as read") { api.markRead(id) }

    suspend fun polls(id: String): Result<List<GroupChatPollDto>> =
        safeApiCall("Failed to load polls") { api.polls(id) }.map { it.polls }

    suspend fun createPoll(
        id: String,
        question: String,
        options: List<String>,
        allowMultiple: Boolean
    ): Result<String> =
        safeApiCall("Failed to create poll") {
            api.createPoll(id, CreateGroupChatPollRequest(question, options, allowMultiple))
        }.map { it.pollId }

    suspend fun votePoll(id: String, pollId: String, optionIds: List<String>): Result<Unit> =
        safeUnitCall("Failed to vote") {
            api.votePoll(id, pollId, GroupChatPollVoteRequest(optionIds))
        }

    suspend fun closePoll(id: String, pollId: String): Result<Unit> =
        safeUnitCall("Failed to close poll") { api.closePoll(id, pollId) }

    suspend fun media(id: String): Result<List<GroupChatMediaDto>> =
        safeApiCall("Failed to load media") { api.media(id) }.map { it.media }

    suspend fun links(id: String): Result<List<GroupChatLinkDto>> =
        safeApiCall("Failed to load shared links") { api.links(id) }.map { it.links }

    suspend fun calls(id: String): Result<List<GroupChatCallDto>> =
        safeApiCall("Failed to load group calls") { api.calls(id) }.map { it.calls }

    suspend fun scheduleCall(id: String, callType: String, title: String?): Result<String> =
        safeApiCall("Failed to schedule group call") {
            api.scheduleCall(id, ScheduleGroupChatCallRequest(callType, title?.take(100)))
        }.map { it.callId }

    suspend fun joinCall(id: String, callId: String) =
        safeApiCall("Failed to join group call") { api.joinCall(id, callId) }

    suspend fun leaveCall(id: String, callId: String): Result<Unit> =
        safeUnitCall("Failed to leave group call") { api.leaveCall(id, callId) }

    suspend fun endCall(id: String, callId: String): Result<Unit> =
        safeUnitCall("Failed to end group call") { api.endCall(id, callId) }

    suspend fun notificationLevel(id: String): Result<String> =
        safeApiCall("Failed to load notification settings") { api.notificationLevel(id) }
            .map { it.notificationLevel }

    suspend fun setNotificationLevel(id: String, level: String): Result<String> =
        safeApiCall("Failed to update notifications") {
            api.setNotificationLevel(id, online.meetzo.app.networking.apis.GroupChatNotificationLevelRequest(level))
        }.map { it.notificationLevel }

    suspend fun report(id: String, reportedUid: String, messageId: String?, reason: String): Result<Unit> =
        safeUnitCall("Failed to report") {
            api.report(
                id,
                online.meetzo.app.networking.apis.GroupChatReportRequest(
                    reportedUid = reportedUid,
                    messageId = messageId,
                    reason = reason
                )
            )
        }

    /**
     * The server stores poll options as a JSON string (`options_json`); decode it
     * defensively so a malformed row cannot crash the poll list.
     */
    fun parsePollOptions(poll: GroupChatPollDto): List<GroupChatPollOptionDto> =
        runCatching {
            json.parseToJsonElement(poll.optionsJson).jsonArray.map { element ->
                val obj = element as JsonObject
                GroupChatPollOptionDto(
                    id = obj["id"]?.jsonPrimitive?.content.orEmpty(),
                    text = obj["text"]?.jsonPrimitive?.content.orEmpty(),
                    voteCount = obj["vote_count"]?.jsonPrimitive?.content?.toIntOrNull() ?: 0
                )
            }
        }.getOrDefault(emptyList())

    fun pollAllowsMultiple(poll: GroupChatPollDto): Boolean =
        runCatching {
            val obj = json.parseToJsonElement(poll.settingsJson) as JsonObject
            obj["allowMultiple"]?.jsonPrimitive?.content == "true"
        }.getOrDefault(false)
}
