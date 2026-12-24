package online.meetzo.app.ui.screens.ecosystem

import android.content.Intent
import android.net.Uri

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Forum
import androidx.compose.material.icons.filled.Group
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.Public
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Star
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.AssistChip
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Tab
import androidx.compose.material3.TabRow
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.CreateGroupChatRequest
import online.meetzo.app.networking.apis.GroupChatDto
import online.meetzo.app.networking.apis.GroupChatCallDto
import online.meetzo.app.networking.apis.GroupChatLinkDto
import online.meetzo.app.networking.apis.GroupChatMediaDto
import online.meetzo.app.networking.apis.GroupChatMemberDto
import online.meetzo.app.networking.apis.GroupChatMessageDto
import online.meetzo.app.networking.apis.GroupChatPollDto
import online.meetzo.app.utils.SecureStorage
import online.meetzo.app.viewmodel.GroupChatsViewModel
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

private val GC_ISO = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
    timeZone = TimeZone.getTimeZone("UTC")
}
private val GC_CLOCK = SimpleDateFormat("HH:mm", Locale.getDefault())

private fun gcTime(iso: String?): String {
    if (iso.isNullOrBlank()) return ""
    return runCatching { GC_CLOCK.format(GC_ISO.parse(iso) ?: return "") }.getOrDefault("")
}

private val GROUP_TYPES = listOf("general", "circle", "event", "interest", "support", "private", "announcement")
private val GROUP_VISIBILITY = listOf("public", "private", "hidden", "invite_only")
private val QUICK_REACTIONS = listOf("❤️", "👍", "😂", "🎉", "😮")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GroupChatsScreen(
    navController: NavController,
    onBack: () -> Unit
) {
    val vm: GroupChatsViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    val currentUid = remember { SecureStorage.getInstanceOrNull()?.getUserId().orEmpty() }

    var tab by remember { mutableIntStateOf(0) }
    var chats by remember { mutableStateOf<List<GroupChatDto>>(emptyList()) }
    var discoveries by remember { mutableStateOf<List<GroupChatDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var notice by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
    var inviteCode by remember { mutableStateOf("") }
    var selected by remember { mutableStateOf<GroupChatDto?>(null) }
    var showCreate by remember { mutableStateOf(false) }

    fun loadMine() {
        scope.launch {
            loading = true
            vm.list().onSuccess { chats = it.groupChats }.onFailure { notice = it.message }
            loading = false
        }
    }

    fun loadDiscover() {
        scope.launch {
            loading = true
            vm.discover(query).onSuccess { discoveries = it.groupChats }.onFailure { notice = it.message }
            loading = false
        }
    }

    LaunchedEffect(tab) {
        if (tab == 0) loadMine() else loadDiscover()
    }

    // Debounced discover search: previously typing did nothing until the
    // trailing search icon was tapped.
    LaunchedEffect(query, tab) {
        if (tab != 1) return@LaunchedEffect
        delay(450)
        loadDiscover()
    }

    fun join(chat: GroupChatDto) {
        scope.launch {
            vm.join(chat.id)
                .onSuccess { joined ->
                    chats = listOf(joined) + chats.filterNot { it.id == joined.id }
                    discoveries = discoveries.filterNot { it.id == joined.id }
                    selected = joined
                    tab = 0
                    notice = "You joined ${joined.name}."
                }
                .onFailure { notice = it.message }
        }
    }

    fun redeemInvite() {
        val code = inviteCode.trim()
        if (code.isEmpty()) return
        scope.launch {
            notice = null
            vm.acceptInvite(code)
                .onSuccess {
                    inviteCode = ""
                    notice = "Invite accepted."
                    loadMine()
                    vm.detail(it).onSuccess { chat -> selected = chat }
                }
                .onFailure { notice = it.message }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(if (selected == null) "Group Chats" else selected?.name ?: "Group chat") },
                navigationIcon = {
                    IconButton(onClick = { if (selected != null) selected = null else onBack() }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back")
                    }
                },
                actions = {
                    if (selected == null) {
                        IconButton(onClick = { if (tab == 0) loadMine() else loadDiscover() }) {
                            Icon(Icons.Filled.Refresh, "Refresh")
                        }
                    }
                }
            )
        },
        floatingActionButton = {
            if (selected == null) {
                FloatingActionButton(onClick = { showCreate = true }) {
                    Icon(Icons.Filled.Add, "New group")
                }
            }
        }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            notice?.let {
                Surface(color = MaterialTheme.colorScheme.primaryContainer, modifier = Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                        Text(it, fontSize = 13.sp, modifier = Modifier.weight(1f))
                        IconButton(onClick = { notice = null }, modifier = Modifier.size(24.dp)) {
                            Icon(Icons.Filled.Close, "Dismiss", modifier = Modifier.size(16.dp))
                        }
                    }
                }
            }

            val openChat = selected
            if (openChat != null) {
                ChatDetail(
                    chat = openChat,
                    vm = vm,
                    currentUid = currentUid,
                    navController = navController,
                    onChatUpdated = { updated ->
                        selected = updated
                        chats = chats.map { if (it.id == updated.id) updated else it }
                    },
                    onLeft = {
                        chats = chats.filterNot { it.id == openChat.id }
                        selected = null
                        notice = "You left ${openChat.name}."
                    },
                    onJoin = { join(openChat) },
                    notice = { notice = it }
                )
            } else {
                TabRow(selectedTabIndex = tab) {
                    Tab(selected = tab == 0, onClick = { tab = 0 }, text = { Text("My groups") })
                    Tab(selected = tab == 1, onClick = { tab = 1 }, text = { Text("Discover") })
                }

                if (tab == 1) {
                    OutlinedTextField(
                        value = query,
                        onValueChange = { query = it.take(80) },
                        label = { Text("Search public groups") },
                        singleLine = true,
                        leadingIcon = { Icon(Icons.Filled.Search, null) },
                        trailingIcon = {
                            IconButton(onClick = { loadDiscover() }) { Icon(Icons.Filled.Search, "Search") }
                        },
                        modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)
                    )
                    Row(
                        Modifier.fillMaxWidth().padding(horizontal = 16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        OutlinedTextField(
                            value = inviteCode,
                            onValueChange = { inviteCode = it.take(120) },
                            label = { Text("Have an invite code?") },
                            singleLine = true,
                            modifier = Modifier.weight(1f)
                        )
                        Button(onClick = { redeemInvite() }, enabled = inviteCode.isNotBlank()) { Text("Join") }
                    }
                }

                val visible = if (tab == 0) chats else discoveries
                when {
                    loading -> Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }

                    visible.isEmpty() -> Column(
                        Modifier.fillMaxSize().padding(32.dp),
                        horizontalAlignment = Alignment.CenterHorizontally,
                        verticalArrangement = Arrangement.Center
                    ) {
                        Icon(Icons.Filled.Forum, null, modifier = Modifier.size(52.dp), tint = MaterialTheme.colorScheme.primary)
                        Spacer(Modifier.height(8.dp))
                        Text(
                            if (tab == 0) "No group chats yet" else "No public groups match your search",
                            fontWeight = FontWeight.Bold,
                            fontSize = 17.sp
                        )
                        Text(
                            if (tab == 0) "Create a group or find one in Discover." else "Try a different search, or join with an invite code.",
                            fontSize = 13.sp
                        )
                    }

                    else -> LazyColumn(
                        contentPadding = PaddingValues(start = 16.dp, top = 12.dp, end = 16.dp, bottom = 96.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        items(visible, key = { it.id }) { chat ->
                            RowCard(
                                chat = chat,
                                onOpen = {
                                    // Discover previews the group first (joining
                                    // from inside); the inline Join button joins
                                    // directly, matching the web hub.
                                    selected = chat
                                    if (tab == 0) scope.launch { vm.markRead(chat.id) }
                                },
                                onJoin = { join(chat) }
                            )
                        }
                    }
                }
            }
        }
    }

    if (showCreate) {
        CreateGroupDialog(
            onDismiss = { showCreate = false },
            onCreate = { name, description, type, visibility ->
                scope.launch {
                    vm.create(
                        CreateGroupChatRequest(
                            name = name,
                            description = description.ifBlank { null },
                            type = type,
                            visibility = visibility
                        )
                    )
                        .onSuccess {
                            showCreate = false
                            chats = listOf(it) + chats
                            tab = 0
                            selected = it
                            notice = "${it.name} is ready."
                        }
                        .onFailure { notice = it.message }
                }
            }
        )
    }
}

@Composable
private fun RowCard(chat: GroupChatDto, onOpen: () -> Unit, onJoin: () -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth().clickable(onClick = onOpen),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
            Box(
                Modifier.size(44.dp).background(MaterialTheme.colorScheme.primaryContainer, CircleShape),
                contentAlignment = Alignment.Center
            ) {
                if (!chat.avatarUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = chat.avatarUrl,
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.primaryContainer, CircleShape)
                    )
                } else {
                    Text(
                        chat.name.take(1).uppercase().ifBlank { "G" },
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.onPrimaryContainer
                    )
                }
            }
            Spacer(Modifier.width(12.dp))
            Column(Modifier.weight(1f)) {
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        chat.name,
                        fontWeight = FontWeight.SemiBold,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false)
                    )
                    if (chat.isPinned) {
                        Icon(Icons.Filled.Star, null, modifier = Modifier.size(13.dp), tint = MaterialTheme.colorScheme.tertiary)
                    }
                    if (chat.unreadCount > 0) {
                        Spacer(Modifier.width(6.dp))
                        Surface(color = MaterialTheme.colorScheme.primary, shape = CircleShape) {
                            Text(
                                if (chat.unreadCount > 99) "99+" else chat.unreadCount.toString(),
                                fontSize = 10.sp,
                                color = MaterialTheme.colorScheme.onPrimary,
                                modifier = Modifier.padding(horizontal = 6.dp, vertical = 1.dp)
                            )
                        }
                    }
                }
                Row(verticalAlignment = Alignment.CenterVertically) {
                    Icon(
                        if (chat.isPublic) Icons.Filled.Public else Icons.Filled.Lock,
                        null,
                        modifier = Modifier.size(11.dp),
                        tint = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Spacer(Modifier.width(4.dp))
                    Text(
                        "${chat.memberCount} members" +
                            (chat.lastMessagePreview?.let { " · $it" } ?: ""),
                        fontSize = 12.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            }
            if (chat.visibility == "public" && chat.myRole == null) {
                TextButton(onClick = onJoin) { Text("Join") }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CreateGroupDialog(
    onDismiss: () -> Unit,
    onCreate: (String, String, String, String) -> Unit
) {
    var name by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var type by remember { mutableStateOf("general") }
    var visibility by remember { mutableStateOf("private") }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Create a group chat") },
        text = {
            Column(
                Modifier
                    .heightIn(max = 460.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = name,
                    onValueChange = { name = it.take(100) },
                    label = { Text("Name") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = description,
                    onValueChange = { description = it.take(500) },
                    label = { Text("Description") },
                    minLines = 2,
                    maxLines = 4,
                    modifier = Modifier.fillMaxWidth()
                )
                Text("Type", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                FlowRow(
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    GROUP_TYPES.forEach { value ->
                        FilterChip(
                            selected = type == value,
                            onClick = { type = value },
                            label = { Text(value.replace('_', ' ')) }
                        )
                    }
                }
                Text("Visibility", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    GROUP_VISIBILITY.forEach { value ->
                        FilterChip(
                            selected = visibility == value,
                            onClick = { visibility = value },
                            label = { Text(value.replace('_', ' ')) }
                        )
                    }
                }
                if (visibility == "public") {
                    Text("Public groups appear in Discover and anyone can join.", fontSize = 12.sp)
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { onCreate(name.trim(), description.trim(), type, visibility) }, enabled = name.isNotBlank()) {
                Text("Create")
            }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}

@Composable
private fun ChatDetail(
    chat: GroupChatDto,
    vm: GroupChatsViewModel,
    currentUid: String,
    navController: NavController,
    onChatUpdated: (GroupChatDto) -> Unit,
    onLeft: () -> Unit,
    onJoin: () -> Unit,
    notice: (String?) -> Unit
) {
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var detailTab by remember { mutableIntStateOf(0) }
    var messages by remember { mutableStateOf<List<GroupChatMessageDto>>(emptyList()) }
    var messageFilter by remember { mutableStateOf("all") }
    var messageQuery by remember { mutableStateOf("") }
    var toolMessages by remember { mutableStateOf<List<GroupChatMessageDto>>(emptyList()) }
    var loadingToolMessages by remember { mutableStateOf(false) }
    var members by remember { mutableStateOf<List<GroupChatMemberDto>>(emptyList()) }
    var polls by remember { mutableStateOf<List<GroupChatPollDto>>(emptyList()) }
    var sharedMedia by remember { mutableStateOf<List<GroupChatMediaDto>>(emptyList()) }
    var sharedLinks by remember { mutableStateOf<List<GroupChatLinkDto>>(emptyList()) }
    var loadingSharedMedia by remember { mutableStateOf(false) }
    var loading by remember { mutableStateOf(true) }
    var draft by remember { mutableStateOf("") }
    var sending by remember { mutableStateOf(false) }
    var menuOpen by remember { mutableStateOf(false) }
    var confirmLeave by remember { mutableStateOf(false) }
    var showPollDialog by remember { mutableStateOf(false) }
    var showInviteDialog by remember { mutableStateOf(false) }
    var inviteUid by remember { mutableStateOf("") }
    var inviting by remember { mutableStateOf(false) }
    val listState = rememberLazyListState()

    fun refresh() {
        scope.launch {
            vm.detail(chat.id).onSuccess { onChatUpdated(it) }
        }
    }

    fun loadMessages(scroll: Boolean = false) {
        scope.launch {
            vm.messages(chat.id)
                .onSuccess {
                    messages = it
                    if (scroll && it.isNotEmpty()) listState.animateScrollToItem(it.size - 1)
                }
                .onFailure { notice(it.message) }
            loading = false
        }
    }

    fun loadPinnedMessages() {
        scope.launch {
            loadingToolMessages = true
            vm.pinnedMessages(chat.id)
                .onSuccess {
                    toolMessages = it
                    messageFilter = "pinned"
                }
                .onFailure { notice(it.message) }
            loadingToolMessages = false
        }
    }

    fun searchMessages() {
        val query = messageQuery.trim()
        if (query.isEmpty()) return
        scope.launch {
            loadingToolMessages = true
            vm.searchMessages(chat.id, query.take(200))
                .onSuccess {
                    toolMessages = it
                    messageFilter = "search"
                }
                .onFailure { notice(it.message) }
            loadingToolMessages = false
        }
    }

    val visibleMessages = if (messageFilter == "all") messages else toolMessages

    // Non-members previewing from Discover only get the group header fetch;
    // message/member loads are member-only and would just error.
    LaunchedEffect(chat.id, chat.myRole) {
        refresh()
        if (chat.myRole != null) {
            loadMessages(true)
            vm.markRead(chat.id)
        }
        loading = false
    }

    LaunchedEffect(chat.id, detailTab) {
        if (chat.myRole == null) return@LaunchedEffect
        if (detailTab == 1) {
            vm.members(chat.id).onSuccess { members = it }.onFailure { notice(it.message) }
        }
        if (detailTab == 2) {
            vm.polls(chat.id).onSuccess { polls = it }.onFailure { notice(it.message) }
        }
        if (detailTab == 3) {
            loadingSharedMedia = true
            vm.media(chat.id).onSuccess { sharedMedia = it }.onFailure { notice(it.message) }
            vm.links(chat.id).onSuccess { sharedLinks = it }.onFailure { notice(it.message) }
            loadingSharedMedia = false
        }
    }

    // Poll for new messages while the conversation is visible. Group chats have
    // no per-room WebSocket channel yet, so a short poll keeps the thread live.
    LaunchedEffect(chat.id, detailTab, chat.myRole) {
        if (detailTab != 0 || chat.myRole == null) return@LaunchedEffect
        while (isActive) {
            delay(8_000)
            vm.messages(chat.id).onSuccess { fresh ->
                if (fresh.size != messages.size) messages = fresh
            }
        }
    }

    fun send() {
        val text = draft.trim()
        if (text.isEmpty()) return
        scope.launch {
            sending = true
            vm.sendMessage(chat.id, text)
                .onSuccess {
                    draft = ""
                    loadMessages(true)
                    refresh()
                }
                .onFailure { notice(it.message) }
            sending = false
        }
    }

    // Preview mode (opened from Discover before joining): group identity and
    // a Join action only — no member-only tabs, composer or error toasts.
    if (chat.myRole == null) {
        Column(
            Modifier
                .fillMaxSize()
                .padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            Box(
                Modifier.size(72.dp).background(MaterialTheme.colorScheme.primaryContainer, CircleShape),
                contentAlignment = Alignment.Center
            ) {
                if (!chat.avatarUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = chat.avatarUrl,
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.primaryContainer, CircleShape)
                    )
                } else {
                    Text(
                        chat.name.take(1).uppercase().ifBlank { "G" },
                        fontWeight = FontWeight.Bold,
                        fontSize = 24.sp,
                        color = MaterialTheme.colorScheme.onPrimaryContainer
                    )
                }
            }
            Text(chat.name, style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                AssistChip(onClick = {}, label = { Text(chat.type.replace('_', ' ')) })
                AssistChip(
                    onClick = {},
                    label = { Text(if (chat.isPublic) "Public" else "Private") },
                    leadingIcon = { Icon(if (chat.isPublic) Icons.Filled.Public else Icons.Filled.Lock, null, Modifier.size(14.dp)) }
                )
            }
            Text(
                "${chat.memberCount} members · ${chat.messageCount} messages",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            chat.description?.takeIf { it.isNotBlank() }?.let { description ->
                Text(description, style = MaterialTheme.typography.bodyLarge)
            }
            Text(
                "Join to read the conversation and send messages.",
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            Button(onClick = onJoin, modifier = Modifier.fillMaxWidth()) {
                Icon(Icons.Filled.Group, null, Modifier.size(17.dp))
                Spacer(Modifier.width(8.dp))
                Text("Join group")
            }
        }
        return
    }

    Column(Modifier.fillMaxSize()) {
        Row(
            Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Column(Modifier.weight(1f)) {
                Text("${chat.memberCount} members · ${chat.messageCount} messages", fontSize = 12.sp)
                if (chat.myRole != null) {
                    Text("Your role: ${chat.myRole}", fontSize = 11.sp)
                }
            }
            Box {
                IconButton(onClick = { menuOpen = true }) { Icon(Icons.Filled.MoreVert, "More") }
                DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                    if (chat.myRole != null) {
                        DropdownMenuItem(
                            text = { Text("Invite member") },
                            onClick = { menuOpen = false; showInviteDialog = true }
                        )
                        DropdownMenuItem(
                            text = { Text(if (chat.myNotificationLevel == "none") "Enable notifications" else "Mute notifications") },
                            onClick = {
                                menuOpen = false
                                val next = if (chat.myNotificationLevel == "none") "all" else "none"
                                scope.launch {
                                    vm.setNotificationLevel(chat.id, next)
                                        .onSuccess { refresh(); notice("Notification settings saved.") }
                                        .onFailure { notice(it.message) }
                                }
                            }
                        )
                        DropdownMenuItem(
                            text = { Text("Leave group") },
                            onClick = { menuOpen = false; confirmLeave = true }
                        )
                    }
                    if (chat.isOwner) {
                        DropdownMenuItem(
                            text = { Text("Delete group") },
                            onClick = {
                                menuOpen = false
                                scope.launch {
                                    vm.delete(chat.id).onSuccess { onLeft() }.onFailure { notice(it.message) }
                                }
                            }
                        )
                    }
                }
            }
        }

        TabRow(selectedTabIndex = detailTab) {
            Tab(selected = detailTab == 0, onClick = { detailTab = 0 }, text = { Text("Chat") })
            Tab(selected = detailTab == 1, onClick = { detailTab = 1 }, text = { Text("Members") })
            Tab(selected = detailTab == 2, onClick = { detailTab = 2 }, text = { Text("Polls") })
            Tab(selected = detailTab == 3, onClick = { detailTab = 3 }, text = { Text("Media") })
            Tab(selected = detailTab == 4, onClick = { detailTab = 4 }, text = { Text("Calls") })
        }

        when (detailTab) {
            0 -> {
                Row(
                    Modifier.fillMaxWidth().padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    OutlinedTextField(
                        value = messageQuery,
                        onValueChange = { messageQuery = it.take(200) },
                        placeholder = { Text("Search messages") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(onClick = { searchMessages() }, enabled = messageQuery.isNotBlank() && !loadingToolMessages) {
                        if (loadingToolMessages && messageFilter == "search") {
                            CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                        } else {
                            Icon(Icons.Filled.Search, "Search messages")
                        }
                    }
                    TextButton(onClick = { loadPinnedMessages() }, enabled = !loadingToolMessages) {
                        Text(if (loadingToolMessages && messageFilter == "pinned") "Loading" else "Pinned")
                    }
                    if (messageFilter != "all") {
                        TextButton(onClick = { messageFilter = "all"; toolMessages = emptyList() }) {
                            Text("All")
                        }
                    }
                }
                Box(Modifier.weight(1f)) {
                    if (loading || loadingToolMessages) {
                        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
                    } else if (visibleMessages.isEmpty()) {
                        Column(
                            Modifier.fillMaxSize().padding(24.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.Center
                        ) {
                            Text(
                                when (messageFilter) {
                                    "search" -> "No matching messages found."
                                    "pinned" -> "No pinned messages."
                                    else -> "No messages yet. Say hello!"
                                },
                                fontSize = 14.sp
                            )
                        }
                    } else {
                        LazyColumn(
                            state = listState,
                            contentPadding = PaddingValues(12.dp),
                            verticalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            items(visibleMessages, key = { it.id }) { message ->
                                MessageRow(
                                    message = message,
                                    mine = message.senderUid == currentUid,
                                    canModerate = chat.canModerate,
                                    onReact = { emoji ->
                                        scope.launch {
                                            vm.react(chat.id, message.id, emoji)
                                                .onSuccess { loadMessages(); if (messageFilter == "pinned") loadPinnedMessages(); if (messageFilter == "search") searchMessages() }
                                                .onFailure { notice(it.message) }
                                        }
                                    },
                                    onPin = {
                                        scope.launch {
                                            vm.pinMessage(chat.id, message.id, !message.isPinned)
                                                .onSuccess { loadMessages(); if (messageFilter == "pinned") loadPinnedMessages(); if (messageFilter == "search") searchMessages() }
                                                .onFailure { notice(it.message) }
                                        }
                                    },
                                    onDelete = {
                                        scope.launch {
                                            vm.deleteMessage(chat.id, message.id)
                                                .onSuccess { loadMessages(); refresh(); if (messageFilter == "pinned") loadPinnedMessages(); if (messageFilter == "search") searchMessages() }
                                                .onFailure { notice(it.message) }
                                        }
                                    }
                                )
                            }
                        }
                    }
                }
                Row(
                    Modifier.fillMaxWidth().imePadding().padding(8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    OutlinedTextField(
                        value = draft,
                        onValueChange = { draft = it.take(10_000) },
                        placeholder = { Text("Write a message…") },
                        maxLines = 4,
                        modifier = Modifier.weight(1f)
                    )
                    IconButton(
                        onClick = { send() },
                        enabled = !sending && draft.isNotBlank()
                    ) {
                        if (sending) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                        else Icon(Icons.AutoMirrored.Filled.Send, "Send")
                    }
                }
            }

            1 -> MembersTab(
                chat = chat,
                members = members,
                currentUid = currentUid,
                onOpenProfile = { uid -> navController.navigate("profile/view/${Uri.encode(uid)}") },
                onKick = { uid ->
                    scope.launch {
                        vm.kick(chat.id, uid)
                            .onSuccess {
                                notice("Member removed.")
                                vm.members(chat.id).onSuccess { members = it }
                            }
                            .onFailure { notice(it.message) }
                    }
                },
                onBan = { uid ->
                    scope.launch {
                        vm.ban(chat.id, uid)
                            .onSuccess {
                                notice("Member banned.")
                                vm.members(chat.id).onSuccess { members = it }
                            }
                            .onFailure { notice(it.message) }
                    }
                },
                onRole = { uid, role ->
                    scope.launch {
                        vm.setRole(chat.id, uid, role)
                            .onSuccess {
                                notice("Role updated.")
                                vm.members(chat.id).onSuccess { members = it }
                            }
                            .onFailure { notice(it.message) }
                    }
                },
                onMute = { uid ->
                    scope.launch {
                        vm.mute(chat.id, uid)
                            .onSuccess { notice("Member muted for an hour."); vm.members(chat.id).onSuccess { members = it } }
                            .onFailure { notice(it.message) }
                    }
                }
            )

            2 -> PollsTab(
                chat = chat,
                polls = polls,
                currentUid = currentUid,
                parseOptions = { vm.parsePollOptions(it) },
                allowsMultiple = { vm.pollAllowsMultiple(it) },
                onCreate = { showPollDialog = true },
                onVote = { poll, optionIds ->
                    scope.launch {
                        vm.votePoll(chat.id, poll.id, optionIds)
                            .onSuccess { vm.polls(chat.id).onSuccess { polls = it } }
                            .onFailure { notice(it.message) }
                    }
                },
                onClose = { poll ->
                    scope.launch {
                        vm.closePoll(chat.id, poll.id)
                            .onSuccess { vm.polls(chat.id).onSuccess { polls = it } }
                            .onFailure { notice(it.message) }
                    }
                }
            )

            3 -> SharedMediaTab(
                media = sharedMedia,
                links = sharedLinks,
                loading = loadingSharedMedia,
                onOpenLink = { url ->
                    val uri = runCatching { Uri.parse(url.trim()) }.getOrNull()
                    val scheme = uri?.scheme?.lowercase(Locale.US)
                    if (uri != null && (scheme == "https" || scheme == "http")) {
                        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, uri)) }
                            .onFailure { notice("This link could not be opened.") }
                    } else {
                        notice("Only web links can be opened.")
                    }
                }
            )

            4 -> GroupCallsTab(
                chat = chat,
                currentUid = currentUid,
                vm = vm,
                notice = notice
            )
        }
    }

    if (confirmLeave) {
        AlertDialog(
            onDismissRequest = { confirmLeave = false },
            title = { Text("Leave group?") },
            text = { Text("You will stop receiving messages from ${chat.name}.") },
            confirmButton = {
                TextButton(onClick = {
                    confirmLeave = false
                    scope.launch {
                        vm.leave(chat.id).onSuccess { onLeft() }.onFailure { notice(it.message) }
                    }
                }) { Text("Leave") }
            },
            dismissButton = { TextButton(onClick = { confirmLeave = false }) { Text("Cancel") } }
        )
    }

    if (showPollDialog) {
        CreatePollDialog(
            onDismiss = { showPollDialog = false },
            onCreate = { question, options, allowMultiple ->
                scope.launch {
                    vm.createPoll(chat.id, question, options, allowMultiple)
                        .onSuccess {
                            showPollDialog = false
                            vm.polls(chat.id).onSuccess { polls = it }
                            notice("Poll created.")
                        }
                        .onFailure { notice(it.message) }
                }
            }
        )
    }

    if (showInviteDialog) {
        AlertDialog(
            onDismissRequest = { if (!inviting) showInviteDialog = false },
            title = { Text("Invite to ${chat.name}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        "Enter a friend's Meetzo user ID to invite them to this group chat.",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    OutlinedTextField(
                        value = inviteUid,
                        onValueChange = { inviteUid = it.trim() },
                        label = { Text("User ID") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    enabled = inviteUid.isNotBlank() && !inviting,
                    onClick = {
                        inviting = true
                        scope.launch {
                            vm.invite(chat.id, inviteUid)
                                .onSuccess {
                                    inviting = false
                                    inviteUid = ""
                                    showInviteDialog = false
                                    notice("Invitation sent!")
                                    refresh()
                                }
                                .onFailure {
                                    inviting = false
                                    notice(it.message ?: "Unable to invite user.")
                                }
                        }
                    }
                ) { Text(if (inviting) "Sending..." else "Send Invite") }
            },
            dismissButton = {
                TextButton(enabled = !inviting, onClick = { showInviteDialog = false }) { Text("Cancel") }
            }
        )
    }
}

@Composable
private fun GroupCallsTab(
    chat: GroupChatDto,
    currentUid: String,
    vm: GroupChatsViewModel,
    notice: (String?) -> Unit
) {
    val scope = rememberCoroutineScope()
    var calls by remember(chat.id) { mutableStateOf<List<GroupChatCallDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var title by remember { mutableStateOf("") }
    var callType by remember { mutableStateOf("voice") }
    var creating by remember { mutableStateOf(false) }
    var busyCallId by remember { mutableStateOf<String?>(null) }
    var joinedCallId by remember { mutableStateOf<String?>(null) }
    var joinedIceCount by remember { mutableIntStateOf(0) }
    var joinedRelay by remember { mutableStateOf(false) }

    fun loadCalls() {
        scope.launch {
            vm.calls(chat.id)
                .onSuccess { calls = it }
                .onFailure { notice(it.message) }
            loading = false
        }
    }

    LaunchedEffect(chat.id) { loadCalls() }

    fun schedule() {
        if (creating) return
        scope.launch {
            creating = true
            vm.scheduleCall(chat.id, callType, title.trim().ifBlank { null })
                .onSuccess {
                    title = ""
                    notice("Group call scheduled.")
                    loadCalls()
                }
                .onFailure { notice(it.message) }
            creating = false
        }
    }

    fun join(call: GroupChatCallDto) {
        if (busyCallId != null) return
        scope.launch {
            busyCallId = call.id
            vm.joinCall(chat.id, call.id)
                .onSuccess { result ->
                    joinedCallId = call.id
                    joinedIceCount = result.iceServers.iceServers.size
                    joinedRelay = result.iceServers.relayAvailable
                    notice("Joined group call session; ${result.iceServers.iceServers.size} ICE servers ready.")
                    loadCalls()
                }
                .onFailure { notice(it.message) }
            busyCallId = null
        }
    }

    fun leave(call: GroupChatCallDto) {
        if (busyCallId != null) return
        scope.launch {
            busyCallId = call.id
            vm.leaveCall(chat.id, call.id)
                .onSuccess {
                    if (joinedCallId == call.id) joinedCallId = null
                    notice("You left the group call session.")
                    loadCalls()
                }
                .onFailure { notice(it.message) }
            busyCallId = null
        }
    }

    fun end(call: GroupChatCallDto) {
        if (busyCallId != null) return
        scope.launch {
            busyCallId = call.id
            vm.endCall(chat.id, call.id)
                .onSuccess {
                    if (joinedCallId == call.id) joinedCallId = null
                    notice("Group call ended.")
                    loadCalls()
                }
                .onFailure { notice(it.message) }
            busyCallId = null
        }
    }

    Column(Modifier.fillMaxSize()) {
        if (chat.settings.allowVoice != false) {
            Column(
                Modifier.fillMaxWidth().padding(12.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it.take(100) },
                    label = { Text("Call title") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    FilterChip(selected = callType == "voice", onClick = { callType = "voice" }, label = { Text("Voice") })
                    FilterChip(selected = callType == "video", onClick = { callType = "video" }, label = { Text("Video") })
                    Spacer(Modifier.weight(1f))
                    Button(onClick = { schedule() }, enabled = !creating) {
                        Text(if (creating) "Scheduling…" else "Schedule")
                    }
                }
            }
        }

        if (joinedCallId != null) {
            Text(
                text = "Joined call session · $joinedIceCount ICE servers${if (joinedRelay) " · TURN relay available" else ""}",
                modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 4.dp),
                color = MaterialTheme.colorScheme.primary,
                fontSize = 12.sp
            )
        }

        when {
            loading -> Box(Modifier.weight(1f).fillMaxWidth(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            calls.isEmpty() -> Box(Modifier.weight(1f).fillMaxWidth().padding(24.dp), contentAlignment = Alignment.Center) {
                Text("No group calls scheduled.", fontSize = 14.sp)
            }
            else -> LazyColumn(
                modifier = Modifier.weight(1f),
                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                items(calls, key = { it.id }) { call ->
                    val ended = call.status == "ended" || call.status == "cancelled"
                    Card(Modifier.fillMaxWidth(), shape = RoundedCornerShape(12.dp)) {
                        Column(Modifier.fillMaxWidth().padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Icon(
                                    if (call.callType == "video") Icons.Filled.Forum else Icons.Filled.Group,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.primary
                                )
                                Column(Modifier.weight(1f)) {
                                    Text(call.title?.takeIf { it.isNotBlank() } ?: "Group ${call.callType} call", fontWeight = FontWeight.SemiBold)
                                    Text(
                                        "${call.hostName ?: "Group member"} · ${call.participantCount} participants · ${gcTime(call.scheduledAt ?: call.createdAt)}",
                                        fontSize = 11.sp,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                Text(call.status.replaceFirstChar { it.uppercase() }, fontSize = 11.sp)
                            }
                            if (!ended) {
                                Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    if (joinedCallId == call.id) {
                                        OutlinedButton(onClick = { leave(call) }, enabled = busyCallId == null) { Text("Leave") }
                                    } else {
                                        Button(onClick = { join(call) }, enabled = busyCallId == null) { Text("Join") }
                                    }
                                    if (call.hostUid == currentUid || chat.canModerate) {
                                        OutlinedButton(onClick = { end(call) }, enabled = busyCallId == null) { Text("End") }
                                    }
                                    if (busyCallId == call.id) CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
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
private fun SharedMediaTab(
    media: List<GroupChatMediaDto>,
    links: List<GroupChatLinkDto>,
    loading: Boolean,
    onOpenLink: (String) -> Unit
) {
    if (loading) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            CircularProgressIndicator()
        }
        return
    }

    if (media.isEmpty() && links.isEmpty()) {
        Box(Modifier.fillMaxSize().padding(24.dp), contentAlignment = Alignment.Center) {
            Text("No photos, files, or links shared yet.", fontSize = 14.sp)
        }
        return
    }

    LazyColumn(
        contentPadding = PaddingValues(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        if (media.isNotEmpty()) {
            item {
                Text("Shared media", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
            items(media, key = { "media-${it.id}" }) { item ->
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onOpenLink(item.mediaUrl) },
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Row(
                        Modifier.fillMaxWidth().padding(10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        if (item.mediaType == "image") {
                            AsyncImage(
                                model = item.mediaThumbnailUrl ?: item.mediaUrl,
                                contentDescription = "Shared image",
                                modifier = Modifier.size(72.dp),
                                contentScale = ContentScale.Crop
                            )
                        } else {
                            Surface(
                                modifier = Modifier.size(72.dp),
                                shape = RoundedCornerShape(8.dp),
                                color = MaterialTheme.colorScheme.surfaceVariant
                            ) {
                                Box(contentAlignment = Alignment.Center) {
                                    Text(item.mediaType.uppercase(), fontSize = 10.sp, fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                        Column(Modifier.weight(1f)) {
                            Text(item.mediaType.replaceFirstChar { it.uppercase() }, fontWeight = FontWeight.Medium)
                            Text(
                                item.senderName ?: "Group member",
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                    }
                }
            }
        }

        if (links.isNotEmpty()) {
            item {
                Text("Shared links", fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
            }
            items(links, key = { "link-${it.id}" }) { link ->
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clickable { onOpenLink(link.url) },
                    shape = RoundedCornerShape(12.dp)
                ) {
                    Column(Modifier.fillMaxWidth().padding(12.dp)) {
                        Text(
                            link.title?.takeIf { it.isNotBlank() } ?: link.url,
                            fontWeight = FontWeight.Medium,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                        link.description?.takeIf { it.isNotBlank() }?.let {
                            Text(it, fontSize = 12.sp, maxLines = 2, overflow = TextOverflow.Ellipsis)
                        }
                        Text(
                            link.domain ?: link.senderName ?: "Group member",
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }
        }
    }
}

@Composable
private fun MessageRow(
    message: GroupChatMessageDto,
    mine: Boolean,
    canModerate: Boolean,
    onReact: (String) -> Unit,
    onPin: () -> Unit,
    onDelete: () -> Unit
) {
    var actionsOpen by remember { mutableStateOf(false) }
    Column(Modifier.fillMaxWidth(), horizontalAlignment = if (mine) Alignment.End else Alignment.Start) {
        Text(
            buildString {
                if (!mine) append(message.senderName ?: "Member")
                if (!mine) append(" · ")
                append(gcTime(message.createdAt))
                if (message.isEdited) append(" · edited")
                if (message.isPinned) append(" · pinned")
            },
            fontSize = 10.sp,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Box {
            Card(
                colors = CardDefaults.cardColors(
                    containerColor = if (mine) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.surfaceVariant
                ),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth(0.85f).clickable { actionsOpen = true }
            ) {
                Column(Modifier.padding(10.dp)) {
                    if (!message.mediaUrl.isNullOrBlank() && message.contentType != "text") {
                        Text(
                            "[${message.contentType}] ${message.mediaUrl}",
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold,
                            maxLines = 2,
                            overflow = TextOverflow.Ellipsis
                        )
                    }
                    Text(
                        message.content,
                        fontSize = 14.sp,
                        color = if (mine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (message.reactions.isNotEmpty()) {
                        Text(
                            message.reactions.entries
                                .filter { it.value.isNotEmpty() }
                                .joinToString("  ") { (emoji, users) -> "$emoji ${users.size}" },
                            fontSize = 11.sp,
                            color = if (mine) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurface
                        )
                    }
                }
            }
            DropdownMenu(expanded = actionsOpen, onDismissRequest = { actionsOpen = false }) {
                QUICK_REACTIONS.forEach { emoji ->
                    DropdownMenuItem(
                        text = { Text(emoji) },
                        onClick = { actionsOpen = false; onReact(emoji) }
                    )
                }
                DropdownMenuItem(
                    text = { Text(if (message.isPinned) "Unpin" else "Pin") },
                    onClick = { actionsOpen = false; onPin() }
                )
                if (mine || canModerate) {
                    DropdownMenuItem(
                        text = { Text("Delete") },
                        onClick = { actionsOpen = false; onDelete() }
                    )
                }
            }
        }
    }
}

@Composable
private fun MembersTab(
    chat: GroupChatDto,
    members: List<GroupChatMemberDto>,
    currentUid: String,
    onOpenProfile: (String) -> Unit,
    onKick: (String) -> Unit,
    onBan: (String) -> Unit,
    onRole: (String, String) -> Unit,
    onMute: (String) -> Unit
) {
    if (members.isEmpty()) {
        Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            Text("No members found.", fontSize = 14.sp)
        }
        return
    }
    LazyColumn(
        contentPadding = PaddingValues(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        items(members, key = { it.id }) { member ->
            Card {
                Row(Modifier.fillMaxWidth().padding(10.dp), verticalAlignment = Alignment.CenterVertically) {
                    Box(
                        Modifier.size(36.dp).background(MaterialTheme.colorScheme.secondaryContainer, CircleShape),
                        contentAlignment = Alignment.Center
                    ) {
                        Text(member.displayName.take(1).uppercase(), fontWeight = FontWeight.Bold)
                    }
                    Spacer(Modifier.width(10.dp))
                    Column(
                        Modifier.weight(1f).clickable { onOpenProfile(member.uid) }
                    ) {
                        Text(
                            member.displayName + if (member.uid == currentUid) " (you)" else "",
                            fontWeight = FontWeight.SemiBold,
                            fontSize = 14.sp,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Text(
                            member.role + if (member.isMuted) " · muted" else "",
                            fontSize = 11.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    if (chat.canModerate && member.uid != currentUid && member.role != "owner") {
                        var menu by remember { mutableStateOf(false) }
                        IconButton(onClick = { menu = true }) { Icon(Icons.Filled.Group, "Manage member") }
                        DropdownMenu(expanded = menu, onDismissRequest = { menu = false }) {
                            DropdownMenuItem(
                                text = { Text(if (member.role == "moderator") "Make member" else "Make moderator") },
                                onClick = {
                                    menu = false
                                    onRole(member.uid, if (member.role == "moderator") "member" else "moderator")
                                }
                            )
                            DropdownMenuItem(text = { Text("Mute 1 hour") }, onClick = { menu = false; onMute(member.uid) })
                            DropdownMenuItem(text = { Text("Remove from group") }, onClick = { menu = false; onKick(member.uid) })
                            DropdownMenuItem(text = { Text("Ban") }, onClick = { menu = false; onBan(member.uid) })
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PollsTab(
    chat: GroupChatDto,
    polls: List<GroupChatPollDto>,
    currentUid: String,
    parseOptions: (GroupChatPollDto) -> List<online.meetzo.app.networking.apis.GroupChatPollOptionDto>,
    allowsMultiple: (GroupChatPollDto) -> Boolean,
    onCreate: () -> Unit,
    onVote: (GroupChatPollDto, List<String>) -> Unit,
    onClose: (GroupChatPollDto) -> Unit
) {
    var selection by remember { mutableStateOf<Map<String, List<String>>>(emptyMap()) }
    Column(Modifier.fillMaxSize()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
            Text("Polls", fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
            OutlinedButton(onClick = onCreate) { Text("New poll") }
        }
        if (polls.isEmpty()) {
            Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Text("No polls yet.", fontSize = 14.sp)
            }
            return
        }
        LazyColumn(
            contentPadding = PaddingValues(12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            items(polls, key = { it.id }) { poll ->
                val options = parseOptions(poll)
                val multiple = allowsMultiple(poll)
                val total = options.sumOf { it.voteCount }
                val chosen = selection[poll.id].orEmpty()
                Card {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Column(Modifier.weight(1f)) {
                                Text(poll.question, fontWeight = FontWeight.SemiBold)
                                Text(
                                    "${poll.creatorName ?: "Member"} · $total votes · ${if (poll.isOpen) "open" else "closed"}",
                                    fontSize = 11.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                            if (poll.isOpen && (poll.creatorUid == currentUid || chat.canModerate)) {
                                TextButton(onClick = { onClose(poll) }) { Text("Close") }
                            }
                        }
                        options.forEach { option ->
                            val picked = chosen.contains(option.id)
                            val share = if (total > 0) option.voteCount * 100 / total else 0
                            Row(
                                Modifier.fillMaxWidth()
                                    .clickable(enabled = poll.isOpen) {
                                        val next = if (multiple) {
                                            if (picked) chosen - option.id else chosen + option.id
                                        } else {
                                            listOf(option.id)
                                        }
                                        selection = selection + (poll.id to next)
                                        if (next.isNotEmpty()) onVote(poll, next)
                                    }
                                    .padding(vertical = 4.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                if (picked) {
                                    Icon(Icons.Filled.Check, null, modifier = Modifier.size(14.dp), tint = MaterialTheme.colorScheme.primary)
                                    Spacer(Modifier.width(4.dp))
                                }
                                Text(option.text, fontSize = 13.sp, modifier = Modifier.weight(1f))
                                Text("${option.voteCount} · $share%", fontSize = 11.sp)
                            }
                        }
                        if (multiple && poll.isOpen) {
                            Text("You can pick more than one option.", fontSize = 11.sp)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CreatePollDialog(
    onDismiss: () -> Unit,
    onCreate: (String, List<String>, Boolean) -> Unit
) {
    var question by remember { mutableStateOf("") }
    var optionText by remember { mutableStateOf("") }
    var allowMultiple by remember { mutableStateOf(false) }
    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("New poll") },
        text = {
            Column(Modifier.heightIn(max = 420.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = question,
                    onValueChange = { question = it.take(300) },
                    label = { Text("Question") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth()
                )
                OutlinedTextField(
                    value = optionText,
                    onValueChange = { optionText = it.take(1000) },
                    label = { Text("Options (one per line)") },
                    minLines = 3,
                    maxLines = 6,
                    modifier = Modifier.fillMaxWidth()
                )
                FilterChip(
                    selected = allowMultiple,
                    onClick = { allowMultiple = !allowMultiple },
                    label = { Text("Allow multiple choices") }
                )
            }
        },
        confirmButton = {
            val options = optionText.split("\n").map { it.trim() }.filter { it.isNotEmpty() }.take(10)
            TextButton(
                onClick = { onCreate(question.trim(), options, allowMultiple) },
                enabled = question.isNotBlank() && options.size >= 2
            ) { Text("Create") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}
