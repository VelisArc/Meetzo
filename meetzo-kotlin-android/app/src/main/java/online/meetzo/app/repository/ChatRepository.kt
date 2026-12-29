package online.meetzo.app.repository

import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import androidx.room.withTransaction
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.collect
import kotlinx.coroutines.launch
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.asRequestBody
import online.meetzo.app.MeetzoApplication
import online.meetzo.app.data.database.AppDatabase
import online.meetzo.app.data.entities.MessageEntity
import online.meetzo.app.data.entities.OutboxMessageEntity
import online.meetzo.app.model.ChatMessage
import online.meetzo.app.model.MessageDeliveryStatus
import online.meetzo.app.networking.apis.*
import online.meetzo.app.networking.models.*
import online.meetzo.app.socket.ChatSocketManager
import java.io.File
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for real-time WebSocket chat, durable Room outbox & offline cache,
 * media upload, reactions, replies, edits, pinning, search, disappearing messages,
 * scheduled messages, translation, transcription & WebRTC ICE servers.
 */
@Singleton
class ChatRepository @Inject constructor() : BaseRepository() {

    private val chatApi: ChatApiService = apiClient.chatApi()
    private val matchApi: MatchApiService = apiClient.matchApi()
    private val socketManager: ChatSocketManager = ChatSocketManager.getInstance()
    private val outboxScope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private val outboxMutex = Mutex()
    private val db: AppDatabase by lazy { AppDatabase.getDatabase(MeetzoApplication.getInstance()) }
    private val json = Json { ignoreUnknownKeys = true; isLenient = true }

    private val messagesByMatch = ConcurrentHashMap<String, MutableLiveData<List<ChatMessage>>>()
    private val pinnedByMatch = ConcurrentHashMap<String, MutableLiveData<List<PinnedMessageItem>>>()

    private val _isLoading = MutableLiveData(false)
    val isLoading: LiveData<Boolean> = _isLoading

    private val _errorMessage = MutableLiveData<String?>(null)
    val errorMessage: LiveData<String?> = _errorMessage

    val socketEvents: SharedFlow<ChatSocketManager.ChatSocketEvent> = socketManager.events
    val onlineUsers: StateFlow<Map<String, Boolean>> = socketManager.onlineUsers
    val lastSeenUsers: StateFlow<Map<String, String>> = socketManager.lastSeenUsers
    val isConnected: StateFlow<Boolean> = socketManager.isConnected

    init {
        // Replay the durable queue whenever the server authenticates this
        // socket, including reconnects while the chat screen is in background.
        outboxScope.launch {
            socketManager.isAuthenticated.collect { authenticated ->
                if (authenticated) flushOutbox()
            }
        }
    }

    fun getMessagesLiveData(matchId: String): LiveData<List<ChatMessage>> {
        return messagesByMatch.getOrPut(matchId) { MutableLiveData(emptyList()) }
    }

    fun getPinnedLiveData(matchId: String): LiveData<List<PinnedMessageItem>> {
        return pinnedByMatch.getOrPut(matchId) { MutableLiveData(emptyList()) }
    }

    suspend fun loadHistory(matchId: String, limit: Int = 150, currentUid: String? = null): List<ChatMessage> {
        _isLoading.postValue(true)
        val live = messagesByMatch.getOrPut(matchId) { MutableLiveData(emptyList()) }

        // 1. Seed from Room cache immediately if empty
        if (live.value.isNullOrEmpty()) {
            val cached = runCatching {
                db.messageDao().getMessages(matchId, limit, 0)
                    .reversed()
                    .map { it.toChatMessage() }
            }.getOrDefault(emptyList())
            val ownerUid = currentUid?.takeIf { it.isNotBlank() } ?: socketManager.authenticatedUid.orEmpty()
            val pending = runCatching {
                if (ownerUid.isBlank()) emptyList()
                else db.outboxDao().getForMatch(matchId, ownerUid).map { it.toChatMessage() }
            }.getOrDefault(emptyList())
            if (cached.isNotEmpty() || pending.isNotEmpty()) {
                live.postValue((cached + pending).distinctBy { it.id })
            }
        }

        // 2. Fetch fresh history from WebSocket. A valid empty reply means
        // the server has no visible history; a failed request must preserve the cache.
        try {
            val ownerUid = currentUid?.takeIf { it.isNotBlank() } ?: socketManager.authenticatedUid.orEmpty()
            val history = socketManager.requestHistory(matchId, limit) ?: return live.value.orEmpty()
            if (ownerUid.isBlank() || socketManager.authenticatedUid != ownerUid) return emptyList()
            // Room holds a bounded recent snapshot, not an archive. Replace it atomically
            // so deleted/expired/hidden messages cannot reappear from an old row.
            try {
                db.withTransaction {
                    db.messageDao().deleteMessagesForMatch(matchId)
                    db.messageDao().insertMessages(history.map { it.toEntity() })
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Exception) {
                android.util.Log.w("ChatRepository", "Unable to update cached history", e)
            }
            val pending = runCatching {
                db.outboxDao().getForMatch(matchId, ownerUid)
                    .filter { out -> history.none { it.id == out.clientMessageId } }
                    .map { it.toChatMessage() }
            }.getOrDefault(emptyList())
            if (socketManager.authenticatedUid != ownerUid) return emptyList()
            val merged = history.map { srv ->
                val existing = live.value.orEmpty().firstOrNull { it.id == srv.id }
                val isRead = srv.read || (existing?.read == true)
                val status = when {
                    isRead || srv.status == MessageDeliveryStatus.DELIVERED || existing?.status == MessageDeliveryStatus.DELIVERED ->
                        MessageDeliveryStatus.DELIVERED
                    else -> srv.status
                }
                srv.copy(read = isRead, status = status)
            } + pending
            live.postValue(merged)
            return merged
        } finally {
            _isLoading.postValue(false)
        }
    }

    fun appendIncomingMessage(message: ChatMessage) {
        val live = messagesByMatch.getOrPut(message.matchId) { MutableLiveData(emptyList()) }
        val current = live.value.orEmpty().toMutableList()
        val existingIdx = current.indexOfFirst { it.id == message.id }
        if (existingIdx >= 0) {
            val prev = current[existingIdx]
            val mergedRead = prev.read || message.read
            val mergedStatus = if (mergedRead || prev.status == MessageDeliveryStatus.DELIVERED) {
                MessageDeliveryStatus.DELIVERED
            } else {
                message.status
            }
            current[existingIdx] = message.copy(read = mergedRead, status = mergedStatus)
        } else {
            current.add(message)
        }
        live.postValue(current)
        runCatching {
            kotlinx.coroutines.runBlocking {
                db.messageDao().insertMessage(message.toEntity())
                db.outboxDao().deleteById(message.id)
            }
        }
    }

    fun updateMessageStatus(matchId: String, messageId: String, status: MessageDeliveryStatus) {
        val live = messagesByMatch[matchId] ?: return
        var updatedMsg: ChatMessage? = null
        val current = live.value.orEmpty().map { msg ->
            if (msg.id != messageId) msg
            else {
                val nextStatus = when {
                    msg.read && status != MessageDeliveryStatus.FAILED -> MessageDeliveryStatus.DELIVERED
                    msg.status == MessageDeliveryStatus.DELIVERED && status == MessageDeliveryStatus.SENT -> MessageDeliveryStatus.DELIVERED
                    else -> status
                }
                msg.copy(status = nextStatus).also { updatedMsg = it }
            }
        }
        live.postValue(current)
        updatedMsg?.let { persisted ->
            if (persisted.status == MessageDeliveryStatus.DELIVERED) {
                outboxScope.launch {
                    runCatching { db.messageDao().insertMessage(persisted.toEntity()) }
                }
            }
        }
    }

    fun applyRemoteEdit(matchId: String, messageId: String, newContent: String) {
        val live = messagesByMatch[matchId] ?: return
        live.postValue(live.value.orEmpty().map {
            if (it.id == messageId) it.copy(content = newContent, edited = true) else it
        })
    }

    fun applyRemoteDelete(matchId: String, messageId: String) {
        val live = messagesByMatch[matchId] ?: return
        live.postValue(live.value.orEmpty().filterNot { it.id == messageId })
    }

    fun applyRemoteReaction(matchId: String, messageId: String, byUid: String, emoji: String?) {
        val live = messagesByMatch[matchId] ?: return
        live.postValue(live.value.orEmpty().map { msg ->
            if (msg.id != messageId) msg
            else {
                val updated = msg.reactions.orEmpty().toMutableMap()
                if (emoji.isNullOrBlank()) updated.remove(byUid) else updated[byUid] = emoji
                msg.copy(reactions = updated)
            }
        })
    }

    fun applyRemoteRead(matchId: String, messageIds: List<String>) {
        if (messageIds.isEmpty()) return
        val live = messagesByMatch[matchId] ?: return
        val idSet = messageIds.toSet()
        val updatedRows = mutableListOf<MessageEntity>()
        live.postValue(live.value.orEmpty().map { msg ->
            if (msg.id in idSet) {
                val nextStatus = if (msg.status == MessageDeliveryStatus.FAILED) msg.status else MessageDeliveryStatus.DELIVERED
                val updated = msg.copy(read = true, status = nextStatus)
                updatedRows.add(updated.toEntity())
                updated
            } else msg
        })
        if (updatedRows.isNotEmpty()) {
            outboxScope.launch {
                runCatching { db.messageDao().insertMessages(updatedRows) }
            }
        }
    }

    suspend fun sendTextMessage(
        matchId: String,
        targetUid: String,
        senderUid: String,
        content: String,
        replyTo: String? = null
    ): Result<String> = outboxMutex.withLock {
        val clientId = "msg_${UUID.randomUUID().toString().replace("-", "").take(12)}_${System.currentTimeMillis()}"

        // Persist plaintext message in durable Room outbox BEFORE sending over network.
        val outboxEntry = OutboxMessageEntity(
            clientMessageId = clientId,
            matchId = matchId,
            senderUid = senderUid,
            targetUid = targetUid,
            content = content,
            replyTo = replyTo,
            status = "sending"
        )
        db.outboxDao().upsert(outboxEntry)

        val optimistic = ChatMessage(
            id = clientId,
            matchId = matchId,
            senderUid = senderUid,
            content = content,
            timestamp = java.time.Instant.now().toString(),
            read = false,
            status = MessageDeliveryStatus.SENDING,
            replyTo = replyTo
        )
        val live = messagesByMatch.getOrPut(matchId) { MutableLiveData(emptyList()) }
        live.postValue((live.value.orEmpty() + optimistic).distinctBy { it.id })

        val result = socketManager.sendMessage(
            matchId = matchId,
            targetUid = targetUid,
            content = content,
            replyTo = replyTo,
            clientMessageId = clientId,
            expectedSenderUid = senderUid
        )

        if (result.isSuccess) {
            db.outboxDao().deleteById(clientId)
            val existing = live.value.orEmpty().firstOrNull { it.id == clientId }
            val resolvedStatus = if (existing?.status == MessageDeliveryStatus.DELIVERED || existing?.read == true) {
                MessageDeliveryStatus.DELIVERED
            } else {
                MessageDeliveryStatus.SENT
            }
            db.messageDao().insertMessage(optimistic.copy(read = existing?.read == true, status = resolvedStatus).toEntity())
            updateMessageStatus(matchId, clientId, resolvedStatus)
            runCatching {
                chatApi.sendPushNudge(PushNudgeRequest(toUid = targetUid, kind = "chat", matchId = matchId))
            }
        } else {
            db.outboxDao().markFailed(clientId, "failed", result.exceptionOrNull()?.message)
            updateMessageStatus(matchId, clientId, MessageDeliveryStatus.FAILED)
        }

        if (result.isSuccess) Result.success(clientId)
        else Result.failure(Exception(result.exceptionOrNull()?.message ?: "Failed to send"))
    }

    suspend fun retryOutboxMessage(clientId: String, senderUid: String): Result<String> = outboxMutex.withLock {
        if (socketManager.authenticatedUid != senderUid) {
            return@withLock Result.failure(Exception("Sign in to the account that created this message"))
        }
        val entry = db.outboxDao().getById(clientId, senderUid)
            ?: return@withLock Result.failure(Exception("Message not found in outbox"))
        db.outboxDao().markSending(clientId, senderUid)
        updateMessageStatus(entry.matchId, clientId, MessageDeliveryStatus.SENDING)
        val res = socketManager.sendMessage(
            matchId = entry.matchId,
            targetUid = entry.targetUid,
            content = entry.content,
            replyTo = entry.replyTo,
            clientMessageId = entry.clientMessageId,
            expectedSenderUid = senderUid
        )
        if (res.isSuccess) {
            db.outboxDao().deleteById(clientId)
            val currentLive = messagesByMatch[entry.matchId]?.value.orEmpty().firstOrNull { it.id == clientId }
            val resolvedStatus = if (currentLive?.status == MessageDeliveryStatus.DELIVERED || currentLive?.read == true) {
                MessageDeliveryStatus.DELIVERED
            } else {
                MessageDeliveryStatus.SENT
            }
            db.messageDao().insertMessage(entry.toChatMessage().copy(read = currentLive?.read == true, status = resolvedStatus).toEntity())
            updateMessageStatus(entry.matchId, clientId, resolvedStatus)
        } else {
            db.outboxDao().markFailed(clientId, "failed", res.exceptionOrNull()?.message)
            updateMessageStatus(entry.matchId, clientId, MessageDeliveryStatus.FAILED)
        }
        if (res.isSuccess) Result.success(res.getOrDefault(clientId))
        else Result.failure(Exception(res.exceptionOrNull()?.message ?: "Failed to send"))
    }

    suspend fun flushOutbox() {
        val ownerUid = socketManager.authenticatedUid ?: return
        outboxMutex.withLock {
            val pending = runCatching { db.outboxDao().getAllPending(ownerUid) }.getOrDefault(emptyList())
            for (entry in pending) {
                if (socketManager.authenticatedUid != ownerUid) break
                db.outboxDao().markSending(entry.clientMessageId, ownerUid)
                updateMessageStatus(entry.matchId, entry.clientMessageId, MessageDeliveryStatus.SENDING)
                val result = socketManager.sendMessage(
                    matchId = entry.matchId,
                    targetUid = entry.targetUid,
                    content = entry.content,
                    replyTo = entry.replyTo,
                    clientMessageId = entry.clientMessageId,
                    expectedSenderUid = ownerUid
                )
                if (result.isSuccess) {
                    db.outboxDao().deleteById(entry.clientMessageId)
                    val currentLive = messagesByMatch[entry.matchId]?.value.orEmpty().firstOrNull { it.id == entry.clientMessageId }
                    val resolvedStatus = if (currentLive?.status == MessageDeliveryStatus.DELIVERED || currentLive?.read == true) {
                        MessageDeliveryStatus.DELIVERED
                    } else {
                        MessageDeliveryStatus.SENT
                    }
                    val sentMessage = entry.toChatMessage().copy(read = currentLive?.read == true, status = resolvedStatus)
                    db.messageDao().insertMessage(sentMessage.toEntity())
                    updateMessageStatus(entry.matchId, entry.clientMessageId, resolvedStatus)
                } else {
                    db.outboxDao().markFailed(entry.clientMessageId, "failed", result.exceptionOrNull()?.message)
                    updateMessageStatus(entry.matchId, entry.clientMessageId, MessageDeliveryStatus.FAILED)
                    if (!socketManager.isAuthenticated.value) break
                }
            }
        }
    }

    suspend fun uploadMedia(file: File, mimeType: String = "image/jpeg"): Result<ChatUploadResponse> {
        val part = MultipartBody.Part.createFormData(
            "file",
            file.name,
            file.asRequestBody(mimeType.toMediaType())
        )
        return safeApiCall("Failed to upload media") { chatApi.uploadChatMedia(part) }
    }

    suspend fun markMatchRead(matchId: String, targetUid: String, messageIds: List<String>): Result<Unit> {
        // Persist receipts even when the WebSocket is unavailable. Only update
        // local state after the server accepts each batch so failed reads retry.
        for (batch in messageIds.distinct().chunked(100)) {
            val result = safeUnitCall("Failed to send read receipts") {
                chatApi.sendReadReceipts(online.meetzo.app.networking.apis.ReadReceiptsRequest(matchId, batch))
            }
            if (result.isFailure) return result
            socketManager.sendReadReceipt(matchId, targetUid, batch)
            applyRemoteRead(matchId, batch)
        }
        return safeUnitCall("Failed to mark read") { matchApi.markMatchRead(matchId) }
    }

    fun sendTyping(matchId: String, targetUid: String) = socketManager.sendTyping(matchId, targetUid)
    fun sendStopTyping(matchId: String, targetUid: String) = socketManager.sendStopTyping(matchId, targetUid)
    fun reactToMessage(matchId: String, targetUid: String, messageId: String, emoji: String) =
        socketManager.reactMessage(matchId, targetUid, messageId, emoji)
    fun editMessage(matchId: String, targetUid: String, messageId: String, content: String) =
        socketManager.editMessage(matchId, targetUid, messageId, content)
    fun deleteMessage(matchId: String, targetUid: String, messageId: String) =
        socketManager.deleteMessage(matchId, targetUid, messageId)
    fun deleteForMe(matchId: String, messageId: String) {
        socketManager.deleteForMe(matchId, messageId)
        applyRemoteDelete(matchId, messageId)
    }
    fun clearChat(matchId: String) {
        socketManager.clearChat(matchId)
        messagesByMatch[matchId]?.postValue(emptyList())
        runCatching {
            kotlinx.coroutines.runBlocking {
                db.messageDao().deleteMessagesForMatch(matchId)
                db.outboxDao().deleteForMatch(matchId)
            }
        }
    }

    fun requestPresence(uids: List<String>) = socketManager.requestPresence(uids)

    suspend fun loadPinnedMessages(matchId: String): Result<List<PinnedMessageItem>> =
        safeApiCall("Failed to load pinned messages") { chatApi.getPinnedMessages(matchId) }
            .map { it.pinned }
            .onSuccess { list ->
                pinnedByMatch.getOrPut(matchId) { MutableLiveData(emptyList()) }.postValue(list)
            }

    suspend fun pinMessage(matchId: String, messageId: String): Result<Unit> {
        val result = safeUnitCall("Failed to pin message") {
            chatApi.pinMessage(PinMessageRequest(matchId = matchId, messageId = messageId))
        }
        if (result.isSuccess) loadPinnedMessages(matchId)
        return result
    }

    suspend fun unpinMessage(matchId: String, messageId: String): Result<Unit> {
        val result = safeUnitCall("Failed to unpin message") { chatApi.unpinMessage(matchId, messageId) }
        if (result.isSuccess) loadPinnedMessages(matchId)
        return result
    }

    suspend fun searchMessages(matchId: String, query: String): Result<List<SearchMessageResult>> =
        safeApiCall("Search failed") { chatApi.searchMessages(matchId, query) }
            .map { it.resolvedResults }

    suspend fun getDisappearing(matchId: String): Result<DisappearingConfigResponse> =
        safeApiCall("Failed to load disappearing config") { chatApi.getDisappearingSetting(matchId) }

    suspend fun setDisappearing(matchId: String, enabled: Boolean, durationSeconds: Int = 86400): Result<Unit> =
        safeUnitCall("Failed to update disappearing messages") {
            chatApi.setDisappearingSetting(DisappearingConfigRequest(matchId, enabled, durationSeconds))
        }

    suspend fun getFolders(): Result<List<ChatFolder>> =
        safeApiCall("Failed to load folders") { chatApi.getFolders() }.map { it.folders }

    suspend fun createFolder(name: String): Result<ChatFolderResponse> =
        safeApiCall("Failed to create folder") { chatApi.createFolder(CreateChatFolderRequest(name)) }

    suspend fun updateFolder(folderId: String, request: kotlinx.serialization.json.JsonElement): Result<Unit> =
        safeUnitCall("Failed to update folder") { chatApi.updateFolder(folderId, request) }

    suspend fun removeMatchFromFolder(folderId: String, matchId: String): Result<Unit> =
        safeUnitCall("Failed to remove conversation from folder") {
            chatApi.removeMatchFromFolder(folderId, matchId)
        }

    suspend fun deleteChatTheme(themeId: String): Result<Unit> =
        safeUnitCall("Failed to delete chat theme") { chatApi.deleteChatTheme(themeId) }

    suspend fun getReactions(messageId: String): Result<kotlinx.serialization.json.JsonElement> =
        safeApiCall("Failed to load message reactions") { chatApi.getReactions(messageId) }

    suspend fun getReplies(parentMessageId: String, matchId: String): Result<kotlinx.serialization.json.JsonElement> =
        safeApiCall("Failed to load message replies") { chatApi.getReplies(parentMessageId, matchId) }

    suspend fun getMessageEdits(messageId: String): Result<kotlinx.serialization.json.JsonElement> =
        safeApiCall("Failed to load message edit history") { chatApi.getMessageEdits(messageId) }

    suspend fun getReadReceipts(messageId: String): Result<kotlinx.serialization.json.JsonElement> =
        safeApiCall("Failed to load read receipts") { chatApi.getReadReceipts(messageId) }

    suspend fun updateVoiceMetadata(request: kotlinx.serialization.json.JsonElement): Result<Unit> =
        safeUnitCall("Failed to save voice metadata") { chatApi.updateVoiceMetadata(request) }

    suspend fun getVoiceMetadata(messageId: String): Result<kotlinx.serialization.json.JsonElement> =
        safeApiCall("Failed to load voice metadata") { chatApi.getVoiceMetadata(messageId) }

    suspend fun getChatExportStatus(exportId: String): Result<kotlinx.serialization.json.JsonElement> =
        safeApiCall("Failed to load export status") { chatApi.getChatExportStatus(exportId) }

    suspend fun getScheduledMessages(matchId: String? = null): Result<List<ScheduledMessageItem>> =
        safeApiCall("Failed to load scheduled messages") { chatApi.getScheduledMessages(matchId) }

    suspend fun scheduleMessage(matchId: String, recipientUid: String, content: String, deliverAt: String): Result<ScheduledMessageResponse> =
        safeApiCall("Failed to schedule message") {
            chatApi.scheduleMessage(ScheduleMessageRequest(matchId, recipientUid, content, deliverAt))
        }

    suspend fun cancelScheduledMessage(id: String): Result<Unit> =
        safeUnitCall("Failed to cancel scheduled message") { chatApi.cancelScheduledMessage(id) }

    suspend fun translateMessage(matchId: String, text: String, targetLanguage: String = "en"): Result<String> =
        safeApiCall("Translation failed") {
            chatApi.translateMessage(TranslateMessageRequest(matchId, text, targetLanguage))
        }.map { it.translatedText }

    suspend fun transcribeVoice(matchId: String, audioBase64: String, mimeType: String = "audio/mp4"): Result<String> =
        safeApiCall("Transcription failed") {
            chatApi.transcribeVoiceNote(TranscribeVoiceRequest(matchId, audioBase64, mimeType))
        }.map { it.transcript }

    suspend fun getIceServers(): Result<List<IceServerConfig>> =
        safeApiCall("Failed to get ICE servers") { chatApi.getIceServers() }.map { it.iceServers }

    fun clearError() {
        _errorMessage.value = null
    }

    private fun ChatMessage.toEntity(): MessageEntity {
        val rxJson = runCatching { json.encodeToString(reactions.orEmpty()) }.getOrDefault("{}")
        return MessageEntity(
            id = id,
            matchId = matchId,
            senderUid = senderUid,
            content = content,
            replyTo = replyTo,
            reactions = rxJson,
            edited = edited,
            deleted = false,
            readBy = if (read) "[\"read\"]" else "[]",
            createdAt = timestamp
        )
    }

    private fun MessageEntity.toChatMessage(): ChatMessage {
        val rxMap = runCatching { json.decodeFromString<Map<String, String>>(reactions) }.getOrDefault(emptyMap())
        val isRead = readBy != "[]"
        return ChatMessage(
            id = id,
            matchId = matchId,
            senderUid = senderUid,
            content = content,
            timestamp = createdAt,
            read = isRead,
            status = if (isRead) MessageDeliveryStatus.DELIVERED else MessageDeliveryStatus.SENT,
            edited = edited,
            replyTo = replyTo,
            reactions = rxMap
        )
    }

    private fun OutboxMessageEntity.toChatMessage(): ChatMessage = ChatMessage(
        id = clientMessageId,
        matchId = matchId,
        senderUid = senderUid,
        content = content,
        timestamp = java.time.Instant.ofEpochMilli(createdAtMs).toString(),
        read = false,
        status = if (status == "failed") MessageDeliveryStatus.FAILED else MessageDeliveryStatus.SENDING,
        replyTo = replyTo
    )

// ==================== VOICE & VIDEO MESSAGE METHODS ====================

private val voiceVideoApi: VoiceVideoApiService = apiClient.voiceVideoApi()

private suspend fun <R, T> unwrapVoiceVideo(
    fallbackError: String,
    extract: (R) -> T?,
    call: suspend () -> retrofit2.Response<R>
): Result<T> = executeRequest {
    val response = call()
    val body = response.body()
    val data = body?.let(extract)
    if (response.isSuccessful && data != null) {
        Result.success(data)
    } else {
        Result.failure(Exception(parseErrorMessage(response, fallbackError)))
    }
}

// Voice Message operations
suspend fun sendVoiceMessage(
    matchId: String,
    audioUrl: String,
    duration: Double,
    fileSize: Long,
    mimeType: String,
    waveformUrl: String? = null,
    bitrate: Int = 64000,
    sampleRate: Int = 16000,
    isEphemeral: Boolean = false,
    ephemeralDuration: Int? = null
): Result<VoiceMessage> =
    unwrapVoiceVideo("Failed to send voice message", { it.message }) {
        voiceVideoApi.sendVoiceMessage(
            SendVoiceMessageRequest(
                matchId = matchId,
                audioUrl = audioUrl,
                duration = duration,
                waveformUrl = waveformUrl,
                fileSize = fileSize,
                mimeType = mimeType,
                bitrate = bitrate,
                sampleRate = sampleRate,
                isEphemeral = isEphemeral,
                ephemeralDuration = ephemeralDuration
            )
        )
    }

suspend fun getVoiceMessages(
    matchId: String,
    limit: Int = 50,
    before: String? = null
): Result<List<VoiceMessage>> =
    unwrapVoiceVideo("Failed to load voice messages", { it.messages }) {
        voiceVideoApi.getVoiceMessages(matchId, limit, before)
    }

suspend fun markVoiceMessageViewed(messageId: String): Result<Unit> =
    safeUnitCall("Failed to mark voice message viewed") {
        voiceVideoApi.markVoiceMessageViewed(messageId)
    }

// Video Message operations
suspend fun sendVideoMessage(
    matchId: String,
    videoUrl: String,
    thumbnailUrl: String,
    duration: Double,
    fileSize: Long,
    mimeType: String,
    width: Int,
    height: Int,
    previewUrl: String? = null,
    codec: String = "h264",
    hasAudio: Boolean = true,
    isEphemeral: Boolean = false,
    ephemeralDuration: Int? = null
): Result<VideoMessage> =
    unwrapVoiceVideo("Failed to send video message", { it.message }) {
        voiceVideoApi.sendVideoMessage(
            SendVideoMessageRequest(
                matchId = matchId,
                videoUrl = videoUrl,
                thumbnailUrl = thumbnailUrl,
                duration = duration,
                fileSize = fileSize,
                mimeType = mimeType,
                width = width,
                height = height,
                previewUrl = previewUrl,
                codec = codec,
                hasAudio = hasAudio,
                isEphemeral = isEphemeral,
                ephemeralDuration = ephemeralDuration
            )
        )
    }

suspend fun getVideoMessages(
    matchId: String,
    limit: Int = 50,
    before: String? = null
): Result<List<VideoMessage>> =
    unwrapVoiceVideo("Failed to load video messages", { it.messages }) {
        voiceVideoApi.getVideoMessages(matchId, limit, before)
    }

suspend fun markVideoMessageViewed(messageId: String): Result<Unit> =
    safeUnitCall("Failed to mark video message viewed") {
        voiceVideoApi.markVideoMessageViewed(messageId)
    }

// Reaction operations for voice/video messages
suspend fun addVoiceVideoReaction(
    messageId: String,
    messageType: String,
    reactionType: String
): Result<Unit> =
    safeUnitCall("Failed to add reaction") {
        voiceVideoApi.addReaction(
            messageId,
            ReactionRequest(messageType, reactionType)
        )
    }

suspend fun removeVoiceVideoReaction(
    messageId: String,
    messageType: String,
    reactionType: String
): Result<Unit> =
    safeUnitCall("Failed to remove reaction") {
        voiceVideoApi.removeReaction(
            messageId,
            ReactionRequest(messageType, reactionType)
        )
    }

// Reply operations
suspend fun replyToVoiceVideoMessage(
    messageId: String,
    messageType: String,
    content: String
): Result<String> =
    unwrapVoiceVideo("Failed to reply", { it.replyId }) {
        voiceVideoApi.replyToMessage(
            messageId,
            ReplyRequest(messageType, content)
        )
    }

// ==================== CALL OPERATIONS ====================

suspend fun initiateCall(
    type: String = "voice",
    participantUids: List<String>,
    matchId: String? = null,
    groupId: String? = null
): Result<CallSession> =
    unwrapVoiceVideo("Failed to initiate call", { it.session }) {
        voiceVideoApi.initiateCall(
            InitiateCallRequest(type, participantUids, matchId, groupId)
        )
    }

suspend fun answerCall(sessionId: String, accepted: Boolean): Result<CallSession> =
    unwrapVoiceVideo("Failed to answer call", { it.session }) {
        voiceVideoApi.answerCall(sessionId, AnswerCallRequest(accepted))
    }

suspend fun endCall(sessionId: String, reason: String? = null): Result<Unit> =
    safeUnitCall("Failed to end call") {
        voiceVideoApi.endCall(sessionId, EndCallRequest(reason))
    }

suspend fun getCallSession(sessionId: String): Result<CallSessionResponse> =
    unwrapVoiceVideo("Failed to get call session", { it }) {
        voiceVideoApi.getCallSession(sessionId)
    }

suspend fun updateCallQuality(
    sessionId: String,
    avgBitrate: Double? = null,
    avgLatency: Double? = null
): Result<Unit> =
    safeUnitCall("Failed to update call quality") {
        voiceVideoApi.updateCallQuality(
            sessionId,
            CallQualityRequest(avgBitrate, avgLatency)
        )
    }

// ==================== TRANSCRIPTION ====================

suspend fun requestTranscription(
    messageId: String,
    messageType: String,
    language: String? = null
): Result<TranscriptionJob> =
    unwrapVoiceVideo("Failed to request transcription", { it.job }) {
        voiceVideoApi.requestTranscription(
            messageId,
            TranscriptionRequest(messageType, language)
        )
    }

suspend fun getTranscription(messageId: String): Result<TranscriptionJob> =
    unwrapVoiceVideo("Failed to load transcription", { it.job }) {
        voiceVideoApi.getTranscription(messageId)
    }

// ==================== TRANSLATION ====================

suspend fun requestTranslation(
    messageId: String,
    messageType: String,
    targetLanguage: String = "en"
): Result<TranslationJob> =
    unwrapVoiceVideo("Failed to request translation", { it.job }) {
        voiceVideoApi.requestTranslation(
            messageId,
            TranslationRequest(messageType, null, targetLanguage)
        )
    }

suspend fun getTranslations(messageId: String): Result<List<TranslationJob>> =
    unwrapVoiceVideo("Failed to load translations", { it.translations }) {
        voiceVideoApi.getTranslations(messageId)
    }

// ==================== SETTINGS ====================

suspend fun getVoiceVideoSettings(): Result<VoiceVideoSettings> =
    unwrapVoiceVideo("Failed to get settings", { it.settings }) {
        voiceVideoApi.getSettings()
    }

suspend fun updateVoiceVideoSettings(
    autoPlayVoice: Boolean? = null,
    autoPlayVideo: Boolean? = null,
    transcriptionEnabled: Boolean? = null,
    translationEnabled: Boolean? = null,
    quality: String? = null
): Result<VoiceVideoSettings> =
    unwrapVoiceVideo("Failed to update settings", { it.settings }) {
        voiceVideoApi.updateSettings(
            UpdateSettingsRequest(
                autoPlayVoice = autoPlayVoice,
                autoPlayVideo = autoPlayVideo,
                transcriptionEnabled = transcriptionEnabled,
                translationEnabled = translationEnabled,
                quality = quality
            )
        )
    }
}
