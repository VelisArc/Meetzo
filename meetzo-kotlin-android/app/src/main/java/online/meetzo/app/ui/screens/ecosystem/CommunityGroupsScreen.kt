package online.meetzo.app.ui.screens.ecosystem

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.Send
import androidx.compose.material.icons.filled.Add
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.CalendarMonth
import androidx.compose.material.icons.filled.Category
import androidx.compose.material.icons.filled.ChatBubbleOutline
import androidx.compose.material.icons.filled.Check
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Computer
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.FavoriteBorder
import androidx.compose.material.icons.filled.FlightTakeoff
import androidx.compose.material.icons.filled.Groups
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.MoreVert
import androidx.compose.material.icons.filled.MusicNote
import androidx.compose.material.icons.filled.Palette
import androidx.compose.material.icons.filled.PersonAdd
import androidx.compose.material.icons.filled.Poll
import androidx.compose.material.icons.filled.Public
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Restaurant
import androidx.compose.material.icons.filled.Search
import androidx.compose.material.icons.filled.Shield
import androidx.compose.material.icons.filled.SportsEsports
import androidx.compose.material.icons.filled.Verified
import androidx.compose.material.icons.filled.Work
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import coil.compose.AsyncImage
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.CommunityGroupCommentDto
import online.meetzo.app.networking.apis.CommunityGroupDto
import online.meetzo.app.networking.apis.CommunityGroupInvitationDto
import online.meetzo.app.networking.apis.CommunityGroupMemberDto
import online.meetzo.app.networking.apis.CommunityGroupPostDto
import online.meetzo.app.networking.apis.CreateCommunityGroupPostRequest
import online.meetzo.app.networking.apis.CreateCommunityGroupRequest
import online.meetzo.app.networking.apis.CommunityGroupPollDto
import online.meetzo.app.networking.apis.CommunityGroupEventDto
import online.meetzo.app.utils.SecureStorage
import online.meetzo.app.viewmodel.CommunityGroupsViewModel
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

private val CG_ISO = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
    timeZone = TimeZone.getTimeZone("UTC")
}

private fun cgDate(iso: String?): Date? =
    if (iso.isNullOrBlank()) null else runCatching { CG_ISO.parse(iso) }.getOrNull()

private fun cgTimeLabel(iso: String?): String {
    val date = cgDate(iso) ?: return ""
    val diff = System.currentTimeMillis() - date.time
    return when {
        diff < 60_000 -> "Just now"
        diff < 3_600_000 -> "${diff / 60_000}m ago"
        diff < 86_400_000 -> "${diff / 3_600_000}h ago"
        diff < 7 * 86_400_000 -> "${diff / 86_400_000}d ago"
        else -> SimpleDateFormat("MMM d, yyyy", Locale.getDefault()).format(date)
    }
}

private fun cgFullDate(iso: String?): String {
    val date = cgDate(iso) ?: return ""
    return SimpleDateFormat("MMM d, yyyy", Locale.getDefault()).format(date)
}

private data class CgCategory(val value: String, val label: String, val icon: ImageVector)

private val CG_CATEGORIES = listOf(
    CgCategory("all", "All", Icons.Filled.Public),
    CgCategory("dating", "Dating", Icons.Filled.Favorite),
    CgCategory("friendship", "Friendship", Icons.Filled.Groups),
    CgCategory("hobby", "Hobbies", Icons.Filled.Palette),
    CgCategory("professional", "Professional", Icons.Filled.Work),
    CgCategory("support", "Support", Icons.Filled.Shield),
    CgCategory("local", "Local", Icons.Filled.LocationOn),
    CgCategory("interest", "Interests", Icons.Filled.AutoAwesome),
    CgCategory("wellness", "Wellness", Icons.Filled.FavoriteBorder),
    CgCategory("gaming", "Gaming", Icons.Filled.SportsEsports),
    CgCategory("travel", "Travel", Icons.Filled.FlightTakeoff),
    CgCategory("fitness", "Fitness", Icons.Filled.Favorite),
    CgCategory("food", "Food", Icons.Filled.Restaurant),
    CgCategory("music", "Music", Icons.Filled.MusicNote),
    CgCategory("art", "Art", Icons.Filled.Palette),
    CgCategory("tech", "Tech", Icons.Filled.Computer),
    CgCategory("other", "Other", Icons.Filled.Category)
)

private fun cgCategoryOf(value: String): CgCategory =
    CG_CATEGORIES.firstOrNull { it.value == value } ?: CG_CATEGORIES.last()

private fun cgPrivacyIcon(privacy: String): ImageVector = when (privacy) {
    "public" -> Icons.Filled.Public
    "secret" -> Icons.Filled.Shield
    else -> Icons.Filled.Lock
}

private fun cgPrivacyLabel(privacy: String): String = when (privacy) {
    "public" -> "Public"
    "secret" -> "Secret"
    else -> "Private"
}

@Composable
private fun CgAvatar(name: String?, url: String?, size: Int = 40) {
    Box(
        Modifier
            .size(size.dp)
            .background(MaterialTheme.colorScheme.primaryContainer, CircleShape),
        contentAlignment = Alignment.Center
    ) {
        if (!url.isNullOrBlank()) {
            AsyncImage(
                model = url,
                contentDescription = null,
                contentScale = ContentScale.Crop,
                modifier = Modifier
                    .fillMaxSize()
                    .background(MaterialTheme.colorScheme.primaryContainer, CircleShape)
            )
        } else {
            Text(
                name?.trim()?.firstOrNull()?.uppercase() ?: "?",
                style = MaterialTheme.typography.titleSmall,
                color = MaterialTheme.colorScheme.onPrimaryContainer
            )
        }
    }
}

@Composable
private fun CgMetaChip(icon: ImageVector, label: String) {
    Surface(
        color = MaterialTheme.colorScheme.surfaceVariant,
        shape = RoundedCornerShape(50)
    ) {
        Row(
            Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            Icon(icon, null, Modifier.size(12.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(label, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.Medium)
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun CommunityGroupsScreen(navController: NavController, onBack: () -> Unit, initialGroupId: String? = null) {
    val vm: CommunityGroupsViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()

    var groups by remember { mutableStateOf<List<CommunityGroupDto>>(emptyList()) }
    var invitations by remember { mutableStateOf<List<CommunityGroupInvitationDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var notice by remember { mutableStateOf<String?>(null) }
    var query by remember { mutableStateOf("") }
    var debouncedQuery by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("all") }
    var myGroups by remember { mutableStateOf(false) }
    var selected by remember { mutableStateOf<CommunityGroupDto?>(null) }
    var userMember by remember { mutableStateOf<CommunityGroupMemberDto?>(null) }
    var showCreate by remember { mutableStateOf(false) }

    LaunchedEffect(query) {
        delay(400)
        debouncedQuery = query.trim()
    }

    fun loadList() {
        scope.launch {
            loading = true
            vm.list(
                category = if (category == "all") null else category,
                search = debouncedQuery.ifBlank { null },
                myGroups = myGroups
            ).onSuccess { groups = it }.onFailure { notice = it.message }
            loading = false
        }
    }

    fun loadInvitations() {
        scope.launch {
            vm.invitations().onSuccess { invitations = it }.onFailure { invitations = emptyList() }
        }
    }

    LaunchedEffect(category, debouncedQuery, myGroups) { loadList() }
    LaunchedEffect(Unit) { loadInvitations() }

    // Notification deep links land on /communities/groups?groupId=… (web) —
    // open that group directly instead of dropping the user on the directory.
    LaunchedEffect(initialGroupId) {
        val groupId = initialGroupId?.takeIf { it.isNotBlank() } ?: return@LaunchedEffect
        vm.detail(groupId).onSuccess { (fresh, member) ->
            selected = fresh
            userMember = member
            if (fresh == null) notice = "This group is no longer available."
        }.onFailure { notice = it.message }
    }

    fun openGroup(group: CommunityGroupDto) {
        selected = group
        scope.launch {
            vm.detail(group.id).onSuccess { (fresh, member) ->
                if (fresh != null) selected = fresh
                userMember = member
            }.onFailure { notice = it.message }
        }
    }

    fun joinGroup(group: CommunityGroupDto) {
        scope.launch {
            vm.join(group.id).onSuccess { result ->
                notice = if (result.requiresApproval) "Join request sent for approval." else "Joined ${group.name}."
                vm.detail(group.id).onSuccess { (fresh, member) ->
                    if (fresh != null) selected = fresh
                    userMember = member
                }
                loadList()
            }.onFailure { notice = it.message }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(if (selected == null) "Community Groups" else selected?.name ?: "Community group") },
                navigationIcon = {
                    IconButton(onClick = {
                        if (selected != null) { selected = null; userMember = null } else onBack()
                    }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back")
                    }
                },
                actions = {
                    if (selected == null) {
                        IconButton(onClick = { loadList(); loadInvitations() }) {
                            Icon(Icons.Filled.Refresh, "Refresh")
                        }
                    }
                }
            )
        },
        floatingActionButton = {
            if (selected == null) {
                FloatingActionButton(onClick = { showCreate = true }) {
                    Icon(Icons.Filled.Add, "New community group")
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

            val current = selected
            if (current == null) {
                // ── Directory ──────────────────────────────────────────────
                OutlinedTextField(
                    value = query,
                    onValueChange = { query = it },
                    placeholder = { Text("Search groups") },
                    leadingIcon = { Icon(Icons.Filled.Search, "Search") },
                    trailingIcon = {
                        if (query.isNotEmpty()) {
                            IconButton(onClick = { query = "" }) { Icon(Icons.Filled.Close, "Clear search") }
                        }
                    },
                    singleLine = true,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 10.dp)
                )

                Row(
                    Modifier.padding(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    FilterChip(
                        selected = !myGroups,
                        onClick = { myGroups = false },
                        label = { Text("Discover") }
                    )
                    FilterChip(
                        selected = myGroups,
                        onClick = { myGroups = true },
                        label = { Text("My groups") }
                    )
                }

                LazyRow(
                    Modifier.padding(top = 10.dp),
                    contentPadding = PaddingValues(horizontal = 16.dp),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    items(CG_CATEGORIES) { cat ->
                        FilterChip(
                            selected = category == cat.value,
                            onClick = { category = cat.value },
                            label = { Text(cat.label) },
                            leadingIcon = { Icon(cat.icon, null, Modifier.size(16.dp)) }
                        )
                    }
                }

                if (invitations.isNotEmpty()) {
                    Column(
                        Modifier.padding(horizontal = 16.dp, vertical = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        Text(
                            "Group invitations (${invitations.size})",
                            style = MaterialTheme.typography.titleMedium,
                            fontWeight = FontWeight.SemiBold
                        )
                        invitations.forEach { invitation ->
                            Card(shape = MaterialTheme.shapes.large, modifier = Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(14.dp)) {
                                    Text(invitation.groupName ?: "Community group", fontWeight = FontWeight.SemiBold)
                                    Text(
                                        "Invited by ${invitation.inviterName ?: invitation.inviterUid.take(8)}",
                                        style = MaterialTheme.typography.bodySmall,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                    invitation.message?.let {
                                        Text(it, style = MaterialTheme.typography.bodySmall, modifier = Modifier.padding(top = 4.dp))
                                    }
                                    Row(
                                        Modifier.padding(top = 10.dp),
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        OutlinedButton(onClick = {
                                            scope.launch {
                                                vm.respondInvitation(invitation.id, false)
                                                    .onSuccess {
                                                        invitations = invitations.filterNot { i -> i.id == invitation.id }
                                                        loadList()
                                                    }
                                                    .onFailure { notice = it.message }
                                            }
                                        }) { Text("Decline") }
                                        Button(onClick = {
                                            scope.launch {
                                                vm.respondInvitation(invitation.id, true)
                                                    .onSuccess {
                                                        invitations = invitations.filterNot { i -> i.id == invitation.id }
                                                        notice = "Invitation accepted."
                                                        loadList()
                                                        vm.detail(invitation.groupId).onSuccess { (fresh, member) ->
                                                            selected = fresh
                                                            userMember = member
                                                        }
                                                    }
                                                    .onFailure { notice = it.message }
                                            }
                                        }) { Text("Accept") }
                                    }
                                }
                            }
                        }
                    }
                }

                Box(Modifier.fillMaxSize()) {
                    when {
                        loading && groups.isEmpty() -> CircularProgressIndicator(Modifier.align(Alignment.Center))
                        groups.isEmpty() -> Column(
                            Modifier
                                .align(Alignment.Center)
                                .padding(24.dp),
                            horizontalAlignment = Alignment.CenterHorizontally,
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Icon(Icons.Filled.Groups, null, Modifier.size(44.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text("No groups found", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                            Text(
                                if (query.isNotBlank() || category != "all") "Try a different search or category." else "Create the first community group.",
                                style = MaterialTheme.typography.bodyMedium,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                            Button(onClick = { showCreate = true }) { Text("Create group") }
                        }
                        else -> LazyColumn(
                            Modifier.fillMaxSize(),
                            contentPadding = PaddingValues(16.dp),
                            verticalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            items(groups, key = { it.id }) { group ->
                                CgGroupCard(
                                    group = group,
                                    onOpen = { openGroup(group) },
                                    onJoin = { joinGroup(group) }
                                )
                            }
                        }
                    }
                }
            } else {
                CgGroupDetail(
                    group = current,
                    userMember = userMember,
                    onNotice = { notice = it },
                    onJoin = { joinGroup(current) },
                    onLeft = {
                        selected = null
                        userMember = null
                        loadList()
                    },
                    onGroupUpdated = { fresh -> selected = fresh }
                )
            }
        }
    }

    if (showCreate) {
        CgCreateGroupDialog(
            onDismiss = { showCreate = false },
            onCreate = { request ->
                scope.launch {
                    vm.create(request).onSuccess { created ->
                        showCreate = false
                        notice = "“${created?.name ?: "Group"}” created."
                        loadList()
                        created?.let { openGroup(it) }
                    }.onFailure { notice = it.message }
                }
            }
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun CgGroupCard(group: CommunityGroupDto, onOpen: () -> Unit, onJoin: () -> Unit) {
    val category = cgCategoryOf(group.category)
    Card(
        shape = MaterialTheme.shapes.large,
        modifier = Modifier
            .fillMaxWidth()
            .clickable { onOpen() }
    ) {
        Column {
            Box(
                Modifier
                    .fillMaxWidth()
                    .height(128.dp)
                    .background(MaterialTheme.colorScheme.primaryContainer)
            ) {
                if (!group.coverImageUrl.isNullOrBlank()) {
                    AsyncImage(
                        model = group.coverImageUrl,
                        contentDescription = null,
                        contentScale = ContentScale.Crop,
                        modifier = Modifier.fillMaxSize()
                    )
                } else {
                    Icon(
                        category.icon, null,
                        Modifier
                            .align(Alignment.Center)
                            .size(40.dp),
                        tint = MaterialTheme.colorScheme.primary.copy(alpha = 0.45f)
                    )
                }
                Row(
                    Modifier
                        .align(Alignment.BottomStart)
                        .padding(10.dp),
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    CgMetaChip(cgPrivacyIcon(group.privacy), cgPrivacyLabel(group.privacy))
                    CgMetaChip(category.icon, category.label)
                    if (group.isVerified) CgMetaChip(Icons.Filled.Verified, "Verified")
                }
            }
            Column(Modifier.padding(14.dp)) {
                Text(group.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                Text(
                    group.description,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 4.dp)
                )
                if (group.tags.isNotEmpty()) {
                    FlowRow(
                        Modifier.padding(top = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        group.tags.take(4).forEach { tag ->
                            AssistChip(onClick = {}, label = { Text("#$tag", fontSize = 11.sp) })
                        }
                    }
                }
                Row(
                    Modifier.padding(top = 10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Icon(Icons.Filled.Groups, null, Modifier.size(14.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(
                            buildString {
                                append(group.memberCount.toString())
                                group.maxMembers?.let { append(" / $it") }
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Icon(Icons.Filled.ChatBubbleOutline, null, Modifier.size(14.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                        Text(group.postCount.toString(), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    group.location?.let {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            Icon(Icons.Filled.LocationOn, null, Modifier.size(14.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                            Text(it, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                        }
                    }
                }
                group.maxMembers?.let { max ->
                    val pct = if (max > 0) (group.memberCount * 100 / max).coerceIn(0, 100) else 0
                    Box(
                        Modifier
                            .padding(top = 10.dp)
                            .fillMaxWidth()
                            .height(5.dp)
                            .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(50))
                    ) {
                        Box(
                            Modifier
                                .fillMaxWidth(pct / 100f)
                                .height(5.dp)
                                .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(50))
                        )
                    }
                }
            }
            if (group.privacy == "public") {
                OutlinedButton(
                    onClick = onJoin,
                    enabled = group.membershipType != "invite_only",
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 12.dp)
                ) {
                    Text(
                        when (group.membershipType) {
                            "approval" -> "Request to join"
                            "invite_only" -> "Invite only"
                            else -> "Join group"
                        }
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CgGroupDetail(
    group: CommunityGroupDto,
    userMember: CommunityGroupMemberDto?,
    onNotice: (String?) -> Unit,
    onJoin: () -> Unit,
    onLeft: () -> Unit,
    onGroupUpdated: (CommunityGroupDto) -> Unit
) {
    val vm: CommunityGroupsViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    val isMember = userMember?.status == "active"
    val isAdminRole = userMember?.role in listOf("owner", "admin")
    val canReview = isMember && isAdminRole
    val canModerate = isMember && userMember?.role in listOf("owner", "admin", "moderator")

    var tab by remember { mutableIntStateOf(0) }
    var confirmLeave by remember { mutableStateOf(false) }
    val tabs = listOf("Feed", "Members", "About") + if (canReview) listOf("Requests") else emptyList()

    Column(Modifier.fillMaxSize()) {
        // Header
        Box(
            Modifier
                .fillMaxWidth()
                .height(168.dp)
                .background(MaterialTheme.colorScheme.primary)
        ) {
            if (!group.coverImageUrl.isNullOrBlank()) {
                AsyncImage(model = group.coverImageUrl, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.fillMaxSize())
            }
            Box(
                Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            listOf(Color.Transparent, Color.Black.copy(alpha = 0.55f))
                        )
                    )
            )
            Column(
                Modifier
                    .align(Alignment.BottomStart)
                    .padding(horizontal = 16.dp, vertical = 14.dp),
                verticalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        group.name,
                        style = MaterialTheme.typography.headlineSmall,
                        fontWeight = FontWeight.Bold,
                        color = Color.White,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f, fill = false)
                    )
                    if (group.isVerified) {
                        Surface(color = Color.White.copy(alpha = 0.22f), shape = RoundedCornerShape(50)) {
                            Row(Modifier.padding(horizontal = 8.dp, vertical = 3.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                Icon(Icons.Filled.Verified, null, Modifier.size(12.dp), tint = Color.White)
                                Text("Verified", fontSize = 11.sp, color = Color.White)
                            }
                        }
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        Icon(cgPrivacyIcon(group.privacy), null, Modifier.size(14.dp), tint = Color.White.copy(alpha = 0.9f))
                        Text(cgPrivacyLabel(group.privacy), style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.9f))
                    }
                    Text("${group.memberCount} members", style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.9f))
                    Text("${group.postCount} posts", style = MaterialTheme.typography.bodySmall, color = Color.White.copy(alpha = 0.9f))
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    when {
                        isMember -> {
                            TextButton(onClick = { confirmLeave = true }, modifier = Modifier.background(Color.White.copy(alpha = 0.18f), RoundedCornerShape(12.dp))) {
                                Text("Leave group", color = Color.White)
                            }
                            userMember?.role?.let { role ->
                                Surface(color = Color.White.copy(alpha = 0.18f), shape = RoundedCornerShape(50)) {
                                    Text(role.replaceFirstChar { it.uppercase() }, fontSize = 11.sp, color = Color.White, modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp))
                                }
                            }
                        }
                        userMember?.status == "pending" -> Surface(color = Color.White.copy(alpha = 0.18f), shape = RoundedCornerShape(12.dp)) {
                            Text("Request pending", color = Color.White.copy(alpha = 0.9f), modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp), style = MaterialTheme.typography.bodyMedium)
                        }
                        group.privacy == "public" && group.membershipType != "invite_only" -> Button(onClick = onJoin) {
                            Text(if (group.membershipType == "approval") "Request to join" else "Join group")
                        }
                        else -> Surface(color = Color.White.copy(alpha = 0.18f), shape = RoundedCornerShape(12.dp)) {
                            Text(if (group.membershipType == "invite_only") "Invite only" else "Private group", color = Color.White.copy(alpha = 0.9f), modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp), style = MaterialTheme.typography.bodyMedium)
                        }
                    }
                }
            }
        }

        TabRow(selectedTabIndex = tab.coerceAtMost(tabs.lastIndex)) {
            tabs.forEachIndexed { index, label ->
                Tab(selected = tab == index, onClick = { tab = index }, text = { Text(label) })
            }
        }

        Box(Modifier.fillMaxSize()) {
            when (tabs.getOrNull(tab)) {
                "Members" -> CgMembersTab(group, userMember, canModerate, onNotice)
                "About" -> CgAboutTab(group)
                "Requests" -> CgRequestsTab(group, onNotice, onGroupUpdated)
                else -> CgFeedTab(group, isMember, onNotice, onGroupUpdated)
            }
        }
    }

    if (confirmLeave) {
        AlertDialog(
            onDismissRequest = { confirmLeave = false },
            title = { Text("Leave this group?") },
            text = { Text("You will lose access to its posts and events. You can join again later if it is public.") },
            confirmButton = {
                Button(onClick = {
                    confirmLeave = false
                    scope.launch {
                        vm.leave(group.id)
                            .onSuccess { onNotice("You left the group."); onLeft() }
                            .onFailure { onNotice(it.message) }
                    }
                }) { Text("Leave group") }
            },
            dismissButton = { TextButton(onClick = { confirmLeave = false }) { Text("Stay") } }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CgFeedTab(
    group: CommunityGroupDto,
    isMember: Boolean,
    onNotice: (String?) -> Unit,
    onGroupUpdated: (CommunityGroupDto) -> Unit
) {
    val vm: CommunityGroupsViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var posts by remember(group.id) { mutableStateOf<List<CommunityGroupPostDto>>(emptyList()) }
    var loading by remember(group.id) { mutableStateOf(true) }
    var draft by remember(group.id) { mutableStateOf("") }
    var posting by remember { mutableStateOf(false) }

    fun loadPosts() {
        scope.launch {
            loading = true
            vm.posts(group.id)
                .onSuccess { posts = it }
                .onFailure { onNotice(it.message) }
            loading = false
        }
    }

    LaunchedEffect(group.id) { loadPosts() }

    val eventPosts = posts.filter { it.eventData != null }
    val upcomingEvents = eventPosts.count { (cgDate(it.eventData?.startAt)?.time ?: 0L) >= System.currentTimeMillis() }

    Column(Modifier.fillMaxSize()) {
        if (eventPosts.isNotEmpty()) {
            Surface(color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f), modifier = Modifier.fillMaxWidth()) {
                Row(
                    Modifier.padding(horizontal = 16.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Icon(Icons.Filled.CalendarMonth, null, Modifier.size(15.dp))
                    Text(
                        "$upcomingEvents upcoming event${if (upcomingEvents == 1) "" else "s"} in this group",
                        style = MaterialTheme.typography.bodySmall
                    )
                }
            }
        }
        Box(Modifier.fillMaxSize()) {
            when {
                loading && posts.isEmpty() -> CircularProgressIndicator(Modifier.align(Alignment.Center))
                posts.isEmpty() -> Column(
                    Modifier
                        .align(Alignment.Center)
                        .padding(24.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    Icon(Icons.Filled.ChatBubbleOutline, null, Modifier.size(40.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("No posts yet", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    Text(
                        if (isMember) "Be the first to post." else "Join the group to see posts.",
                        style = MaterialTheme.typography.bodyMedium,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                else -> LazyColumn(
                    Modifier
                        .fillMaxSize()
                        .imePadding(),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    if (isMember) {
                        item(key = "composer") {
                            Card(shape = MaterialTheme.shapes.large, modifier = Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    OutlinedTextField(
                                        value = draft,
                                        onValueChange = { draft = it },
                                        placeholder = { Text("Write something…") },
                                        modifier = Modifier.fillMaxWidth().heightIn(min = 72.dp),
                                        maxLines = 5
                                    )
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) {
                                        Button(
                                            onClick = {
                                                val content = draft.trim()
                                                if (content.isEmpty() || posting) return@Button
                                                posting = true
                                                scope.launch {
                                                    vm.createPost(group.id, CreateCommunityGroupPostRequest(content = content))
                                                        .onSuccess { created ->
                                                            if (created != null) posts = listOf(created) + posts
                                                            draft = ""
                                                            onGroupUpdated(group.copy(postCount = group.postCount + 1))
                                                        }
                                                        .onFailure { onNotice(it.message) }
                                                    posting = false
                                                }
                                            },
                                            enabled = draft.isNotBlank() && !posting
                                        ) {
                                            if (posting) CircularProgressIndicator(Modifier.size(16.dp)) else Text("Post")
                                        }
                                    }
                                }
                            }
                        }
                    }
                    items(posts, key = { it.id }) { post ->
                        CgPostCard(post, isMember, onNotice, onPostUpdated = { updated ->
                            posts = posts.map { if (it.id == updated.id) updated else it }
                        })
                    }
                }
            }
        }
    }
}

@Composable
private fun CgPostCard(
    post: CommunityGroupPostDto,
    isMember: Boolean,
    onNotice: (String?) -> Unit,
    onPostUpdated: (CommunityGroupPostDto) -> Unit
) {
    val vm: CommunityGroupsViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var commentsOpen by remember(post.id) { mutableStateOf(false) }
    var comments by remember(post.id) { mutableStateOf<List<CommunityGroupCommentDto>?>(null) }
    var commentDraft by remember(post.id) { mutableStateOf("") }
    var postingComment by remember { mutableStateOf(false) }

    val poll = post.pollData
    val pollEntries = poll?.options?.map { option ->
        option to (poll.votes[option]?.size ?: 0)
    }.orEmpty()
    val pollTotal = pollEntries.sumOf { it.second }

    Card(shape = MaterialTheme.shapes.large, modifier = Modifier.fillMaxWidth()) {
        Column(Modifier.padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                CgAvatar(post.author?.fullName, post.author?.photos?.firstOrNull(), 38)
                Column(Modifier.weight(1f)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                        Text(post.author?.fullName ?: "Unknown", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, maxLines = 1)
                        if (post.author?.verified == "verified") {
                            Icon(Icons.Filled.Verified, "Verified", Modifier.size(14.dp), tint = MaterialTheme.colorScheme.primary)
                        }
                    }
                    Text(cgTimeLabel(post.createdAt), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                if (post.isPinned) CgMetaChip(Icons.Filled.Verified, "Pinned")
                if (post.isAnnouncement) CgMetaChip(Icons.Filled.Poll, "Announcement")
            }

            if (post.content.isNotBlank()) {
                Text(post.content, style = MaterialTheme.typography.bodyMedium, modifier = Modifier.padding(top = 10.dp))
            }

            if (post.mediaUrls.isNotEmpty()) {
                Column(Modifier.padding(top = 10.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    post.mediaUrls.take(4).forEach { url ->
                        AsyncImage(
                            model = url,
                            contentDescription = null,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(180.dp)
                                .background(MaterialTheme.colorScheme.surfaceVariant, MaterialTheme.shapes.medium)
                        )
                    }
                }
            }

            poll?.let {
                Surface(
                    color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 12.dp)
                ) {
                    Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Icon(Icons.Filled.Poll, null, Modifier.size(16.dp))
                            Text(it.question, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            CgMetaChip(Icons.Filled.Poll, "Poll")
                        }
                        pollEntries.forEach { (option, votes) ->
                            val pct = if (pollTotal > 0) votes * 100 / pollTotal else 0
                            Column {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                    Text(option, style = MaterialTheme.typography.bodySmall, modifier = Modifier.weight(1f), maxLines = 1)
                                    Text("$votes · $pct%", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Box(
                                    Modifier
                                        .padding(top = 4.dp)
                                        .fillMaxWidth()
                                        .height(6.dp)
                                        .background(MaterialTheme.colorScheme.surfaceVariant, RoundedCornerShape(50))
                                ) {
                                    Box(
                                        Modifier
                                            .fillMaxWidth(pct / 100f)
                                            .height(6.dp)
                                            .background(MaterialTheme.colorScheme.primary, RoundedCornerShape(50))
                                    )
                                }
                            }
                        }
                        Text("$pollTotal votes", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            }

            post.eventData?.let { event ->
                Surface(
                    color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f),
                    shape = MaterialTheme.shapes.medium,
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(top = 12.dp)
                ) {
                    Column(Modifier.padding(12.dp)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            Icon(Icons.Filled.CalendarMonth, null, Modifier.size(16.dp))
                            Text(event.title, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, modifier = Modifier.weight(1f))
                            CgMetaChip(Icons.Filled.CalendarMonth, "Event")
                        }
                        Text(
                            buildString {
                                append(SimpleDateFormat("EEE, MMM d · h:mm a", Locale.getDefault()).format(cgDate(event.startAt) ?: Date()))
                                if (event.isOnline) append(" · Online") else event.location?.let { append(" · $it") }
                            },
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(top = 4.dp)
                        )
                    }
                }
            }

            Row(
                Modifier.padding(top = 10.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp)
            ) {
                TextButton(onClick = {
                    scope.launch {
                        vm.likePost(post.id)
                            .onSuccess { (liked, count) -> onPostUpdated(post.copy(liked = liked, likeCount = count)) }
                            .onFailure { onNotice(it.message) }
                    }
                }) {
                    Icon(
                        if (post.liked) Icons.Filled.Favorite else Icons.Filled.FavoriteBorder,
                        if (post.liked) "Unlike" else "Like",
                        Modifier.size(17.dp),
                        tint = if (post.liked) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (post.likeCount > 0) {
                        Spacer(Modifier.width(5.dp))
                        Text(post.likeCount.toString())
                    }
                }
                TextButton(onClick = {
                    commentsOpen = !commentsOpen
                    if (commentsOpen && comments == null) {
                        scope.launch {
                            vm.comments(post.id)
                                .onSuccess { comments = it }
                                .onFailure { onNotice(it.message); comments = emptyList() }
                        }
                    }
                }) {
                    Icon(Icons.Filled.ChatBubbleOutline, null, Modifier.size(17.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    if (post.commentCount > 0) {
                        Spacer(Modifier.width(5.dp))
                        Text(post.commentCount.toString())
                    }
                    Spacer(Modifier.width(4.dp))
                    Text("Comment")
                }
            }

            if (commentsOpen) {
                Column(
                    Modifier.padding(top = 6.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    val list = comments
                    when {
                        list == null -> Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            CircularProgressIndicator(Modifier.size(16.dp))
                            Text("Loading comments…", style = MaterialTheme.typography.bodySmall)
                        }
                        list.isEmpty() -> Text("No comments yet.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        else -> list.forEach { comment -> CgCommentRow(comment, depth = 0) }
                    }
                    if (isMember) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedTextField(
                                value = commentDraft,
                                onValueChange = { commentDraft = it },
                                placeholder = { Text("Write a comment…") },
                                singleLine = true,
                                modifier = Modifier.weight(1f)
                            )
                            IconButton(
                                onClick = {
                                    val content = commentDraft.trim()
                                    if (content.isEmpty() || postingComment) return@IconButton
                                    postingComment = true
                                    scope.launch {
                                        vm.createComment(post.id, content)
                                            .onSuccess { created ->
                                                if (created != null) comments = (comments.orEmpty()) + created
                                                commentDraft = ""
                                                onPostUpdated(post.copy(commentCount = post.commentCount + 1))
                                            }
                                            .onFailure { onNotice(it.message) }
                                        postingComment = false
                                    }
                                },
                                enabled = commentDraft.isNotBlank() && !postingComment
                            ) {
                                if (postingComment) CircularProgressIndicator(Modifier.size(16.dp)) else Icon(Icons.AutoMirrored.Filled.Send, "Post comment")
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun CgCommentRow(comment: CommunityGroupCommentDto, depth: Int) {
    Column(
        Modifier.padding(start = (depth * 18).dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        Text(
            "Member ${comment.authorUid.take(8)} · ${cgTimeLabel(comment.createdAt)}",
            style = MaterialTheme.typography.bodySmall,
            color = MaterialTheme.colorScheme.onSurfaceVariant
        )
        Text(comment.content, style = MaterialTheme.typography.bodyMedium)
        comment.replies.forEach { reply -> CgCommentRow(reply, depth + 1) }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun CgMembersTab(
    group: CommunityGroupDto,
    userMember: CommunityGroupMemberDto?,
    canModerate: Boolean,
    onNotice: (String?) -> Unit
) {
    val vm: CommunityGroupsViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    val currentUid = remember { SecureStorage.getInstanceOrNull()?.getUserId().orEmpty() }
    var members by remember(group.id) { mutableStateOf<List<CommunityGroupMemberDto>>(emptyList()) }
    var loading by remember(group.id) { mutableStateOf(true) }
    var busyUid by remember { mutableStateOf<String?>(null) }
    var removeTarget by remember { mutableStateOf<CommunityGroupMemberDto?>(null) }
    var inviteUid by remember { mutableStateOf("") }

    fun loadMembers() {
        scope.launch {
            loading = true
            vm.members(group.id)
                .onSuccess { members = it }
                .onFailure { onNotice(it.message) }
            loading = false
        }
    }

    LaunchedEffect(group.id) { loadMembers() }

    val roleOrder = mapOf("owner" to 0, "admin" to 1, "moderator" to 2, "member" to 3)
    val sorted = members.sortedBy { roleOrder[it.role] ?: 3 }

    Box(Modifier.fillMaxSize()) {
        when {
            loading && members.isEmpty() -> CircularProgressIndicator(Modifier.align(Alignment.Center))
            members.isEmpty() -> Text(
                "No members to show.",
                Modifier
                    .align(Alignment.Center)
                    .padding(24.dp),
                style = MaterialTheme.typography.bodyMedium,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
            else -> LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                if (canModerate) {
                    item(key = "invite") {
                        Card(shape = MaterialTheme.shapes.large, modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                Text("Invite a member", style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                                    OutlinedTextField(
                                        value = inviteUid,
                                        onValueChange = { inviteUid = it },
                                        placeholder = { Text("Member user ID") },
                                        singleLine = true,
                                        modifier = Modifier.weight(1f)
                                    )
                                    Button(
                                        onClick = {
                                            val uid = inviteUid.trim()
                                            if (uid.isEmpty()) return@Button
                                            scope.launch {
                                                vm.invite(group.id, uid)
                                                    .onSuccess { onNotice("Invitation sent."); inviteUid = "" }
                                                    .onFailure { onNotice(it.message) }
                                            }
                                        },
                                        enabled = inviteUid.isNotBlank()
                                    ) {
                                        Icon(Icons.Filled.PersonAdd, null, Modifier.size(16.dp))
                                        Spacer(Modifier.width(6.dp))
                                        Text("Invite")
                                    }
                                }
                            }
                        }
                    }
                }
                items(sorted, key = { it.uid }) { member ->
                    val isSelf = member.uid == currentUid
                    val canManageThis = canModerate && !isSelf && member.role != "owner" &&
                        (userMember?.role == "owner" || userMember?.role == "admin")
                    var menuOpen by remember(member.uid) { mutableStateOf(false) }
                    Card(shape = MaterialTheme.shapes.large, modifier = Modifier.fillMaxWidth()) {
                        Row(
                            Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            CgAvatar(member.fullName, member.photo, 38)
                            Column(Modifier.weight(1f)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                    Text(
                                        member.fullName ?: "Member ${member.uid.take(8)}",
                                        style = MaterialTheme.typography.bodyMedium,
                                        fontWeight = FontWeight.SemiBold,
                                        maxLines = 1,
                                        modifier = Modifier.weight(1f, fill = false)
                                    )
                                    if (isSelf) Text("(You)", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Text("Joined ${cgFullDate(member.joinedAt)}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            CgMetaChip(
                                when (member.role) {
                                    "owner" -> Icons.Filled.Verified
                                    "admin" -> Icons.Filled.Shield
                                    "moderator" -> Icons.Filled.Poll
                                    else -> Icons.Filled.Groups
                                },
                                member.role.replaceFirstChar { it.uppercase() }
                            )
                            if (canManageThis) {
                                Box {
                                    IconButton(onClick = { menuOpen = true }) {
                                        Icon(Icons.Filled.MoreVert, "Member actions")
                                    }
                                    DropdownMenu(expanded = menuOpen, onDismissRequest = { menuOpen = false }) {
                                        listOf("member", "moderator", "admin").filter { it != member.role }.forEach { role ->
                                            DropdownMenuItem(
                                                text = { Text("Make ${role.replaceFirstChar { it.uppercase() }}") },
                                                onClick = {
                                                    menuOpen = false
                                                    busyUid = member.uid
                                                    scope.launch {
                                                        vm.setRole(group.id, member.uid, role)
                                                            .onSuccess { onNotice("Role updated."); loadMembers() }
                                                            .onFailure { onNotice(it.message) }
                                                        busyUid = null
                                                    }
                                                }
                                            )
                                        }
                                        DropdownMenuItem(
                                            text = { Text("Remove member") },
                                            onClick = { menuOpen = false; removeTarget = member }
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

    removeTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { removeTarget = null },
            title = { Text("Remove member?") },
            text = { Text("${target.fullName ?: "Member ${target.uid.take(8)}"} will be removed from ${group.name}.") },
            confirmButton = {
                Button(onClick = {
                    busyUid = target.uid
                    scope.launch {
                        vm.removeMember(group.id, target.uid)
                            .onSuccess { onNotice("Member removed."); removeTarget = null; loadMembers() }
                            .onFailure { onNotice(it.message) }
                        busyUid = null
                    }
                }) { Text("Remove") }
            },
            dismissButton = { TextButton(onClick = { removeTarget = null }) { Text("Cancel") } }
        )
    }
}

@Composable
private fun CgAboutTab(group: CommunityGroupDto) {
    var showFullRules by remember(group.id) { mutableStateOf(false) }
    LazyColumn(
        Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        item {
            Text("About this group", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
            Text(group.description, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.padding(top = 6.dp))
        }
        if (!group.rules.isNullOrBlank()) {
            item {
                Text("Group rules", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text(
                    group.rules,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = if (showFullRules) Int.MAX_VALUE else 6,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 6.dp)
                )
                TextButton(onClick = { showFullRules = !showFullRules }) {
                    Text(if (showFullRules) "Show less" else "Read all rules")
                }
            }
        }
        item {
            Card(shape = MaterialTheme.shapes.large, modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    CgAboutRow("Category", cgCategoryOf(group.category).label)
                    CgAboutRow("Privacy", cgPrivacyLabel(group.privacy))
                    CgAboutRow("Membership", group.membershipType.replace('_', ' ').replaceFirstChar { it.uppercase() })
                    CgAboutRow("Created", cgFullDate(group.createdAt))
                    group.location?.let { CgAboutRow("Location", it) }
                    group.maxMembers?.let { CgAboutRow("Capacity", "${group.memberCount} / $it members") }
                    CgAboutRow("Posts", group.postCount.toString())
                }
            }
        }
    }
}

@Composable
private fun CgAboutRow(label: String, value: String) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, fontWeight = FontWeight.Medium)
        Text(value, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.Medium)
    }
}

@Composable
private fun CgRequestsTab(
    group: CommunityGroupDto,
    onNotice: (String?) -> Unit,
    onGroupUpdated: (CommunityGroupDto) -> Unit
) {
    val vm: CommunityGroupsViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var requests by remember(group.id) { mutableStateOf<List<CommunityGroupMemberDto>>(emptyList()) }
    var loading by remember(group.id) { mutableStateOf(true) }
    var busyUid by remember { mutableStateOf<String?>(null) }

    fun loadRequests() {
        scope.launch {
            loading = true
            vm.joinRequests(group.id)
                .onSuccess { (list, _) -> requests = list }
                .onFailure { onNotice(it.message) }
            loading = false
        }
    }

    LaunchedEffect(group.id) { loadRequests() }

    Box(Modifier.fillMaxSize()) {
        when {
            loading && requests.isEmpty() -> CircularProgressIndicator(Modifier.align(Alignment.Center))
            requests.isEmpty() -> Column(
                Modifier
                    .align(Alignment.Center)
                    .padding(24.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(8.dp)
            ) {
                Icon(Icons.Filled.PersonAdd, null, Modifier.size(40.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                Text("No pending requests", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                Text("New join requests will appear here.", style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            else -> LazyColumn(
                Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                item {
                    Text("Membership requests", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.SemiBold)
                    Text("Approve people into ${group.name}.", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                items(requests, key = { it.uid }) { request ->
                    Card(shape = MaterialTheme.shapes.large, modifier = Modifier.fillMaxWidth()) {
                        Row(
                            Modifier.padding(14.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            CgAvatar(request.fullName, request.photo, 38)
                            Column(Modifier.weight(1f)) {
                                Text(request.fullName ?: "Member ${request.uid.take(8)}", style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, maxLines = 1)
                                Text("Requested ${cgTimeLabel(request.joinedAt)}", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            OutlinedButton(
                                onClick = {
                                    busyUid = request.uid
                                    scope.launch {
                                        vm.reviewJoinRequest(group.id, request.uid, "decline")
                                            .onSuccess { requests = requests.filterNot { it.uid == request.uid } }
                                            .onFailure { onNotice(it.message) }
                                        busyUid = null
                                    }
                                },
                                enabled = busyUid == null
                            ) {
                                if (busyUid == request.uid) CircularProgressIndicator(Modifier.size(14.dp)) else Icon(Icons.Filled.Close, null, Modifier.size(15.dp))
                                Spacer(Modifier.width(5.dp))
                                Text("Decline")
                            }
                            Button(
                                onClick = {
                                    busyUid = request.uid
                                    scope.launch {
                                        vm.reviewJoinRequest(group.id, request.uid, "approve")
                                            .onSuccess {
                                                requests = requests.filterNot { it.uid == request.uid }
                                                onGroupUpdated(group.copy(memberCount = group.memberCount + 1))
                                            }
                                            .onFailure { onNotice(it.message) }
                                        busyUid = null
                                    }
                                },
                                enabled = busyUid == null
                            ) {
                                if (busyUid == request.uid) CircularProgressIndicator(Modifier.size(14.dp)) else Icon(Icons.Filled.Check, null, Modifier.size(15.dp))
                                Spacer(Modifier.width(5.dp))
                                Text("Approve")
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
private fun CgCreateGroupDialog(onDismiss: () -> Unit, onCreate: (CreateCommunityGroupRequest) -> Unit) {
    var name by remember { mutableStateOf("") }
    var description by remember { mutableStateOf("") }
    var location by remember { mutableStateOf("") }
    var category by remember { mutableStateOf("dating") }
    var privacy by remember { mutableStateOf("public") }
    var membership by remember { mutableStateOf("open") }
    var error by remember { mutableStateOf<String?>(null) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("Create community group") },
        text = {
            Column(
                Modifier
                    .fillMaxWidth()
                    .heightIn(max = 520.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                LazyColumn(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    item {
                        OutlinedTextField(
                            value = name,
                            onValueChange = { name = it },
                            label = { Text("Group name") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    item {
                        OutlinedTextField(
                            value = description,
                            onValueChange = { description = it },
                            label = { Text("Description") },
                            modifier = Modifier.fillMaxWidth().heightIn(min = 80.dp),
                            maxLines = 4
                        )
                    }
                    item {
                        Text("Category", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        LazyRow(horizontalArrangement = Arrangement.spacedBy(8.dp), contentPadding = PaddingValues(top = 6.dp)) {
                            items(CG_CATEGORIES.filter { it.value != "all" }) { cat ->
                                FilterChip(
                                    selected = category == cat.value,
                                    onClick = { category = cat.value },
                                    label = { Text(cat.label) },
                                    leadingIcon = { Icon(cat.icon, null, Modifier.size(15.dp)) }
                                )
                            }
                        }
                    }
                    item {
                        Text("Privacy", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf("public" to "Public", "private" to "Private", "secret" to "Secret").forEach { (value, label) ->
                                FilterChip(selected = privacy == value, onClick = { privacy = value }, label = { Text(label) })
                            }
                        }
                    }
                    item {
                        Text("Membership", style = MaterialTheme.typography.labelMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Row(Modifier.padding(top = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            listOf("open" to "Open", "approval" to "Approval", "invite_only" to "Invite only").forEach { (value, label) ->
                                FilterChip(selected = membership == value, onClick = { membership = value }, label = { Text(label) })
                            }
                        }
                    }
                    item {
                        OutlinedTextField(
                            value = location,
                            onValueChange = { location = it },
                            label = { Text("Location (optional)") },
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                    error?.let { message ->
                        item { Text(message, color = MaterialTheme.colorScheme.error, style = MaterialTheme.typography.bodySmall) }
                    }
                }
            }
        },
        confirmButton = {
            Button(onClick = {
                when {
                    name.isBlank() -> error = "Add a group name."
                    description.isBlank() -> error = "Add a short description."
                    else -> onCreate(
                        CreateCommunityGroupRequest(
                            name = name.trim(),
                            description = description.trim(),
                            category = category,
                            privacy = privacy,
                            membershipType = membership,
                            location = location.trim().ifBlank { null }
                        )
                    )
                }
            }) { Text("Create group") }
        },
        dismissButton = { TextButton(onClick = onDismiss) { Text("Cancel") } }
    )
}
