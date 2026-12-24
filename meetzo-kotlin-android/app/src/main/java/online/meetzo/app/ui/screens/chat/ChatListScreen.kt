package online.meetzo.app.ui.screens.chat

import android.net.Uri

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.ChatFolder
import online.meetzo.app.networking.apis.MatchData
import online.meetzo.app.networking.apis.ProfileUserData
import online.meetzo.app.ui.components.ProfileAvatar
import online.meetzo.app.ui.screens.matches.formatRelativeTime
import online.meetzo.app.utils.AppPreferences
import online.meetzo.app.viewmodel.AuthViewModel
import online.meetzo.app.viewmodel.ChatViewModel
import online.meetzo.app.viewmodel.MatchViewModel
import online.meetzo.app.viewmodel.UserViewModel

@Composable
fun ChatListScreen(navController: NavController) {
    val matchViewModel: MatchViewModel = hiltViewModel()
    val chatViewModel: ChatViewModel = hiltViewModel()
    val userViewModel: UserViewModel = hiltViewModel()
    val authViewModel: AuthViewModel = hiltViewModel()

    val matches by matchViewModel.matches.observeAsState(emptyList())
    val isLoading by matchViewModel.isLoading.observeAsState(false)
    val errorMessage by matchViewModel.errorMessage.observeAsState()
    val currentUser by authViewModel.userData.observeAsState()
    val onlineUsers by chatViewModel.onlineUsers.collectAsState()
    val lastSeenUsers by chatViewModel.lastSeenUsers.collectAsState()
    val partnerTyping by chatViewModel.partnerTyping.observeAsState(emptyMap())

    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val appPreferences = remember(context) { AppPreferences(context) }
    var query by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("all") } // all, unread, new, online, pinned
    var sortBy by remember { mutableStateOf("recent") } // recent, alpha
    var folders by remember { mutableStateOf<List<ChatFolder>>(emptyList()) }
    var selectedFolderId by remember { mutableStateOf<String?>(null) }
    var partnerProfiles by remember { mutableStateOf<Map<String, ProfileUserData>>(emptyMap()) }
    var pinnedMatchIds by remember { mutableStateOf<Set<String>>(emptySet()) }
    var showCreateFolder by remember { mutableStateOf(false) }
    var folderName by remember { mutableStateOf("") }

    LaunchedEffect(Unit) {
        matchViewModel.loadMatches()
        chatViewModel.getFolders().onSuccess { folders = it }
    }

    LaunchedEffect(currentUser?.uid) {
        val uid = currentUser?.uid
        pinnedMatchIds = if (uid.isNullOrBlank()) emptySet() else appPreferences.getPinnedMatchIds(uid).toSet()
    }

    LaunchedEffect(matches, currentUser?.uid) {
        val partnerUids = matches.map { it.resolvePartnerUid(currentUser?.uid) }
            .filter { it.isNotBlank() }
            .distinct()
        if (partnerUids.isNotEmpty()) {
            chatViewModel.requestPresence(partnerUids)
            val loaded = partnerUids.map { uid ->
                async { uid to userViewModel.getProfile(uid).dataOrNull }
            }.awaitAll().mapNotNull { (uid, p) -> p?.let { uid to it } }.toMap()
            partnerProfiles = loaded
        }
    }

    val filtered = remember(matches, partnerProfiles, query, category, sortBy, onlineUsers, pinnedMatchIds, selectedFolderId, folders, currentUser?.uid) {
        val folderMatchIds = selectedFolderId?.let { id -> folders.firstOrNull { it.id == id }?.matchIds?.toSet() }
        matches.filter { match ->
            val pUid = match.resolvePartnerUid(currentUser?.uid)
            val partner = partnerProfiles[pUid]
            val isUnread = currentUser?.uid?.let { it in match.unreadBy } == true
            val isOnline = onlineUsers[pUid] == true
            val matchesQuery = query.isBlank() ||
                (partner?.fullName?.contains(query, ignoreCase = true) == true) ||
                (match.lastMessage?.contains(query, ignoreCase = true) == true)
            val matchesCat = when (category) {
                "unread" -> isUnread
                "new" -> match.lastMessage.isNullOrBlank()
                "online" -> isOnline
                "pinned" -> match.id in pinnedMatchIds
                else -> true
            }
            val matchesFolder = folderMatchIds == null || match.id in folderMatchIds
            matchesQuery && matchesCat && matchesFolder
        }.sortedWith(
            compareByDescending<MatchData> { it.id in pinnedMatchIds }
                .thenByDescending { if (sortBy == "recent") it.lastMessageAt ?: it.createdAt else "" }
                .thenBy { if (sortBy == "alpha") partnerProfiles[it.resolvePartnerUid(currentUser?.uid)]?.fullName.orEmpty() else "" }
        )
    }

    Column(modifier = Modifier.fillMaxSize()) {
        OutlinedTextField(
            value = query,
            onValueChange = { query = it },
            placeholder = { Text("Search conversations") },
            leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
            singleLine = true,
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp)
        )

        LazyRow(
            contentPadding = PaddingValues(horizontal = 16.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(listOf("all" to "All", "unread" to "Unread", "new" to "New Matches", "online" to "Online", "pinned" to "Pinned")) { (key, label) ->
                FilterChip(
                    selected = category == key && selectedFolderId == null,
                    onClick = { category = key; selectedFolderId = null },
                    label = { Text(label, fontSize = 12.sp) }
                )
            }
            items(folders) { folder ->
                FilterChip(
                    selected = selectedFolderId == folder.id,
                    onClick = { selectedFolderId = if (selectedFolderId == folder.id) null else folder.id },
                    label = { Text(folder.name, fontSize = 12.sp) }
                )
            }
            item {
                AssistChip(
                    onClick = { showCreateFolder = true },
                    label = { Text("+ Folder", fontSize = 12.sp) }
                )
            }
            item {
                AssistChip(
                    onClick = { sortBy = if (sortBy == "recent") "alpha" else "recent" },
                    label = { Text(if (sortBy == "recent") "Sort: Recent" else "Sort: A-Z", fontSize = 12.sp) }
                )
            }
        }

        when {
            isLoading && matches.isEmpty() -> {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator()
                }
            }
            filtered.isEmpty() -> {
                Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                        Icon(
                            imageVector = Icons.Filled.Email,
                            contentDescription = null,
                            modifier = Modifier.size(64.dp),
                            tint = MaterialTheme.colorScheme.primary.copy(alpha = 0.4f)
                        )
                        Text(
                            text = if (query.isBlank()) "No conversations yet" else "No results",
                            fontSize = 20.sp,
                            fontWeight = FontWeight.SemiBold,
                            modifier = Modifier.padding(top = 12.dp)
                        )
                        Text(
                            text = errorMessage ?: "Match with someone to start chatting.",
                            fontSize = 14.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center,
                            modifier = Modifier.padding(horizontal = 32.dp, vertical = 6.dp)
                        )
                    }
                }
            }
            else -> {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(filtered, key = { it.id }) { match ->
                        val partnerUid = match.resolvePartnerUid(currentUser?.uid)
                        val partner = partnerProfiles[partnerUid]
                        val isUnread = currentUser?.uid?.let { it in match.unreadBy } == true
                        val isOnline = onlineUsers[partnerUid] == true
                        val lastSeenIso = lastSeenUsers[partnerUid] ?: partner?.lastSeenAt
                        val isTyping = partnerTyping[match.id] == true
                        val isPinned = match.id in pinnedMatchIds
                        ChatRow(
                            match = match,
                            partner = partner,
                            isUnread = isUnread,
                            isOnline = isOnline,
                            lastSeenIso = lastSeenIso,
                            isTyping = isTyping,
                            isPinned = isPinned,
                            onTogglePin = {
                                val uid = currentUser?.uid
                                if (!uid.isNullOrBlank()) {
                                    val next = if (isPinned) pinnedMatchIds - match.id else pinnedMatchIds + match.id
                                    pinnedMatchIds = next
                                    appPreferences.setPinnedMatchIds(uid, next)
                                }
                            },
                            onClick = { navController.navigate("chat/${Uri.encode(match.id)}") }
                        )
                    }
                }
            }
        }
    }

    if (showCreateFolder) {
        AlertDialog(
            onDismissRequest = { showCreateFolder = false },
            title = { Text("Create Chat Folder") },
            text = {
                OutlinedTextField(
                    value = folderName,
                    onValueChange = { folderName = it },
                    label = { Text("Folder name") },
                    singleLine = true
                )
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        val name = folderName.trim()
                        if (name.isNotEmpty()) {
                            scope.launch {
                                chatViewModel.createFolder(name).onSuccess {
                                    chatViewModel.getFolders().onSuccess { folders = it }
                                }
                                folderName = ""
                                showCreateFolder = false
                            }
                        }
                    }
                ) { Text("Create") }
            },
            dismissButton = {
                TextButton(onClick = { showCreateFolder = false }) { Text("Cancel") }
            }
        )
    }
}

@Composable
private fun ChatRow(
    match: MatchData,
    partner: ProfileUserData?,
    isUnread: Boolean,
    isOnline: Boolean,
    lastSeenIso: String?,
    isTyping: Boolean,
    isPinned: Boolean,
    onTogglePin: () -> Unit,
    onClick: () -> Unit
) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(18.dp))
            .clickable(onClick = onClick),
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(
            containerColor = MaterialTheme.colorScheme.surface
        ),
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.45f)),
        elevation = CardDefaults.cardElevation(defaultElevation = 0.dp)
    ) {
        Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            ProfileAvatar(
                url = partner?.primaryPhoto,
                name = partner?.fullName ?: "M",
                size = 56.dp,
                verified = partner?.isVerified == true,
                online = isOnline
            )
            Spacer(modifier = Modifier.width(12.dp))
            Column(modifier = Modifier.weight(1f)) {
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text(
                        text = buildString {
                            if (isPinned) append("📌 ")
                            append(partner?.fullName?.ifBlank { "Meetzo Member" } ?: "Meetzo Member")
                        },
                        fontSize = 16.sp,
                        fontWeight = if (isUnread) FontWeight.Bold else FontWeight.Medium,
                        color = MaterialTheme.colorScheme.onSurface,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f)
                    )
                    (match.lastMessageAt ?: match.createdAt).takeIf { it.isNotBlank() }?.let {
                        Text(
                            text = formatRelativeTime(it),
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
                Text(
                    text = when {
                        isTyping -> "typing..."
                        !match.lastMessage.isNullOrBlank() -> formatConversationPreview(match.lastMessage)
                        isUnread -> "New message"
                        else -> "Tap to say hello"
                    },
                    fontSize = 13.sp,
                    color = if (isTyping || isUnread) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 3.dp)
                )
                val presenceText = when {
                    isTyping -> null
                    isOnline -> "Active now"
                    !lastSeenIso.isNullOrBlank() -> formatLastSeenStatus(lastSeenIso)
                    else -> null
                }
                if (presenceText != null) {
                    Text(
                        text = presenceText,
                        fontSize = 11.sp,
                        color = if (isOnline) androidx.compose.ui.graphics.Color(0xFF16A34A)
                        else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.72f),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(top = 2.dp)
                    )
                }
            }

            IconButton(onClick = onTogglePin, modifier = Modifier.size(32.dp)) {
                Icon(
                    imageVector = Icons.Filled.PushPin,
                    contentDescription = if (isPinned) "Unpin chat" else "Pin chat",
                    tint = if (isPinned) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.4f),
                    modifier = Modifier.size(16.dp)
                )
            }

            if (isUnread) {
                Box(
                    modifier = Modifier
                        .padding(start = 4.dp)
                        .size(10.dp)
                        .background(MaterialTheme.colorScheme.primary, CircleShape)
                )
            }
        }
    }
}

private fun formatConversationPreview(raw: String): String {
    if (raw.startsWith("[PHOTO] ")) return "📷 Photo"
    if (raw.startsWith("[VOICE] ")) return "🎵 Voice note"
    runCatching {
        val obj = org.json.JSONObject(raw)
        when (obj.optString("type")) {
            "image" -> {
                val cap = obj.optString("caption").trim()
                return if (cap.isNotEmpty()) "📷 $cap" else "📷 Photo"
            }
            "audio" -> return "🎵 Voice note"
            "call_record" -> return if (obj.optString("callType") == "video") "📹 Video call" else "📞 Voice call"
            else -> Unit
        }
    }
    return raw
}
