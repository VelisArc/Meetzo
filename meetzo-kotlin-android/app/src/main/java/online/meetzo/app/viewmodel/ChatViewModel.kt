package online.meetzo.app.viewmodel

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import online.meetzo.app.model.ChatMessage
import online.meetzo.app.model.MessageDeliveryStatus
import online.meetzo.app.networking.apis.*
import online.meetzo.app.repository.AiRepository
import online.meetzo.app.repository.ChatRepository
import online.meetzo.app.repository.MatchRepository
import online.meetzo.app.repository.Result
import online.meetzo.app.socket.ChatSocketManager
import java.io.File
import javax.inject.Inject

/**
 * ViewModel for real-time WebSocket chat, media/voice messages, reactions, replies,
 * edit/delete, pinned messages, disappearing mode, scheduled messages, translation,
 * AI conversation starters, icebreakers, and WebRTC signaling.
 */
@HiltViewModel
class ChatViewModel @Inject constructor(
    application: Application,
    private val repository: ChatRepository,
    private val aiRepository: AiRepository,
    private val matchRepository: MatchRepository
) : AndroidViewModel(application) {

    val isLoading: LiveData<Boolean> = repository.isLoading
    val errorMessage: LiveData<String?> = repository.errorMessage
    val onlineUsers: StateFlow<Map<String, Boolean>> = repository.onlineUsers
    val lastSeenUsers: StateFlow<Map<String, String>> = repository.lastSeenUsers
    val isConnected: StateFlow<Boolean> = repository.isConnected

    private val _partnerTyping = MutableLiveData<Map<String, Boolean>>(emptyMap())
    val partnerTyping: LiveData<Map<String, Boolean>> = _partnerTyping
    private val typingExpiryJobs = mutableMapOf<String, Job>()

    private fun setPartnerTypingState(matchId: String, typing: Boolean) {
        if (matchId.isBlank()) return
        typingExpiryJobs.remove(matchId)?.cancel()
        val map = _partnerTyping.value.orEmpty().toMutableMap()
        map[matchId] = typing
        _partnerTyping.postValue(map)
        if (typing) {
            typingExpiryJobs[matchId] = viewModelScope.launch {
                delay(5_000)
                val cleared = _partnerTyping.value.orEmpty().toMutableMap()
                if (cleared[matchId] == true) {
                    cleared[matchId] = false
                    _partnerTyping.postValue(cleared)
                }
            }
        }
    }

    private val _incomingCall = MutableLiveData<ChatSocketManager.ChatSocketEvent.WebRtcSignal?>(null)
    val incomingCall: LiveData<ChatSocketManager.ChatSocketEvent.WebRtcSignal?> = _incomingCall

    init {
        viewModelScope.launch {
            repository.socketEvents.collect { event ->
                when (event) {
                    is ChatSocketManager.ChatSocketEvent.NewMessage -> {
                        setPartnerTypingState(event.message.matchId, false)
                        repository.appendIncomingMessage(event.message)
                    }
                    is ChatSocketManager.ChatSocketEvent.MessageSent -> {
                        repository.updateMessageStatus(event.matchId, event.messageId, MessageDeliveryStatus.SENT)
                    }
                    is ChatSocketManager.ChatSocketEvent.MessageDelivered -> {
                        repository.updateMessageStatus(event.matchId, event.messageId, MessageDeliveryStatus.DELIVERED)
                    }
                    is ChatSocketManager.ChatSocketEvent.MessageError -> {
                        repository.updateMessageStatus(event.matchId, event.messageId, MessageDeliveryStatus.FAILED)
                    }
                    is ChatSocketManager.ChatSocketEvent.PartnerTyping -> {
                        setPartnerTypingState(event.matchId, event.typing)
                    }
                    is ChatSocketManager.ChatSocketEvent.MessagesRead -> {
                        repository.applyRemoteRead(event.matchId, event.messageIds)
                    }
                    is ChatSocketManager.ChatSocketEvent.MessageReaction -> {
                        repository.applyRemoteReaction(event.matchId, event.messageId, event.byUid, event.emoji)
                    }
                    is ChatSocketManager.ChatSocketEvent.MessageUpdated -> {
                        repository.applyRemoteEdit(event.matchId, event.messageId, event.content)
                    }
                    is ChatSocketManager.ChatSocketEvent.MessageDeleted -> {
                        repository.applyRemoteDelete(event.matchId, event.messageId)
                    }
                    is ChatSocketManager.ChatSocketEvent.WebRtcSignal -> {
                        if (event.type == "call_request") {
                            _incomingCall.postValue(event)
                        }
                    }
                    else -> Unit
                }
            }
        }
    }

    fun getMessagesLiveData(matchId: String): LiveData<List<ChatMessage>> = repository.getMessagesLiveData(matchId)
    fun getPinnedLiveData(matchId: String): LiveData<List<PinnedMessageItem>> = repository.getPinnedLiveData(matchId)

    suspend fun loadHistory(matchId: String, limit: Int = 150): List<ChatMessage> = repository.loadHistory(matchId, limit)

    suspend fun sendTextMessage(
        matchId: String,
        targetUid: String,
        senderUid: String,
        content: String,
        replyTo: String? = null
    ): Result<String> = repository.sendTextMessage(matchId, targetUid, senderUid, content, replyTo)

    suspend fun retryOutboxMessage(clientMessageId: String, senderUid: String): Result<String> =
        repository.retryOutboxMessage(clientMessageId, senderUid)

    suspend fun uploadAndSendMedia(
        matchId: String,
        targetUid: String,
        senderUid: String,
        file: File,
        mimeType: String,
        prefixTag: String = "[PHOTO]",
        caption: String = "",
        durationSeconds: Int = 0
    ): Result<String> {
        val upload = repository.uploadMedia(file, mimeType)
        return upload.flatMap { resp ->
            val rawUrl = resp.url.trim()
            val resolvedUrl = if (rawUrl.startsWith("/")) "https://api.meetzo.online$rawUrl" else rawUrl
            val payloadJson = org.json.JSONObject().apply {
                if (prefixTag == "[VOICE]") {
                    put("type", "audio")
                    put("url", resolvedUrl)
                    put("duration", durationSeconds.coerceAtLeast(1))
                } else {
                    put("type", "image")
                    put("url", resolvedUrl)
                    if (caption.isNotBlank()) put("caption", caption.trim())
                }
            }.toString()
            repository.sendTextMessage(matchId, targetUid, senderUid, payloadJson)
        }
    }

    suspend fun markMatchRead(matchId: String, targetUid: String, messageIds: List<String>): Result<Unit> =
        repository.markMatchRead(matchId, targetUid, messageIds)

    fun sendTyping(matchId: String, targetUid: String) = repository.sendTyping(matchId, targetUid)
    fun sendStopTyping(matchId: String, targetUid: String) = repository.sendStopTyping(matchId, targetUid)
    fun reactToMessage(matchId: String, targetUid: String, messageId: String, emoji: String) =
        repository.reactToMessage(matchId, targetUid, messageId, emoji)
    fun editMessage(matchId: String, targetUid: String, messageId: String, content: String) =
        repository.editMessage(matchId, targetUid, messageId, content)
    fun deleteMessage(matchId: String, targetUid: String, messageId: String) =
        repository.deleteMessage(matchId, targetUid, messageId)
    fun deleteForMe(matchId: String, messageId: String) = repository.deleteForMe(matchId, messageId)
    fun clearChat(matchId: String) = repository.clearChat(matchId)
    fun requestPresence(uids: List<String>) = repository.requestPresence(uids)

    suspend fun loadPinnedMessages(matchId: String) = repository.loadPinnedMessages(matchId)
    suspend fun pinMessage(matchId: String, messageId: String) = repository.pinMessage(matchId, messageId)
    suspend fun unpinMessage(matchId: String, messageId: String) = repository.unpinMessage(matchId, messageId)
    suspend fun searchMessages(matchId: String, query: String) = repository.searchMessages(matchId, query)
    suspend fun getDisappearing(matchId: String) = repository.getDisappearing(matchId)
    suspend fun setDisappearing(matchId: String, enabled: Boolean, durationSeconds: Int = 86400) =
        repository.setDisappearing(matchId, enabled, durationSeconds)
    suspend fun getFolders() = repository.getFolders()
    suspend fun createFolder(name: String) = repository.createFolder(name)
    suspend fun getScheduledMessages(matchId: String? = null) = repository.getScheduledMessages(matchId)
    suspend fun scheduleMessage(matchId: String, recipientUid: String, content: String, deliverAt: String) =
        repository.scheduleMessage(matchId, recipientUid, content, deliverAt)
    suspend fun cancelScheduledMessage(id: String) = repository.cancelScheduledMessage(id)
    suspend fun translateMessage(matchId: String, text: String, targetLanguage: String = "en") =
        repository.translateMessage(matchId, text, targetLanguage)
    suspend fun getConversationStarters(matchId: String) = aiRepository.getConversationStarters(matchId, 4)
    suspend fun getIcebreakers(targetUid: String?) = matchRepository.getIcebreakers(targetUid, 12)
    suspend fun getIceServers() = repository.getIceServers()

    fun dismissIncomingCall() {
        _incomingCall.value = null
    }

    fun clearError() = repository.clearError()
}
