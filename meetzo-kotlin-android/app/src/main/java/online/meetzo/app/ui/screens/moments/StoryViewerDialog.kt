package online.meetzo.app.ui.screens.moments

import android.content.Context
import android.view.LayoutInflater
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.annotation.OptIn
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.Send
import androidx.compose.material.icons.automirrored.rounded.VolumeOff
import androidx.compose.material.icons.automirrored.rounded.VolumeUp
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.TransformOrigin
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.IntSize
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.media3.common.AudioAttributes
import androidx.media3.common.C
import androidx.media3.common.MediaItem
import androidx.media3.common.PlaybackException
import androidx.media3.common.Player
import androidx.media3.common.Tracks
import androidx.media3.common.VideoSize
import androidx.media3.common.util.UnstableApi
import androidx.media3.database.StandaloneDatabaseProvider
import androidx.media3.datasource.DefaultHttpDataSource
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.cache.CacheDataSource
import androidx.media3.datasource.cache.LeastRecentlyUsedCacheEvictor
import androidx.media3.datasource.cache.SimpleCache
import androidx.media3.exoplayer.DefaultLoadControl
import androidx.media3.exoplayer.DefaultRenderersFactory
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.source.ProgressiveMediaSource
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import java.io.File
import coil.compose.AsyncImage
import coil.request.ImageRequest
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import online.meetzo.app.R
import online.meetzo.app.networking.apis.MomentStoryDto
import online.meetzo.app.networking.apis.StoryReplyDto
import online.meetzo.app.networking.apis.StoryViewerDto
import online.meetzo.app.ui.components.FullScreenOverlay
import online.meetzo.app.ui.components.rememberSafeBottomBarInsets
import online.meetzo.app.ui.components.rememberSafeTopBarInsets
import online.meetzo.app.ui.theme.MeetzoGold
import online.meetzo.app.networking.ApiClient
import online.meetzo.app.viewmodel.MomentsViewModel
import kotlin.math.roundToInt

@OptIn(UnstableApi::class)
@Composable
fun StoryViewerDialog(
    groups: List<StoryGroup>,
    initialGroupIndex: Int,
    initialStoryIndex: Int = 0,
    ownUid: String,
    viewModel: MomentsViewModel,
    onOpenChat: (String) -> Unit,
    onOpenProfile: (String) -> Unit,
    onEditStory: (MomentStoryDto) -> Unit,
    onDeleteStory: (MomentStoryDto) -> Unit,
    onNotify: (String) -> Unit,
    onDismiss: () -> Unit
) {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    var groupIdx by remember { mutableStateOf(initialGroupIndex.coerceIn(0, (groups.size - 1).coerceAtLeast(0))) }
    var storyIdx by remember { mutableStateOf(initialStoryIndex) }
    val progressState = remember { mutableFloatStateOf(0f) }
    var isHolding by remember { mutableStateOf(false) }
    var isMuted by remember { mutableStateOf(false) }
    var showInsightsSheet by remember { mutableStateOf(false) }
    var activeInsightTab by remember { mutableStateOf("views") } // views | replies
    var replyDraft by remember { mutableStateOf("") }
    var isSendingReply by remember { mutableStateOf(false) }
    var stageSize by remember { mutableStateOf(IntSize(1, 1)) }

    var viewers by remember { mutableStateOf<List<StoryViewerDto>>(emptyList()) }
    var replies by remember { mutableStateOf<List<StoryReplyDto>>(emptyList()) }
    var loadingInsights by remember { mutableStateOf(false) }

    val activeGroup = groups.getOrNull(groupIdx)
    val story = activeGroup?.let { group ->
        val maxIdx = (group.stories.size - 1).coerceAtLeast(0)
        group.stories.getOrNull(storyIdx.coerceIn(0, maxIdx))
    }

    if (activeGroup == null || story == null) {
        LaunchedEffect(Unit) { onDismiss() }
        return
    }

    val isOwnStory = story.uid == ownUid
    val isVideo = story.mediaType == "video"
    var lifecyclePaused by remember { mutableStateOf(false) }
    val paused = isHolding || showInsightsSheet || lifecyclePaused
    val mediaUrl = resolveStoryUrl(story.mediaUrl).orEmpty()
    val apiClient = remember(context) { ApiClient.getInstance(context) }
    val authenticatedVideo = isVideo && apiClient.isApiMediaUrl(mediaUrl)
    var attempt by remember(story.id) { mutableIntStateOf(0) }
    var tokenRetried by remember(story.id) { mutableStateOf(false) }
    var mediaReady by remember(story.id, attempt) { mutableStateOf(false) }
    var firstFrameRendered by remember(story.id, attempt) { mutableStateOf(false) }
    var buffering by remember(story.id, attempt) { mutableStateOf(isVideo) }
    var mediaFailed by remember(story.id, attempt) { mutableStateOf(mediaUrl.isBlank()) }
    var mediaErrorText by remember(story.id, attempt) { mutableStateOf<String?>(null) }
    var videoToken by remember(story.id, attempt) { mutableStateOf<String?>(null) }
    val posterUrl = remember(story.id, story.thumbnailUrl) { resolveStoryUrl(story.thumbnailUrl).orEmpty() }

    val lifecycleOwner = LocalLifecycleOwner.current
    DisposableEffect(lifecycleOwner) {
        val observer = LifecycleEventObserver { _, event ->
            when (event) {
                Lifecycle.Event.ON_PAUSE, Lifecycle.Event.ON_STOP -> lifecyclePaused = true
                Lifecycle.Event.ON_RESUME -> lifecyclePaused = false
                else -> Unit
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    LaunchedEffect(story.id, attempt, authenticatedVideo) {
        if (authenticatedVideo) {
            val token = apiClient.getValidAccessToken()
            if (token.isBlank()) mediaFailed = true else videoToken = token
        }
    }

    fun goNext() {
        if (storyIdx + 1 < activeGroup.stories.size) {
            storyIdx += 1
            progressState.floatValue = 0f
        } else if (groupIdx + 1 < groups.size) {
            groupIdx += 1
            storyIdx = 0
            progressState.floatValue = 0f
        } else {
            onDismiss()
        }
    }

    fun goPrev() {
        if (storyIdx > 0) {
            storyIdx -= 1
            progressState.floatValue = 0f
        } else if (groupIdx > 0) {
            groupIdx -= 1
            storyIdx = (groups[groupIdx].stories.size - 1).coerceAtLeast(0)
            progressState.floatValue = 0f
        } else {
            progressState.floatValue = 0f
        }
    }

    fun sendReply(text: String) {
        val clean = text.trim()
        if (clean.isBlank() || isSendingReply) return
        isSendingReply = true
        scope.launch {
            viewModel.replyToStory(story.id, clean)
                .onSuccess { data ->
                    replyDraft = ""
                    onNotify(if (data.matchId != null) "Reply delivered to your chat!" else "Reply sent!")
                }
                .onFailure { err ->
                    onNotify(err.message ?: "Failed to send reply.")
                }
            isSendingReply = false
        }
    }

    fun loadOwnInsights(targetTab: String) {
        activeInsightTab = targetTab
        showInsightsSheet = true
        loadingInsights = true
        scope.launch {
            viewModel.getStoryViews(story.id).onSuccess { viewers = it }
            viewModel.getStoryReplies(story.id).onSuccess { replies = it }
            loadingInsights = false
        }
    }

    LaunchedEffect(story.id) { progressState.floatValue = 0f }
    LaunchedEffect(story.id, mediaReady) {
        if (mediaReady && !isOwnStory) viewModel.viewStory(story.id)
    }

    val exoPlayer = remember(story.id, isVideo, mediaUrl, videoToken, attempt, ownUid) {
        if (!isVideo || mediaUrl.isBlank() || (authenticatedVideo && videoToken == null)) null
        else {
            val httpFactory = DefaultHttpDataSource.Factory()
                .setAllowCrossProtocolRedirects(true)
                .setConnectTimeoutMs(15_000)
                .setReadTimeoutMs(30_000)
            if (authenticatedVideo) {
                httpFactory.setDefaultRequestProperties(mapOf(
                    "Authorization" to "Bearer $videoToken",
                    "Origin" to "https://localhost",
                    "x-meetzo-platform" to "android"
                ))
            }
            val cache = StoryMediaCache.get(context)
            val dataSource = if (cache != null) {
                CacheDataSource.Factory()
                    .setCache(cache)
                    .setUpstreamDataSourceFactory(httpFactory)
                    .setCacheKeyFactory { dataSpec ->
                        val uri = dataSpec.uri
                        val query = uri.query?.let { "?$it" }.orEmpty()
                        "$ownUid|${uri.scheme.orEmpty()}:${uri.host.orEmpty()}:${uri.path.orEmpty()}$query"
                    }
                    .setFlags(CacheDataSource.FLAG_IGNORE_CACHE_ON_ERROR)
            } else {
                httpFactory
            }
            val mediaSource = ProgressiveMediaSource.Factory(dataSource).createMediaSource(MediaItem.fromUri(mediaUrl))
            val renderersFactory = DefaultRenderersFactory(context).setEnableDecoderFallback(true)
            val loadControl = DefaultLoadControl.Builder()
                .setBufferDurationsMs(2500, 20000, 1000, 2000)
                .build()
            val audioAttributes = AudioAttributes.Builder()
                .setUsage(C.USAGE_MEDIA)
                .setContentType(C.AUDIO_CONTENT_TYPE_MOVIE)
                .build()
            ExoPlayer.Builder(context, renderersFactory)
                .setLoadControl(loadControl)
                .setAudioAttributes(audioAttributes, true)
                .build().apply {
                    setMediaSource(mediaSource)
                    repeatMode = Player.REPEAT_MODE_OFF
                }
        }
    }

    var playerPrepared by remember(exoPlayer) { mutableStateOf(false) }

    DisposableEffect(exoPlayer) {
        val player = exoPlayer
        val listener = object : Player.Listener {
            override fun onPlaybackStateChanged(playbackState: Int) {
                buffering = playbackState == Player.STATE_BUFFERING
                if (playbackState == Player.STATE_READY && player != null) {
                    val hasVideoTrack = player.currentTracks.groups.any {
                        it.type == C.TRACK_TYPE_VIDEO && it.isSupported
                    }
                    if (!hasVideoTrack && player.videoFormat == null) {
                        buffering = false
                        mediaFailed = true
                        mediaErrorText = "No playable video track"
                        player.playWhenReady = false
                        return
                    }
                    if (firstFrameRendered) {
                        mediaReady = true
                        mediaErrorText = null
                    }
                }
            }

            override fun onTracksChanged(tracks: Tracks) {
                val videoGroups = tracks.groups.filter { it.type == C.TRACK_TYPE_VIDEO }
                if (videoGroups.isNotEmpty() && videoGroups.none { it.isSupported }) {
                    buffering = false
                    mediaFailed = true
                    mediaErrorText = "Unsupported video format"
                    player?.playWhenReady = false
                }
            }

            override fun onVideoSizeChanged(videoSize: VideoSize) {
                if (videoSize.width > 0 && videoSize.height > 0 && player?.playbackState == Player.STATE_READY && firstFrameRendered) {
                    mediaReady = true
                    mediaErrorText = null
                }
            }

            override fun onRenderedFirstFrame() {
                firstFrameRendered = true
                mediaReady = true
                buffering = false
                mediaErrorText = null
            }

            override fun onPlayerError(error: PlaybackException) {
                val is401 = isHttpUnauthorized(error)
                if (is401 && authenticatedVideo && !tokenRetried) {
                    tokenRetried = true
                    buffering = true
                    scope.launch {
                        val refreshed = apiClient.refreshAccessToken()
                        if (!refreshed.isNullOrBlank()) {
                            videoToken = refreshed
                        } else {
                            buffering = false
                            mediaFailed = true
                            mediaErrorText = "Session expired"
                        }
                    }
                    return
                }
                buffering = false
                mediaFailed = true
                mediaErrorText = error.errorCodeName
            }
        }
        player?.addListener(listener)
        onDispose {
            player?.removeListener(listener)
            player?.release()
        }
    }

    LaunchedEffect(exoPlayer, paused, isMuted) {
        exoPlayer?.volume = if (isMuted) 0f else 1f
        exoPlayer?.playWhenReady = !paused
    }

    // Progress driver (7s image timer or ExoPlayer timeline sync)
    // Writes to progressState.floatValue only — StoryProgressBars reads it in graphicsLayer
    // so the video surface, scrims, stickers, and overlays do NOT recompose every tick!
    LaunchedEffect(story.id, paused, exoPlayer, mediaReady, mediaFailed) {
        if (!mediaReady || mediaFailed || paused) return@LaunchedEffect
        if (isVideo && exoPlayer != null) {
            while (true) {
                delay(50)
                if (!paused) {
                    val dur = exoPlayer.duration.takeIf { it > 0L }
                        ?: ((story.durationSeconds ?: 15.0) * 1000.0).toLong().coerceAtLeast(1500L)
                    val pos = exoPlayer.currentPosition.coerceAtLeast(0L)
                    progressState.floatValue = (pos.toFloat() / dur.toFloat()).coerceIn(0f, 1f)
                    if (exoPlayer.playbackState == Player.STATE_ENDED) {
                        goNext()
                        break
                    }
                }
            }
        } else {
            val stepMs = 50L
            val totalMs = 7000f
            while (true) {
                delay(stepMs)
                if (!paused) {
                    progressState.floatValue = (progressState.floatValue + stepMs / totalMs).coerceIn(0f, 1f)
                    if (progressState.floatValue >= 1f) {
                        goNext()
                        break
                    }
                }
            }
        }
    }

    FullScreenOverlay(
        onDismiss = onDismiss,
        darkSystemBars = true
    ) {
        val topSafeInsets = rememberSafeTopBarInsets()
        val bottomSafeInsets = rememberSafeBottomBarInsets(includeIme = true)
        Surface(
            modifier = Modifier.fillMaxSize(),
            color = Color.Black,
            contentColor = Color.White
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .onSizeChanged { stageSize = it }
            ) {
                // Main Media Stage (TextureView avoids SurfaceView black-screen behind Compose Dialog overlays!)
                if (isVideo) {
                    if (exoPlayer != null) {
                        AndroidView(
                            factory = { ctx ->
                                val view = LayoutInflater.from(ctx)
                                    .inflate(R.layout.meetzo_story_player_view, null, false) as PlayerView
                                view.apply {
                                    player = exoPlayer
                                    useController = false
                                    resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                                    layoutParams = FrameLayout.LayoutParams(
                                        ViewGroup.LayoutParams.MATCH_PARENT,
                                        ViewGroup.LayoutParams.MATCH_PARENT
                                    )
                                    post {
                                        if (player === exoPlayer && exoPlayer.playbackState == Player.STATE_IDLE && !playerPrepared) {
                                            playerPrepared = true
                                            exoPlayer.prepare()
                                        }
                                    }
                                }
                            },
                            update = { view ->
                                if (view.player !== exoPlayer) view.player = exoPlayer
                                if (!playerPrepared) {
                                    view.post {
                                        if (view.player === exoPlayer && exoPlayer.playbackState == Player.STATE_IDLE && !playerPrepared) {
                                            playerPrepared = true
                                            exoPlayer.prepare()
                                        }
                                    }
                                }
                            },
                            onRelease = { it.player = null },
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                    // Keep poster visible until the first real video frame renders (eliminates black flash)
                    if (!firstFrameRendered && !mediaFailed && posterUrl.isNotBlank() && (!authenticatedVideo || videoToken != null)) {
                        val posterReq = remember(posterUrl, videoToken) {
                            ImageRequest.Builder(context)
                                .data(posterUrl)
                                .apply {
                                    if (authenticatedVideo && !videoToken.isNullOrBlank()) {
                                        addHeader("Authorization", "Bearer $videoToken")
                                    }
                                }
                                .crossfade(false)
                                .build()
                        }
                        AsyncImage(
                            model = posterReq,
                            contentDescription = story.caption.ifBlank { "Story preview" },
                            contentScale = ContentScale.Fit,
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                } else if (!mediaFailed) {
                    key(story.id, attempt) {
                        AsyncImage(
                            model = mediaUrl,
                            contentDescription = story.caption.ifBlank { "Story" },
                            contentScale = ContentScale.Fit,
                            modifier = Modifier.fillMaxSize(),
                            onSuccess = { mediaReady = true },
                            onError = { mediaFailed = true }
                        )
                    }
                }

                // Touch navigation & Hold-to-pause layer
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .pointerInput(story.id, groups.size, groupIdx, storyIdx) {
                            detectTapGestures(
                                onPress = {
                                    isHolding = true
                                    tryAwaitRelease()
                                    isHolding = false
                                },
                                onTap = { offset ->
                                    if (offset.x < stageSize.width * 0.34f) goPrev() else goNext()
                                }
                            )
                        }
                )

                if (mediaFailed) {
                    Column(Modifier.align(Alignment.Center).padding(24.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                        Text(
                            text = if (mediaErrorText != null) "Could not play this story ($mediaErrorText)" else "Could not load this story",
                            color = Color.White
                        )
                        Spacer(Modifier.height(10.dp))
                        Button(onClick = { attempt++ }) { Text("Retry") }
                    }
                } else if ((!mediaReady && !firstFrameRendered) || buffering) {
                    CircularProgressIndicator(Modifier.align(Alignment.Center).size(32.dp), color = Color.White)
                }

                // Top & bottom atmospheric scrims
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(140.dp)
                        .align(Alignment.TopCenter)
                        .background(Brush.verticalGradient(listOf(Color.Black.copy(alpha = 0.72f), Color.Transparent)))
                )
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(190.dp)
                        .align(Alignment.BottomCenter)
                        .background(Brush.verticalGradient(listOf(Color.Transparent, Color.Black.copy(alpha = 0.85f))))
                )

                // Render stickers
                story.stickers.forEach { st ->
                    Box(
                        modifier = Modifier
                            .offset {
                                IntOffset(
                                    ((st.x / 100.0) * stageSize.width).roundToInt() - 32,
                                    ((st.y / 100.0) * stageSize.height).roundToInt() - 32
                                )
                            }
                            .graphicsLayer {
                                scaleX = st.scale.toFloat()
                                scaleY = st.scale.toFloat()
                                rotationZ = st.rotation.toFloat()
                            }
                    ) {
                        Text(stickerEmojiFor(st.stickerId), fontSize = 36.sp)
                    }
                }

                // Render text overlays
                story.textOverlays.forEach { ov ->
                    val txtColor = remember(ov.color) {
                        runCatching { Color(android.graphics.Color.parseColor(ov.color)) }.getOrDefault(Color.White)
                    }
                    val txtSp = when (ov.size) {
                        "sm" -> 14.sp
                        "lg" -> 22.sp
                        else -> 17.sp
                    }
                    Box(
                        modifier = Modifier
                            .offset {
                                IntOffset(
                                    ((ov.x / 100.0) * stageSize.width).roundToInt() - 75,
                                    ((ov.y / 100.0) * stageSize.height).roundToInt() - 24
                                )
                            }
                            .clip(RoundedCornerShape(10.dp))
                            .background(if (ov.font == "pill") Color.Black.copy(alpha = 0.65f) else Color.Transparent)
                            .padding(horizontal = 10.dp, vertical = 4.dp)
                    ) {
                        Text(
                            text = ov.text,
                            color = txtColor,
                            fontSize = txtSp,
                            fontWeight = if (ov.font == "bold") FontWeight.ExtraBold else FontWeight.SemiBold,
                            fontFamily = if (ov.font == "classic") FontFamily.Serif else FontFamily.SansSerif
                        )
                    }
                }

                // Top Progress Bars + Author Header (inset safely below status bar & cutout)
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .align(Alignment.TopCenter)
                        .windowInsetsPadding(topSafeInsets)
                        .padding(horizontal = 12.dp, vertical = 10.dp)
                ) {
                    StoryProgressBars(
                        count = activeGroup.stories.size,
                        activeIndex = storyIdx,
                        progressState = progressState
                    )

                    Spacer(Modifier.height(10.dp))

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp),
                            modifier = Modifier.weight(1f)
                        ) {
                            Box(
                                modifier = Modifier
                                    .size(38.dp)
                                    .clip(CircleShape)
                                    .background(Color.White.copy(alpha = 0.16f))
                                    .clickable(enabled = !isOwnStory) { onOpenProfile(activeGroup.uid) },
                                contentAlignment = Alignment.Center
                            ) {
                                if (!activeGroup.avatarUrl.isNullOrBlank()) {
                                    AsyncImage(
                                        model = activeGroup.avatarUrl,
                                        contentDescription = activeGroup.userName,
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier.fillMaxSize()
                                    )
                                } else {
                                    Text(activeGroup.userName.take(1).uppercase(), color = Color.White, fontWeight = FontWeight.Bold)
                                }
                            }
                            Column {
                                Text(
                                    text = if (isOwnStory) "Your Story" else activeGroup.userName,
                                    color = Color.White,
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 14.sp,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis
                                )
                                Text(
                                    text = "${formatRelativeStoryTime(story.createdAt)} · ${parseStoryVisibilityLabel(story.visibility)}",
                                    color = Color.White.copy(alpha = 0.72f),
                                    fontSize = 11.sp
                                )
                            }
                        }

                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            if (isVideo) {
                                IconButton(onClick = { isMuted = !isMuted }) {
                                    Icon(
                                        if (isMuted) Icons.AutoMirrored.Rounded.VolumeOff else Icons.AutoMirrored.Rounded.VolumeUp,
                                        contentDescription = "Mute toggle",
                                        tint = Color.White
                                    )
                                }
                            }
                            if (isOwnStory) {
                                IconButton(onClick = { onEditStory(story) }) {
                                    Icon(Icons.Rounded.Edit, contentDescription = "Edit story", tint = Color.White)
                                }
                                IconButton(onClick = { onDeleteStory(story) }) {
                                    Icon(Icons.Rounded.DeleteOutline, contentDescription = "Delete story", tint = Color(0xFFFDA4AF))
                                }
                            }
                            IconButton(onClick = onDismiss) {
                                Icon(Icons.Rounded.Close, contentDescription = "Close story", tint = Color.White)
                            }
                        }
                    }
                }

                // Bottom Caption + Owner Insights OR Quick Reply Bar (sits cleanly above nav bar & IME)
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .align(Alignment.BottomCenter)
                        .windowInsetsPadding(bottomSafeInsets)
                        .padding(horizontal = 14.dp, vertical = 12.dp)
                ) {
                    if (story.caption.isNotBlank()) {
                        Surface(
                            color = Color.Black.copy(alpha = 0.56f),
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.padding(bottom = 12.dp)
                        ) {
                            Text(
                                text = story.caption,
                                color = Color.White,
                                fontSize = 14.sp,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp)
                            )
                        }
                    }

                    if (isOwnStory) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            OutlinedButton(
                                onClick = { loadOwnInsights("views") },
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(999.dp),
                                border = BorderStroke(1.dp, Color.White.copy(alpha = 0.35f)),
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White)
                            ) {
                                Icon(Icons.Rounded.Visibility, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("${story.viewCount} Views", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                            }
                            OutlinedButton(
                                onClick = { loadOwnInsights("replies") },
                                modifier = Modifier.weight(1f),
                                shape = RoundedCornerShape(999.dp),
                                border = BorderStroke(1.dp, Color.White.copy(alpha = 0.35f)),
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = Color.White)
                            ) {
                                Icon(Icons.Rounded.ChatBubbleOutline, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("${story.replyCount} Replies", fontSize = 13.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    } else {
                        // Quick emoji chips
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(bottom = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            listOf("❤️", "✨", "👏", "😂").forEach { emoji ->
                                Surface(
                                    color = Color.White.copy(alpha = 0.16f),
                                    shape = CircleShape,
                                    modifier = Modifier.clickable(enabled = !isSendingReply) { sendReply(emoji) }
                                ) {
                                    Text(emoji, fontSize = 18.sp, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp))
                                }
                            }
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            OutlinedTextField(
                                value = replyDraft,
                                onValueChange = { if (it.length <= 400) replyDraft = it },
                                placeholder = { Text("Send a reply...", color = Color.White.copy(alpha = 0.6f), fontSize = 13.sp) },
                                singleLine = true,
                                shape = RoundedCornerShape(999.dp),
                                modifier = Modifier.weight(1f),
                                colors = OutlinedTextFieldDefaults.colors(
                                    focusedTextColor = Color.White,
                                    unfocusedTextColor = Color.White,
                                    focusedBorderColor = Color.White.copy(alpha = 0.7f),
                                    unfocusedBorderColor = Color.White.copy(alpha = 0.35f)
                                )
                            )
                            IconButton(
                                onClick = { sendReply(replyDraft) },
                                enabled = replyDraft.isNotBlank() && !isSendingReply,
                                modifier = Modifier
                                    .size(46.dp)
                                    .clip(CircleShape)
                                    .background(Color.White)
                            ) {
                                Icon(Icons.AutoMirrored.Rounded.Send, contentDescription = "Reply", tint = Color.Black)
                            }
                        }
                    }
                }
            }
        }
    }

    // Own Story Views & Replies Sheet
    if (showInsightsSheet && isOwnStory) {
        AlertDialog(
            onDismissRequest = { showInsightsSheet = false },
            title = {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(
                        selected = activeInsightTab == "views",
                        onClick = { activeInsightTab = "views" },
                        label = { Text("Views (${viewers.size})") }
                    )
                    FilterChip(
                        selected = activeInsightTab == "replies",
                        onClick = { activeInsightTab = "replies" },
                        label = { Text("Replies (${replies.size})") }
                    )
                }
            },
            text = {
                if (loadingInsights) {
                    Box(modifier = Modifier.fillMaxWidth().height(120.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                } else if (activeInsightTab == "views") {
                    if (viewers.isEmpty()) {
                        Text("No viewers yet.")
                    } else {
                        LazyColumn(modifier = Modifier.heightIn(max = 280.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            items(viewers, key = { it.viewerUid + it.viewedAt }) { v ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(10.dp))
                                        .clickable {
                                            showInsightsSheet = false
                                            onOpenProfile(v.viewerUid)
                                        }
                                        .padding(vertical = 6.dp, horizontal = 4.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Column {
                                        Text(
                                            buildString {
                                                append(v.viewerName.ifBlank { "Member" })
                                                v.viewerAge?.let { append(", $it") }
                                            },
                                            fontWeight = FontWeight.SemiBold,
                                            fontSize = 14.sp
                                        )
                                        if (v.viewerLocation.isNotBlank()) {
                                            Text(v.viewerLocation, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                    }
                                    Text(formatRelativeStoryTime(v.viewedAt), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                } else {
                    if (replies.isEmpty()) {
                        Text("No replies yet.")
                    } else {
                        LazyColumn(modifier = Modifier.heightIn(max = 280.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                            items(replies, key = { it.id }) { rep ->
                                Surface(
                                    shape = RoundedCornerShape(12.dp),
                                    color = MaterialTheme.colorScheme.surfaceVariant,
                                    modifier = Modifier.fillMaxWidth()
                                ) {
                                    Column(modifier = Modifier.padding(10.dp)) {
                                        Row(
                                            modifier = Modifier.fillMaxWidth(),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(rep.senderName.ifBlank { "Member" }, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                            Text(formatRelativeStoryTime(rep.createdAt), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                        Spacer(Modifier.height(4.dp))
                                        Text(rep.messageText, fontSize = 13.sp)
                                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.padding(top = 6.dp)) {
                                            TextButton(
                                                onClick = {
                                                    showInsightsSheet = false
                                                    onOpenProfile(rep.senderUid)
                                                },
                                                contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                                            ) {
                                                Text("View Profile", fontSize = 12.sp)
                                            }
                                            if (!rep.matchId.isNullOrBlank()) {
                                                TextButton(
                                                    onClick = {
                                                        showInsightsSheet = false
                                                        onDismiss()
                                                        onOpenChat(rep.matchId)
                                                    },
                                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                                                ) {
                                                    Text("Open Chat", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { showInsightsSheet = false }) { Text("Close") }
            }
        )
    }
}

@Composable
private fun StoryProgressBars(
    count: Int,
    activeIndex: Int,
    progressState: FloatState
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(4.dp)
    ) {
        for (idx in 0 until count) {
            Box(
                modifier = Modifier
                    .weight(1f)
                    .height(3.dp)
                    .clip(RoundedCornerShape(999.dp))
                    .background(Color.White.copy(alpha = 0.28f))
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxSize()
                        .graphicsLayer {
                            transformOrigin = TransformOrigin(0f, 0.5f)
                            scaleX = when {
                                idx < activeIndex -> 1f
                                idx > activeIndex -> 0f
                                else -> progressState.floatValue.coerceIn(0f, 1f)
                            }
                        }
                        .background(Color.White)
                )
            }
        }
    }
}

@OptIn(UnstableApi::class)
private fun isHttpUnauthorized(error: PlaybackException): Boolean {
    var cause: Throwable? = error.cause
    var depth = 0
    while (cause != null && depth < 5) {
        if (cause is HttpDataSource.InvalidResponseCodeException && cause.responseCode == 401) {
            return true
        }
        cause = cause.cause
        depth += 1
    }
    return false
}

@OptIn(UnstableApi::class)
private object StoryMediaCache {
    private const val MAX_CACHE_BYTES = 64L * 1024L * 1024L
    private const val CACHE_DIR_NAME = "meetzo_story_cache"

    @Volatile
    private var instance: SimpleCache? = null

    fun get(context: Context): SimpleCache? {
        instance?.let { return it }
        return synchronized(this) {
            instance ?: runCatching {
                val appContext = context.applicationContext
                val dir = File(appContext.cacheDir, CACHE_DIR_NAME)
                val dbProvider = StandaloneDatabaseProvider(appContext)
                SimpleCache(dir, LeastRecentlyUsedCacheEvictor(MAX_CACHE_BYTES), dbProvider)
            }.getOrNull()?.also { instance = it }
        }
    }
}
