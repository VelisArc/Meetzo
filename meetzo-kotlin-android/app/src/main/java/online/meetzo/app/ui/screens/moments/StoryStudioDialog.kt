package online.meetzo.app.ui.screens.moments

import android.net.Uri
import android.view.LayoutInflater
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.annotation.OptIn
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.RotateRight
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.ColorFilter
import androidx.compose.ui.graphics.ColorMatrix
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import online.meetzo.app.R
import coil.compose.AsyncImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import online.meetzo.app.networking.apis.CreateStoryRequest
import online.meetzo.app.networking.apis.StorySticker
import online.meetzo.app.networking.apis.StoryTextOverlay
import online.meetzo.app.ui.components.FullScreenOverlay
import online.meetzo.app.ui.components.MeetzoSlider
import online.meetzo.app.ui.components.rememberSafeBottomBarInsets
import online.meetzo.app.ui.components.rememberSafeTopBarInsets
import online.meetzo.app.ui.theme.MeetzoGold
import online.meetzo.app.utils.ImageCompressor
import online.meetzo.app.viewmodel.MomentsViewModel
import java.util.UUID
import kotlin.math.roundToInt

private val StudioInk = Color(0xFF0B0D14)
private val StudioSurface = Color(0xFF151824)
private val StudioCard = Color(0xFF1E2233)
private val StudioBorder = Color(0xFF2D334A)

@OptIn(UnstableApi::class)
@kotlin.OptIn(ExperimentalLayoutApi::class)
@Composable
fun StoryStudioDialog(
    viewModel: MomentsViewModel,
    closeFriendCount: Int,
    isPremium: Boolean,
    onOpenCloseFriends: () -> Unit,
    onDismiss: () -> Unit,
    onPosted: (String) -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var media by remember { mutableStateOf<InspectedStoryMedia?>(null) }
    var studioTab by remember { mutableStateOf("look") } // look | frame | text | stickers
    var frame by remember { mutableStateOf(StoryFrameSpec()) }
    var videoLook by remember { mutableStateOf("original") }
    var trimStartSec by remember { mutableStateOf(0.0) }
    var trimEndSec by remember { mutableStateOf(15.0) }
    var muted by remember { mutableStateOf(false) }
    var isPlaying by remember { mutableStateOf(true) }

    var caption by remember { mutableStateOf("") }
    var visibility by remember { mutableStateOf("matches") }
    var textOverlays by remember { mutableStateOf<List<EditableTextOverlay>>(emptyList()) }
    var stickers by remember { mutableStateOf<List<EditableSticker>>(emptyList()) }
    var selectedTextId by remember { mutableStateOf<String?>(null) }
    var selectedStickerId by remember { mutableStateOf<String?>(null) }

    var draftText by remember { mutableStateOf("") }
    var draftColor by remember { mutableStateOf("#FFFFFF") }
    var draftFont by remember { mutableStateOf("classic") }
    var draftSize by remember { mutableStateOf("md") }

    var errorMessage by remember { mutableStateOf<String?>(null) }
    var isUploading by remember { mutableStateOf(false) }
    var uploadPhase by remember { mutableStateOf("") }
    var stageSize by remember { mutableStateOf(IntSize(1, 1)) }

    fun loadPickedMedia(uri: Uri, videoHint: Boolean?) {
        val inspected = inspectSelectedStoryMedia(context, uri, videoHint)
        if (inspected == null) {
            errorMessage = "Could not read selected file."
            return
        }
        val maxBytes = if (inspected.isVideo) 45_000_000L else 14_000_000L
        if (inspected.sizeBytes > maxBytes) {
            errorMessage = if (inspected.isVideo) "Video must be 45 MB or smaller." else "Photo must be 14 MB or smaller."
            return
        }
        if (inspected.isVideo && inspected.durationSec < 1.5) {
            errorMessage = "Story video must be at least 1.5 seconds long."
            return
        }
        errorMessage = null
        media = inspected
        frame = StoryFrameSpec()
        videoLook = "original"
        trimStartSec = 0.0
        trimEndSec = minOf(inspected.durationSec.coerceAtLeast(1.5), 62.0)
        muted = false
        isPlaying = true
        studioTab = "look"
    }

    val photoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        uri?.let { loadPickedMedia(it, false) }
    }
    val videoPicker = rememberLauncherForActivityResult(ActivityResultContracts.PickVisualMedia()) { uri ->
        uri?.let { loadPickedMedia(it, true) }
    }

    val currentMedia = media
    val exoPlayer = remember(currentMedia?.uri, currentMedia?.isVideo) {
        if (currentMedia != null && currentMedia.isVideo) {
            val renderersFactory = DefaultRenderersFactory(context).setEnableDecoderFallback(true)
            val loadControl = DefaultLoadControl.Builder()
                .setBufferDurationsMs(2000, 15000, 500, 1000)
                .build()
            ExoPlayer.Builder(context, renderersFactory)
                .setLoadControl(loadControl)
                .build().apply {
                    setMediaItem(MediaItem.fromUri(currentMedia.uri))
                    repeatMode = Player.REPEAT_MODE_ALL
                    prepare()
                    playWhenReady = true
                }
        } else null
    }

    DisposableEffect(exoPlayer) {
        onDispose { exoPlayer?.release() }
    }

    LaunchedEffect(exoPlayer, muted, isPlaying) {
        exoPlayer?.volume = if (muted) 0f else 1f
        exoPlayer?.playWhenReady = isPlaying
    }

    LaunchedEffect(exoPlayer, trimStartSec, trimEndSec, isPlaying) {
        if (exoPlayer == null) return@LaunchedEffect
        val startMs = (trimStartSec * 1000.0).toLong().coerceAtLeast(0L)
        val endMs = (trimEndSec * 1000.0).toLong().coerceAtLeast(startMs + 1500L)
        if (exoPlayer.currentPosition < startMs || exoPlayer.currentPosition > endMs) {
            exoPlayer.seekTo(startMs)
        }
        while (true) {
            delay(120)
            if (isPlaying && exoPlayer.currentPosition >= endMs) {
                exoPlayer.seekTo(startMs)
            }
        }
    }

    FullScreenOverlay(
        onDismiss = { if (!isUploading) onDismiss() },
        darkSystemBars = true
    ) {
        val topSafeInsets = rememberSafeTopBarInsets()
        val bottomSafeInsets = rememberSafeBottomBarInsets(includeIme = true)

        Surface(
            modifier = Modifier.fillMaxSize(),
            color = StudioInk,
            contentColor = Color.White
        ) {
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .windowInsetsPadding(topSafeInsets)
                    .windowInsetsPadding(bottomSafeInsets)
            ) {
                // Fixed Top Header (single crisp row)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        IconButton(
                            onClick = { if (!isUploading) onDismiss() },
                            modifier = Modifier
                                .size(36.dp)
                                .clip(CircleShape)
                                .background(StudioCard)
                        ) {
                            Icon(Icons.Rounded.Close, contentDescription = "Close", tint = Color.White, modifier = Modifier.size(18.dp))
                        }
                        Column {
                            Text("Story Studio", fontWeight = FontWeight.Bold, fontSize = 16.sp, color = Color.White, maxLines = 1)
                            Text(
                                when {
                                    currentMedia == null -> "Choose photo or video"
                                    currentMedia.isVideo -> "Video · ${formatClockSeconds(trimEndSec - trimStartSec)}"
                                    else -> "Photo · ${StoryPhotoFilter.entries.firstOrNull { it.id == frame.filter }?.label ?: "Original"}"
                                },
                                fontSize = 11.sp,
                                color = Color.White.copy(alpha = 0.65f),
                                maxLines = 1
                            )
                        }
                    }

                    if (currentMedia != null) {
                        Button(
                            enabled = !isUploading,
                            onClick = {
                                if (visibility == "close_friends" && closeFriendCount == 0) {
                                    errorMessage = "Add at least one Close Friend first."
                                    onOpenCloseFriends()
                                    return@Button
                                }
                                isUploading = true
                                uploadPhase = "Preparing…"
                                errorMessage = null
                                scope.launch {
                                    val uploadFile = withContext(Dispatchers.IO) {
                                        if (currentMedia.isVideo) {
                                            val ext = when (currentMedia.mimeType) {
                                                "video/quicktime" -> "mov"
                                                "video/webm" -> "webm"
                                                "video/3gpp" -> "3gp"
                                                else -> "mp4"
                                            }
                                            ImageCompressor.copyUriToTempFile(context, currentMedia.uri, "story_video", ext)
                                        } else {
                                            ImageCompressor.exportEditedStoryPhoto(
                                                context = context,
                                                uri = currentMedia.uri,
                                                topPct = frame.top,
                                                rightPct = frame.right,
                                                bottomPct = frame.bottom,
                                                leftPct = frame.left,
                                                rotationDeg = frame.rotation,
                                                sizeLimitPx = frame.size,
                                                filterId = frame.filter
                                            )
                                        }
                                    }

                                    if (uploadFile == null) {
                                        isUploading = false
                                        errorMessage = "Could not prepare media for upload."
                                        return@launch
                                    }

                                    val sizeLimit = if (currentMedia.isVideo) 45_000_000L else 15_000_000L
                                    if (uploadFile.length() > sizeLimit) {
                                        runCatching { uploadFile.delete() }
                                        errorMessage = if (currentMedia.isVideo) "Choose a video under 45 MB." else "Choose an image under 15 MB."
                                        isUploading = false
                                        return@launch
                                    }
                                    uploadPhase = "Uploading…"
                                    val uploadMime = if (currentMedia.isVideo) currentMedia.mimeType else "image/jpeg"
                                    val videoEdits = if (currentMedia.isVideo) {
                                        buildVideoEditQueryParams(
                                            startSec = trimStartSec,
                                            endSec = trimEndSec,
                                            totalDurationSec = currentMedia.durationSec,
                                            muted = muted,
                                            look = videoLook,
                                            frame = frame
                                        )
                                    } else emptyMap()

                                    val mediaResult = viewModel.uploadStoryMedia(uploadFile, uploadMime, videoEdits)
                                    runCatching { uploadFile.delete() }

                                    mediaResult
                                        .onFailure { err ->
                                            isUploading = false
                                            errorMessage = err.message ?: "Could not upload story media."
                                        }
                                        .onSuccess { uploadedUrl ->
                                            uploadPhase = "Publishing…"
                                            val payload = CreateStoryRequest(
                                                mediaUrl = uploadedUrl,
                                                mediaType = if (currentMedia.isVideo) "video" else "image",
                                                durationSeconds = if (currentMedia.isVideo) {
                                                    (trimEndSec - trimStartSec).coerceIn(1.5, 62.0)
                                                } else null,
                                                caption = caption.trim(),
                                                visibility = visibility,
                                                textOverlays = textOverlays.map {
                                                    StoryTextOverlay(
                                                        text = it.text,
                                                        x = it.x.toDouble(),
                                                        y = it.y.toDouble(),
                                                        color = it.color,
                                                        font = it.font,
                                                        size = it.size,
                                                        animation = "none"
                                                    )
                                                },
                                                stickers = stickers.map {
                                                    StorySticker(
                                                        stickerId = it.stickerId,
                                                        x = it.x.toDouble(),
                                                        y = it.y.toDouble(),
                                                        scale = it.scale.toDouble(),
                                                        rotation = it.rotation.toDouble()
                                                    )
                                                }
                                            )
                                            viewModel.createStory(payload)
                                                .onSuccess {
                                                    isUploading = false
                                                    onPosted("Your story is live for 48 hours.")
                                                }
                                                .onFailure { err ->
                                                    isUploading = false
                                                    errorMessage = err.message ?: "Could not create story."
                                                }
                                        }
                                }
                            },
                            shape = RoundedCornerShape(999.dp),
                            colors = ButtonDefaults.buttonColors(
                                containerColor = Color.White,
                                contentColor = StudioInk,
                                disabledContainerColor = Color.White.copy(alpha = 0.78f),
                                disabledContentColor = StudioInk
                            ),
                            contentPadding = PaddingValues(horizontal = 16.dp, vertical = 6.dp),
                            modifier = Modifier.height(36.dp)
                        ) {
                            if (isUploading) {
                                CircularProgressIndicator(modifier = Modifier.size(14.dp), strokeWidth = 2.dp, color = StudioInk)
                                Spacer(Modifier.width(6.dp))
                                Text(uploadPhase, fontWeight = FontWeight.Bold, fontSize = 12.sp, maxLines = 1)
                            } else {
                                Text("Share Story", fontWeight = FontWeight.Bold, fontSize = 12.sp, maxLines = 1)
                            }
                        }
                    }
                }

                if (errorMessage != null) {
                    Surface(
                        color = Color(0xFF4C0519),
                        shape = RoundedCornerShape(10.dp),
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 2.dp)
                    ) {
                        Text(
                            text = errorMessage!!,
                            color = Color(0xFFFFE4E6),
                            fontSize = 12.sp,
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                        )
                    }
                }

                if (currentMedia == null) {
                    Box(
                        modifier = Modifier.fillMaxSize().padding(20.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Surface(
                            color = StudioSurface,
                            shape = RoundedCornerShape(28.dp),
                            border = BorderStroke(1.dp, StudioBorder),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(
                                modifier = Modifier.padding(24.dp),
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(64.dp)
                                        .clip(CircleShape)
                                        .background(MeetzoGold.copy(alpha = 0.16f)),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(Icons.Rounded.AutoAwesome, contentDescription = null, tint = MeetzoGold, modifier = Modifier.size(32.dp))
                                }
                                Spacer(Modifier.height(14.dp))
                                Text("Create a Moment", fontSize = 20.sp, fontWeight = FontWeight.Bold, color = Color.White)
                                Spacer(Modifier.height(6.dp))
                                Text(
                                    "Add a photo or video (1.5s–62s), crop, apply looks, trim clips, and drop stickers or text.",
                                    fontSize = 13.sp,
                                    color = Color.White.copy(alpha = 0.7f),
                                    textAlign = TextAlign.Center
                                )
                                Spacer(Modifier.height(22.dp))
                                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    Button(
                                        onClick = { photoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)) },
                                        modifier = Modifier.weight(1f).height(50.dp),
                                        shape = RoundedCornerShape(16.dp),
                                        colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = StudioInk)
                                    ) {
                                        Icon(Icons.Rounded.Image, contentDescription = null, modifier = Modifier.size(18.dp))
                                        Spacer(Modifier.width(6.dp))
                                        Text("Photo", fontWeight = FontWeight.Bold, maxLines = 1)
                                    }
                                    OutlinedButton(
                                        onClick = { videoPicker.launch(PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.VideoOnly)) },
                                        modifier = Modifier.weight(1f).height(50.dp),
                                        shape = RoundedCornerShape(16.dp),
                                        border = BorderStroke(1.dp, StudioBorder),
                                        colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White)
                                    ) {
                                        Icon(Icons.Rounded.Videocam, contentDescription = null, modifier = Modifier.size(18.dp))
                                        Spacer(Modifier.width(6.dp))
                                        Text("Video", fontWeight = FontWeight.Bold, maxLines = 1)
                                    }
                                }
                            }
                        }
                    }
                } else {
                    // PINNED LIVE 9:16 PREVIEW STAGE (never scrolls off-screen!)
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(0.45f)
                            .padding(horizontal = 16.dp, vertical = 4.dp),
                        contentAlignment = Alignment.Center
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxHeight()
                                .aspectRatio(9f / 16f)
                                .clip(RoundedCornerShape(22.dp))
                                .background(Color.Black)
                                .border(1.dp, StudioBorder, RoundedCornerShape(22.dp))
                                .clipToBounds()
                                .onSizeChanged { stageSize = it }
                        ) {
                            if (currentMedia.isVideo && exoPlayer != null) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .graphicsLayer { rotationZ = frame.rotation.toFloat() }
                                        .clickable { isPlaying = !isPlaying }
                                ) {
                                    AndroidView(
                                        factory = { ctx ->
                                            val view = LayoutInflater.from(ctx)
                                                .inflate(R.layout.meetzo_story_player_view, null, false) as PlayerView
                                            view.apply {
                                                player = exoPlayer
                                                useController = false
                                                resizeMode = AspectRatioFrameLayout.RESIZE_MODE_ZOOM
                                                layoutParams = FrameLayout.LayoutParams(
                                                    ViewGroup.LayoutParams.MATCH_PARENT,
                                                    ViewGroup.LayoutParams.MATCH_PARENT
                                                )
                                            }
                                        },
                                        update = { if (it.player !== exoPlayer) it.player = exoPlayer },
                                        onRelease = { it.player = null },
                                        modifier = Modifier.fillMaxSize()
                                    )
                                }
                                Row(
                                    modifier = Modifier.align(Alignment.TopEnd).padding(8.dp),
                                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(32.dp)
                                            .clip(CircleShape)
                                            .background(Color.Black.copy(alpha = 0.62f))
                                            .clickable { muted = !muted },
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Icon(
                                            if (muted) Icons.AutoMirrored.Rounded.VolumeOff else Icons.AutoMirrored.Rounded.VolumeUp,
                                            contentDescription = "Mute toggle",
                                            tint = Color.White,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                    Box(
                                        modifier = Modifier
                                            .size(32.dp)
                                            .clip(CircleShape)
                                            .background(Color.Black.copy(alpha = 0.62f))
                                            .clickable { isPlaying = !isPlaying },
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Icon(
                                            if (isPlaying) Icons.Rounded.Pause else Icons.Rounded.PlayArrow,
                                            contentDescription = "Play/Pause",
                                            tint = Color.White,
                                            modifier = Modifier.size(16.dp)
                                        )
                                    }
                                }
                            } else {
                                val colorFilter = remember(frame.filter) {
                                    if (frame.filter == "original") null
                                    else ColorFilter.colorMatrix(ColorMatrix(ImageCompressor.storyColorMatrix(frame.filter).array))
                                }
                                AsyncImage(
                                    model = currentMedia.uri,
                                    contentDescription = "Story preview",
                                    contentScale = ContentScale.Fit,
                                    colorFilter = colorFilter,
                                    modifier = Modifier
                                        .fillMaxSize()
                                        .graphicsLayer { rotationZ = frame.rotation.toFloat() }
                                )
                            }

                            // Crop edge masks always visible on live preview
                            if (frame.top > 0 || frame.bottom > 0 || frame.left > 0 || frame.right > 0) {
                                Box(modifier = Modifier.fillMaxSize()) {
                                    if (frame.top > 0) {
                                        Box(Modifier.fillMaxWidth().fillMaxHeight(frame.top / 100f).align(Alignment.TopCenter).background(Color.Black.copy(alpha = 0.6f)))
                                    }
                                    if (frame.bottom > 0) {
                                        Box(Modifier.fillMaxWidth().fillMaxHeight(frame.bottom / 100f).align(Alignment.BottomCenter).background(Color.Black.copy(alpha = 0.6f)))
                                    }
                                    if (frame.left > 0) {
                                        Box(Modifier.fillMaxHeight().fillMaxWidth(frame.left / 100f).align(Alignment.CenterStart).background(Color.Black.copy(alpha = 0.6f)))
                                    }
                                    if (frame.right > 0) {
                                        Box(Modifier.fillMaxHeight().fillMaxWidth(frame.right / 100f).align(Alignment.CenterEnd).background(Color.Black.copy(alpha = 0.6f)))
                                    }
                                }
                            }

                            // Draggable Stickers
                            stickers.forEach { st ->
                                val isSel = selectedStickerId == st.id
                                Box(
                                    modifier = Modifier
                                        .offset {
                                            IntOffset(
                                                ((st.x / 100f) * stageSize.width).roundToInt() - 30,
                                                ((st.y / 100f) * stageSize.height).roundToInt() - 30
                                            )
                                        }
                                        .graphicsLayer {
                                            scaleX = st.scale
                                            scaleY = st.scale
                                            rotationZ = st.rotation
                                        }
                                        .then(
                                            if (isSel) Modifier.border(1.5.dp, MeetzoGold, RoundedCornerShape(8.dp))
                                            else Modifier
                                        )
                                        .clickable {
                                            selectedStickerId = st.id
                                            selectedTextId = null
                                            studioTab = "stickers"
                                        }
                                        .pointerInput(st.id) {
                                            detectDragGestures { change, drag ->
                                                change.consume()
                                                val w = stageSize.width.coerceAtLeast(1)
                                                val h = stageSize.height.coerceAtLeast(1)
                                                stickers = stickers.map {
                                                    if (it.id == st.id) {
                                                        it.copy(
                                                            x = (it.x + drag.x / w * 100f).coerceIn(5f, 95f),
                                                            y = (it.y + drag.y / h * 100f).coerceIn(8f, 92f)
                                                        )
                                                    } else it
                                                }
                                            }
                                        }
                                        .padding(4.dp)
                                ) {
                                    Text(stickerEmojiFor(st.stickerId), fontSize = 28.sp)
                                }
                            }

                            // Draggable Text Overlays
                            textOverlays.forEach { ov ->
                                val isSel = selectedTextId == ov.id
                                val txtColor = runCatching { Color(android.graphics.Color.parseColor(ov.color)) }.getOrDefault(Color.White)
                                val txtSp = when (ov.size) {
                                    "sm" -> 12.sp
                                    "lg" -> 19.sp
                                    else -> 15.sp
                                }
                                Box(
                                    modifier = Modifier
                                        .offset {
                                            IntOffset(
                                                ((ov.x / 100f) * stageSize.width).roundToInt() - 60,
                                                ((ov.y / 100f) * stageSize.height).roundToInt() - 20
                                            )
                                        }
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (ov.font == "pill") Color.Black.copy(alpha = 0.65f) else Color.Transparent)
                                        .then(
                                            if (isSel) Modifier.border(1.5.dp, MeetzoGold, RoundedCornerShape(8.dp))
                                            else Modifier
                                        )
                                        .clickable {
                                            selectedTextId = ov.id
                                            selectedStickerId = null
                                            studioTab = "text"
                                        }
                                        .pointerInput(ov.id) {
                                            detectDragGestures { change, drag ->
                                                change.consume()
                                                val w = stageSize.width.coerceAtLeast(1)
                                                val h = stageSize.height.coerceAtLeast(1)
                                                textOverlays = textOverlays.map {
                                                    if (it.id == ov.id) {
                                                        it.copy(
                                                            x = (it.x + drag.x / w * 100f).coerceIn(6f, 90f),
                                                            y = (it.y + drag.y / h * 100f).coerceIn(8f, 92f)
                                                        )
                                                    } else it
                                                }
                                            }
                                        }
                                        .padding(horizontal = 8.dp, vertical = 3.dp)
                                ) {
                                    Text(
                                        text = ov.text,
                                        color = txtColor,
                                        fontSize = txtSp,
                                        fontWeight = if (ov.font == "bold") FontWeight.ExtraBold else FontWeight.SemiBold,
                                        fontFamily = if (ov.font == "classic") FontFamily.Serif else FontFamily.SansSerif,
                                        maxLines = 3,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }

                            Surface(
                                color = Color.Black.copy(alpha = 0.62f),
                                shape = RoundedCornerShape(999.dp),
                                modifier = Modifier
                                    .align(Alignment.BottomEnd)
                                    .padding(8.dp)
                                    .clickable { media = null }
                            ) {
                                Text(
                                    "Replace",
                                    color = Color.White,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                )
                            }
                        }
                    }

                    // Pinned Studio Tabs Strip
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .padding(horizontal = 14.dp, vertical = 6.dp)
                            .clip(RoundedCornerShape(12.dp))
                            .background(StudioSurface)
                            .padding(3.dp),
                        horizontalArrangement = Arrangement.spacedBy(3.dp)
                    ) {
                        listOf(
                            "look" to (if (currentMedia.isVideo) "Look" else "Filter"),
                            "frame" to (if (currentMedia.isVideo) "Trim & Crop" else "Crop"),
                            "text" to "Text (${textOverlays.size})",
                            "stickers" to "Stickers (${stickers.size})"
                        ).forEach { (id, label) ->
                            val active = studioTab == id
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .clip(RoundedCornerShape(9.dp))
                                    .background(if (active) Color.White else Color.Transparent)
                                    .clickable { studioTab = id }
                                    .padding(horizontal = 4.dp, vertical = 7.dp),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(
                                    label,
                                    fontSize = 11.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (active) StudioInk else Color.White.copy(alpha = 0.74f),
                                    maxLines = 1,
                                    softWrap = false,
                                    overflow = TextOverflow.Ellipsis
                                )
                            }
                        }
                    }

                    // Independently Scrollable Controls Drawer (stage stays visible at top!)
                    Column(
                        modifier = Modifier
                            .fillMaxWidth()
                            .weight(0.55f)
                            .verticalScroll(rememberScrollState())
                            .padding(horizontal = 14.dp)
                            .padding(bottom = 16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        Surface(
                            color = StudioSurface,
                            shape = RoundedCornerShape(16.dp),
                            border = BorderStroke(1.dp, StudioBorder),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                when (studioTab) {
                                    "look" -> {
                                        if (currentMedia.isVideo) {
                                            Text("Video Color Look", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
                                            FlowRow(
                                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                                verticalArrangement = Arrangement.spacedBy(6.dp)
                                            ) {
                                                StoryVideoLook.entries.forEach { look ->
                                                    val active = videoLook == look.id
                                                    FilterChip(
                                                        selected = active,
                                                        onClick = { videoLook = look.id },
                                                        label = { Text(look.label, fontSize = 12.sp, maxLines = 1) },
                                                        colors = FilterChipDefaults.filterChipColors(
                                                            selectedContainerColor = Color.White,
                                                            selectedLabelColor = StudioInk,
                                                            labelColor = Color.White
                                                        )
                                                    )
                                                }
                                            }
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Text("Mute original audio", fontSize = 13.sp, color = Color.White)
                                                Switch(checked = muted, onCheckedChange = { muted = it })
                                            }
                                        } else {
                                            Text("Photo Filter", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
                                            FlowRow(
                                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                                verticalArrangement = Arrangement.spacedBy(6.dp)
                                            ) {
                                                StoryPhotoFilter.entries.forEach { flt ->
                                                    FilterChip(
                                                        selected = frame.filter == flt.id,
                                                        onClick = { frame = frame.copy(filter = flt.id) },
                                                        label = { Text(flt.label, fontSize = 12.sp, maxLines = 1) },
                                                        colors = FilterChipDefaults.filterChipColors(
                                                            selectedContainerColor = Color.White,
                                                            selectedLabelColor = StudioInk,
                                                            labelColor = Color.White
                                                        )
                                                    )
                                                }
                                            }
                                        }
                                    }

                                    "frame" -> {
                                        if (currentMedia.isVideo) {
                                            val maxCap = currentMedia.durationSec.coerceAtLeast(1.5)
                                            Row(
                                                modifier = Modifier.fillMaxWidth(),
                                                horizontalArrangement = Arrangement.SpaceBetween
                                            ) {
                                                Text("Trim Clip", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
                                                Text(
                                                    "${formatClockSeconds(trimStartSec)} – ${formatClockSeconds(trimEndSec)} (${String.format("%.1fs", trimEndSec - trimStartSec)})",
                                                    fontSize = 11.sp,
                                                    color = MeetzoGold,
                                                    fontWeight = FontWeight.SemiBold
                                                )
                                            }
                                            TrimRow(
                                                label = "Start",
                                                valueText = formatClockSeconds(trimStartSec),
                                                value = trimStartSec.toFloat(),
                                                range = 0f..maxOf(0.01f, (maxCap - 1.5).toFloat()),
                                                onChange = {
                                                    trimStartSec = it.toDouble().coerceAtMost(maxCap - 1.5)
                                                    trimEndSec = trimEndSec.coerceIn(trimStartSec + 1.5, minOf(maxCap, trimStartSec + 62.0))
                                                }
                                            )
                                            TrimRow(
                                                label = "End",
                                                valueText = formatClockSeconds(trimEndSec),
                                                value = trimEndSec.toFloat(),
                                                range = minOf(maxCap.toFloat(), 1.5f)..maxCap.toFloat(),
                                                onChange = {
                                                    trimEndSec = it.toDouble().coerceAtLeast(1.5)
                                                    trimStartSec = trimStartSec.coerceIn(maxOf(0.0, trimEndSec - 62.0), trimEndSec - 1.5)
                                                }
                                            )
                                            HorizontalDivider(color = StudioBorder)
                                        }

                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text("Aspect & Crop", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = Color.White)
                                            Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                                TextButton(
                                                    onClick = { frame = frame.copy(rotation = (frame.rotation + 90) % 360) },
                                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                                                ) {
                                                    Icon(Icons.AutoMirrored.Rounded.RotateRight, contentDescription = null, modifier = Modifier.size(15.dp), tint = Color.White)
                                                    Spacer(Modifier.width(3.dp))
                                                    Text("${frame.rotation}°", fontSize = 11.sp, color = Color.White)
                                                }
                                                TextButton(
                                                    onClick = { frame = frame.copy(top = 0, right = 0, bottom = 0, left = 0, rotation = 0, size = 0) },
                                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                                                ) {
                                                    Text("Reset", fontSize = 11.sp, color = Color.White.copy(alpha = 0.72f))
                                                }
                                            }
                                        }

                                        val aspectChoices = listOf(
                                            "Original" to null,
                                            "9:16" to (9f / 16f),
                                            "1:1" to 1f,
                                            "16:9" to (16f / 9f)
                                        )
                                        FlowRow(
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                            verticalArrangement = Arrangement.spacedBy(6.dp)
                                        ) {
                                            aspectChoices.forEach { (label, ratio) ->
                                                val swapped = frame.rotation == 90 || frame.rotation == 270
                                                val effW = if (swapped) currentMedia.height else currentMedia.width
                                                val effH = if (swapped) currentMedia.width else currentMedia.height
                                                OutlinedButton(
                                                    onClick = { frame = frame.applyAspectPreset(ratio, effW, effH) },
                                                    shape = RoundedCornerShape(999.dp),
                                                    border = BorderStroke(1.dp, StudioBorder),
                                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                                                    modifier = Modifier.height(32.dp)
                                                ) {
                                                    Text(label, fontSize = 11.sp, color = Color.White, maxLines = 1)
                                                }
                                            }
                                        }

                                        EdgeCropSlider("Top", frame.top, (90 - frame.bottom).coerceAtMost(80)) { frame = frame.copy(top = it) }
                                        EdgeCropSlider("Bottom", frame.bottom, (90 - frame.top).coerceAtMost(80)) { frame = frame.copy(bottom = it) }
                                        EdgeCropSlider("Left", frame.left, (90 - frame.right).coerceAtMost(80)) { frame = frame.copy(left = it) }
                                        EdgeCropSlider("Right", frame.right, (90 - frame.left).coerceAtMost(80)) { frame = frame.copy(right = it) }

                                        Text("Export Resolution", fontSize = 11.sp, color = Color.White.copy(alpha = 0.7f))
                                        FlowRow(
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                            verticalArrangement = Arrangement.spacedBy(6.dp)
                                        ) {
                                            listOf(0 to "Original", 480 to "480p", 720 to "720p", 960 to "960p").forEach { (px, label) ->
                                                FilterChip(
                                                    selected = frame.size == px,
                                                    onClick = { frame = frame.copy(size = px) },
                                                    label = { Text(label, fontSize = 11.sp, maxLines = 1) },
                                                    colors = FilterChipDefaults.filterChipColors(
                                                        selectedContainerColor = Color.White,
                                                        selectedLabelColor = StudioInk,
                                                        labelColor = Color.White
                                                    )
                                                )
                                            }
                                        }
                                    }

                                    "text" -> {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            OutlinedTextField(
                                                value = draftText,
                                                onValueChange = { if (it.length <= 160) draftText = it },
                                                placeholder = { Text("Add text on your story...", fontSize = 12.sp) },
                                                singleLine = true,
                                                modifier = Modifier.weight(1f),
                                                colors = OutlinedTextFieldDefaults.colors(
                                                    focusedTextColor = Color.White,
                                                    unfocusedTextColor = Color.White,
                                                    focusedBorderColor = Color.White,
                                                    unfocusedBorderColor = StudioBorder
                                                )
                                            )
                                            Button(
                                                enabled = draftText.isNotBlank() && textOverlays.size < 5,
                                                onClick = {
                                                    val newOv = EditableTextOverlay(
                                                        id = UUID.randomUUID().toString(),
                                                        text = draftText.trim(),
                                                        color = draftColor,
                                                        font = draftFont,
                                                        size = draftSize
                                                    )
                                                    textOverlays = textOverlays + newOv
                                                    selectedTextId = newOv.id
                                                    draftText = ""
                                                },
                                                colors = ButtonDefaults.buttonColors(containerColor = Color.White, contentColor = StudioInk)
                                            ) {
                                                Text("Add", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                                            }
                                        }
                                        FlowRow(
                                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                                            verticalArrangement = Arrangement.spacedBy(4.dp)
                                        ) {
                                            listOf("classic" to "Classic", "bold" to "Bold", "pill" to "Pill").forEach { (fId, label) ->
                                                FilterChip(
                                                    selected = draftFont == fId,
                                                    onClick = {
                                                        draftFont = fId
                                                        selectedTextId?.let { sel ->
                                                            textOverlays = textOverlays.map { if (it.id == sel) it.copy(font = fId) else it }
                                                        }
                                                    },
                                                    label = { Text(label, fontSize = 11.sp, maxLines = 1) },
                                                    colors = FilterChipDefaults.filterChipColors(
                                                        selectedContainerColor = Color.White,
                                                        selectedLabelColor = StudioInk,
                                                        labelColor = Color.White
                                                    )
                                                )
                                            }
                                            listOf("sm" to "S", "md" to "M", "lg" to "L").forEach { (sId, label) ->
                                                FilterChip(
                                                    selected = draftSize == sId,
                                                    onClick = {
                                                        draftSize = sId
                                                        selectedTextId?.let { sel ->
                                                            textOverlays = textOverlays.map { if (it.id == sel) it.copy(size = sId) else it }
                                                        }
                                                    },
                                                    label = { Text(label, fontSize = 11.sp, maxLines = 1) },
                                                    colors = FilterChipDefaults.filterChipColors(
                                                        selectedContainerColor = MeetzoGold,
                                                        selectedLabelColor = StudioInk,
                                                        labelColor = Color.White
                                                    )
                                                )
                                            }
                                        }
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                STORY_TEXT_SWATCHES.forEach { hex ->
                                                    val c = runCatching { Color(android.graphics.Color.parseColor(hex)) }.getOrDefault(Color.White)
                                                    Box(
                                                        modifier = Modifier
                                                            .size(22.dp)
                                                            .clip(CircleShape)
                                                            .background(c)
                                                            .border(
                                                                if (draftColor == hex) 2.dp else 1.dp,
                                                                if (draftColor == hex) MeetzoGold else Color.White.copy(alpha = 0.4f),
                                                                CircleShape
                                                            )
                                                            .clickable {
                                                                draftColor = hex
                                                                selectedTextId?.let { sel ->
                                                                    textOverlays = textOverlays.map { if (it.id == sel) it.copy(color = hex) else it }
                                                                }
                                                            }
                                                    )
                                                }
                                            }
                                            if (selectedTextId != null) {
                                                TextButton(onClick = {
                                                    textOverlays = textOverlays.filterNot { it.id == selectedTextId }
                                                    selectedTextId = textOverlays.lastOrNull()?.id
                                                }) {
                                                    Text("Remove", color = Color(0xFFF43F5E), fontSize = 12.sp)
                                                }
                                            }
                                        }
                                    }

                                    else -> {
                                        Text("Tap a sticker to drop it (drag on preview)", fontSize = 11.sp, color = Color.White.copy(alpha = 0.7f))
                                        Row(
                                            modifier = Modifier.horizontalScroll(rememberScrollState()),
                                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                                        ) {
                                            STORY_STICKER_OPTIONS.forEach { opt ->
                                                Surface(
                                                    color = StudioCard,
                                                    shape = RoundedCornerShape(12.dp),
                                                    modifier = Modifier.clickable(enabled = stickers.size < 8) {
                                                        val newSt = EditableSticker(id = UUID.randomUUID().toString(), stickerId = opt.id)
                                                        stickers = stickers + newSt
                                                        selectedStickerId = newSt.id
                                                    }
                                                ) {
                                                    Text(opt.emoji, fontSize = 24.sp, modifier = Modifier.padding(10.dp))
                                                }
                                            }
                                        }
                                        val activeSticker = stickers.firstOrNull { it.id == selectedStickerId }
                                        if (activeSticker != null) {
                                            TrimRow(
                                                label = "Scale",
                                                valueText = String.format("%.1fx", activeSticker.scale),
                                                value = activeSticker.scale,
                                                range = 0.6f..2.4f,
                                                onChange = { s ->
                                                    stickers = stickers.map { if (it.id == activeSticker.id) it.copy(scale = s) else it }
                                                }
                                            )
                                            TrimRow(
                                                label = "Rotate",
                                                valueText = "${activeSticker.rotation.roundToInt()}°",
                                                value = activeSticker.rotation,
                                                range = -180f..180f,
                                                onChange = { r ->
                                                    stickers = stickers.map { if (it.id == activeSticker.id) it.copy(rotation = r) else it }
                                                }
                                            )
                                            TextButton(onClick = {
                                                stickers = stickers.filterNot { it.id == activeSticker.id }
                                                selectedStickerId = stickers.lastOrNull()?.id
                                            }) {
                                                Text("Remove Sticker", color = Color(0xFFF43F5E), fontSize = 12.sp)
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        // Caption & Audience Card (FlowRow so chips NEVER overflow border!)
                        Surface(
                            color = StudioSurface,
                            shape = RoundedCornerShape(16.dp),
                            border = BorderStroke(1.dp, StudioBorder),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedTextField(
                                    value = caption,
                                    onValueChange = { if (it.length <= 500) caption = it },
                                    placeholder = { Text("Write a caption for your story...", fontSize = 13.sp) },
                                    maxLines = 2,
                                    modifier = Modifier.fillMaxWidth(),
                                    colors = OutlinedTextFieldDefaults.colors(
                                        focusedTextColor = Color.White,
                                        unfocusedTextColor = Color.White,
                                        focusedBorderColor = Color.White,
                                        unfocusedBorderColor = StudioBorder
                                    )
                                )
                                Text("Who can see this story?", fontSize = 11.5.sp, fontWeight = FontWeight.SemiBold, color = Color.White.copy(alpha = 0.85f))
                                val audienceRows = listOf(
                                    listOf(
                                        Triple("matches", "Matches", Icons.Rounded.Group),
                                        Triple("close_friends", "Close ($closeFriendCount)", Icons.Rounded.Star)
                                    ),
                                    listOf(
                                        Triple("country", "Country", Icons.Rounded.LocationOn),
                                        Triple("global", "Global (World)", Icons.Rounded.Public)
                                    )
                                )
                                Column(verticalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                                    audienceRows.forEach { rowItems ->
                                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                            rowItems.forEach { (id, label, icon) ->
                                                val selected = visibility == id
                                                val bg = when {
                                                    selected && id == "close_friends" -> Color(0xFF059669)
                                                    selected && id == "global" -> Color(0xFF2563EB)
                                                    selected -> Color.White
                                                    else -> StudioCard
                                                }
                                                val fg = when {
                                                    selected && (id == "close_friends" || id == "global") -> Color.White
                                                    selected -> StudioInk
                                                    else -> Color.White.copy(alpha = 0.9f)
                                                }
                                                Surface(
                                                    onClick = { visibility = id },
                                                    shape = RoundedCornerShape(12.dp),
                                                    color = bg,
                                                    border = BorderStroke(
                                                        1.dp,
                                                        if (selected) bg else StudioBorder
                                                    ),
                                                    modifier = Modifier.weight(1f).height(40.dp)
                                                ) {
                                                    Row(
                                                        modifier = Modifier.fillMaxSize().padding(horizontal = 10.dp),
                                                        verticalAlignment = Alignment.CenterVertically,
                                                        horizontalArrangement = Arrangement.Center
                                                    ) {
                                                        Icon(icon, contentDescription = null, tint = fg, modifier = Modifier.size(15.dp))
                                                        Spacer(Modifier.width(5.dp))
                                                        Text(
                                                            label,
                                                            color = fg,
                                                            fontSize = 11.5.sp,
                                                            fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                                            maxLines = 1,
                                                            softWrap = false,
                                                            overflow = TextOverflow.Ellipsis
                                                        )
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun TrimRow(
    label: String,
    valueText: String,
    value: Float,
    range: ClosedFloatingPointRange<Float>,
    onChange: (Float) -> Unit
) {
    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(label, fontSize = 11.sp, color = Color.White.copy(alpha = 0.78f), modifier = Modifier.width(46.dp))
        MeetzoSlider(
            value = value.coerceIn(range.start, range.endInclusive),
            onValueChange = onChange,
            valueRange = range,
            thumbColor = MeetzoGold,
            activeTrackColor = MeetzoGold,
            inactiveTrackColor = StudioBorder,
            modifier = Modifier.weight(1f)
        )
        Text(valueText, fontSize = 11.sp, color = Color.White.copy(alpha = 0.78f), modifier = Modifier.width(42.dp), textAlign = TextAlign.End)
    }
}

@Composable
private fun EdgeCropSlider(
    label: String,
    value: Int,
    maxValue: Int,
    onChange: (Int) -> Unit
) {
    val safeMax = maxValue.coerceAtLeast(0)
    Row(modifier = Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Text(label, fontSize = 11.sp, color = Color.White.copy(alpha = 0.78f), modifier = Modifier.width(46.dp))
        MeetzoSlider(
            value = value.coerceIn(0, safeMax).toFloat(),
            onValueChange = { onChange(it.roundToInt().coerceIn(0, safeMax)) },
            valueRange = 0f..safeMax.coerceAtLeast(1).toFloat(),
            enabled = safeMax > 0,
            thumbColor = Color.White,
            activeTrackColor = Color.White,
            inactiveTrackColor = StudioBorder,
            modifier = Modifier.weight(1f)
        )
        Text("${value}%", fontSize = 11.sp, color = Color.White.copy(alpha = 0.72f), modifier = Modifier.width(34.dp), textAlign = TextAlign.End)
    }
}
