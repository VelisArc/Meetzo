package online.meetzo.app.ui.screens.moments

import android.content.Context
import android.graphics.BitmapFactory
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.provider.OpenableColumns
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.put
import online.meetzo.app.BuildConfig
import online.meetzo.app.networking.apis.MomentStoryDto
import java.time.Instant
import java.util.Locale
import kotlin.math.abs
import kotlin.math.roundToInt

enum class StoryPhotoFilter(val id: String, val label: String) {
    ORIGINAL("original", "Original"),
    WARM("warm", "Warm"),
    VIVID("vivid", "Vivid"),
    COOL("cool", "Cool"),
    MONO("mono", "Mono"),
    FADE("fade", "Fade")
}

enum class StoryVideoLook(val id: String, val label: String) {
    ORIGINAL("original", "Original"),
    WARM("warm", "Warm"),
    MONO("mono", "Mono")
}

data class StoryFrameSpec(
    val top: Int = 0,
    val right: Int = 0,
    val bottom: Int = 0,
    val left: Int = 0,
    val rotation: Int = 0,
    val size: Int = 0,
    val filter: String = "original"
) {
    val isEdited: Boolean
        get() = top > 0 || right > 0 || bottom > 0 || left > 0 || rotation != 0 || size != 0 || filter != "original"

    val hasGeometryEdits: Boolean
        get() = top > 0 || right > 0 || bottom > 0 || left > 0 || rotation != 0 || size != 0

    fun toCropJson(): String = buildJsonObject {
        put("top", top.coerceIn(0, 80))
        put("right", right.coerceIn(0, 80))
        put("bottom", bottom.coerceIn(0, 80))
        put("left", left.coerceIn(0, 80))
        put("rotation", ((rotation % 360) + 360) % 360)
        put("size", if (size in listOf(0, 480, 720, 960)) size else 0)
    }.toString()

    fun applyAspectPreset(targetRatio: Float?, mediaWidth: Int, mediaHeight: Int): StoryFrameSpec {
        if (targetRatio == null || mediaWidth <= 0 || mediaHeight <= 0) {
            return copy(top = 0, right = 0, bottom = 0, left = 0)
        }
        val currentRatio = mediaWidth.toFloat() / mediaHeight.toFloat()
        return if (abs(currentRatio - targetRatio) < 0.02f) {
            copy(top = 0, right = 0, bottom = 0, left = 0)
        } else if (currentRatio > targetRatio) {
            val cropRatio = (1f - targetRatio / currentRatio).coerceIn(0f, 0.8f)
            val half = ((cropRatio * 100f) / 2f).roundToInt().coerceIn(0, 40)
            copy(left = half, right = half, top = 0, bottom = 0)
        } else {
            val cropRatio = (1f - currentRatio / targetRatio).coerceIn(0f, 0.8f)
            val half = ((cropRatio * 100f) / 2f).roundToInt().coerceIn(0, 40)
            copy(top = half, bottom = half, left = 0, right = 0)
        }
    }
}

data class EditableTextOverlay(
    val id: String,
    val text: String,
    val x: Float = 50f,
    val y: Float = 45f,
    val color: String = "#FFFFFF",
    val font: String = "classic",
    val size: String = "md"
)

data class EditableSticker(
    val id: String,
    val stickerId: String,
    val x: Float = 50f,
    val y: Float = 60f,
    val scale: Float = 1f,
    val rotation: Float = 0f
)

data class StoryStickerOption(val id: String, val emoji: String, val label: String)

val STORY_STICKER_OPTIONS = listOf(
    StoryStickerOption("heart", "❤️", "Heart"),
    StoryStickerOption("sparkles", "✨", "Sparkles"),
    StoryStickerOption("star", "⭐", "Star"),
    StoryStickerOption("laugh", "😂", "Laugh"),
    StoryStickerOption("fire", "🔥", "Fire"),
    StoryStickerOption("clap", "👏", "Clap"),
    StoryStickerOption("flower", "🌸", "Flower"),
    StoryStickerOption("party", "🎉", "Celebrate")
)

fun stickerEmojiFor(id: String): String =
    STORY_STICKER_OPTIONS.firstOrNull { it.id == id }?.emoji ?: "✨"

val STORY_TEXT_SWATCHES = listOf(
    "#FFFFFF",
    "#171924",
    "#F43F5E",
    "#F59E0B",
    "#10B981",
    "#3B82F6",
    "#A855F7",
    "#D4AF37"
)

data class StoryGroup(
    val uid: String,
    val userName: String,
    val avatarUrl: String?,
    val stories: List<MomentStoryDto>,
    val hasUnseen: Boolean,
    val latestTimestamp: Long
)

data class InspectedStoryMedia(
    val uri: Uri,
    val isVideo: Boolean,
    val mimeType: String,
    val sizeBytes: Long,
    val width: Int,
    val height: Int,
    val durationSec: Double
)

fun resolveStoryUrl(rawUrl: String?): String? {
    val trimmed = rawUrl?.trim().orEmpty()
    if (trimmed.isBlank()) return null
    if (trimmed.startsWith("http://") || trimmed.startsWith("https://")) return trimmed
    val base = BuildConfig.API_URL.trimEnd('/')
    return if (trimmed.startsWith("/")) "$base$trimmed" else "$base/$trimmed"
}

fun parseStoryVisibilityLabel(visibility: String): String = when (visibility.lowercase(Locale.US)) {
    "close_friends" -> "Close Friends"
    "country" -> "Country"
    "global", "public" -> "Global"
    "custom" -> "Selected"
    else -> "Matches"
}

fun formatRelativeStoryTime(iso: String): String {
    val instant = runCatching { Instant.parse(iso) }.getOrNull() ?: return "Now"
    val diffSec = ((System.currentTimeMillis() - instant.toEpochMilli()) / 1000L).coerceAtLeast(0L)
    return when {
        diffSec < 60 -> "Just now"
        diffSec < 3600 -> "${diffSec / 60}m"
        diffSec < 86400 -> "${diffSec / 3600}h"
        else -> "${diffSec / 86400}d"
    }
}

fun formatClockSeconds(seconds: Double): String {
    val total = seconds.roundToInt().coerceAtLeast(0)
    val mins = total / 60
    val secs = total % 60
    return String.format(Locale.US, "%d:%02d", mins, secs)
}

fun inspectSelectedStoryMedia(context: Context, uri: Uri, forceVideoHint: Boolean? = null): InspectedStoryMedia? {
    return runCatching {
        val resolver = context.contentResolver
        val rawMime = resolver.getType(uri).orEmpty().lowercase(Locale.US)
        val isVideo = forceVideoHint ?: rawMime.startsWith("video/")
        var sizeBytes = 0L
        resolver.query(uri, arrayOf(OpenableColumns.SIZE), null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val idx = cursor.getColumnIndex(OpenableColumns.SIZE)
                if (idx >= 0 && !cursor.isNull(idx)) sizeBytes = cursor.getLong(idx)
            }
        }
        if (sizeBytes <= 0L) {
            sizeBytes = resolver.openAssetFileDescriptor(uri, "r")?.use { it.length.coerceAtLeast(0L) } ?: 0L
        }

        if (isVideo) {
            val retriever = MediaMetadataRetriever()
            val (duration, width, height) = try {
                retriever.setDataSource(context, uri)
                Triple(
                    (retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L) / 1000.0,
                    retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH)?.toIntOrNull() ?: 720,
                    retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT)?.toIntOrNull() ?: 1280
                )
            } finally {
                runCatching { retriever.release() }
            }
            val safeMime = when {
                rawMime.contains("quicktime") || rawMime.contains("mov") -> "video/quicktime"
                rawMime.contains("webm") -> "video/webm"
                rawMime.contains("3gp") -> "video/3gpp"
                else -> "video/mp4"
            }
            InspectedStoryMedia(uri, true, safeMime, sizeBytes, width, height, duration)
        } else {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            val safeMime = when {
                rawMime.contains("png") -> "image/png"
                rawMime.contains("webp") -> "image/webp"
                else -> "image/jpeg"
            }
            InspectedStoryMedia(
                uri = uri,
                isVideo = false,
                mimeType = safeMime,
                sizeBytes = sizeBytes,
                width = bounds.outWidth.coerceAtLeast(720),
                height = bounds.outHeight.coerceAtLeast(1280),
                durationSec = 7.0
            )
        }
    }.getOrNull()
}

fun buildVideoEditQueryParams(
    startSec: Double,
    endSec: Double,
    totalDurationSec: Double,
    muted: Boolean,
    look: String,
    frame: StoryFrameSpec
): Map<String, String> {
    val maxCap = minOf(totalDurationSec.coerceAtLeast(1.5), 62.0)
    val cleanStart = startSec.coerceIn(0.0, (maxCap - 1.5).coerceAtLeast(0.0))
    val cleanEnd = endSec.coerceIn(cleanStart + 1.5, 62.0)
    val trimmed = cleanStart > 0.1 || cleanEnd < maxCap - 0.15 || totalDurationSec > 62.0
    val hasEdits = trimmed || muted || look != "original" || frame.hasGeometryEdits
    if (!hasEdits) return emptyMap()
    val map = mutableMapOf(
        "start" to String.format(Locale.US, "%.2f", cleanStart),
        "end" to String.format(Locale.US, "%.2f", cleanEnd),
        "muted" to muted.toString(),
        "look" to look
    )
    if (frame.hasGeometryEdits) {
        map["crop"] = frame.toCropJson()
    }
    return map
}

fun groupStoriesForFeed(stories: List<MomentStoryDto>, ownUid: String): List<StoryGroup> {
    if (stories.isEmpty()) return emptyList()
    val byUser = stories.groupBy { it.uid }
    return byUser.map { (uid, items) ->
        val ordered = items.sortedBy { runCatching { Instant.parse(it.createdAt).toEpochMilli() }.getOrDefault(0L) }
        val latest = ordered.maxOfOrNull { runCatching { Instant.parse(it.createdAt).toEpochMilli() }.getOrDefault(0L) } ?: 0L
        val first = ordered.first()
        val avatar = ordered.firstNotNullOfOrNull { resolveStoryUrl(it.authorAvatar) }
        val hasUnseen = uid != ownUid && ordered.any { !it.isViewed }
        StoryGroup(
            uid = uid,
            userName = if (uid == ownUid) "Your Story" else first.userName.ifBlank { "Member" },
            avatarUrl = avatar,
            stories = ordered,
            hasUnseen = hasUnseen,
            latestTimestamp = latest
        )
    }.sortedWith(
        compareByDescending<StoryGroup> { it.uid == ownUid }
            .thenByDescending { it.hasUnseen }
            .thenByDescending { it.latestTimestamp }
    )
}
