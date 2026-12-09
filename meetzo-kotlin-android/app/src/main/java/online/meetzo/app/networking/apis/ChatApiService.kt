@file:OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)

package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNames
import okhttp3.MultipartBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.Multipart
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Part
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Chat REST & Advanced Chat API endpoints matching `meetzo-server/src/server/api.ts`,
 * `advancedChat.ts`, `ecosystem.ts`, and `calls.ts`.
 * Real-time messaging, history, typing, receipts, and WebRTC signaling run over `/chat` WebSocket.
 */
interface ChatApiService {

    @Multipart
    @POST("api/chat/upload")
    suspend fun uploadChatMedia(@Part file: MultipartBody.Part): Response<ChatUploadResponse>

    @POST("api/chat/reactions")
    @Headers("Content-Type: application/json")
    suspend fun addReaction(@Body request: ChatReactionRequest): Response<OkResponse>

    @DELETE("api/chat/reactions")
    @Headers("Content-Type: application/json")
    suspend fun removeReaction(
        @Query("message_id") messageId: String,
        @Query("emoji") emoji: String
    ): Response<OkResponse>

    @POST("api/chat/replies")
    @Headers("Content-Type: application/json")
    suspend fun createReply(@Body request: ChatReplyRequest): Response<OkResponse>

    @GET("api/chat/reactions")
    @Headers("Content-Type: application/json")
    suspend fun getReactions(@Query("message_id") messageId: String): Response<JsonElement>

    @GET("api/chat/replies")
    @Headers("Content-Type: application/json")
    suspend fun getReplies(
        @Query("parent_message_id") parentMessageId: String,
        @Query("match_id") matchId: String
    ): Response<JsonElement>

    @PUT("api/chat/messages/{messageId}/edit")
    @Headers("Content-Type: application/json")
    suspend fun editMessage(
        @Path("messageId") messageId: String,
        @Body request: EditMessageRequest
    ): Response<OkResponse>

    @GET("api/chat/messages/{messageId}/edits")
    @Headers("Content-Type: application/json")
    suspend fun getMessageEdits(
        @Path("messageId") messageId: String,
        @Query("message_id") messageIdQuery: String = messageId
    ): Response<JsonElement>

    @POST("api/chat/read-receipts")
    @Headers("Content-Type: application/json")
    suspend fun sendReadReceipts(@Body request: ReadReceiptsRequest): Response<OkResponse>

    @GET("api/chat/read-receipts")
    @Headers("Content-Type: application/json")
    suspend fun getReadReceipts(@Query("message_id") messageId: String): Response<JsonElement>

    @GET("api/chat/pinned")
    @Headers("Content-Type: application/json")
    suspend fun getPinnedMessages(@Query("match_id") matchId: String): Response<PinnedMessagesResponse>

    @POST("api/chat/pinned")
    @Headers("Content-Type: application/json")
    suspend fun pinMessage(@Body request: PinMessageRequest): Response<OkResponse>

    @DELETE("api/chat/pinned")
    @Headers("Content-Type: application/json")
    suspend fun unpinMessage(
        @Query("match_id") matchId: String,
        @Query("message_id") messageId: String
    ): Response<OkResponse>

    @GET("api/chat/search")
    @Headers("Content-Type: application/json")
    suspend fun searchMessages(
        @Query("match_id") matchId: String,
        @Query("q") query: String
    ): Response<SearchMessagesResponse>

    @GET("api/chat/disappearing")
    @Headers("Content-Type: application/json")
    suspend fun getDisappearingSetting(@Query("match_id") matchId: String): Response<DisappearingConfigResponse>

    @PUT("api/chat/disappearing")
    @Headers("Content-Type: application/json")
    suspend fun setDisappearingSetting(@Body request: DisappearingConfigRequest): Response<OkResponse>

    @GET("api/chat/folders")
    @Headers("Content-Type: application/json")
    suspend fun getFolders(): Response<ChatFoldersResponse>

    @POST("api/chat/folders")
    @Headers("Content-Type: application/json")
    suspend fun createFolder(@Body request: CreateChatFolderRequest): Response<ChatFolderResponse>

    @DELETE("api/chat/folders/{folderId}")
    @Headers("Content-Type: application/json")
    suspend fun deleteFolder(@Path("folderId") folderId: String): Response<OkResponse>

    @PUT("api/chat/folders/{folderId}")
    @Headers("Content-Type: application/json")
    suspend fun updateFolder(
        @Path("folderId") folderId: String,
        @Body request: JsonElement
    ): Response<OkResponse>

    @POST("api/chat/folders/{folderId}/matches")
    @Headers("Content-Type: application/json")
    suspend fun addMatchToFolder(
        @Path("folderId") folderId: String,
        @Body request: FolderMatchRequest
    ): Response<OkResponse>

    @DELETE("api/chat/folders/{folderId}/matches")
    @Headers("Content-Type: application/json")
    suspend fun removeMatchFromFolder(
        @Path("folderId") folderId: String,
        @Query("match_id") matchId: String
    ): Response<OkResponse>

    @GET("api/chat/themes")
    @Headers("Content-Type: application/json")
    suspend fun getChatThemes(@Query("match_id") matchId: String? = null): Response<ChatThemesResponse>

    @POST("api/chat/themes")
    @Headers("Content-Type: application/json")
    suspend fun setChatTheme(@Body request: SetChatThemeRequest): Response<OkResponse>

    @DELETE("api/chat/themes/{themeId}")
    @Headers("Content-Type: application/json")
    suspend fun deleteChatTheme(@Path("themeId") themeId: String): Response<OkResponse>

    @PUT("api/chat/voice-metadata")
    @Headers("Content-Type: application/json")
    suspend fun updateVoiceMetadata(@Body request: JsonElement): Response<OkResponse>

    @GET("api/chat/voice-metadata")
    @Headers("Content-Type: application/json")
    suspend fun getVoiceMetadata(@Query("message_id") messageId: String): Response<JsonElement>

    @GET("api/chat/scheduled")
    @Headers("Content-Type: application/json")
    suspend fun getScheduledMessages(@Query("matchId") matchId: String? = null): Response<List<ScheduledMessageItem>>

    @POST("api/chat/scheduled")
    @Headers("Content-Type: application/json")
    suspend fun scheduleMessage(@Body request: ScheduleMessageRequest): Response<ScheduledMessageResponse>

    @DELETE("api/chat/scheduled/{id}")
    @Headers("Content-Type: application/json")
    suspend fun cancelScheduledMessage(@Path("id") id: String): Response<OkResponse>

    @POST("api/chat/translate")
    @Headers("Content-Type: application/json")
    suspend fun translateMessage(@Body request: TranslateMessageRequest): Response<TranslateMessageResponse>

    @POST("api/chat/transcribe")
    @Headers("Content-Type: application/json")
    suspend fun transcribeVoiceNote(@Body request: TranscribeVoiceRequest): Response<TranscribeVoiceResponse>

    @POST("api/chat/exports")
    @Headers("Content-Type: application/json")
    suspend fun exportChat(@Body request: ExportChatRequest): Response<ChatExportResponse>

    @GET("api/chat/exports/{exportId}")
    @Headers("Content-Type: application/json")
    suspend fun getChatExportStatus(@Path("exportId") exportId: String): Response<JsonElement>

    @GET("api/calls/ice-servers")
    @Headers("Content-Type: application/json")
    suspend fun getIceServers(): Response<IceServersResponse>

    @POST("api/push")
    @Headers("Content-Type: application/json")
    suspend fun sendPushNudge(@Body request: PushNudgeRequest): Response<OkResponse>
}

@Serializable
data class ChatUploadResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("url") val url: String = "",
    @SerialName("key") val key: String = "",
    @SerialName("size") val size: Long = 0,
    @SerialName("contentType") val contentType: String? = null
)

@Serializable
data class ChatReactionRequest(
    @SerialName("messageId") val messageId: String,
    @SerialName("emoji") val emoji: String
)

@Serializable
data class ChatReplyRequest(
    @SerialName("parentMessageId") val parentMessageId: String,
    @SerialName("content") val content: String,
    @SerialName("matchId") val matchId: String
)

@Serializable
data class EditMessageRequest(
    @SerialName("messageId") val messageId: String,
    @SerialName("newContent") val newContent: String,
    @SerialName("editReason") val editReason: String? = null
)

@Serializable
data class ReadReceiptsRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("messageIds") val messageIds: List<String> = emptyList(),
    @SerialName("readUpToMessageId") val readUpToMessageId: String? = null
)

@Serializable
data class PinMessageRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("messageId") val messageId: String,
    @SerialName("expiresAt") val expiresAt: String? = null
)

@Serializable
data class PinnedMessageItem(
    @SerialName("id") val id: String = "",
    @JsonNames("match_id") @SerialName("matchId") val matchId: String = "",
    @JsonNames("message_id") @SerialName("messageId") val messageId: String = "",
    @SerialName("content") val content: String = "",
    @JsonNames("pinned_by_uid") @SerialName("pinnedBy") val pinnedBy: String? = null,
    @JsonNames("pinned_at") @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class PinnedMessagesResponse(
    @SerialName("pinned") val pinned: List<PinnedMessageItem> = emptyList()
)

@Serializable
data class SearchMessageResult(
    @JsonNames("message_id") @SerialName("id") val id: String = "",
    @JsonNames("match_id") @SerialName("matchId") val matchId: String = "",
    @JsonNames("sender_uid") @SerialName("senderUid") val senderUid: String = "",
    @SerialName("content") val content: String = "",
    @JsonNames("created_at") @SerialName("timestamp") val timestamp: String = ""
)

@Serializable
data class SearchMessagesResponse(
    @SerialName("results") val results: List<SearchMessageResult> = emptyList(),
    @SerialName("messages") val messages: List<SearchMessageResult> = emptyList(),
    @SerialName("total") val total: Int = 0
) {
    val resolvedResults: List<SearchMessageResult> get() = results.ifEmpty { messages }
}

@Serializable
data class DisappearingConfigResponse(
    @SerialName("enabled") val enabled: Boolean = false,
    @SerialName("durationSeconds") val durationSeconds: Int = 86400
)

@Serializable
data class DisappearingConfigRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("enabled") val enabled: Boolean,
    @SerialName("durationSeconds") val durationSeconds: Int = 86400
)

@Serializable
data class ChatFolder(
    @SerialName("id") val id: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("color") val color: String? = null,
    @SerialName("icon") val icon: String? = null,
    @SerialName("matchIds") val matchIds: List<String> = emptyList()
)

@Serializable
data class ChatFoldersResponse(
    @SerialName("folders") val folders: List<ChatFolder> = emptyList()
)

@Serializable
data class CreateChatFolderRequest(
    @SerialName("name") val name: String,
    @SerialName("color") val color: String? = null,
    @SerialName("icon") val icon: String? = null
)

@Serializable
data class ChatFolderResponse(
    @SerialName("folder") val folder: ChatFolder? = null
)

@Serializable
data class FolderMatchRequest(
    @SerialName("matchId") val matchId: String
)

@Serializable
data class ChatTheme(
    @SerialName("id") val id: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("primaryColor") val primaryColor: String? = null,
    @SerialName("backgroundColor") val backgroundColor: String? = null
)

@Serializable
data class ChatThemesResponse(
    @SerialName("themes") val themes: List<ChatTheme> = emptyList()
)

@Serializable
data class SetChatThemeRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("themeId") val themeId: String,
    @SerialName("themeName") val themeName: String = themeId
)

@Serializable
data class ScheduledMessageItem(
    @SerialName("id") val id: String = "",
    @SerialName("recipient_uid") val recipientUid: String = "",
    @SerialName("match_id") val matchId: String = "",
    @SerialName("content") val content: String = "",
    @SerialName("deliver_at") val deliverAt: String = "",
    @SerialName("status") val status: String = "pending",
    @SerialName("created_at") val createdAt: String = ""
)

@Serializable
data class ScheduledMessagesResponse(
    @SerialName("items") val items: List<ScheduledMessageItem> = emptyList(),
    @SerialName("scheduled") val scheduled: List<ScheduledMessageItem> = emptyList()
) {
    val allItems: List<ScheduledMessageItem> get() = if (items.isNotEmpty()) items else scheduled
}

@Serializable
data class ScheduleMessageRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("recipientUid") val recipientUid: String,
    @SerialName("content") val content: String,
    @SerialName("deliverAt") val deliverAt: String
)

@Serializable
data class ScheduledMessageResponse(
    @SerialName("item") val item: ScheduledMessageItem? = null,
    @SerialName("id") val id: String? = null
)

@Serializable
data class TranslateMessageRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("text") val text: String,
    @SerialName("targetLanguage") val targetLanguage: String = "en"
)

@Serializable
data class TranslateMessageResponse(
    @SerialName("translatedText") val translatedText: String = "",
    @SerialName("sourceLanguage") val sourceLanguage: String? = null
)

@Serializable
data class TranscribeVoiceRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("audioBase64") val audioBase64: String,
    @SerialName("mimeType") val mimeType: String = "audio/mp4",
    @SerialName("languageCode") val languageCode: String = "en"
)

@Serializable
data class TranscribeVoiceResponse(
    @SerialName("transcript") val transcript: String = ""
)

@Serializable
data class ExportChatRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("format") val format: String = "json"
)

@Serializable
data class ChatExportResponse(
    @SerialName("exportId") val exportId: String = "",
    @SerialName("downloadUrl") val downloadUrl: String? = null
)

@Serializable
data class IceServerConfig(
    @SerialName("urls") val urls: kotlinx.serialization.json.JsonElement,
    @SerialName("username") val username: String? = null,
    @SerialName("credential") val credential: String? = null
)

@Serializable
data class IceServersResponse(
    @SerialName("iceServers") val iceServers: List<IceServerConfig> = emptyList()
)

@Serializable
data class PushNudgeRequest(
    @SerialName("toUid") val toUid: String,
    @SerialName("kind") val kind: String = "chat",
    @SerialName("matchId") val matchId: String? = null,
    @SerialName("name") val name: String? = null
)
