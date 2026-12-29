package online.meetzo.app.socket

import android.util.Log
import kotlinx.coroutines.*
import kotlinx.coroutines.flow.MutableSharedFlow
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.SharedFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asSharedFlow
import kotlinx.coroutines.flow.asStateFlow
import okhttp3.*
import online.meetzo.app.BuildConfig
import online.meetzo.app.MeetzoApplication
import online.meetzo.app.model.ChatMessage
import online.meetzo.app.model.MessageDeliveryStatus
import online.meetzo.app.networking.ApiClient
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.TimeUnit
import kotlin.math.min
import kotlin.math.pow

/**
 * Real-time WebSocket manager matching `meetzo-server/src/server/chat.ts`.
 */
class ChatSocketManager private constructor() {
    companion object {
        const val TAG = "ChatSocketManager"
        private const val DEFAULT_SOCKET_URL = "wss://api.meetzo.online/chat"

        @Volatile
        private var INSTANCE: ChatSocketManager? = null

        fun getInstance(): ChatSocketManager {
            return INSTANCE ?: synchronized(this) {
                INSTANCE ?: ChatSocketManager().also { INSTANCE = it }
            }
        }
    }

    sealed interface ChatSocketEvent {
        data class NewMessage(val message: ChatMessage) : ChatSocketEvent
        data class History(val requestId: String, val matchId: String, val messages: List<ChatMessage>) : ChatSocketEvent
        data class MessageSent(val matchId: String, val messageId: String) : ChatSocketEvent
        data class MessageDelivered(val matchId: String, val messageId: String) : ChatSocketEvent
        data class MessageError(val matchId: String, val messageId: String, val error: String) : ChatSocketEvent
        data class PartnerTyping(val matchId: String, val fromUid: String, val typing: Boolean) : ChatSocketEvent
        data class MessagesRead(val matchId: String, val byUid: String, val messageIds: List<String>) : ChatSocketEvent
        data class MessageReaction(val matchId: String, val byUid: String, val messageId: String, val emoji: String?) : ChatSocketEvent
        data class MessageUpdated(val matchId: String, val byUid: String, val messageId: String, val content: String) : ChatSocketEvent
        data class MessageDeleted(val matchId: String, val byUid: String?, val messageId: String, val expired: Boolean = false) : ChatSocketEvent
        data class MessageRetentionChanged(val matchId: String) : ChatSocketEvent
        data class NotificationEvent(val event: String, val unreadCount: Int?) : ChatSocketEvent
        data class WebRtcSignal(val matchId: String, val fromUid: String, val type: String, val data: JSONObject) : ChatSocketEvent
    }

    private val socketUrl: String = BuildConfig.SOCKET_URL.ifBlank { DEFAULT_SOCKET_URL }
    private val scope = CoroutineScope(Dispatchers.IO + SupervisorJob())

    private var webSocket: WebSocket? = null
    private var okHttpClient: OkHttpClient? = null
    @Volatile private var currentUid: String? = null
    private var tokenProvider: (() -> String)? = null

    private val _isConnected = MutableStateFlow(false)
    val isConnected: StateFlow<Boolean> = _isConnected.asStateFlow()

    private val _isAuthenticated = MutableStateFlow(false)
    val isAuthenticated: StateFlow<Boolean> = _isAuthenticated.asStateFlow()
    val authenticatedUid: String?
        get() = currentUid.takeIf { _isAuthenticated.value }

    private val _onlineUsers = MutableStateFlow<Map<String, Boolean>>(emptyMap())
    val onlineUsers: StateFlow<Map<String, Boolean>> = _onlineUsers.asStateFlow()

    private val _lastSeenUsers = MutableStateFlow<Map<String, String>>(emptyMap())
    val lastSeenUsers: StateFlow<Map<String, String>> = _lastSeenUsers.asStateFlow()

    private val _events = MutableSharedFlow<ChatSocketEvent>(extraBufferCapacity = 64)
    val events: SharedFlow<ChatSocketEvent> = _events.asSharedFlow()

    private val messageListeners = ConcurrentHashMap<String, (ChatMessage) -> Unit>()
    private val connectionListeners = mutableListOf<(Boolean) -> Unit>()
    private val pendingActions = mutableListOf<SocketAction>()

    private var reconnectJob: Job? = null
    @Volatile private var connectionGeneration = 0L
    private var shouldReconnect = true
    private var reconnectAttempt = 0
    private var authRetryCount = 0
    private val maxReconnectDelayMs = 30_000L

    private val messageResolvers = ConcurrentHashMap<String, CompletableDeferred<Result<String>>>()
    private val historyResolvers = ConcurrentHashMap<String, CompletableDeferred<List<ChatMessage>?>>()

    data class SocketAction(
        val event: String,
        val payload: JSONObject
    )

    private val client: OkHttpClient
        get() = okHttpClient ?: OkHttpClient.Builder()
            .connectTimeout(30, TimeUnit.SECONDS)
            .readTimeout(30, TimeUnit.SECONDS)
            .writeTimeout(30, TimeUnit.SECONDS)
            .pingInterval(25, TimeUnit.SECONDS)
            .build().also { okHttpClient = it }

    fun connect(uid: String, getToken: () -> String) {
        val accountChanged = currentUid != null && currentUid != uid
        if (accountChanged) {
            connectionGeneration++
            failPendingRequests("Account changed")
            synchronized(pendingActions) { pendingActions.clear() }
            val previousSocket = webSocket
            webSocket = null
            _isConnected.value = false
            _isAuthenticated.value = false
            synchronized(connectionListeners) {
                connectionListeners.forEach { it(false) }
            }
            previousSocket?.close(1000, "Account changed")
        }
        currentUid = uid
        tokenProvider = getToken
        shouldReconnect = true

        if (webSocket != null) {
            return
        }
        reconnectJob?.cancel()
        val generation = ++connectionGeneration
        scope.launch {
            if (currentUid != uid || generation != connectionGeneration) return@launch
            val freshToken = runCatching {
                ApiClient.getInstance(MeetzoApplication.getInstance()).getValidAccessToken()
            }.getOrNull()?.takeIf { it.isNotBlank() } ?: getToken()
            if (freshToken.isBlank()) return@launch
            if (currentUid != uid || generation != connectionGeneration) return@launch
            openWebSocket(freshToken, uid, generation)
        }
    }

    private fun openWebSocket(token: String, expectedUid: String, generation: Long) {
        if (webSocket != null || currentUid != expectedUid || generation != connectionGeneration) return
        val request = Request.Builder()
            .url(socketUrl)
            .addHeader("Authorization", "Bearer $token")
            .addHeader("x-meetzo-platform", "android")
            .addHeader("Origin", "https://localhost")
            .build()

        val newSocket = client.newWebSocket(request, object : WebSocketListener() {
            override fun onOpen(webSocket: WebSocket, response: Response) {
                if (generation != connectionGeneration || currentUid != expectedUid) {
                    webSocket.close(1000, "Connection superseded")
                    return
                }
                Log.d(TAG, "WebSocket connected")
                _isConnected.value = true
                reconnectAttempt = 0
                synchronized(connectionListeners) {
                    connectionListeners.forEach { it(true) }
                }

                val currentToken = tokenProvider?.invoke()?.takeIf { it.isNotBlank() } ?: token
                val authPayload = JSONObject().apply {
                    put("idToken", currentToken)
                }
                sendDirectTo(webSocket, "authenticate", authPayload)
            }

            override fun onMessage(webSocket: WebSocket, text: String) {
                if (generation != connectionGeneration || currentUid != expectedUid) return
                handleMessage(text)
            }

            override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
                webSocket.close(1000, null)
            }

            override fun onClosed(webSocket: WebSocket, code: Int, reason: String) {
                if (generation != connectionGeneration) return
                _isConnected.value = false
                _isAuthenticated.value = false
                failPendingRequests("Chat connection closed")
                this@ChatSocketManager.webSocket = null
                synchronized(connectionListeners) {
                    connectionListeners.forEach { it(false) }
                }
                if (code == 4003 && reason == "account_suspended") {
                    shouldReconnect = false
                    ApiClient.getInstance(MeetzoApplication.getInstance()).invalidateSession()
                } else if (shouldReconnect && code != 1000) {
                    scheduleReconnect()
                }
            }

            override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
                if (generation != connectionGeneration) return
                Log.e(TAG, "WebSocket failure: ${t.message}")
                _isConnected.value = false
                _isAuthenticated.value = false
                failPendingRequests("Chat connection failed")
                this@ChatSocketManager.webSocket = null
                synchronized(connectionListeners) {
                    connectionListeners.forEach { it(false) }
                }
                if (shouldReconnect) {
                    scheduleReconnect()
                }
            }
        })
        if (generation == connectionGeneration && currentUid == expectedUid && webSocket == null) {
            webSocket = newSocket
        } else {
            newSocket.close(1000, "Connection superseded")
        }
    }

    private fun scheduleReconnect() {
        val uid = currentUid ?: return
        val provider = tokenProvider ?: return
        if (reconnectJob?.isActive == true) return
        reconnectAttempt++
        val delayMs = min(maxReconnectDelayMs, (1000.0 * 2.0.pow(min(reconnectAttempt, 5))).toLong())
        reconnectJob = scope.launch {
            delay(delayMs)
            if (shouldReconnect) {
                connect(uid, provider)
            }
        }
    }

    private fun handleMessage(message: String) {
        try {
            val json = JSONObject(message)
            val event = json.optString("event")
            val payload = json.optJSONObject("payload") ?: JSONObject()

            when (event) {
                "authenticated" -> {
                    _isAuthenticated.value = true
                    reconnectAttempt = 0
                    authRetryCount = 0
                    flushPendingActions()
                }
                "auth_error" -> {
                    val authError = payload.optString("message")
                    Log.w(TAG, "WebSocket auth error: $authError")
                    if (authError == "account_suspended") {
                        shouldReconnect = false
                        ApiClient.getInstance(MeetzoApplication.getInstance()).invalidateSession()
                        webSocket?.close(1000, "account_suspended")
                        return
                    }
                    _isAuthenticated.value = false
                    _isConnected.value = false
                    failPendingRequests("Chat authentication expired")
                    this@ChatSocketManager.webSocket?.close(1000, "reauth")
                    this@ChatSocketManager.webSocket = null
                    val uid = currentUid
                    val provider = tokenProvider
                    if (authRetryCount < 2 && uid != null && provider != null) {
                        authRetryCount++
                        val retryGeneration = ++connectionGeneration
                        scope.launch {
                            val refreshed = runCatching {
                                ApiClient.getInstance(MeetzoApplication.getInstance()).refreshAccessToken()
                            }.getOrNull()
                            if (currentUid != uid || retryGeneration != connectionGeneration) return@launch
                            if (!refreshed.isNullOrBlank() && shouldReconnect) {
                                openWebSocket(refreshed, uid, retryGeneration)
                            } else {
                                shouldReconnect = false
                            }
                        }
                    } else {
                        shouldReconnect = false
                    }
                }
                "ping" -> {
                    sendDirect("pong", JSONObject().put("t", payload.optLong("t", System.currentTimeMillis())))
                }
                "presence_status" -> {
                    val onlineObj = payload.optJSONObject("online")
                    if (onlineObj != null) {
                        val updated = _onlineUsers.value.toMutableMap()
                        val keys = onlineObj.keys()
                        while (keys.hasNext()) {
                            val key = keys.next()
                            updated[key] = onlineObj.optBoolean(key, false)
                        }
                        _onlineUsers.value = updated
                    }
                    val lastSeenObj = payload.optJSONObject("lastSeen")
                    if (lastSeenObj != null) {
                        val updatedSeen = _lastSeenUsers.value.toMutableMap()
                        val keys = lastSeenObj.keys()
                        while (keys.hasNext()) {
                            val key = keys.next()
                            val ts = lastSeenObj.optString(key)
                            if (ts.isNotBlank() && ts != "null") updatedSeen[key] = ts
                        }
                        _lastSeenUsers.value = updatedSeen
                    }
                }
                "presence_update" -> {
                    val uid = payload.optString("uid")
                    if (uid.isNotBlank()) {
                        val updated = _onlineUsers.value.toMutableMap()
                        updated[uid] = payload.optBoolean("online", false)
                        _onlineUsers.value = updated
                        val ts = payload.optString("lastSeenAt")
                        if (ts.isNotBlank() && ts != "null") {
                            val updatedSeen = _lastSeenUsers.value.toMutableMap()
                            updatedSeen[uid] = ts
                            _lastSeenUsers.value = updatedSeen
                        }
                    }
                }
                "history" -> {
                    val reqId = payload.optString("request_id")
                    val matchId = payload.optString("matchId")
                    val arr = payload.optJSONArray("messages") ?: JSONArray()
                    val parsed = (0 until arr.length()).mapNotNull { i ->
                        arr.optJSONObject(i)?.let { parseChatMessage(it, matchId) }
                    }
                    historyResolvers.remove(reqId)?.complete(parsed)
                    _events.tryEmit(ChatSocketEvent.History(reqId, matchId, parsed))
                }
                "new_message" -> {
                    val msg = parseChatMessage(payload)
                    if (msg != null) {
                        messageListeners.values.forEach { it(msg) }
                        _events.tryEmit(ChatSocketEvent.NewMessage(msg))
                    }
                }
                "message_sent" -> {
                    val msgId = payload.optString("messageId")
                    val matchId = payload.optString("matchId")
                    messageResolvers.remove(msgId)?.complete(Result.success(msgId))
                    _events.tryEmit(ChatSocketEvent.MessageSent(matchId, msgId))
                }
                "message_delivered" -> {
                    val msgId = payload.optString("messageId")
                    val matchId = payload.optString("matchId")
                    _events.tryEmit(ChatSocketEvent.MessageDelivered(matchId, msgId))
                }
                "message_error" -> {
                    val msgId = payload.optString("messageId")
                    val matchId = payload.optString("matchId")
                    val err = payload.optString("error", "send_failed")
                    messageResolvers.remove(msgId)?.complete(Result.failure(Exception(err)))
                    _events.tryEmit(ChatSocketEvent.MessageError(matchId, msgId, err))
                }
                "partner_typing" -> {
                    _events.tryEmit(
                        ChatSocketEvent.PartnerTyping(
                            matchId = payload.optString("matchId"),
                            fromUid = payload.optString("fromUid"),
                            typing = true
                        )
                    )
                }
                "partner_stop_typing" -> {
                    _events.tryEmit(
                        ChatSocketEvent.PartnerTyping(
                            matchId = payload.optString("matchId"),
                            fromUid = payload.optString("fromUid"),
                            typing = false
                        )
                    )
                }
                "messages_read" -> {
                    val arr = payload.optJSONArray("messageIds") ?: JSONArray()
                    val ids = (0 until arr.length()).mapNotNull { arr.optString(it).takeIf(String::isNotBlank) }
                    _events.tryEmit(
                        ChatSocketEvent.MessagesRead(
                            matchId = payload.optString("matchId"),
                            byUid = payload.optString("byUid"),
                            messageIds = ids
                        )
                    )
                }
                "message_reaction" -> {
                    val emoji = if (payload.isNull("emoji")) null else payload.optString("emoji").takeIf { it.isNotBlank() }
                    _events.tryEmit(
                        ChatSocketEvent.MessageReaction(
                            matchId = payload.optString("matchId"),
                            byUid = payload.optString("byUid"),
                            messageId = payload.optString("messageId"),
                            emoji = emoji
                        )
                    )
                }
                "message_updated" -> {
                    _events.tryEmit(
                        ChatSocketEvent.MessageUpdated(
                            matchId = payload.optString("matchId"),
                            byUid = payload.optString("byUid"),
                            messageId = payload.optString("messageId"),
                            content = payload.optString("content")
                        )
                    )
                }
                "message_deleted" -> {
                    _events.tryEmit(
                        ChatSocketEvent.MessageDeleted(
                            matchId = payload.optString("matchId"),
                            byUid = payload.optString("byUid").takeIf { it.isNotBlank() },
                            messageId = payload.optString("messageId"),
                            expired = payload.optBoolean("expired", false)
                        )
                    )
                }
                "message_retention_changed" -> {
                    _events.tryEmit(ChatSocketEvent.MessageRetentionChanged(payload.optString("matchId")))
                }
                "notification_created",
                "notification_read",
                "notifications_read_all",
                "notification_archived",
                "notification_deleted",
                "notifications_deleted_bulk",
                "notifications_deleted_all" -> {
                    val count = if (payload.has("unreadCount")) payload.optInt("unreadCount") else null
                    _events.tryEmit(ChatSocketEvent.NotificationEvent(event, count))
                }
                "webrtc_signal" -> {
                    _events.tryEmit(
                        ChatSocketEvent.WebRtcSignal(
                            matchId = payload.optString("matchId"),
                            fromUid = payload.optString("fromUid"),
                            type = payload.optString("type"),
                            data = payload.optJSONObject("data") ?: JSONObject()
                        )
                    )
                }
            }
        } catch (e: Exception) {
            Log.e(TAG, "Error handling WS message: ${e.message}")
        }
    }

    private fun parseChatMessage(payload: JSONObject, fallbackMatchId: String = ""): ChatMessage? {
        val id = payload.optString("id").ifBlank { payload.optString("messageId") }
        if (id.isBlank()) return null
        val matchId = payload.optString("matchId").ifBlank { fallbackMatchId }

        val deletedArr = payload.optJSONArray("deletedBy")
        val deletedBy = if (deletedArr != null) {
            (0 until deletedArr.length()).mapNotNull { i ->
                val raw = deletedArr.opt(i)
                when (raw) {
                    is String -> raw
                    is JSONObject -> raw.optString("uid").takeIf { it.isNotBlank() }
                    else -> null
                }
            }
        } else emptyList()

        val reactionsObj = payload.optJSONObject("reactions")
        val reactions = mutableMapOf<String, String>()
        if (reactionsObj != null) {
            val keys = reactionsObj.keys()
            while (keys.hasNext()) {
                val key = keys.next()
                reactions[key] = reactionsObj.optString(key)
            }
        }

        val replyTo = if (payload.isNull("replyTo")) null else payload.optString("replyTo").takeIf { it.isNotBlank() }

        val senderUid = payload.optString("senderUid")
        val readByArr = payload.optJSONArray("readBy")
        val hasRemoteReader = readByArr != null && (0 until readByArr.length()).any { idx ->
            val reader = readByArr.optString(idx)
            reader.isNotBlank() && reader != senderUid
        }
        val isRead = payload.optBoolean("read", false) || hasRemoteReader

        return ChatMessage(
            id = id,
            matchId = matchId,
            senderUid = senderUid,
            content = payload.optString("content"),
            timestamp = payload.optString("timestamp"),
            read = isRead,
            status = if (isRead) MessageDeliveryStatus.DELIVERED else MessageDeliveryStatus.SENT,
            edited = payload.optBoolean("edited", false),
            deletedBy = deletedBy,
            replyTo = replyTo,
            reactions = reactions
        )
    }

    private fun sendDirect(event: String, payload: JSONObject? = null): Boolean =
        sendDirectTo(webSocket, event, payload)

    private fun sendDirectTo(socket: WebSocket?, event: String, payload: JSONObject? = null): Boolean {
        if (socket == null) return false
        val frame = JSONObject().apply {
            put("event", event)
            put("payload", payload ?: JSONObject())
        }
        try {
            return socket.send(frame.toString())
        } catch (e: Exception) {
            Log.e(TAG, "WS send failed: ${e.message}")
            return false
        }
    }

    private fun failPendingRequests(reason: String) {
        messageResolvers.values.forEach { resolver ->
            resolver.complete(Result.failure(Exception(reason)))
        }
        messageResolvers.clear()
        historyResolvers.values.forEach { resolver -> resolver.complete(null) }
        historyResolvers.clear()
    }

    private fun sendRaw(event: String, payload: JSONObject? = null) {
        if (!_isAuthenticated.value || webSocket == null) {
            synchronized(pendingActions) {
                pendingActions.add(SocketAction(event, payload ?: JSONObject()))
            }
            return
        }
        sendDirect(event, payload)
    }

    private fun flushPendingActions() {
        val toSend: List<SocketAction>
        synchronized(pendingActions) {
            toSend = pendingActions.toList()
            pendingActions.clear()
        }
        toSend.forEach { sendDirect(it.event, it.payload) }
    }

    /** Null = transport failure; an empty list is authoritative server history. */
    suspend fun requestHistory(matchId: String, limit: Int = 100): List<ChatMessage>? = withContext(Dispatchers.IO) {
        if (!_isAuthenticated.value || webSocket == null) return@withContext null
        val requestId = UUID.randomUUID().toString()
        val deferred = CompletableDeferred<List<ChatMessage>?>()
        historyResolvers[requestId] = deferred
        try {
            val sent = sendDirect(
                "request_history",
                JSONObject().apply {
                    put("request_id", requestId)
                    put("matchId", matchId)
                    put("limit", limit)
                }
            )
            if (!sent) return@withContext null
            withTimeoutOrNull(10_000) { deferred.await() }
        } finally {
            historyResolvers.remove(requestId)
        }
    }

    suspend fun sendMessage(
        matchId: String,
        targetUid: String,
        content: String,
        replyTo: String? = null,
        clientMessageId: String? = null,
        expectedSenderUid: String? = null
    ): Result<String> = withContext(Dispatchers.IO) {
        val apiClient = ApiClient.getInstance(MeetzoApplication.getInstance())
        if (!apiClient.isProfileSetupComplete) {
            apiClient.notifyProfileSetupRequired()
            return@withContext Result.failure(Exception("Please complete your profile setup first."))
        }
        val socketAtSend = webSocket
        val generationAtSend = connectionGeneration
        if (!_isAuthenticated.value || socketAtSend == null ||
            (expectedSenderUid != null && authenticatedUid != expectedSenderUid)) {
            return@withContext Result.failure(Exception("Chat connection is not authenticated"))
        }
        val messageId = clientMessageId ?: "msg_${UUID.randomUUID().toString().replace("-", "").take(12)}_${System.currentTimeMillis()}"
        val payload = JSONObject().apply {
            put("matchId", matchId)
            put("targetUid", targetUid)
            put("content", content)
            put("messageId", messageId)
            replyTo?.let { put("replyTo", it) }
        }
        val deferred = CompletableDeferred<Result<String>>()
        messageResolvers[messageId] = deferred
        if (generationAtSend != connectionGeneration || socketAtSend !== webSocket ||
            !_isAuthenticated.value || (expectedSenderUid != null && authenticatedUid != expectedSenderUid) ||
            !sendDirectTo(socketAtSend, "send_message", payload)) {
            messageResolvers.remove(messageId)
            return@withContext Result.failure(Exception("Chat connection changed before sending"))
        }
        try {
            withTimeout(15_000) { deferred.await() }
        } catch (e: Exception) {
            messageResolvers.remove(messageId)
            Result.failure(e)
        }
    }

    fun sendTyping(matchId: String, targetUid: String) {
        if (!ApiClient.getInstance(MeetzoApplication.getInstance()).isProfileSetupComplete) return
        sendRaw("typing", JSONObject().apply {
            put("matchId", matchId)
            put("targetUid", targetUid)
        })
    }

    fun sendStopTyping(matchId: String, targetUid: String) {
        if (!ApiClient.getInstance(MeetzoApplication.getInstance()).isProfileSetupComplete) return
        sendRaw("stop_typing", JSONObject().apply {
            put("matchId", matchId)
            put("targetUid", targetUid)
        })
    }

    fun sendReadReceipt(matchId: String, targetUid: String, messageIds: List<String>) {
        if (!ApiClient.getInstance(MeetzoApplication.getInstance()).isProfileSetupComplete) return
        if (messageIds.isEmpty()) return
        sendRaw("message_read", JSONObject().apply {
            put("matchId", matchId)
            put("targetUid", targetUid)
            put("messageIds", JSONArray(messageIds))
        })
    }

    fun reactMessage(matchId: String, targetUid: String, messageId: String, emoji: String) {
        val apiClient = ApiClient.getInstance(MeetzoApplication.getInstance())
        if (!apiClient.isProfileSetupComplete) {
            apiClient.notifyProfileSetupRequired()
            return
        }
        sendRaw("react_message", JSONObject().apply {
            put("matchId", matchId)
            put("targetUid", targetUid)
            put("messageId", messageId)
            put("emoji", emoji)
        })
    }

    fun editMessage(matchId: String, targetUid: String, messageId: String, content: String) {
        val apiClient = ApiClient.getInstance(MeetzoApplication.getInstance())
        if (!apiClient.isProfileSetupComplete) {
            apiClient.notifyProfileSetupRequired()
            return
        }
        sendRaw("edit_message", JSONObject().apply {
            put("matchId", matchId)
            put("targetUid", targetUid)
            put("messageId", messageId)
            put("content", content)
        })
    }

    fun deleteMessage(matchId: String, targetUid: String, messageId: String) {
        val apiClient = ApiClient.getInstance(MeetzoApplication.getInstance())
        if (!apiClient.isProfileSetupComplete) {
            apiClient.notifyProfileSetupRequired()
            return
        }
        sendRaw("delete_message", JSONObject().apply {
            put("matchId", matchId)
            put("targetUid", targetUid)
            put("messageId", messageId)
        })
    }

    fun deleteForMe(matchId: String, messageId: String) {
        sendRaw("delete_for_me", JSONObject().apply {
            put("matchId", matchId)
            put("messageId", messageId)
        })
    }

    fun clearChat(matchId: String) {
        sendRaw("clear_chat", JSONObject().apply {
            put("matchId", matchId)
        })
    }

    fun requestPresence(uids: List<String>) {
        if (uids.isEmpty()) return
        sendRaw("presence_ping", JSONObject().apply {
            put("request_id", UUID.randomUUID().toString())
            put("uids", JSONArray(uids))
        })
    }

    fun sendWebRtcSignal(matchId: String, targetUid: String, type: String, data: JSONObject = JSONObject()) {
        sendRaw("webrtc_signal", JSONObject().apply {
            put("matchId", matchId)
            put("targetUid", targetUid)
            put("type", type)
            put("data", data)
        })
    }

    fun subscribeToMessages(matchId: String, listener: (ChatMessage) -> Unit) {
        messageListeners["match_$matchId"] = listener
    }

    fun unsubscribeFromMessages(matchId: String) {
        messageListeners.remove("match_$matchId")
    }

    fun addConnectionListener(listener: (Boolean) -> Unit) {
        synchronized(connectionListeners) {
            connectionListeners.add(listener)
        }
    }

    fun disconnect() {
        shouldReconnect = false
        reconnectJob?.cancel()
        connectionGeneration++
        failPendingRequests("Signed out")
        synchronized(pendingActions) { pendingActions.clear() }
        webSocket?.close(1000, "User disconnect")
        webSocket = null
        _isConnected.value = false
        _isAuthenticated.value = false
        synchronized(connectionListeners) {
            connectionListeners.forEach { it(false) }
        }
    }
}
