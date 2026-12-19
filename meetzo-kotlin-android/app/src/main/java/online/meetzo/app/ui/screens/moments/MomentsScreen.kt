package online.meetzo.app.ui.screens.moments

import android.net.Uri

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import coil.compose.AsyncImage
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.CloseFriendCandidate
import online.meetzo.app.networking.apis.MomentStoryDto
import online.meetzo.app.ui.theme.MeetzoGold
import online.meetzo.app.ui.theme.MeetzoRose
import online.meetzo.app.utils.SecureStorage
import online.meetzo.app.viewmodel.MomentsViewModel
import online.meetzo.app.viewmodel.UserViewModel

private data class ViewerLaunchTarget(val groupIndex: Int, val storyIndex: Int = 0)

@Composable
fun MomentsScreen(
    navController: NavController,
    viewModel: MomentsViewModel = hiltViewModel(),
    userViewModel: UserViewModel = hiltViewModel()
) {
    val scope = rememberCoroutineScope()
    val ownUid = remember { SecureStorage.getInstanceOrNull()?.getUserId().orEmpty() }
    val ownProfile by userViewModel.myProfile.observeAsState()
    val isPremium = ownProfile?.isPremiumActive == true
    val isBrowseOnly = ownProfile != null && ownProfile?.hasCompletedOnboarding != true

    val stories by viewModel.stories.observeAsState(emptyList())
    val isLoading by viewModel.isLoading.observeAsState(false)

    var closeFriendCandidates by remember { mutableStateOf<List<CloseFriendCandidate>>(emptyList()) }
    var selectedFriendUids by remember { mutableStateOf<Set<String>>(emptySet()) }
    var maxCloseFriends by remember { mutableStateOf(100) }

    var exploreFilter by remember { mutableStateOf("all") } // all | matches | close_friends | country | global
    var showStudio by remember { mutableStateOf(false) }
    var showCloseFriendsDialog by remember { mutableStateOf(false) }
    var viewerTarget by remember { mutableStateOf<ViewerLaunchTarget?>(null) }
    var editingStory by remember { mutableStateOf<MomentStoryDto?>(null) }
    var statusBanner by remember { mutableStateOf<String?>(null) }

    suspend fun refreshAll() {
        viewModel.loadStories()
        viewModel.getCloseFriends().onSuccess { resp ->
            closeFriendCandidates = resp.candidates
            selectedFriendUids = resp.friendUids.toSet()
            maxCloseFriends = resp.maxFriends.coerceAtLeast(1)
        }
    }

    LaunchedEffect(Unit) {
        userViewModel.loadMyProfile()
        refreshAll()
    }

    val storyGroups = remember(stories, ownUid) { groupStoriesForFeed(stories, ownUid) }
    val ownStories = remember(stories, ownUid) { stories.filter { it.uid == ownUid } }
    val otherStories = remember(stories, ownUid, exploreFilter) {
        stories.filter { it.uid != ownUid }.filter { st ->
            when (exploreFilter) {
                "all" -> true
                "matches" -> st.visibility == "matches"
                "close_friends" -> st.visibility == "close_friends"
                "country" -> st.visibility == "country"
                "global" -> st.visibility == "global" || st.visibility == "public"
                else -> true
            }
        }
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
    ) {
        // Single-line compact Moments Header matching MomentsHub.tsx (zero text wrapping/overflow)
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 10.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.SpaceBetween
            ) {
                Text(
                    text = "Moments",
                    fontFamily = FontFamily.Serif,
                    fontWeight = FontWeight.Bold,
                    fontSize = 23.sp,
                    maxLines = 1,
                    softWrap = false,
                    color = MaterialTheme.colorScheme.onBackground
                )

                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(6.dp)
                ) {
                    Box(
                        modifier = Modifier
                            .size(34.dp)
                            .clip(CircleShape)
                            .background(MaterialTheme.colorScheme.surface)
                            .border(1.dp, MaterialTheme.colorScheme.outline, CircleShape)
                            .clickable { scope.launch { refreshAll() } },
                        contentAlignment = Alignment.Center
                    ) {
                        Icon(Icons.Rounded.Refresh, contentDescription = "Refresh", modifier = Modifier.size(16.dp))
                    }

                    OutlinedButton(
                        onClick = {
                            if (isBrowseOnly) {
                                navController.navigate("onboarding")
                                return@OutlinedButton
                            }
                            scope.launch {
                                viewModel.getCloseFriends().onSuccess { resp ->
                                    closeFriendCandidates = resp.candidates
                                    selectedFriendUids = resp.friendUids.toSet()
                                    maxCloseFriends = resp.maxFriends.coerceAtLeast(1)
                                }
                                showCloseFriendsDialog = true
                            }
                        },
                        modifier = Modifier.height(34.dp),
                        shape = RoundedCornerShape(999.dp),
                        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                        contentPadding = PaddingValues(horizontal = 10.dp, vertical = 0.dp)
                    ) {
                        Icon(Icons.Rounded.StarOutline, contentDescription = null, tint = Color(0xFF059669), modifier = Modifier.size(14.dp))
                        Spacer(Modifier.width(4.dp))
                        Text("Close (${selectedFriendUids.size})", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, softWrap = false)
                    }

                    Button(
                        onClick = {
                            if (isBrowseOnly) {
                                navController.navigate("onboarding")
                            } else {
                                showStudio = true
                            }
                        },
                        modifier = Modifier.height(34.dp),
                        shape = RoundedCornerShape(999.dp),
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 0.dp)
                    ) {
                        Icon(Icons.Rounded.Add, contentDescription = null, modifier = Modifier.size(15.dp))
                        Spacer(Modifier.width(3.dp))
                        Text("Story", fontSize = 11.sp, fontWeight = FontWeight.Bold, maxLines = 1, softWrap = false)
                    }
                }
            }
            Spacer(Modifier.height(2.dp))
            Text(
                text = "48-hour stories from your matches & circle",
                fontSize = 12.sp,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                color = MaterialTheme.colorScheme.onSurfaceVariant
            )
        }

        if (statusBanner != null) {
            Surface(
                color = MaterialTheme.colorScheme.primaryContainer,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 16.dp, vertical = 4.dp)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween
                ) {
                    Text(statusBanner!!, fontSize = 12.sp, color = MaterialTheme.colorScheme.onPrimaryContainer, modifier = Modifier.weight(1f))
                    IconButton(onClick = { statusBanner = null }, modifier = Modifier.size(22.dp)) {
                        Icon(Icons.Rounded.Close, contentDescription = "Dismiss", modifier = Modifier.size(14.dp))
                    }
                }
            }
        }

        if (isLoading && stories.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(bottom = 28.dp),
                verticalArrangement = Arrangement.spacedBy(18.dp)
            ) {
                // 1. Recent Story Circles Strip
                item {
                    Column {
                        Text(
                            text = "Recent Stories",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)
                        )
                        LazyRow(
                            contentPadding = PaddingValues(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(14.dp)
                        ) {
                            val ownGroupIndex = storyGroups.indexOfFirst { it.uid == ownUid }
                            item(key = "your_story_circle") {
                                val ownGroup = if (ownGroupIndex >= 0) storyGroups[ownGroupIndex] else null
                                val ownAvatar = ownGroup?.avatarUrl ?: resolveStoryUrl(ownProfile?.photos?.firstOrNull())
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    modifier = Modifier
                                        .width(72.dp)
                                        .clickable {
                                            if (ownGroup != null) {
                                                viewerTarget = ViewerLaunchTarget(ownGroupIndex, 0)
                                            } else if (isBrowseOnly) {
                                                navController.navigate("onboarding")
                                            } else {
                                                showStudio = true
                                            }
                                        }
                                ) {
                                    Box(modifier = Modifier.size(66.dp)) {
                                        Box(
                                            modifier = Modifier
                                                .fillMaxSize()
                                                .clip(CircleShape)
                                                .border(
                                                    width = 2.dp,
                                                    brush = if (ownGroup != null) {
                                                        Brush.linearGradient(listOf(MeetzoGold, MeetzoRose))
                                                    } else {
                                                        Brush.linearGradient(listOf(MaterialTheme.colorScheme.outline, MaterialTheme.colorScheme.outline))
                                                    },
                                                    shape = CircleShape
                                                )
                                                .padding(3.dp)
                                                .clip(CircleShape)
                                                .background(MaterialTheme.colorScheme.surfaceVariant),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            if (!ownAvatar.isNullOrBlank()) {
                                                AsyncImage(
                                                    model = ownAvatar,
                                                    contentDescription = "Your Story",
                                                    contentScale = ContentScale.Crop,
                                                    modifier = Modifier.fillMaxSize()
                                                )
                                            } else {
                                                Icon(Icons.Rounded.Person, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                            }
                                        }
                                        Box(
                                            modifier = Modifier
                                                .size(22.dp)
                                                .align(Alignment.BottomEnd)
                                                .clip(CircleShape)
                                                .background(MaterialTheme.colorScheme.primary)
                                                .border(2.dp, MaterialTheme.colorScheme.background, CircleShape)
                                                .clickable {
                                                    if (isBrowseOnly) navController.navigate("onboarding") else showStudio = true
                                                },
                                            contentAlignment = Alignment.Center
                                        ) {
                                            Icon(Icons.Rounded.Add, contentDescription = "Add Story", tint = MaterialTheme.colorScheme.onPrimary, modifier = Modifier.size(14.dp))
                                        }
                                    }
                                    Spacer(Modifier.height(6.dp))
                                    Text("Your Story", fontSize = 11.sp, maxLines = 1, overflow = TextOverflow.Ellipsis, fontWeight = FontWeight.Medium)
                                }
                            }

                            val otherGroups = storyGroups.withIndex().filter { it.value.uid != ownUid }
                            items(otherGroups, key = { it.value.uid }) { indexed ->
                                val grp = indexed.value
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    modifier = Modifier
                                        .width(72.dp)
                                        .clickable { viewerTarget = ViewerLaunchTarget(indexed.index, 0) }
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .size(66.dp)
                                            .clip(CircleShape)
                                            .border(
                                                width = if (grp.hasUnseen) 2.5.dp else 1.5.dp,
                                                brush = if (grp.hasUnseen) {
                                                    Brush.linearGradient(listOf(MeetzoGold, MeetzoRose))
                                                } else {
                                                    Brush.linearGradient(listOf(MaterialTheme.colorScheme.outline, MaterialTheme.colorScheme.outline))
                                                },
                                                shape = CircleShape
                                            )
                                            .padding(3.dp)
                                            .clip(CircleShape)
                                            .background(MaterialTheme.colorScheme.surfaceVariant),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        if (!grp.avatarUrl.isNullOrBlank()) {
                                            AsyncImage(
                                                model = grp.avatarUrl,
                                                contentDescription = grp.userName,
                                                contentScale = ContentScale.Crop,
                                                modifier = Modifier.fillMaxSize()
                                            )
                                        } else {
                                            Text(grp.userName.take(1).uppercase(), fontWeight = FontWeight.Bold, fontSize = 18.sp)
                                        }
                                    }
                                    Spacer(Modifier.height(6.dp))
                                    Text(
                                        text = grp.userName,
                                        fontSize = 11.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis,
                                        fontWeight = if (grp.hasUnseen) FontWeight.SemiBold else FontWeight.Normal
                                    )
                                }
                            }
                        }
                    }
                }

                // 2. Your Stories Grid
                if (ownStories.isNotEmpty()) {
                    item {
                        SectionTitle("Your Stories (${ownStories.size})")
                    }
                    val ownRows = ownStories.chunked(2)
                    itemsIndexed(ownRows) { _, rowItems ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            rowItems.forEach { st ->
                                val ownGroupIndex = storyGroups.indexOfFirst { it.uid == ownUid }
                                val ownStoryIndex = storyGroups.getOrNull(ownGroupIndex)?.stories?.indexOfFirst { it.id == st.id }?.coerceAtLeast(0) ?: 0
                                MomentStoryGridCard(
                                    story = st,
                                    isOwn = true,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        if (ownGroupIndex >= 0) {
                                            viewerTarget = ViewerLaunchTarget(ownGroupIndex, ownStoryIndex)
                                        }
                                    },
                                    onEdit = { editingStory = st },
                                    onDelete = {
                                        scope.launch {
                                            viewModel.deleteStory(st.id)
                                                .onSuccess { statusBanner = "Story deleted." }
                                                .onFailure { statusBanner = it.message ?: "Failed to delete story." }
                                        }
                                    }
                                )
                            }
                            if (rowItems.size == 1) Spacer(Modifier.weight(1f))
                        }
                    }
                }

                // 3. Explore Moments Section
                item {
                    Column(modifier = Modifier.fillMaxWidth()) {
                        SectionTitle("Explore Moments")
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .horizontalScroll(rememberScrollState())
                                .padding(horizontal = 16.dp, vertical = 6.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            listOf(
                                "all" to "All",
                                "matches" to "Matches",
                                "close_friends" to "Close Friends",
                                "country" to "Country",
                                "global" to "Global"
                            ).forEach { (id, label) ->
                                FilterChip(
                                    selected = exploreFilter == id,
                                    onClick = { exploreFilter = id },
                                    label = { Text(label, fontSize = 12.sp) }
                                )
                            }
                        }
                    }
                }

                if (otherStories.isEmpty()) {
                    item {
                        Surface(
                            color = MaterialTheme.colorScheme.surface,
                            shape = RoundedCornerShape(22.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp)
                        ) {
                            Column(
                                modifier = Modifier.padding(28.dp),
                                horizontalAlignment = Alignment.CenterHorizontally
                            ) {
                                Icon(
                                    Icons.Rounded.AutoAwesome,
                                    contentDescription = null,
                                    tint = MeetzoGold,
                                    modifier = Modifier.size(34.dp)
                                )
                                Spacer(Modifier.height(10.dp))
                                Text("No moments here yet", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    "Share a 48-hour photo or video story, or switch filters to see more people in your orbit.",
                                    fontSize = 13.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                Spacer(Modifier.height(14.dp))
                                Button(
                                    onClick = {
                                        if (isBrowseOnly) navController.navigate("onboarding") else showStudio = true
                                    },
                                    shape = RoundedCornerShape(999.dp)
                                ) {
                                    Text("Share a Moment", fontWeight = FontWeight.SemiBold)
                                }
                            }
                        }
                    }
                } else {
                    val otherRows = otherStories.chunked(2)
                    itemsIndexed(otherRows) { _, rowItems ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .padding(horizontal = 16.dp),
                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                        ) {
                            rowItems.forEach { st ->
                                val grpIdx = storyGroups.indexOfFirst { it.uid == st.uid }
                                val stIdx = storyGroups.getOrNull(grpIdx)?.stories?.indexOfFirst { it.id == st.id }?.coerceAtLeast(0) ?: 0
                                MomentStoryGridCard(
                                    story = st,
                                    isOwn = false,
                                    modifier = Modifier.weight(1f),
                                    onClick = {
                                        if (grpIdx >= 0) {
                                            viewerTarget = ViewerLaunchTarget(grpIdx, stIdx)
                                        }
                                    }
                                )
                            }
                            if (rowItems.size == 1) Spacer(Modifier.weight(1f))
                        }
                    }
                }
            }
        }
    }

    // Story Studio (Photo + Video Editor)
    if (showStudio && !isBrowseOnly) {
        StoryStudioDialog(
            viewModel = viewModel,
            closeFriendCount = selectedFriendUids.size,
            isPremium = isPremium,
            onOpenCloseFriends = { showCloseFriendsDialog = true },
            onDismiss = { showStudio = false },
            onPosted = { msg ->
                showStudio = false
                statusBanner = msg
                scope.launch { refreshAll() }
            }
        )
    }

    // Full-screen Segmented Story Viewer
    val launch = viewerTarget
    if (launch != null && storyGroups.isNotEmpty()) {
        StoryViewerDialog(
            groups = storyGroups,
            initialGroupIndex = launch.groupIndex,
            initialStoryIndex = launch.storyIndex,
            ownUid = ownUid,
            viewModel = viewModel,
            onOpenChat = { matchId ->
                viewerTarget = null
                navController.navigate("chat/${Uri.encode(matchId)}")
            },
            onOpenProfile = { uid ->
                viewerTarget = null
                navController.navigate("profile/view/${Uri.encode(uid)}")
            },
            onEditStory = { st -> editingStory = st },
            onDeleteStory = { st ->
                scope.launch {
                    viewModel.deleteStory(st.id)
                        .onSuccess {
                            viewerTarget = null
                            statusBanner = "Story deleted."
                        }
                        .onFailure { statusBanner = it.message ?: "Failed to delete story." }
                }
            },
            onNotify = { statusBanner = it },
            onDismiss = {
                viewerTarget = null
                scope.launch { viewModel.loadStories() }
            }
        )
    }

    // Edit Caption / Audience Modal
    editingStory?.let { target ->
        var editCaption by remember(target.id) { mutableStateOf(target.caption) }
        var editVisibility by remember(target.id) { mutableStateOf(target.visibility) }
        var isSaving by remember(target.id) { mutableStateOf(false) }

        AlertDialog(
            onDismissRequest = { if (!isSaving) editingStory = null },
            title = { Text("Edit Story") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = editCaption,
                        onValueChange = { if (it.length <= 500) editCaption = it },
                        label = { Text("Caption") },
                        maxLines = 3,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text("Audience", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.fillMaxWidth()) {
                        listOf(
                            listOf("matches" to "Matches", "close_friends" to "Close Friends"),
                            listOf("country" to "Country", "global" to "Global (World)")
                        ).forEach { pair ->
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                pair.forEach { (id, label) ->
                                    FilterChip(
                                        selected = editVisibility == id,
                                        onClick = { editVisibility = id },
                                        modifier = Modifier.weight(1f),
                                        label = { Text(label, fontSize = 11.5.sp, maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis) }
                                    )
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = !isSaving,
                    onClick = {
                        isSaving = true
                        scope.launch {
                            viewModel.updateStory(target.id, editCaption.trim(), editVisibility)
                                .onSuccess {
                                    isSaving = false
                                    editingStory = null
                                    statusBanner = "Story updated."
                                }
                                .onFailure { err ->
                                    isSaving = false
                                    statusBanner = err.message ?: "Failed to update story."
                                }
                        }
                    }
                ) {
                    Text(if (isSaving) "Saving..." else "Save")
                }
            },
            dismissButton = {
                TextButton(enabled = !isSaving, onClick = { editingStory = null }) { Text("Cancel") }
            }
        )
    }

    // Close Friends Manager Dialog
    if (showCloseFriendsDialog) {
        var savingFriends by remember { mutableStateOf(false) }
        AlertDialog(
            onDismissRequest = { if (!savingFriends) showCloseFriendsDialog = false },
            title = {
                Column {
                    Text("Close Friends", fontWeight = FontWeight.Bold)
                    Text(
                        "${selectedFriendUids.size} / $maxCloseFriends selected from your matches",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
            },
            text = {
                if (closeFriendCandidates.isEmpty()) {
                    Text("Match with someone first to add them to your Close Friends list.")
                } else {
                    LazyColumn(
                        modifier = Modifier.heightIn(max = 300.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        items(closeFriendCandidates, key = { it.uid }) { candidate ->
                            val checked = candidate.uid in selectedFriendUids
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .clickable {
                                        selectedFriendUids = if (checked) {
                                            selectedFriendUids - candidate.uid
                                        } else if (selectedFriendUids.size < maxCloseFriends) {
                                            selectedFriendUids + candidate.uid
                                        } else selectedFriendUids
                                    }
                                    .padding(horizontal = 4.dp, vertical = 6.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.SpaceBetween
                            ) {
                                Text(candidate.fullName.ifBlank { "Member" }, fontWeight = FontWeight.Medium)
                                Checkbox(checked = checked, onCheckedChange = null)
                            }
                        }
                    }
                }
            },
            confirmButton = {
                Button(
                    enabled = !savingFriends,
                    onClick = {
                        savingFriends = true
                        scope.launch {
                            viewModel.saveCloseFriends(selectedFriendUids.toList())
                                .onSuccess { data ->
                                    selectedFriendUids = data.friendUids.toSet()
                                    savingFriends = false
                                    showCloseFriendsDialog = false
                                    statusBanner = "Close Friends updated (${selectedFriendUids.size})."
                                }
                                .onFailure { err ->
                                    savingFriends = false
                                    statusBanner = err.message ?: "Failed to save Close Friends."
                                }
                        }
                    }
                ) {
                    Text(if (savingFriends) "Saving..." else "Save List")
                }
            },
            dismissButton = {
                TextButton(enabled = !savingFriends, onClick = { showCloseFriendsDialog = false }) {
                    Text("Close")
                }
            }
        )
    }
}

@Composable
private fun SectionTitle(title: String) {
    Text(
        text = title,
        fontSize = 15.sp,
        fontWeight = FontWeight.Bold,
        color = MaterialTheme.colorScheme.onBackground,
        modifier = Modifier.padding(horizontal = 16.dp)
    )
}

@Composable
private fun MomentStoryGridCard(
    story: MomentStoryDto,
    isOwn: Boolean,
    modifier: Modifier = Modifier,
    onClick: () -> Unit,
    onEdit: () -> Unit = {},
    onDelete: () -> Unit = {}
) {
    val thumbUrl = remember(story.id, story.thumbnailUrl, story.mediaUrl) {
        val preview = story.thumbnailUrl?.takeIf { it.isNotBlank() }
            ?: if (story.mediaType == "video") story.authorAvatar else story.mediaUrl
        resolveStoryUrl(preview)
    }

    Card(
        modifier = modifier
            .aspectRatio(9f / 14f)
            .clickable(onClick = onClick),
        shape = RoundedCornerShape(20.dp),
        border = BorderStroke(
            width = if (!isOwn && !story.isViewed) 2.dp else 1.dp,
            color = if (!isOwn && !story.isViewed) MeetzoGold else MaterialTheme.colorScheme.outline
        ),
        colors = CardDefaults.cardColors(containerColor = Color(0xFF151824))
    ) {
        Box(modifier = Modifier.fillMaxSize()) {
            AsyncImage(
                model = thumbUrl,
                contentDescription = story.caption.ifBlank { story.userName },
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize()
            )

            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(
                        Brush.verticalGradient(
                            listOf(
                                Color.Black.copy(alpha = 0.42f),
                                Color.Transparent,
                                Color.Black.copy(alpha = 0.82f)
                            )
                        )
                    )
            )

            // Top badges
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(10.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    color = if (story.visibility == "close_friends") Color(0xFF059669) else Color.Black.copy(alpha = 0.55f),
                    shape = RoundedCornerShape(999.dp)
                ) {
                    Text(
                        text = parseStoryVisibilityLabel(story.visibility),
                        color = Color.White,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.SemiBold,
                        modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                    )
                }

                if (story.mediaType == "video") {
                    Icon(
                        Icons.Rounded.PlayCircleFilled,
                        contentDescription = "Video",
                        tint = Color.White,
                        modifier = Modifier.size(22.dp)
                    )
                }
            }

            // Bottom author / actions
            Column(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .padding(10.dp)
            ) {
                if (story.caption.isNotBlank()) {
                    Text(
                        text = story.caption,
                        color = Color.White.copy(alpha = 0.92f),
                        fontSize = 11.sp,
                        maxLines = 2,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.padding(bottom = 6.dp)
                    )
                }

                if (isOwn) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            text = "${story.viewCount}v · ${story.replyCount}r",
                            color = Color.White.copy(alpha = 0.85f),
                            fontSize = 11.sp,
                            fontWeight = FontWeight.SemiBold
                        )
                        Row(horizontalArrangement = Arrangement.spacedBy(2.dp)) {
                            IconButton(onClick = onEdit, modifier = Modifier.size(26.dp)) {
                                Icon(Icons.Rounded.Edit, contentDescription = "Edit", tint = Color.White, modifier = Modifier.size(15.dp))
                            }
                            IconButton(onClick = onDelete, modifier = Modifier.size(26.dp)) {
                                Icon(Icons.Rounded.DeleteOutline, contentDescription = "Delete", tint = Color(0xFFFDA4AF), modifier = Modifier.size(15.dp))
                            }
                        }
                    }
                } else {
                    Text(
                        text = story.userName.ifBlank { "Member" },
                        color = Color.White,
                        fontWeight = FontWeight.Bold,
                        fontSize = 13.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = formatRelativeStoryTime(story.createdAt),
                        color = Color.White.copy(alpha = 0.72f),
                        fontSize = 10.sp
                    )
                }
            }
        }
    }
}
