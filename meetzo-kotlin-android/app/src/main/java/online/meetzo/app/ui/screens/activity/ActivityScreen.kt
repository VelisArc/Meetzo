package online.meetzo.app.ui.screens.activity

import android.net.Uri

import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.*
import online.meetzo.app.ui.components.ProfileAvatar
import online.meetzo.app.ui.components.ProfileDetailSheet
import online.meetzo.app.ui.screens.matches.formatRelativeTime
import online.meetzo.app.viewmodel.AuthViewModel
import online.meetzo.app.viewmodel.MatchViewModel
import online.meetzo.app.viewmodel.UserViewModel

private data class ActivityPersonCard(
    val uid: String,
    val profile: ProfileUserData?,
    val subtitle: String,
    val timestamp: String,
    val isSuperLike: Boolean = false
)

@Composable
fun ActivityScreen(navController: NavController) {
    val viewModel: UserViewModel = hiltViewModel()
    val matchViewModel: MatchViewModel = hiltViewModel()
    val authViewModel: AuthViewModel = hiltViewModel()
    val matches by matchViewModel.matches.observeAsState(emptyList())
    val myAuthUser by authViewModel.userData.observeAsState()
    val matchedUidToMatchId = remember(matches, myAuthUser?.uid) {
        matches.associate { it.resolvePartnerUid(myAuthUser?.uid) to it.id }.filterKeys { it.isNotBlank() }
    }
    val scope = rememberCoroutineScope()

    var selectedTab by remember { mutableIntStateOf(0) }
    var timeFilter by remember { mutableStateOf("all") } // all, today, week
    var verifiedOnly by remember { mutableStateOf(false) }

    var receivedLikes by remember { mutableStateOf<List<LikeItem>>(emptyList()) }
    var sentLikes by remember { mutableStateOf<List<LikeItem>>(emptyList()) }
    var profileViews by remember { mutableStateOf<List<ProfileView>>(emptyList()) }
    var compliments by remember { mutableStateOf<List<ComplimentItem>>(emptyList()) }
    var profilesMap by remember { mutableStateOf<Map<String, ProfileUserData>>(emptyMap()) }
    var loading by remember { mutableStateOf(true) }
    var statusMsg by remember { mutableStateOf<String?>(null) }
    var detailUser by remember { mutableStateOf<ProfileUserData?>(null) }
    var matchedId by remember { mutableStateOf<String?>(null) }

    fun loadAll() {
        scope.launch {
            loading = true
            val matchesJob = async { matchViewModel.loadMatches() }
            val recRes = viewModel.getLikes(null).getOrNull() ?: emptyList()
            val sentRes = viewModel.getLikes("sent").getOrNull() ?: emptyList()
            val viewsRes = viewModel.getProfileViews().getOrNull() ?: emptyList()
            val compRes = viewModel.getCompliments().getOrNull() ?: emptyList()
            matchesJob.await()

            receivedLikes = recRes
            sentLikes = sentRes
            profileViews = viewsRes
            compliments = compRes

            val uids = (recRes.map { it.fromUid } +
                sentRes.map { it.toUid } +
                viewsRes.map { it.viewerUid } +
                compRes.map { if (it.sent) it.toUid else it.fromUid })
                .filter { it.isNotBlank() }
                .distinct()
                .take(40)

            val fetched = uids.map { uid ->
                async { uid to viewModel.getProfile(uid).dataOrNull }
            }.awaitAll().mapNotNull { (uid, p) -> p?.let { uid to it } }.toMap()

            profilesMap = fetched
            loading = false
        }
    }

    LaunchedEffect(Unit) { loadAll() }

    val tabTitles = listOf("Likes", "Super Likes", "Sent", "Views", "Compliments")

    fun matchesTimeFilter(iso: String): Boolean {
        if (timeFilter == "all") return true
        val parsed = runCatching { java.time.Instant.parse(iso).toEpochMilli() }.getOrNull() ?: return true
        val ageMs = System.currentTimeMillis() - parsed
        return when (timeFilter) {
            "today" -> ageMs <= 86_400_000L
            "week" -> ageMs <= 7 * 86_400_000L
            else -> true
        }
    }

    val cards: List<ActivityPersonCard> = remember(selectedTab, receivedLikes, sentLikes, profileViews, compliments, profilesMap, timeFilter, verifiedOnly) {
        val raw = when (selectedTab) {
            0 -> receivedLikes.filter { !it.isSuperLike }.map {
                ActivityPersonCard(it.fromUid, profilesMap[it.fromUid], "Liked you", it.createdAt)
            }
            1 -> receivedLikes.filter { it.isSuperLike }.map {
                ActivityPersonCard(it.fromUid, profilesMap[it.fromUid], "Super Liked you ⭐", it.createdAt, true)
            }
            2 -> sentLikes.map {
                ActivityPersonCard(it.toUid, profilesMap[it.toUid], if (it.isSuperLike) "You Super Liked" else "You liked", it.createdAt, it.isSuperLike)
            }
            3 -> profileViews.map {
                ActivityPersonCard(it.viewerUid, profilesMap[it.viewerUid], "Viewed your profile", it.viewedAt)
            }
            else -> compliments.filter { !it.sent }.map {
                ActivityPersonCard(it.fromUid, profilesMap[it.fromUid], "“${it.text}”", it.createdAt)
            }
        }
        raw.filter { card ->
            matchesTimeFilter(card.timestamp) && (!verifiedOnly || card.profile?.isVerified == true)
        }
    }

    Column(modifier = Modifier.fillMaxSize()) {
        ScrollableTabRow(selectedTabIndex = selectedTab, edgePadding = 12.dp) {
            tabTitles.forEachIndexed { idx, title ->
                Tab(
                    selected = selectedTab == idx,
                    onClick = { selectedTab = idx },
                    text = { Text(title, fontSize = 13.sp) }
                )
            }
        }

        Row(
            modifier = Modifier
                .fillMaxWidth()
                .padding(horizontal = 16.dp, vertical = 8.dp),
            horizontalArrangement = Arrangement.spacedBy(8.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically
            ) {
                listOf("all" to "All", "today" to "Today", "week" to "7d").forEach { (key, label) ->
                    FilterChip(
                        selected = timeFilter == key,
                        onClick = { timeFilter = key },
                        label = { Text(label, fontSize = 12.sp, maxLines = 1) }
                    )
                }
                FilterChip(
                    selected = verifiedOnly,
                    onClick = { verifiedOnly = !verifiedOnly },
                    label = { Text("Verified", fontSize = 12.sp, maxLines = 1) }
                )
            }
            if (selectedTab == 3 && profileViews.isNotEmpty()) {
                TextButton(onClick = {
                    scope.launch {
                        viewModel.clearProfileViews()
                        profileViews = emptyList()
                    }
                }) { Text("Clear", fontSize = 12.sp, maxLines = 1) }
            }
        }

        if (loading) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }
        } else if (cards.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                    Icon(Icons.Filled.FavoriteBorder, contentDescription = null, modifier = Modifier.size(56.dp), tint = MaterialTheme.colorScheme.primary.copy(alpha = 0.4f))
                    Spacer(Modifier.height(10.dp))
                    Text("Nothing here yet", fontSize = 18.sp, fontWeight = FontWeight.SemiBold)
                    Text("Keep exploring Discover to get more activity.", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 14.sp)
                    Spacer(Modifier.height(10.dp))
                    OutlinedButton(onClick = ::loadAll) { Text("Refresh") }
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                items(cards, key = { "${it.uid}_${it.timestamp}_${it.subtitle}" }) { item ->
                    val p = item.profile
                    Card(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clickable { if (p != null) detailUser = p },
                        shape = RoundedCornerShape(16.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            ProfileAvatar(
                                url = p?.primaryPhoto,
                                name = p?.fullName ?: "Member",
                                size = 54.dp,
                                verified = p?.isVerified == true
                            )
                            Spacer(Modifier.width(12.dp))
                            Column(modifier = Modifier.weight(1f)) {
                                Text(
                                    text = buildString {
                                        append(p?.fullName?.ifBlank { "Meetzo Member" } ?: "Meetzo Member")
                                        p?.age?.let { append(", $it") }
                                    },
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 16.sp
                                )
                                Text(item.subtitle, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                val rel = formatRelativeTime(item.timestamp)
                                if (rel.isNotBlank()) {
                                    Text(rel, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                            if (selectedTab in listOf(0, 1, 4)) {
                                val existingMatchId = matchedUidToMatchId[item.uid]
                                if (!existingMatchId.isNullOrBlank()) {
                                    IconButton(onClick = { navController.navigate("chat/${Uri.encode(existingMatchId)}") }) {
                                        Icon(Icons.Filled.ChatBubbleOutline, contentDescription = "Message match", tint = MaterialTheme.colorScheme.primary)
                                    }
                                } else {
                                    IconButton(onClick = {
                                        scope.launch {
                                            viewModel.swipe(item.uid, "like").onSuccess { resp ->
                                                if (resp.matched) matchedId = resp.matchId
                                                statusMsg = if (resp.matched) "It's a Match!" else "Liked back!"
                                                loadAll()
                                            }
                                        }
                                    }) {
                                        Icon(Icons.Filled.Favorite, contentDescription = "Like back", tint = MaterialTheme.colorScheme.primary)
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    detailUser?.let { p ->
        var detailLikeState by remember(p.uid) { mutableStateOf<LikeStateResponse?>(null) }
        LaunchedEffect(p.uid) {
            detailLikeState = viewModel.getLikeState(p.uid).dataOrNull
        }
        val resolvedMatchId = matchedUidToMatchId[p.uid] ?: detailLikeState?.matchId
        ProfileDetailSheet(
            profile = p,
            isMatched = !resolvedMatchId.isNullOrBlank(),
            likeState = detailLikeState,
            onDismiss = { detailUser = null },
            onLike = {
                scope.launch {
                    viewModel.swipe(p.uid, "like").onSuccess { resp ->
                        if (resp.matched) matchedId = resp.matchId
                        loadAll()
                    }
                }
            },
            onPass = {
                scope.launch {
                    viewModel.swipe(p.uid, "pass")
                    loadAll()
                }
            },
            onMessage = resolvedMatchId?.let { id -> { navController.navigate("chat/${Uri.encode(id)}") } },
            onReport = { reason, details ->
                scope.launch { viewModel.reportUser(p.uid, reason, details) }
            },
            onBlock = {
                scope.launch { viewModel.blockUser(p.uid); loadAll() }
            }
        )
    }

    matchedId?.let { id ->
        AlertDialog(
            onDismissRequest = { matchedId = null },
            title = { Text("It's a Match! 💖") },
            text = { Text("You matched! Ready to say hello?") },
            confirmButton = {
                Button(onClick = {
                    matchedId = null
                    navController.navigate("chat/${Uri.encode(id)}")
                }) { Text("Open Chat") }
            },
            dismissButton = {
                TextButton(onClick = { matchedId = null }) { Text("Later") }
            }
        )
    }

    statusMsg?.let { msg ->
        AlertDialog(
            onDismissRequest = { statusMsg = null },
            title = { Text("Activity") },
            text = { Text(msg) },
            confirmButton = { TextButton(onClick = { statusMsg = null }) { Text("OK") } }
        )
    }
}
