package online.meetzo.app.ui.screens.chat

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.RepeatMode
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.ExperimentalFoundationApi
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.combinedClickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import androidx.core.content.ContextCompat
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import online.meetzo.app.model.ChatMessage
import online.meetzo.app.model.MessageDeliveryStatus
import online.meetzo.app.networking.apis.*
import online.meetzo.app.ui.components.ProfileAvatar
import online.meetzo.app.ui.components.ProfileDetailSheet
import online.meetzo.app.ui.components.rememberSafeSheetBottomInsets
import online.meetzo.app.utils.AudioRecorderPlayer
import online.meetzo.app.viewmodel.AuthViewModel
import online.meetzo.app.viewmodel.ChatViewModel
import online.meetzo.app.viewmodel.MatchViewModel
import online.meetzo.app.viewmodel.UserViewModel
import java.io.File
import org.json.JSONObject

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ChatScreen(
    matchId: String,
    navController: NavController,
    onBack: () -> Unit
) {
    val chatViewModel: ChatViewModel = hiltViewModel()
    val matchViewModel: MatchViewModel = hiltViewModel()
    val userViewModel: UserViewModel = hiltViewModel()
    val authViewModel: AuthViewModel = hiltViewModel()

    val messagesLiveData = remember(matchId) { chatViewModel.getMessagesLiveData(matchId) }
    val pinnedLiveData = remember(matchId) { chatViewModel.getPinnedLiveData(matchId) }
    val messages by messagesLiveData.observeAsState(emptyList())
    val pinnedMessages by pinnedLiveData.observeAsState(emptyList())
    val matches by matchViewModel.matches.observeAsState(emptyList())
    val currentUser by authViewModel.userData.observeAsState()
    val onlineUsers by chatViewModel.onlineUsers.collectAsState()
    val lastSeenUsers by chatViewModel.lastSeenUsers.collectAsState()
    val isConnected by chatViewModel.isConnected.collectAsState()
    val partnerTypingMap by chatViewModel.partnerTyping.observeAsState(emptyMap())
    val isLoading by chatViewModel.isLoading.observeAsState(false)

    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val listState = rememberLazyListState()
    val snackbarHostState = remember { SnackbarHostState() }
    val audioHelper = remember { AudioRecorderPlayer(context) }

    val match = matches.firstOrNull { it.id == matchId }
    val partnerUid = remember(match, currentUser?.uid, matchId) {
        match?.resolvePartnerUid(currentUser?.uid)
            ?: matchId.split('_').firstOrNull { it != currentUser?.uid }.orEmpty()
    }
    var partnerProfile by remember { mutableStateOf<ProfileUserData?>(null) }

    var draft by remember { mutableStateOf("") }
    var replyToMessage by remember { mutableStateOf<ChatMessage?>(null) }
    var editingMessage by remember { mutableStateOf<ChatMessage?>(null) }
    var selectedMessage by remember { mutableStateOf<ChatMessage?>(null) }
    var translatedTexts by remember { mutableStateOf<Map<String, String>>(emptyMap()) }
    var playingMsgId by remember { mutableStateOf<String?>(null) }
    var isRecordingVoice by remember { mutableStateOf(false) }
    var recordingSeconds by remember { mutableIntStateOf(0) }
    var pendingVoiceFile by remember { mutableStateOf<File?>(null) }
    var pendingVoiceDuration by remember { mutableIntStateOf(0) }
    var isPlayingPendingVoice by remember { mutableStateOf(false) }
    var pendingImageUri by remember { mutableStateOf<Uri?>(null) }
    var pendingImageFile by remember { mutableStateOf<File?>(null) }
    var pendingImageMime by remember { mutableStateOf("image/jpeg") }
    var isSendingMedia by remember { mutableStateOf(false) }

    var showMenu by remember { mutableStateOf(false) }
    var showSearchBar by remember { mutableStateOf(false) }
    var searchQuery by remember { mutableStateOf("") }
    var searchResults by remember { mutableStateOf<List<SearchMessageResult>>(emptyList()) }
    var showIcebreakerSheet by remember { mutableStateOf(false) }
    var icebreakers by remember { mutableStateOf<List<IcebreakerItem>>(emptyList()) }
    var starters by remember { mutableStateOf<List<ConversationStarterDto>>(emptyList()) }
    var showScheduledDialog by remember { mutableStateOf(false) }
    var scheduledList by remember { mutableStateOf<List<ScheduledMessageItem>>(emptyList()) }
    var scheduleMinutes by remember { mutableStateOf("30") }
    var showDisappearingDialog by remember { mutableStateOf(false) }
    var disappearingEnabled by remember { mutableStateOf(false) }
    var showProfileSheet by remember { mutableStateOf(false) }
    var showUnmatchConfirm by remember { mutableStateOf(false) }
    var fullScreenImage by remember { mutableStateOf<Pair<String, String?>?>(null) }

    DisposableEffect(Unit) {
        onDispose {
            audioHelper.release()
            runCatching { pendingVoiceFile?.delete() }
            runCatching { pendingImageFile?.delete() }
            if (partnerUid.isNotBlank()) chatViewModel.sendStopTyping(matchId, partnerUid)
        }
    }

    LaunchedEffect(isRecordingVoice) {
        if (isRecordingVoice) {
            recordingSeconds = 0
            while (isRecordingVoice) {
                delay(1000)
                recordingSeconds += 1
            }
        }
    }

    LaunchedEffect(matchId, partnerUid) {
        if (matches.isEmpty()) matchViewModel.loadMatches()
        chatViewModel.loadHistory(matchId)
        chatViewModel.loadPinnedMessages(matchId)
        chatViewModel.getDisappearing(matchId).onSuccess { disappearingEnabled = it.enabled }
        if (partnerUid.isNotBlank()) {
            chatViewModel.requestPresence(listOf(partnerUid))
            userViewModel.getProfile(partnerUid).onSuccess { partnerProfile = it }
        }
    }

    LaunchedEffect(matchId, isConnected) {
        if (isConnected) {
            chatViewModel.loadHistory(matchId)
        }
    }

    LaunchedEffect(messages.size) {
        if (messages.isNotEmpty()) {
            listState.animateScrollToItem(messages.lastIndex)
        }
    }

    val myUid = currentUser?.uid.orEmpty()
    val unreadPartnerIds = remember(messages, myUid) {
        if (myUid.isBlank()) emptyList()
        else messages.filter { it.senderUid.isNotBlank() && it.senderUid != myUid && !it.read }.map { it.id }
    }
    LaunchedEffect(matchId, partnerUid, myUid, unreadPartnerIds, isConnected) {
        if (myUid.isNotBlank() && partnerUid.isNotBlank() && unreadPartnerIds.isNotEmpty()) {
            chatViewModel.markMatchRead(matchId, partnerUid, unreadPartnerIds)
        }
    }

    // Typing debounce
    LaunchedEffect(draft) {
        if (partnerUid.isBlank()) return@LaunchedEffect
        if (draft.isNotBlank()) {
            chatViewModel.sendTyping(matchId, partnerUid)
            delay(2500)
            chatViewModel.sendStopTyping(matchId, partnerUid)
        } else {
            chatViewModel.sendStopTyping(matchId, partnerUid)
        }
    }

    val mediaPicker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri == null || partnerUid.isBlank()) return@rememberLauncherForActivityResult
        scope.launch {
            runCatching {
                val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return@runCatching
                val mime = context.contentResolver.getType(uri) ?: "image/jpeg"
                val tmp = File(context.cacheDir, "chat_media_${System.currentTimeMillis()}.jpg")
                tmp.writeBytes(bytes)
                runCatching { pendingImageFile?.delete() }
                pendingImageUri = uri
                pendingImageFile = tmp
                pendingImageMime = mime
            }.onFailure {
                snackbarHostState.showSnackbar("Failed to load photo")
            }
        }
    }

    val micPermissionLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) {
            isRecordingVoice = audioHelper.startRecording() != null
        } else {
            scope.launch { snackbarHostState.showSnackbar("Microphone permission required for voice notes") }
        }
    }

    val isPartnerOnline = onlineUsers[partnerUid] == true
    val isPartnerTyping = partnerTypingMap[matchId] == true
    val partnerLastSeenIso = lastSeenUsers[partnerUid]?.takeIf { it.isNotBlank() } ?: partnerProfile?.lastSeenAt

    LaunchedEffect(messages.size, isPartnerTyping) {
        if (messages.isNotEmpty() || isPartnerTyping) {
            val lastIdx = messages.lastIndex + (if (isPartnerTyping) 1 else 0)
            if (lastIdx >= 0) listState.animateScrollToItem(lastIdx)
        }
    }

    Scaffold(
        containerColor = MaterialTheme.colorScheme.background,
        snackbarHost = { SnackbarHost(snackbarHostState) },
        topBar = {
            TopAppBar(
                title = {
                    Row(
                        verticalAlignment = Alignment.CenterVertically,
                        modifier = Modifier.clickable { if (partnerProfile != null) showProfileSheet = true }
                    ) {
                        ProfileAvatar(
                            url = partnerProfile?.primaryPhoto,
                            name = partnerProfile?.fullName ?: "M",
                            size = 38.dp,
                            verified = partnerProfile?.isVerified == true,
                            online = isPartnerOnline
                        )
                        Spacer(Modifier.width(10.dp))
                        Column {
                            Text(
                                text = partnerProfile?.fullName?.ifBlank { "Conversation" } ?: "Conversation",
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 16.sp
                            )
                            Text(
                                text = when {
                                    isPartnerTyping -> "typing..."
                                    isPartnerOnline -> "Active now"
                                    !partnerLastSeenIso.isNullOrBlank() -> formatLastSeenStatus(partnerLastSeenIso)
                                    disappearingEnabled -> "Disappearing messages ON"
                                    else -> "Offline · Tap for profile"
                                },
                                fontSize = 11.5.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                color = when {
                                    isPartnerTyping -> MaterialTheme.colorScheme.primary
                                    isPartnerOnline -> Color(0xFF16A34A)
                                    else -> MaterialTheme.colorScheme.onSurfaceVariant
                                },
                                fontWeight = if (isPartnerTyping || isPartnerOnline) FontWeight.Medium else FontWeight.Normal
                            )
                        }
                    }
                },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    IconButton(onClick = {
                        if (partnerUid.isNotBlank()) navController.navigate("call/$matchId/$partnerUid/audio")
                    }) {
                        Icon(Icons.Filled.Call, contentDescription = "Voice Call")
                    }
                    IconButton(onClick = {
                        if (partnerUid.isNotBlank()) navController.navigate("call/$matchId/$partnerUid/video")
                    }) {
                        Icon(Icons.Filled.Videocam, contentDescription = "Video Call")
                    }
                    Box {
                        IconButton(onClick = { showMenu = true }) {
                            Icon(Icons.Filled.MoreVert, contentDescription = "Options")
                        }
                        DropdownMenu(expanded = showMenu, onDismissRequest = { showMenu = false }) {
                            DropdownMenuItem(
                                text = { Text("Search messages") },
                                leadingIcon = { Icon(Icons.Filled.Search, null) },
                                onClick = { showMenu = false; showSearchBar = !showSearchBar }
                            )
                            DropdownMenuItem(
                                text = { Text("Scheduled messages") },
                                leadingIcon = { Icon(Icons.Filled.ScheduleSend, null) },
                                onClick = {
                                    showMenu = false
                                    scope.launch {
                                        chatViewModel.getScheduledMessages(matchId).onSuccess { scheduledList = it }
                                        showScheduledDialog = true
                                    }
                                }
                            )
                            DropdownMenuItem(
                                text = { Text(if (disappearingEnabled) "Disappearing: ON" else "Disappearing: OFF") },
                                leadingIcon = { Icon(Icons.Filled.Timer, null) },
                                onClick = { showMenu = false; showDisappearingDialog = true }
                            )
                            DropdownMenuItem(
                                text = { Text("Send Virtual Gift") },
                                leadingIcon = { Icon(Icons.Filled.CardGiftcard, null) },
                                onClick = { showMenu = false; navController.navigate("gifts?toUid=$partnerUid&matchId=$matchId") }
                            )
                            DropdownMenuItem(
                                text = { Text("Date Safety Planner") },
                                leadingIcon = { Icon(Icons.Filled.Shield, null) },
                                onClick = { showMenu = false; navController.navigate("safety/plan") }
                            )
                            DropdownMenuItem(
                                text = { Text("AI Relationship Coach") },
                                leadingIcon = { Icon(Icons.Filled.Psychology, null) },
                                onClick = {
                                    showMenu = false
                                    val name = partnerProfile?.fullName?.takeIf { it.isNotBlank() } ?: "Match"
                                    navController.navigate("coach/$matchId/${Uri.encode(name)}")
                                }
                            )
                            DropdownMenuItem(
                                text = { Text("Clear Chat") },
                                leadingIcon = { Icon(Icons.Filled.DeleteSweep, null) },
                                onClick = { showMenu = false; chatViewModel.clearChat(matchId) }
                            )
                            DropdownMenuItem(
                                text = { Text("Unmatch", color = MaterialTheme.colorScheme.error) },
                                leadingIcon = { Icon(Icons.Filled.HeartBroken, null, tint = MaterialTheme.colorScheme.error) },
                                onClick = { showMenu = false; showUnmatchConfirm = true }
                            )
                        }
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.surface)
            )
        }
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .consumeWindowInsets(innerPadding)
                .imePadding()
        ) {
            if (showSearchBar) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    OutlinedTextField(
                        value = searchQuery,
                        onValueChange = { searchQuery = it },
                        placeholder = { Text("Search chat...") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(onClick = {
                        scope.launch {
                            chatViewModel.searchMessages(matchId, searchQuery).onSuccess { searchResults = it }
                        }
                    }) { Icon(Icons.Filled.Search, contentDescription = "Search") }
                    IconButton(onClick = { showSearchBar = false; searchResults = emptyList() }) {
                        Icon(Icons.Filled.Close, contentDescription = "Close search")
                    }
                }
                if (searchResults.isNotEmpty()) {
                    Card(modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp)) {
                        Column(modifier = Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("Search results (${searchResults.size})", fontWeight = FontWeight.Bold, fontSize = 12.sp)
                            searchResults.take(4).forEach { r ->
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(8.dp))
                                        .clickable {
                                            val targetIdx = messages.indexOfFirst { it.id == r.id }
                                            if (targetIdx >= 0) {
                                                scope.launch { listState.animateScrollToItem(targetIdx) }
                                            }
                                            showSearchBar = false
                                        }
                                        .padding(vertical = 4.dp, horizontal = 4.dp)
                                ) {
                                    Text("• ${r.content}", fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                }
            }

            if (pinnedMessages.isNotEmpty()) {
                Surface(
                    color = MaterialTheme.colorScheme.secondaryContainer,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.clickable {
                            val target = messages.indexOfFirst { it.id == pinnedMessages.first().messageId }
                            if (target >= 0) scope.launch { listState.animateScrollToItem(target) }
                            else scope.launch { snackbarHostState.showSnackbar("Pinned message is not in the loaded history") }
                        }.padding(horizontal = 14.dp, vertical = 4.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Filled.PushPin, contentDescription = null, modifier = Modifier.size(16.dp))
                        Spacer(Modifier.width(8.dp))
                        Text(
                            text = "Pinned: ${pinnedMessages.first().content}",
                            fontSize = 13.sp,
                            maxLines = 1,
                            modifier = Modifier.weight(1f)
                        )
                        var pinMenu by remember { mutableStateOf(false) }
                        Box {
                            IconButton(onClick = { pinMenu = true }) {
                                Icon(Icons.Filled.MoreVert, contentDescription = "Pinned message options")
                            }
                            DropdownMenu(expanded = pinMenu, onDismissRequest = { pinMenu = false }) {
                                pinnedMessages.forEach { pin ->
                                    DropdownMenuItem(text = { Text("Unpin: ${pin.content.take(32)}") }, onClick = {
                                        pinMenu = false
                                        scope.launch {
                                            chatViewModel.unpinMessage(matchId, pin.messageId).onFailure {
                                                snackbarHostState.showSnackbar(it.message ?: "Could not unpin message")
                                            }
                                        }
                                    })
                                }
                            }
                        }
                    }
                }
            }

            if (messages.isEmpty()) {
                Box(modifier = Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) {
                    if (isLoading) {
                        CircularProgressIndicator()
                    } else {
                        Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(32.dp)) {
                            Text(
                                text = "No messages yet.\nSay hello or try an AI icebreaker!",
                                fontSize = 15.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant,
                                textAlign = TextAlign.Center
                            )
                            Spacer(Modifier.height(12.dp))
                            OutlinedButton(onClick = {
                                scope.launch {
                                    chatViewModel.getConversationStarters(matchId).onSuccess { starters = it }
                                    chatViewModel.getIcebreakers(partnerUid).onSuccess { icebreakers = it.icebreakers }
                                    showIcebreakerSheet = true
                                }
                            }) {
                                Icon(Icons.Filled.AutoAwesome, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Icebreakers & AI Starters")
                            }
                        }
                    }
                    if (isPartnerTyping) {
                        Box(
                            modifier = Modifier
                                .align(Alignment.BottomStart)
                                .padding(14.dp)
                        ) {
                            TypingIndicatorBubble(
                                avatarUrl = partnerProfile?.primaryPhoto,
                                name = partnerProfile?.fullName ?: "M"
                            )
                        }
                    }
                }
            } else {
                LazyColumn(
                    state = listState,
                    modifier = Modifier.weight(1f).fillMaxWidth(),
                    contentPadding = PaddingValues(14.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(messages, key = { it.id }) { message ->
                        val replyTarget = message.replyTo?.let { rid -> messages.firstOrNull { it.id == rid } }
                        MessageBubble(
                            message = message,
                            replyPreview = replyTarget?.content?.let(::formatMessagePreviewText),
                            translatedText = translatedTexts[message.id],
                            isMine = message.senderUid == currentUser?.uid,
                            isPlayingAudio = playingMsgId == message.id,
                            onPlayVoice = { url ->
                                if (playingMsgId == message.id) {
                                    audioHelper.stopPlayback()
                                    playingMsgId = null
                                } else {
                                    playingMsgId = message.id
                                    audioHelper.playUrl(url, onCompletion = { playingMsgId = null }, onError = { playingMsgId = null })
                                }
                            },
                            onOpenImage = { url, caption ->
                                fullScreenImage = url to caption
                            },
                            onLongPress = { selectedMessage = message },
                            onRetry = {
                                val senderUid = currentUser?.uid.orEmpty()
                                if (senderUid.isNotBlank()) {
                                    scope.launch { chatViewModel.retryOutboxMessage(message.id, senderUid) }
                                }
                            }
                        )
                    }
                    if (isPartnerTyping) {
                        item(key = "partner_typing_bubble") {
                            TypingIndicatorBubble(
                                avatarUrl = partnerProfile?.primaryPhoto,
                                name = partnerProfile?.fullName ?: "M"
                            )
                        }
                    }
                }
            }

            // Reply / Edit banner
            if (replyToMessage != null || editingMessage != null) {
                Surface(color = MaterialTheme.colorScheme.surfaceVariant, modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 6.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = if (editingMessage != null) "Editing: ${formatMessagePreviewText(editingMessage!!.content)}" else "Replying to: ${formatMessagePreviewText(replyToMessage!!.content)}",
                            fontSize = 12.sp,
                            maxLines = 1,
                            modifier = Modifier.weight(1f)
                        )
                        IconButton(onClick = {
                            if (editingMessage != null) draft = ""
                            replyToMessage = null
                            editingMessage = null
                        }, modifier = Modifier.size(28.dp)) {
                            Icon(Icons.Filled.Close, contentDescription = "Cancel", modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }

            // Pending Photo Preview (before send)
            val stagedImageFile = pendingImageFile
            val stagedImageUri = pendingImageUri
            if (stagedImageFile != null && stagedImageUri != null) {
                Surface(
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        AsyncImage(
                            model = stagedImageUri,
                            contentDescription = "Photo preview",
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.size(56.dp).clip(RoundedCornerShape(10.dp))
                        )
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Photo ready to send", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                            Text("Review before sending", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        IconButton(
                            enabled = !isSendingMedia,
                            onClick = {
                                runCatching { stagedImageFile.delete() }
                                pendingImageFile = null
                                pendingImageUri = null
                            }
                        ) {
                            Icon(Icons.Filled.Close, contentDescription = "Discard photo")
                        }
                        Button(
                            enabled = !isSendingMedia && partnerUid.isNotBlank(),
                            onClick = {
                                val myUid = currentUser?.uid ?: return@Button
                                isSendingMedia = true
                                scope.launch {
                                    val res = chatViewModel.uploadAndSendMedia(matchId, partnerUid, myUid, stagedImageFile, pendingImageMime, "[PHOTO]")
                                    runCatching { stagedImageFile.delete() }
                                    pendingImageFile = null
                                    pendingImageUri = null
                                    isSendingMedia = false
                                    if (res.isFailure) {
                                        snackbarHostState.showSnackbar(res.exceptionOrNull?.message ?: "Failed to send photo")
                                    }
                                }
                            },
                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp)
                        ) {
                            Text(if (isSendingMedia) "Sending..." else "Send", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }

            // Pending Recorded Voice Note Preview (listen / play / discard / send)
            val stagedVoice = pendingVoiceFile
            if (stagedVoice != null) {
                Surface(
                    color = MaterialTheme.colorScheme.surfaceVariant,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        IconButton(
                            onClick = {
                                if (isPlayingPendingVoice) {
                                    audioHelper.stopPlayback()
                                    isPlayingPendingVoice = false
                                } else {
                                    isPlayingPendingVoice = true
                                    audioHelper.playLocalFile(
                                        stagedVoice,
                                        onCompletion = { isPlayingPendingVoice = false },
                                        onError = { isPlayingPendingVoice = false }
                                    )
                                }
                            },
                            modifier = Modifier
                                .size(38.dp)
                                .clip(CircleShape)
                                .background(MaterialTheme.colorScheme.primary)
                        ) {
                            Icon(
                                if (isPlayingPendingVoice) Icons.Filled.Pause else Icons.Filled.PlayArrow,
                                contentDescription = "Listen voice recording",
                                tint = MaterialTheme.colorScheme.onPrimary
                            )
                        }
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                if (isPlayingPendingVoice) "Playing recording..." else "Voice note (${pendingVoiceDuration}s)",
                                fontSize = 13.sp,
                                fontWeight = FontWeight.SemiBold
                            )
                            Text("Listen before sending", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        IconButton(
                            enabled = !isSendingMedia,
                            onClick = {
                                audioHelper.stopPlayback()
                                isPlayingPendingVoice = false
                                runCatching { stagedVoice.delete() }
                                pendingVoiceFile = null
                            }
                        ) {
                            Icon(Icons.Filled.DeleteOutline, contentDescription = "Discard voice note", tint = MaterialTheme.colorScheme.error)
                        }
                        Button(
                            enabled = !isSendingMedia && partnerUid.isNotBlank(),
                            onClick = {
                                val myUid = currentUser?.uid ?: return@Button
                                val duration = pendingVoiceDuration
                                audioHelper.stopPlayback()
                                isPlayingPendingVoice = false
                                isSendingMedia = true
                                scope.launch {
                                    val res = chatViewModel.uploadAndSendMedia(
                                        matchId = matchId,
                                        targetUid = partnerUid,
                                        senderUid = myUid,
                                        file = stagedVoice,
                                        mimeType = "audio/mp4",
                                        prefixTag = "[VOICE]",
                                        durationSeconds = duration
                                    )
                                    runCatching { stagedVoice.delete() }
                                    pendingVoiceFile = null
                                    isSendingMedia = false
                                    if (res.isFailure) {
                                        snackbarHostState.showSnackbar(res.exceptionOrNull?.message ?: "Failed to send voice note")
                                    }
                                }
                            },
                            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 6.dp)
                        ) {
                            Text(if (isSendingMedia) "Sending..." else "Send", fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }

            // Sleek Rounded Pill Composer Row
            Surface(
                color = MaterialTheme.colorScheme.surface,
                tonalElevation = 2.dp,
                shadowElevation = 4.dp,
                modifier = Modifier.fillMaxWidth()
            ) {
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 8.dp, vertical = 7.dp),
                    verticalAlignment = Alignment.Bottom,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Surface(
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
                        shape = RoundedCornerShape(26.dp),
                        border = BorderStroke(
                            1.dp,
                            if (isRecordingVoice) MaterialTheme.colorScheme.error.copy(alpha = 0.55f)
                            else MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.55f)
                        ),
                        modifier = Modifier.weight(1f, fill = true)
                    ) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 4.dp, vertical = 4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            IconButton(
                                onClick = {
                                    scope.launch {
                                        chatViewModel.getConversationStarters(matchId).onSuccess { starters = it }
                                        chatViewModel.getIcebreakers(partnerUid).onSuccess { icebreakers = it.icebreakers }
                                        showIcebreakerSheet = true
                                    }
                                },
                                modifier = Modifier.size(34.dp)
                            ) {
                                Icon(
                                    Icons.Filled.AutoAwesome,
                                    contentDescription = "Icebreakers",
                                    tint = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.size(19.dp)
                                )
                            }

                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .heightIn(min = 34.dp, max = 104.dp)
                                    .padding(horizontal = 4.dp, vertical = 6.dp),
                                contentAlignment = Alignment.CenterStart
                            ) {
                                if (draft.isEmpty()) {
                                    Text(
                                        text = if (isRecordingVoice) "Recording ${recordingSeconds}s · tap stop" else "Message...",
                                        color = if (isRecordingVoice) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                                        fontSize = 14.5.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                                BasicTextField(
                                    value = draft,
                                    onValueChange = { draft = it },
                                    textStyle = MaterialTheme.typography.bodyMedium.copy(
                                        color = MaterialTheme.colorScheme.onSurface,
                                        fontSize = 14.5.sp,
                                        lineHeight = 19.sp
                                    ),
                                    cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                                    maxLines = 4,
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }

                            IconButton(
                                onClick = { mediaPicker.launch("image/*") },
                                modifier = Modifier.size(34.dp)
                            ) {
                                Icon(
                                    Icons.Filled.Image,
                                    contentDescription = "Attach photo",
                                    tint = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(19.dp)
                                )
                            }
                            IconButton(
                                onClick = {
                                    if (isRecordingVoice) {
                                        val file = audioHelper.stopRecording()
                                        isRecordingVoice = false
                                        if (file != null) {
                                            audioHelper.stopPlayback()
                                            isPlayingPendingVoice = false
                                            runCatching { pendingVoiceFile?.delete() }
                                            pendingVoiceFile = file
                                            pendingVoiceDuration = recordingSeconds.coerceAtLeast(1)
                                        } else {
                                            scope.launch { snackbarHostState.showSnackbar("Recording too short") }
                                        }
                                    } else {
                                        val hasPerm = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                                        if (hasPerm) {
                                            audioHelper.stopPlayback()
                                            isPlayingPendingVoice = false
                                            isRecordingVoice = audioHelper.startRecording() != null
                                        } else {
                                            micPermissionLauncher.launch(Manifest.permission.RECORD_AUDIO)
                                        }
                                    }
                                },
                                modifier = Modifier.size(34.dp)
                            ) {
                                Icon(
                                    imageVector = if (isRecordingVoice) Icons.Filled.Stop else Icons.Filled.Mic,
                                    contentDescription = "Voice note",
                                    tint = if (isRecordingVoice) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.size(19.dp)
                                )
                            }
                        }
                    }

                    val canSend = draft.isNotBlank()
                    Box(
                        modifier = Modifier
                            .padding(bottom = 1.dp)
                            .requiredSize(40.dp)
                            .clip(CircleShape)
                            .background(
                                if (canSend) MaterialTheme.colorScheme.primary
                                else MaterialTheme.colorScheme.surfaceVariant
                            )
                            .clickable(enabled = canSend) {
                                val content = draft.trim()
                                if (content.isEmpty() || partnerUid.isBlank()) return@clickable
                                val myUid = currentUser?.uid ?: return@clickable
                                val editing = editingMessage
                                val replying = replyToMessage
                                draft = ""
                                editingMessage = null
                                replyToMessage = null
                                if (editing != null) {
                                    chatViewModel.editMessage(matchId, partnerUid, editing.id, content)
                                } else {
                                    scope.launch {
                                        chatViewModel.sendTextMessage(matchId, partnerUid, myUid, content, replying?.id)
                                    }
                                }
                            },
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(
                            imageVector = Icons.AutoMirrored.Filled.Send,
                            contentDescription = "Send",
                            tint = if (canSend) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.size(18.dp)
                        )
                    }
                }
            }
        }
    }

    // Message Action Dialog
    selectedMessage?.let { msg ->
        val isMine = msg.senderUid == currentUser?.uid
        AlertDialog(
            onDismissRequest = { selectedMessage = null },
            title = { Text("Message Options") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Row(horizontalArrangement = Arrangement.SpaceEvenly, modifier = Modifier.fillMaxWidth()) {
                        listOf("❤️", "😂", "😮", "😢", "🙏", "👍").forEach { emoji ->
                            Text(
                                text = emoji,
                                fontSize = 24.sp,
                                modifier = Modifier.clickable {
                                    if (partnerUid.isNotBlank()) {
                                        chatViewModel.reactToMessage(matchId, partnerUid, msg.id, emoji)
                                    }
                                    selectedMessage = null
                                }
                            )
                        }
                    }
                    HorizontalDivider()
                    TextButton(onClick = { replyToMessage = msg; selectedMessage = null }) { Text("Reply") }
                    TextButton(onClick = {
                        scope.launch {
                            chatViewModel.translateMessage(matchId, msg.content).onSuccess { t ->
                                translatedTexts = translatedTexts + (msg.id to t)
                            }
                            selectedMessage = null
                        }
                    }) { Text("Translate to English") }
                    val isPinned = pinnedMessages.any { it.messageId == msg.id }
                    TextButton(onClick = {
                        scope.launch {
                            val result = if (isPinned) chatViewModel.unpinMessage(matchId, msg.id)
                                else chatViewModel.pinMessage(matchId, msg.id)
                            result.onFailure { snackbarHostState.showSnackbar(it.message ?: "Could not update pin") }
                            selectedMessage = null
                        }
                    }) { Text(if (isPinned) "Unpin Message" else "Pin Message") }
                    if (isMine) {
                        TextButton(onClick = {
                            editingMessage = msg
                            draft = msg.content
                            selectedMessage = null
                        }) { Text("Edit Message") }
                        TextButton(onClick = {
                            if (partnerUid.isNotBlank()) chatViewModel.deleteMessage(matchId, partnerUid, msg.id)
                            selectedMessage = null
                        }) { Text("Delete for Everyone", color = MaterialTheme.colorScheme.error) }
                    }
                    TextButton(onClick = {
                        chatViewModel.deleteForMe(matchId, msg.id)
                        selectedMessage = null
                    }) { Text("Delete for Me", color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = {
                TextButton(onClick = { selectedMessage = null }) { Text("Close") }
            }
        )
    }

    // Icebreakers & AI Starters Sheet
    if (showIcebreakerSheet) {
        ModalBottomSheet(
            onDismissRequest = { showIcebreakerSheet = false },
            contentWindowInsets = { rememberSafeSheetBottomInsets() }
        ) {
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .verticalScroll(rememberScrollState())
                    .padding(20.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                Text("AI Conversation Starters", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                starters.forEach { s ->
                    Card(
                        modifier = Modifier.fillMaxWidth().clickable {
                            draft = s.text
                            showIcebreakerSheet = false
                        }
                    ) {
                        Text(s.text, modifier = Modifier.padding(12.dp), fontSize = 14.sp)
                    }
                }
                if (icebreakers.isNotEmpty()) {
                    Text("Curated Icebreakers", fontWeight = FontWeight.Bold, fontSize = 18.sp, modifier = Modifier.padding(top = 8.dp))
                    icebreakers.take(5).forEach { ice ->
                        Card(
                            modifier = Modifier.fillMaxWidth().clickable {
                                draft = ice.text
                                showIcebreakerSheet = false
                            }
                        ) {
                            Text(ice.text, modifier = Modifier.padding(12.dp), fontSize = 14.sp)
                        }
                    }
                }
                Spacer(Modifier.height(20.dp))
            }
        }
    }

    // Scheduled Messages Dialog
    if (showScheduledDialog) {
        var schedContent by remember { mutableStateOf(draft) }
        AlertDialog(
            onDismissRequest = { showScheduledDialog = false },
            title = { Text("Schedule Message") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = schedContent,
                        onValueChange = { schedContent = it },
                        label = { Text("Message") },
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = scheduleMinutes,
                        onValueChange = { scheduleMinutes = it.filter(Char::isDigit) },
                        label = { Text("Send after (minutes)") },
                        modifier = Modifier.fillMaxWidth()
                    )
                    if (scheduledList.isNotEmpty()) {
                        Text("Scheduled (${scheduledList.size})", fontWeight = FontWeight.Bold, fontSize = 13.sp)
                        scheduledList.take(3).forEach { item ->
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Text(item.content, fontSize = 12.sp, modifier = Modifier.weight(1f), maxLines = 1)
                                TextButton(onClick = {
                                    scope.launch {
                                        chatViewModel.cancelScheduledMessage(item.id)
                                        scheduledList = scheduledList.filterNot { it.id == item.id }
                                    }
                                }) { Text("Cancel", fontSize = 11.sp) }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val mins = scheduleMinutes.toLongOrNull()?.coerceAtLeast(1) ?: 30L
                    val deliverAt = java.time.Instant.now().plusSeconds(mins * 60).toString()
                    scope.launch {
                        chatViewModel.scheduleMessage(matchId, partnerUid, schedContent.trim(), deliverAt)
                        draft = ""
                        showScheduledDialog = false
                        snackbarHostState.showSnackbar("Message scheduled for +$mins min")
                    }
                }, enabled = schedContent.isNotBlank() && partnerUid.isNotBlank()) { Text("Schedule") }
            },
            dismissButton = {
                TextButton(onClick = { showScheduledDialog = false }) { Text("Close") }
            }
        )
    }

    // Disappearing Messages Dialog
    if (showDisappearingDialog) {
        AlertDialog(
            onDismissRequest = { showDisappearingDialog = false },
            title = { Text("Disappearing Messages") },
            text = { Text("Auto-delete new messages after 24 hours?") },
            confirmButton = {
                TextButton(onClick = {
                    val next = !disappearingEnabled
                    scope.launch {
                        chatViewModel.setDisappearing(matchId, next, 86400).onSuccess { disappearingEnabled = next }
                        showDisappearingDialog = false
                    }
                }) { Text(if (disappearingEnabled) "Turn OFF" else "Turn ON (24h)") }
            },
            dismissButton = {
                TextButton(onClick = { showDisappearingDialog = false }) { Text("Cancel") }
            }
        )
    }

    if (showProfileSheet && partnerProfile != null) {
        ProfileDetailSheet(
            profile = partnerProfile!!,
            isMatched = true,
            onDismiss = { showProfileSheet = false },
            onReport = { reason, details ->
                scope.launch { userViewModel.reportUser(partnerUid, reason, details) }
            },
            onBlock = {
                scope.launch { userViewModel.blockUser(partnerUid); onBack() }
            }
        )
    }

    online.meetzo.app.ui.components.TwoStepConfirmationDialog(
        visible = showUnmatchConfirm,
        title = "Unmatch?",
        stepOneMessage = "This will end your match with this member and hide the conversation.",
        stepTwoTitle = "Confirm unmatch",
        stepTwoMessage = "This action cannot be undone. Permanently unmatch now?",
        finalConfirmLabel = "Unmatch",
        onDismiss = { showUnmatchConfirm = false },
        onConfirmed = {
            scope.launch {
                matchViewModel.unmatch(matchId)
                    .onSuccess {
                        showUnmatchConfirm = false
                        onBack()
                    }
                    .onFailure { err ->
                        showUnmatchConfirm = false
                        snackbarHostState.showSnackbar(err.message ?: "Failed to unmatch")
                    }
            }
        }
    )

    fullScreenImage?.let { (imageUrl, caption) ->
        Dialog(
            onDismissRequest = { fullScreenImage = null },
            properties = DialogProperties(usePlatformDefaultWidth = false)
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black)
                    .clickable { fullScreenImage = null }
            ) {
                AsyncImage(
                    model = imageUrl,
                    contentDescription = caption ?: "Chat photo",
                    contentScale = ContentScale.Fit,
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(vertical = 64.dp)
                )

                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .align(Alignment.TopCenter)
                        .padding(horizontal = 12.dp, vertical = 16.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    IconButton(
                        onClick = { fullScreenImage = null },
                        modifier = Modifier.clip(CircleShape).background(Color.Black.copy(alpha = 0.55f))
                    ) {
                        Icon(Icons.Filled.Close, contentDescription = "Close", tint = Color.White)
                    }
                    IconButton(
                        onClick = {
                            runCatching {
                                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(imageUrl)))
                            }
                        },
                        modifier = Modifier.clip(CircleShape).background(Color.Black.copy(alpha = 0.55f))
                    ) {
                        Icon(Icons.Filled.OpenInNew, contentDescription = "Open image in browser", tint = Color.White)
                    }
                }

                if (!caption.isNullOrBlank()) {
                    Surface(
                        color = Color.Black.copy(alpha = 0.65f),
                        shape = RoundedCornerShape(14.dp),
                        modifier = Modifier
                            .align(Alignment.BottomCenter)
                            .padding(20.dp)
                    ) {
                        Text(
                            text = caption,
                            color = Color.White,
                            fontSize = 14.sp,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp)
                        )
                    }
                }
            }
        }
    }
}

private fun normalizeChatMediaUrl(rawUrl: String): String {
    val trimmed = rawUrl.trim()
    return if (trimmed.startsWith("/")) "https://api.meetzo.online$trimmed" else trimmed
}

private fun parseChatImagePayload(content: String): Pair<String, String?>? {
    runCatching {
        val obj = JSONObject(content)
        if (obj.optString("type") == "image") {
            val url = normalizeChatMediaUrl(obj.optString("url"))
            if (url.isNotBlank()) {
                val cap = obj.optString("caption").takeIf { it.isNotBlank() }
                return url to cap
            }
        }
    }
    if (content.startsWith("[PHOTO] ")) {
        val lines = content.removePrefix("[PHOTO] ").split("\n", limit = 2)
        val url = normalizeChatMediaUrl(lines.firstOrNull().orEmpty())
        if (url.isNotBlank()) {
            return url to lines.getOrNull(1)?.takeIf { it.isNotBlank() }
        }
    }
    return null
}

private fun parseChatAudioPayload(content: String): String? {
    runCatching {
        val obj = JSONObject(content)
        if (obj.optString("type") == "audio") {
            val url = normalizeChatMediaUrl(obj.optString("url"))
            if (url.isNotBlank()) return url
        }
    }
    if (content.startsWith("[VOICE] ")) {
        val url = normalizeChatMediaUrl(content.removePrefix("[VOICE] "))
        if (url.isNotBlank()) return url
    }
    return null
}

private fun formatMessagePreviewText(content: String): String {
    parseChatImagePayload(content)?.let { (_, cap) ->
        return if (!cap.isNullOrBlank()) "📷 $cap" else "📷 Photo"
    }
    parseChatAudioPayload(content)?.let { return "🎵 Voice note" }
    runCatching {
        val obj = JSONObject(content)
        if (obj.optString("type") == "call_record") {
            return if (obj.optString("callType") == "video") "📹 Video call" else "📞 Voice call"
        }
    }
    return content
}

internal fun formatLastSeenStatus(iso: String): String =
    runCatching {
        val instant = java.time.Instant.parse(iso)
        val diffSec = ((System.currentTimeMillis() - instant.toEpochMilli()) / 1000L).coerceAtLeast(0L)
        when {
            diffSec < 120 -> "Last seen just now"
            diffSec < 3600 -> "Last seen ${diffSec / 60}m ago"
            diffSec < 86400 -> "Last seen ${diffSec / 3600}h ago"
            diffSec < 7 * 86400 -> "Last seen ${diffSec / 86400}d ago"
            else -> "Last seen ${
                java.time.format.DateTimeFormatter.ofPattern("dd MMM", java.util.Locale.getDefault())
                    .withZone(java.time.ZoneId.systemDefault())
                    .format(instant)
            }"
        }
    }.getOrDefault("Offline")

@Composable
private fun TypingIndicatorBubble(avatarUrl: String?, name: String) {
    val transition = rememberInfiniteTransition(label = "typing")
    val dots = listOf(0, 180, 360).map { delayMs ->
        transition.animateFloat(
            initialValue = 0.25f,
            targetValue = 1f,
            animationSpec = infiniteRepeatable(
                animation = tween(durationMillis = 550, delayMillis = delayMs, easing = LinearEasing),
                repeatMode = RepeatMode.Reverse
            ),
            label = "dot_$delayMs"
        )
    }
    Row(
        modifier = Modifier.fillMaxWidth().padding(vertical = 2.dp),
        verticalAlignment = Alignment.Bottom,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        ProfileAvatar(url = avatarUrl, name = name, size = 26.dp)
        Surface(
            color = MaterialTheme.colorScheme.surfaceVariant,
            shape = RoundedCornerShape(topStart = 18.dp, topEnd = 18.dp, bottomEnd = 18.dp, bottomStart = 6.dp)
        ) {
            Row(
                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                horizontalArrangement = Arrangement.spacedBy(5.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                dots.forEach { alpha ->
                    Box(
                        modifier = Modifier
                            .size(7.dp)
                            .offset(y = (-(alpha.value - 0.5f) * 4f).dp)
                            .clip(CircleShape)
                            .background(MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = alpha.value))
                    )
                }
            }
        }
    }
}

private fun formatChatMessageTime(iso: String): String =
    runCatching {
        java.time.Instant.parse(iso)
            .atZone(java.time.ZoneId.systemDefault())
            .format(java.time.format.DateTimeFormatter.ofPattern("HH:mm"))
    }.getOrDefault("")

@OptIn(ExperimentalFoundationApi::class)
@Composable
private fun MessageBubble(
    message: ChatMessage,
    replyPreview: String?,
    translatedText: String?,
    isMine: Boolean,
    isPlayingAudio: Boolean,
    onPlayVoice: (String) -> Unit,
    onOpenImage: (String, String?) -> Unit,
    onLongPress: () -> Unit,
    onRetry: () -> Unit
) {
    val content = message.content
    val photoPayload = remember(content) { parseChatImagePayload(content) }
    val audioUrl = remember(content) { parseChatAudioPayload(content) }
    val callRecord = remember(content) {
        runCatching { JSONObject(content).takeIf { it.optString("type") == "call_record" } }.getOrNull()
    }

    Column(
        modifier = Modifier.fillMaxWidth(),
        horizontalAlignment = if (isMine) Alignment.End else Alignment.Start
    ) {
        Box(
            modifier = Modifier
                .widthIn(max = 285.dp)
                .clip(
                    RoundedCornerShape(
                        topStart = 16.dp,
                        topEnd = 16.dp,
                        bottomStart = if (isMine) 16.dp else 4.dp,
                        bottomEnd = if (isMine) 4.dp else 16.dp
                    )
                )
                .background(if (isMine) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceVariant)
                .combinedClickable(
                    onClick = {
                        photoPayload?.let { (url, cap) -> onOpenImage(url, cap) }
                    },
                    onLongClick = onLongPress
                )
                .padding(horizontal = 12.dp, vertical = 9.dp)
        ) {
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                if (!replyPreview.isNullOrBlank()) {
                    Text(
                        text = "↩ $replyPreview",
                        fontSize = 11.sp,
                        maxLines = 1,
                        color = if (isMine) MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.75f)
                        else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                when {
                    callRecord != null -> {
                        val callType = callRecord.optString("callType", "audio")
                        val duration = callRecord.optInt("duration", 0).coerceAtLeast(0)
                        val isMissed = callRecord.optString("status") == "missed"
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Icon(
                                imageVector = if (callType == "video") Icons.Filled.Videocam else Icons.Filled.Call,
                                contentDescription = null,
                                tint = if (isMine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.primary
                            )
                            Spacer(Modifier.width(8.dp))
                            Column {
                                Text(
                                    text = if (isMissed) "Missed $callType call" else "$callType call",
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = if (isMine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
                                )
                                Text(
                                    text = if (isMissed) "No answer" else "%d:%02d".format(duration / 60, duration % 60),
                                    fontSize = 12.sp,
                                    color = if (isMine) MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.75f)
                                    else MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                    }
                    photoPayload != null -> {
                        val (url, caption) = photoPayload
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(190.dp)
                                .clip(RoundedCornerShape(10.dp))
                                .clickable { onOpenImage(url, caption) }
                        ) {
                            AsyncImage(
                                model = url,
                                contentDescription = caption ?: "Chat photo",
                                contentScale = ContentScale.Crop,
                                modifier = Modifier.fillMaxSize()
                            )
                            Surface(
                                color = Color.Black.copy(alpha = 0.45f),
                                shape = CircleShape,
                                modifier = Modifier
                                    .align(Alignment.TopEnd)
                                    .padding(6.dp)
                            ) {
                                Icon(
                                    imageVector = Icons.Filled.Fullscreen,
                                    contentDescription = "Open full screen",
                                    tint = Color.White,
                                    modifier = Modifier.padding(4.dp).size(14.dp)
                                )
                            }
                        }
                        if (!caption.isNullOrBlank()) {
                            Text(caption, fontSize = 14.sp, color = if (isMine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface)
                        }
                    }
                    audioUrl != null -> {
                        Row(
                            verticalAlignment = Alignment.CenterVertically,
                            modifier = Modifier.clickable { onPlayVoice(audioUrl) }
                        ) {
                            Icon(
                                imageVector = if (isPlayingAudio) Icons.Filled.Stop else Icons.Filled.PlayArrow,
                                contentDescription = "Play voice note",
                                tint = if (isMine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.primary
                            )
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = if (isPlayingAudio) "Playing voice note..." else "Voice note",
                                fontSize = 14.sp,
                                color = if (isMine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
                            )
                        }
                    }
                    else -> {
                        Text(
                            text = content,
                            fontSize = 15.sp,
                            color = if (isMine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
                        )
                    }
                }

                if (!translatedText.isNullOrBlank()) {
                    Text(
                        text = "Translated: $translatedText",
                        fontSize = 12.sp,
                        color = if (isMine) MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.85f)
                        else MaterialTheme.colorScheme.primary
                    )
                }

                Row(
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    val timeLabel = formatChatMessageTime(message.timestamp)
                    if (timeLabel.isNotBlank()) {
                        Text(
                            text = timeLabel,
                            fontSize = 10.sp,
                            color = if (isMine) MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.72f)
                            else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    if (message.edited) {
                        Text(
                            text = "edited",
                            fontSize = 10.sp,
                            color = if (isMine) MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.7f)
                            else MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    if (isMine) {
                        val (tickIcon, tickColor, tickLabel) = when {
                            message.read -> Triple(Icons.Filled.DoneAll, Color(0xFF38BDF8), "Read")
                            message.status == MessageDeliveryStatus.SENDING -> Triple(
                                Icons.Filled.Schedule,
                                MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.7f),
                                "Sending"
                            )
                            message.status == MessageDeliveryStatus.FAILED -> Triple(
                                Icons.Filled.ErrorOutline,
                                Color(0xFFFCA5A5),
                                "Failed"
                            )
                            message.status == MessageDeliveryStatus.DELIVERED -> Triple(
                                Icons.Filled.DoneAll,
                                MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.85f),
                                "Delivered"
                            )
                            else -> Triple(
                                Icons.Filled.Done,
                                MaterialTheme.colorScheme.onPrimary.copy(alpha = 0.75f),
                                "Sent"
                            )
                        }
                        Icon(
                            imageVector = tickIcon,
                            contentDescription = tickLabel,
                            tint = tickColor,
                            modifier = Modifier.size(14.dp)
                        )
                        if (message.read) {
                            Text(
                                text = "Read",
                                fontSize = 10.sp,
                                color = Color(0xFF38BDF8),
                                fontWeight = FontWeight.SemiBold
                            )
                        }
                        if (message.status == MessageDeliveryStatus.FAILED) {
                            TextButton(onClick = onRetry, contentPadding = PaddingValues(horizontal = 0.dp, vertical = 0.dp)) {
                                Text("Retry", fontSize = 10.sp, color = Color(0xFFFCA5A5))
                            }
                        }
                    }
                }
            }
        }

        val reactions = message.reactions.orEmpty()
        if (reactions.isNotEmpty()) {
            Surface(
                shape = RoundedCornerShape(12.dp),
                color = MaterialTheme.colorScheme.surface,
                tonalElevation = 2.dp,
                modifier = Modifier.padding(top = 2.dp)
            ) {
                Text(
                    text = reactions.values.joinToString(" "),
                    fontSize = 13.sp,
                    modifier = Modifier.padding(horizontal = 8.dp, vertical = 2.dp)
                )
            }
        }
    }
}
