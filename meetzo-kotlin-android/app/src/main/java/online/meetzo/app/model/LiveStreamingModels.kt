package online.meetzo.app.model

import kotlinx.serialization.json.JsonElement

import kotlinx.serialization.Serializable

object LiveStreamingModels {

/**
 * Live Streaming Models
 * Data classes for streams, viewers, chat, donations, clips, analytics
 */

@Serializable
data class Stream(
    val id: String,
    val streamKey: String,
    val title: String,
    val description: String,
    val category: String,
    val tags: List<String>,
    val type: String, // "public" | "private" | "followers" | "subscribers" | "ticketed"
    val status: String, // "scheduled" | "live" | "ended" | "archived" | "cancelled"
    val ownerId: String,
    val coHosts: List<String>,
    val scheduledAt: String? = null,
    val startedAt: String? = null,
    val endedAt: String? = null,
    val duration: Int,
    val viewerCount: Int,
    val peakViewers: Int,
    val totalViews: Int,
    val thumbnailUrl: String? = null,
    val recordingUrl: String? = null,
    val hlsUrl: String? = null,
    val dashUrl: String? = null,
    val ingestUrl: String,
    val chatEnabled: Boolean,
    val donationsEnabled: Boolean,
    val moderationSettings: ModerationSettings,
    val settings: StreamSettings,
    val createdAt: String,
    val updatedAt: String
)

@Serializable
data class StreamSettings(
    val maxBitrate: Int,
    val maxResolution: String, // "1080p" | "720p" | "480p" | "360p" | "auto"
    val allowRecording: Boolean,
    val allowClips: Boolean,
    val allowEmbedding: Boolean,
    val dvrEnabled: Boolean,
    val lowLatencyMode: Boolean,
    val adaptiveBitrate: Boolean,
    val allowedProtocols: List<String>,
    val geoBlocking: List<String>,
    val ageGate: Boolean,
    val categoryId: String? = null
)

@Serializable
data class ModerationSettings(
    val autoModLevel: String, // "none" | "low" | "medium" | "high"
    val blockedTerms: List<String>,
    val blockedUsers: List<String>,
    val slowModeSeconds: Int,
    val followersOnlyMode: Boolean,
    val subscribersOnlyMode: Boolean,
    val requireVerified: Boolean,
    val maxMessageLength: Int,
    val allowLinks: Boolean,
    val allowEmotes: Boolean
)

@Serializable
data class StreamViewer(
    val uid: String,
    val streamId: String,
    val joinedAt: String,
    val leftAt: String? = null,
    val watchTime: Int,
    val quality: String, // "1080p" | "720p" | "480p" | "360p" | "auto"
    val platform: String, // "web" | "android" | "ios" | "tv"
    val isSubscriber: Boolean,
    val isModerator: Boolean,
    val isVip: Boolean
)

@Serializable
data class StreamChatMessage(
    val id: String,
    val streamId: String,
    val uid: String,
    val username: String,
    val avatarUrl: String? = null,
    val content: String,
    val type: String, // "text" | "emote" | "system" | "donation" | "subscription" | "raid"
    val metadata: Map<String, JsonElement>? = null,
    val isDeleted: Boolean,
    val deletedBy: String? = null,
    val deletedAt: String? = null,
    val createdAt: String
)

@Serializable
data class Donation(
    val id: String,
    val streamId: String,
    val donorId: String,
    val amount: Int,
    val currency: String,
    val message: String? = null,
    val isAnonymous: Boolean,
    val paymentId: String,
    val status: String, // "pending" | "completed" | "failed" | "refunded"
    val createdAt: String
)

@Serializable
data class StreamClip(
    val id: String,
    val streamId: String,
    val creatorId: String,
    val title: String,
    val description: String,
    val startTime: Int,
    val endTime: Int,
    val duration: Int,
    val thumbnailUrl: String? = null,
    val videoUrl: String,
    val viewCount: Int,
    val isPublished: Boolean,
    val createdAt: String
)

@Serializable
data class StreamAnalytics(
    val streamId: String,
    val totalViewers: Int,
    val peakConcurrent: Int,
    val averageConcurrent: Int,
    val totalWatchTime: Long,
    val averageWatchTime: Double,
    val uniqueViewers: Int,
    val newFollowers: Int,
    val newSubscribers: Int,
    val totalDonations: Long,
    val donationCount: Int,
    val chatMessages: Int,
    val uniqueChatters: Int,
    val topCountries: List<CountryViewers>,
    val viewerRetention: List<RetentionPoint>,
    val qualityDistribution: List<QualityDistribution>,
    val platformDistribution: List<PlatformDistribution>
)

@Serializable
data class CountryViewers(
    val country: String,
    val viewers: Int
)

@Serializable
data class RetentionPoint(
    val timestamp: Long,
    val viewers: Int
)

@Serializable
data class QualityDistribution(
    val quality: String,
    val percentage: Double
)

@Serializable
data class PlatformDistribution(
    val platform: String,
    val percentage: Double
)

@Serializable
data class StreamSchedule(
    val id: String,
    val ownerId: String,
    val title: String,
    val description: String,
    val category: String,
    val scheduledAt: String,
    val durationMinutes: Int,
    val isRecurring: Boolean,
    val recurrenceRule: String? = null,
    val reminderEnabled: Boolean,
    val createdAt: String,
    val updatedAt: String
)

@Serializable
data class Raid(
    val id: String,
    val fromStreamId: String,
    val toStreamId: String,
    val raiderCount: Int,
    val initiatedAt: String,
    val completedAt: String? = null,
    val status: String // "pending" | "active" | "completed" | "cancelled"
)

// Response DTOs
@Serializable
data class StreamsResponse(
    val streams: List<Stream>,
    val total: Int
)

@Serializable
data class StreamResponse(
    val stream: Stream
)

@Serializable
data class ViewersResponse(
    val viewers: List<StreamViewer>
)

@Serializable
data class ViewerStatsResponse(
    val stats: ViewerStats
)

@Serializable
data class ViewerStats(
    val current: Int,
    val peak: Int,
    val total: Int,
    val averageWatchTime: Double,
    val uniqueViewers: Int
)

@Serializable
data class ChatMessagesResponse(
    val messages: List<StreamChatMessage>
)

@Serializable
data class ChatMessageResponse(
    val message: StreamChatMessage
)

@Serializable
data class DonationsResponse(
    val donations: List<Donation>
)

@Serializable
data class ClipsResponse(
    val clips: List<StreamClip>
)

@Serializable
data class ClipResponse(
    val clip: StreamClip
)

@Serializable
data class RecordingResponse(
    val recordingUrl: String? = null
)

@Serializable
data class AnalyticsResponse(
    val analytics: StreamAnalytics
)

@Serializable
data class SchedulesResponse(
    val schedules: List<StreamSchedule>
)

@Serializable
data class ScheduleResponse(
    val schedule: StreamSchedule
)

@Serializable
data class RaidResponse(
    val raid: Raid
)

@Serializable
data class OkResponse(
    val ok: Boolean
)

// Request DTOs
@Serializable
data class StreamCreateRequest(
    val title: String,
    val description: String,
    val category: String,
    val tags: List<String>? = null,
    val type: String? = null,
    val scheduledAt: String? = null,
    val settings: StreamSettings? = null,
    val moderationSettings: ModerationSettings? = null
)

@Serializable
data class StreamUpdateRequest(
    val title: String? = null,
    val description: String? = null,
    val category: String? = null,
    val tags: List<String>? = null,
    val type: String? = null,
    val thumbnailUrl: String? = null,
    val chatEnabled: Boolean? = null,
    val donationsEnabled: Boolean? = null,
    val settings: StreamSettings? = null,
    val moderationSettings: ModerationSettings? = null,
    val scheduledAt: String? = null
)

@Serializable
data class CoHostRequest(
    val coHostId: String
)

@Serializable
data class ViewerJoinRequest(
    val quality: String,
    val platform: String,
    val isSubscriber: Boolean,
    val isModerator: Boolean,
    val isVip: Boolean
)

@Serializable
data class ViewerLeaveRequest(
    val watchTime: Int
)

@Serializable
data class ChatMessageRequest(
    val content: String,
    val type: String? = null, // "text" | "emote" | "system" | "donation" | "subscription" | "raid"
    val metadata: Map<String, JsonElement>? = null
)

@Serializable
data class ModerationRequest(
    val action: String, // "timeout" | "ban" | "slow_mode" | "followers_only" | "subscribers_only"
    val targetUid: String,
    val durationSeconds: Int? = null,
    val reason: String? = null
)

@Serializable
data class DonationRequest(
    val amount: Int,
    val currency: String,
    val message: String? = null,
    val isAnonymous: Boolean,
    val paymentId: String
)

@Serializable
data class ClipCreateRequest(
    val title: String,
    val description: String,
    val startTime: Int,
    val endTime: Int
)

@Serializable
data class ScheduleCreateRequest(
    val title: String,
    val description: String,
    val category: String,
    val scheduledAt: String,
    val durationMinutes: Int,
    val isRecurring: Boolean? = null,
    val recurrenceRule: String? = null,
    val reminderEnabled: Boolean? = null
)

@Serializable
data class RaidRequest(
    val targetStreamId: String
)
}
