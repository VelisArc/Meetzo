@file:OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)

package online.meetzo.app.networking.models

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNames

/**
 * Voice & Video Message Data Models for Meetzo Android app.
 * Matches meetzo-server/src/server/voiceVideoMessages.ts interfaces.
 */

// ==================== VOICE MESSAGE MODELS ====================

@Serializable
data class VoiceMessage(
    @SerialName("id") val id: String = "",
    @SerialName("matchId") val matchId: String = "",
    @SerialName("senderUid") val senderUid: String = "",
    @SerialName("duration") val duration: Double = 0.0,
    @SerialName("audioUrl") val audioUrl: String = "",
    @SerialName("waveformUrl") val waveformUrl: String? = null,
    @SerialName("transcript") val transcript: String? = null,
    @SerialName("transcriptLanguage") val transcriptLanguage: String? = null,
    @SerialName("transcriptConfidence") val transcriptConfidence: Double? = null,
    @SerialName("translations") val translations: Map<String, String>? = null,
    @SerialName("fileSize") val fileSize: Long = 0,
    @SerialName("mimeType") val mimeType: String = "",
    @SerialName("bitrate") val bitrate: Int = 0,
    @SerialName("sampleRate") val sampleRate: Int = 0,
    @SerialName("channels") val channels: Int = 1,
    @SerialName("isEphemeral") val isEphemeral: Boolean = false,
    @SerialName("ephemeralDuration") val ephemeralDuration: Int? = null,
    @SerialName("viewedAt") val viewedAt: String? = null,
    @SerialName("viewedBy") val viewedBy: List<String> = emptyList(),
    @SerialName("reactions") val reactions: List<MessageReaction> = emptyList(),
    @SerialName("replies") val replies: List<String> = emptyList(),
    @SerialName("status") val status: String = "sent",
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("updatedAt") val updatedAt: String = ""
)

@Serializable
data class SendVoiceMessageRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("audioUrl") val audioUrl: String,
    @SerialName("duration") val duration: Double,
    @SerialName("waveformUrl") val waveformUrl: String? = null,
    @SerialName("fileSize") val fileSize: Long,
    @SerialName("mimeType") val mimeType: String,
    @SerialName("bitrate") val bitrate: Int = 64000,
    @SerialName("sampleRate") val sampleRate: Int = 16000,
    @SerialName("channels") val channels: Int = 1,
    @SerialName("encryptionKey") val encryptionKey: String? = null,
    @SerialName("iv") val iv: String? = null,
    @SerialName("isEphemeral") val isEphemeral: Boolean = false,
    @SerialName("ephemeralDuration") val ephemeralDuration: Int? = null,
    @SerialName("metadata") val metadata: Map<String, String>? = null
)

@Serializable
data class VoiceMessagesResponse(
    @SerialName("success") val success: Boolean = false,
    @SerialName("messages") val messages: List<VoiceMessage> = emptyList()
)

// ==================== VIDEO MESSAGE MODELS ====================

@Serializable
data class VideoMessage(
    @SerialName("id") val id: String = "",
    @SerialName("matchId") val matchId: String = "",
    @SerialName("senderUid") val senderUid: String = "",
    @SerialName("duration") val duration: Double = 0.0,
    @SerialName("videoUrl") val videoUrl: String = "",
    @SerialName("thumbnailUrl") val thumbnailUrl: String = "",
    @SerialName("previewUrl") val previewUrl: String? = null,
    @SerialName("transcript") val transcript: String? = null,
    @SerialName("transcriptLanguage") val transcriptLanguage: String? = null,
    @SerialName("transcriptConfidence") val transcriptConfidence: Double? = null,
    @SerialName("translations") val translations: Map<String, String>? = null,
    @SerialName("captions") val captions: List<Caption>? = null,
    @SerialName("fileSize") val fileSize: Long = 0,
    @SerialName("mimeType") val mimeType: String = "",
    @SerialName("width") val width: Int = 0,
    @SerialName("height") val height: Int = 0,
    @SerialName("bitrate") val bitrate: Int = 0,
    @SerialName("frameRate") val frameRate: Double = 0.0,
    @SerialName("codec") val codec: String = "",
    @SerialName("hasAudio") val hasAudio: Boolean = true,
    @SerialName("isEphemeral") val isEphemeral: Boolean = false,
    @SerialName("ephemeralDuration") val ephemeralDuration: Int? = null,
    @SerialName("viewedAt") val viewedAt: String? = null,
    @SerialName("viewedBy") val viewedBy: List<String> = emptyList(),
    @SerialName("reactions") val reactions: List<MessageReaction> = emptyList(),
    @SerialName("replies") val replies: List<String> = emptyList(),
    @SerialName("status") val status: String = "sent",
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("updatedAt") val updatedAt: String = ""
)

@Serializable
data class Caption(
    @SerialName("startTime") val startTime: Double = 0.0,
    @SerialName("endTime") val endTime: Double = 0.0,
    @SerialName("text") val text: String = "",
    @SerialName("language") val language: String = "en",
    @SerialName("confidence") val confidence: Double = 0.0
)

@Serializable
data class SendVideoMessageRequest(
    @SerialName("matchId") val matchId: String,
    @SerialName("videoUrl") val videoUrl: String,
    @SerialName("thumbnailUrl") val thumbnailUrl: String,
    @SerialName("previewUrl") val previewUrl: String? = null,
    @SerialName("duration") val duration: Double,
    @SerialName("fileSize") val fileSize: Long,
    @SerialName("mimeType") val mimeType: String,
    @SerialName("width") val width: Int,
    @SerialName("height") val height: Int,
    @SerialName("bitrate") val bitrate: Int = 1500000,
    @SerialName("frameRate") val frameRate: Double = 30.0,
    @SerialName("codec") val codec: String = "h264",
    @SerialName("hasAudio") val hasAudio: Boolean = true,
    @SerialName("encryptionKey") val encryptionKey: String? = null,
    @SerialName("iv") val iv: String? = null,
    @SerialName("isEphemeral") val isEphemeral: Boolean = false,
    @SerialName("ephemeralDuration") val ephemeralDuration: Int? = null,
    @SerialName("metadata") val metadata: Map<String, String>? = null
)

@Serializable
data class VideoMessagesResponse(
    @SerialName("success") val success: Boolean = false,
    @SerialName("messages") val messages: List<VideoMessage> = emptyList()
)

// ==================== REACTION MODELS ====================

@Serializable
data class MessageReaction(
    @SerialName("id") val id: String = "",
    @SerialName("userId") val userId: String = "",
    @SerialName("type") val type: String = "like",
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class ReactionRequest(
    @SerialName("messageType") val messageType: String,
    @SerialName("type") val type: String
)

// ==================== REPLY MODELS ====================

@Serializable
data class ReplyRequest(
    @SerialName("messageType") val messageType: String,
    @SerialName("content") val content: String
)

@Serializable
data class ReplyResponse(
    @SerialName("success") val success: Boolean = false,
    @SerialName("replyId") val replyId: String = ""
)

// ==================== CALL MODELS ====================

@Serializable
data class CallSession(
    @SerialName("id") val id: String = "",
    @SerialName("type") val type: String = "voice",
    @SerialName("initiatorUid") val initiatorUid: String = "",
    @SerialName("participants") val participants: List<CallParticipant> = emptyList(),
    @SerialName("matchId") val matchId: String? = null,
    @SerialName("groupId") val groupId: String? = null,
    @SerialName("status") val status: String = "ringing",
    @SerialName("signalingServer") val signalingServer: String = "",
    @SerialName("iceServers") val iceServers: List<RTCIceServer> = emptyList(),
    @SerialName("startedAt") val startedAt: String? = null,
    @SerialName("connectedAt") val connectedAt: String? = null,
    @SerialName("endedAt") val endedAt: String? = null,
    @SerialName("duration") val duration: Int = 0,
    @SerialName("recordingUrl") val recordingUrl: String? = null,
    @SerialName("recordingConsent") val recordingConsent: Boolean = false,
    @SerialName("quality") val quality: CallQuality = CallQuality(),
    @SerialName("endedReason") val endedReason: String? = null,
    @SerialName("metadata") val metadata: Map<String, String>? = null,
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("updatedAt") val updatedAt: String = ""
)

@Serializable
data class CallParticipant(
    @SerialName("uid") val uid: String = "",
    @SerialName("role") val role: String = "participant",
    @SerialName("status") val status: String = "invited",
    @SerialName("joinedAt") val joinedAt: String? = null,
    @SerialName("leftAt") val leftAt: String? = null,
    @SerialName("deviceInfo") val deviceInfo: DeviceInfo? = null,
    @SerialName("connectionQuality") val connectionQuality: String? = null,
    @SerialName("isScreenSharing") val isScreenSharing: Boolean = false,
    @SerialName("mediaConstraints") val mediaConstraints: MediaConstraints? = null
)

@Serializable
data class DeviceInfo(
    @SerialName("platform") val platform: String = "android",
    @SerialName("browser") val browser: String = "",
    @SerialName("version") val version: String = "",
    @SerialName("isMobile") val isMobile: Boolean = true,
    @SerialName("screenWidth") val screenWidth: Int = 0,
    @SerialName("screenHeight") val screenHeight: Int = 0,
    @SerialName("cpuCores") val cpuCores: Int = 0,
    @SerialName("memoryGB") val memoryGB: Double = 0.0
)

@Serializable
data class MediaConstraints(
    @SerialName("audio") val audio: Boolean = true,
    @SerialName("video") val video: Boolean = false,
    @SerialName("videoWidth") val videoWidth: Int? = null,
    @SerialName("videoHeight") val videoHeight: Int? = null,
    @SerialName("videoFrameRate") val videoFrameRate: Int? = null,
    @SerialName("audioBitrate") val audioBitrate: Int? = null,
    @SerialName("videoBitrate") val videoBitrate: Int? = null
)

@Serializable
data class RTCIceServer(
    @SerialName("urls") val urls: String,
    @SerialName("username") val username: String? = null,
    @SerialName("credential") val credential: String? = null,
    @SerialName("credentialType") val credentialType: String? = null
)

@Serializable
data class CallQuality(
    @SerialName("avgBitrate") val avgBitrate: Double = 0.0,
    @SerialName("avgLatency") val avgLatency: Double = 0.0,
    @SerialName("avgJitter") val avgJitter: Double = 0.0,
    @SerialName("packetLoss") val packetLoss: Double = 0.0,
    @SerialName("resolutionChanges") val resolutionChanges: Int = 0,
    @SerialName("reconnections") val reconnections: Int = 0,
    @SerialName("qualityScore") val qualityScore: Double = 0.0
)

@Serializable
data class InitiateCallRequest(
    @SerialName("type") val type: String = "voice",
    @SerialName("participantUids") val participantUids: List<String>,
    @SerialName("matchId") val matchId: String? = null,
    @SerialName("groupId") val groupId: String? = null,
    @SerialName("mediaConstraints") val mediaConstraints: MediaConstraints? = null
)

@Serializable
data class AnswerCallRequest(
    @SerialName("accepted") val accepted: Boolean
)

@Serializable
data class EndCallRequest(
    @SerialName("reason") val reason: String? = null
)

@Serializable
data class CallSessionResponse(
    @SerialName("success") val success: Boolean = false,
    @JsonNames("call") @SerialName("session") val session: CallSession? = null,
    @SerialName("participants") val participants: List<CallParticipant> = emptyList()
) {
    val call: CallSession? get() = session
}

@Serializable
data class CallQualityRequest(
    @SerialName("avgBitrate") val avgBitrate: Double? = null,
    @SerialName("avgLatency") val avgLatency: Double? = null,
    @SerialName("avgJitter") val avgJitter: Double? = null,
    @SerialName("packetLoss") val packetLoss: Double? = null,
    @SerialName("resolutionChanges") val resolutionChanges: Int? = null,
    @SerialName("reconnections") val reconnections: Int? = null
)

// ==================== TRANSCRIPTION MODELS ====================

@Serializable
data class TranscriptionJob(
    @SerialName("id") val id: String = "",
    @SerialName("messageId") val messageId: String = "",
    @SerialName("messageType") val messageType: String = "voice",
    @SerialName("status") val status: String = "pending",
    @SerialName("language") val language: String? = null,
    @SerialName("result") val result: TranscriptionResult? = null,
    @SerialName("error") val error: String? = null,
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("completedAt") val completedAt: String? = null
)

@Serializable
data class TranscriptionResult(
    @SerialName("text") val text: String = "",
    @SerialName("language") val language: String = "en",
    @SerialName("confidence") val confidence: Double = 0.0,
    @SerialName("words") val words: List<TranscriptionWord> = emptyList(),
    @SerialName("speakers") val speakers: List<TranscriptionSpeaker>? = null
)

@Serializable
data class TranscriptionWord(
    @SerialName("word") val word: String = "",
    @SerialName("startTime") val startTime: Double = 0.0,
    @SerialName("endTime") val endTime: Double = 0.0,
    @SerialName("confidence") val confidence: Double = 0.0,
    @SerialName("speakerId") val speakerId: String? = null
)

@Serializable
data class TranscriptionSpeaker(
    @SerialName("id") val id: String = "",
    @SerialName("label") val label: String = "",
    @SerialName("startTime") val startTime: Double = 0.0,
    @SerialName("endTime") val endTime: Double = 0.0
)

@Serializable
data class TranscriptionRequest(
    @SerialName("messageType") val messageType: String,
    @SerialName("language") val language: String? = null
)

@Serializable
data class TranslationRequest(
    @SerialName("messageType") val messageType: String,
    @SerialName("sourceLanguage") val sourceLanguage: String? = null,
    @SerialName("targetLanguage") val targetLanguage: String = "en"
)

@Serializable
data class TranslationJob(
    @SerialName("id") val id: String = "",
    @SerialName("messageId") val messageId: String = "",
    @SerialName("messageType") val messageType: String = "voice",
    @SerialName("sourceLanguage") val sourceLanguage: String = "en",
    @SerialName("targetLanguage") val targetLanguage: String = "en",
    @SerialName("status") val status: String = "pending",
    @SerialName("result") val result: String? = null,
    @SerialName("error") val error: String? = null,
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("completedAt") val completedAt: String? = null
)

// ==================== SETTINGS MODELS ====================

@Serializable
data class VoiceVideoSettings(
    @SerialName("userId") val userId: String = "",
    @SerialName("autoPlayVoice") val autoPlayVoice: Boolean = true,
    @SerialName("autoPlayVideo") val autoPlayVideo: Boolean = false,
    @JsonNames("autoDownloadWifi") @SerialName("autoDownloadOnWifi") val autoDownloadWifi: Boolean = true,
    @JsonNames("autoDownloadMobile") @SerialName("autoDownloadOnMobile") val autoDownloadMobile: Boolean = false,
    @SerialName("transcriptionEnabled") val transcriptionEnabled: Boolean = true,
    @SerialName("translationEnabled") val translationEnabled: Boolean = true,
    @SerialName("defaultTranscriptionLanguage") val defaultTranscriptionLanguage: String = "en",
    @SerialName("defaultTranslationLanguage") val defaultTranslationLanguage: String = "en",
    @SerialName("ephemeralDefaultDuration") val ephemeralDefaultDuration: Int = 0,
    @SerialName("encryptionEnabled") val encryptionEnabled: Boolean = true,
    @SerialName("quality") val quality: String = "auto",
    @SerialName("noiseSuppression") val noiseSuppression: Boolean = true,
    @SerialName("echoCancellation") val echoCancellation: Boolean = true,
    @SerialName("autoGainControl") val autoGainControl: Boolean = true,
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("updatedAt") val updatedAt: String = ""
)

@Serializable
data class UpdateSettingsRequest(
    @SerialName("autoPlayVoice") val autoPlayVoice: Boolean? = null,
    @SerialName("autoPlayVideo") val autoPlayVideo: Boolean? = null,
    @SerialName("autoDownloadOnWifi") val autoDownloadWifi: Boolean? = null,
    @SerialName("autoDownloadOnMobile") val autoDownloadMobile: Boolean? = null,
    @SerialName("transcriptionEnabled") val transcriptionEnabled: Boolean? = null,
    @SerialName("translationEnabled") val translationEnabled: Boolean? = null,
    @SerialName("defaultTranscriptionLanguage") val defaultTranscriptionLanguage: String? = null,
    @SerialName("defaultTranslationLanguage") val defaultTranslationLanguage: String? = null,
    @SerialName("quality") val quality: String? = null
)

@Serializable
data class VoiceVideoSettingsResponse(
    @SerialName("success") val success: Boolean = false,
    @SerialName("settings") val settings: VoiceVideoSettings? = null
)

// ==================== SERVER ENVELOPE MODELS ====================

@Serializable
data class VoiceMessageEnvelope(
    @SerialName("success") val success: Boolean = false,
    @SerialName("message") val message: VoiceMessage? = null
)

@Serializable
data class VideoMessageEnvelope(
    @SerialName("success") val success: Boolean = false,
    @SerialName("message") val message: VideoMessage? = null
)

@Serializable
data class ReplyEnvelope(
    @SerialName("success") val success: Boolean = false,
    @SerialName("replyId") val replyId: String? = null
)

@Serializable
data class CallSessionEnvelope(
    @SerialName("success") val success: Boolean = false,
    @SerialName("session") val session: CallSession? = null
)

@Serializable
data class TranscriptionJobEnvelope(
    @SerialName("success") val success: Boolean = false,
    @SerialName("job") val job: TranscriptionJob? = null
)

@Serializable
data class TranslationJobEnvelope(
    @SerialName("success") val success: Boolean = false,
    @SerialName("job") val job: TranslationJob? = null
)

@Serializable
data class TranslationsListEnvelope(
    @SerialName("success") val success: Boolean = false,
    @SerialName("translations") val translations: List<TranslationJob> = emptyList()
)

@Serializable
data class PlaybackRequest(
    @SerialName("messageType") val messageType: String,
    @SerialName("completionRate") val completionRate: Double
)

@Serializable
data class CallSignalRequest(
    @SerialName("toUid") val toUid: String,
    @SerialName("signalType") val signalType: String,
    @SerialName("payload") val payload: kotlinx.serialization.json.JsonObject = kotlinx.serialization.json.JsonObject(emptyMap())
)

// ==================== COMMON MODELS ====================

@Serializable
data class ApiResponse<T>(
    @SerialName("success") val success: Boolean = false,
    @SerialName("message") val message: String? = null,
    @SerialName("data") val data: T? = null
)

// Base response for endpoints that return just success
@Serializable
data class OkResponse(
    @SerialName("success") val success: Boolean = false
)