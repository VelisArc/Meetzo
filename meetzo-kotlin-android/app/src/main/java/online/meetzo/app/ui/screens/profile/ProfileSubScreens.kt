package online.meetzo.app.ui.screens.profile

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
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
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.*
import online.meetzo.app.ui.components.ProfileAvatar
import online.meetzo.app.ui.components.ProfileDetailSheet
import online.meetzo.app.viewmodel.AuthViewModel
import online.meetzo.app.viewmodel.MatchViewModel
import online.meetzo.app.viewmodel.ProfileCoachViewModel
import online.meetzo.app.viewmodel.UserViewModel

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileCoachScreen(
    navController: NavController,
    onBack: () -> Unit
) {
    val coachViewModel: ProfileCoachViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()

    var coachInsights by remember { mutableStateOf<List<MemberCoachInsightDto>>(emptyList()) }
    var insightError by remember { mutableStateOf<String?>(null) }
    var enhancement by remember { mutableStateOf<ProfileEnhancementResponse?>(null) }
    var insights by remember { mutableStateOf<List<AiRecommendationDto>>(emptyList()) }
    var smartMatches by remember { mutableStateOf<List<ProfileUserData>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf<String?>(null) }

    fun reloadCoach() {
        scope.launch {
            loading = true
            loadError = null
            coachViewModel.getMemberCoachInsights()
                .onSuccess { coachInsights = it; insightError = null }
                .onFailure { insightError = it.message ?: "Could not load coach suggestions" }
            val eRes = coachViewModel.getProfileEnhancement().onSuccess { enhancement = it }
            val iRes = coachViewModel.getInsights().onSuccess { insights = it }
            val mRes = coachViewModel.getSmartMatches().onSuccess { smartMatches = it }
            if (eRes.isFailure && iRes.isFailure && mRes.isFailure) {
                loadError = eRes.exceptionOrNull?.message ?: "Could not load profile insights"
            }
            loading = false
        }
    }

    LaunchedEffect(Unit) { reloadCoach() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("AI Profile Coach") },
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") }
                }
            )
        }
    ) { padding ->
        if (loading) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        } else if (loadError != null && enhancement == null && insights.isEmpty() && smartMatches.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(padding).padding(24.dp), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text(loadError ?: "Unable to load profile coach", color = MaterialTheme.colorScheme.error)
                    Button(onClick = ::reloadCoach) { Text("Try again") }
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(padding),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                enhancement?.let { enh ->
                    item {
                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Profile Score: ${enh.currentScore}/${enh.maxScore} (${enh.completion})", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                                LinearProgressIndicator(
                                    progress = { (enh.currentScore.toFloat() / enh.maxScore.coerceAtLeast(1)).coerceIn(0f, 1f) },
                                    modifier = Modifier.fillMaxWidth()
                                )
                                Button(onClick = { navController.navigate("profile/edit") }) {
                                    Text("Improve Profile Now")
                                }
                            }
                        }
                    }
                    if (enh.quickWins.isNotEmpty()) {
                        item { Text("Quick Wins", fontWeight = FontWeight.Bold, fontSize = 17.sp) }
                        items(enh.quickWins) { win ->
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(14.dp)) {
                                    Text(win.title, fontWeight = FontWeight.SemiBold)
                                    Text(win.description, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Text("Effort: ${win.effort} · Impact: ${win.impact}", fontSize = 11.sp, color = MaterialTheme.colorScheme.primary)
                                }
                            }
                        }
                    }
                    if (enh.aiSuggestions.isNotEmpty()) {
                        item { Text("AI Copy Suggestions", fontWeight = FontWeight.Bold, fontSize = 17.sp) }
                        items(enh.aiSuggestions) { sug ->
                            Card(modifier = Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(14.dp)) {
                                    Text(sug.title, fontWeight = FontWeight.SemiBold)
                                    Text(sug.suggestion, fontSize = 13.sp)
                                }
                            }
                        }
                    }
                }

                if (coachInsights.isNotEmpty()) {
                    item { Text("Profile suggestions", fontWeight = FontWeight.Bold, fontSize = 17.sp) }
                    items(coachInsights, key = { it.id }) { insight ->
                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(insight.title, fontWeight = FontWeight.SemiBold)
                                Text(insight.content, fontSize = 13.sp)
                                if (insight.isRead == 0) {
                                    TextButton(onClick = {
                                        scope.launch {
                                            coachViewModel.markMemberCoachInsightRead(insight.id)
                                                .onSuccess {
                                                    coachInsights = coachInsights.map { if (it.id == insight.id) it.copy(isRead = 1) else it }
                                                    insightError = null
                                                }
                                                .onFailure { insightError = it.message ?: "Could not mark suggestion read" }
                                        }
                                    }) { Text("Mark as read") }
                                }
                            }
                        }
                    }
                }
                insightError?.let { message ->
                    item {
                        Column {
                            Text(message, color = MaterialTheme.colorScheme.error)
                            TextButton(onClick = ::reloadCoach) { Text("Try again") }
                        }
                    }
                }

                if (insights.isNotEmpty()) {
                    item { Text("Personalized Coaching Insights", fontWeight = FontWeight.Bold, fontSize = 17.sp) }
                    items(insights) { rec ->
                        Card(modifier = Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp)) {
                                Text(rec.title, fontWeight = FontWeight.SemiBold)
                                Text(rec.description, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }

                if (smartMatches.isNotEmpty()) {
                    item { Text("AI Smart Matches (${smartMatches.size})", fontWeight = FontWeight.Bold, fontSize = 17.sp) }
                    items(smartMatches) { m ->
                        Card(modifier = Modifier.fillMaxWidth()) {
                            Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                                ProfileAvatar(url = m.primaryPhoto, name = m.fullName, size = 48.dp, verified = m.isVerified)
                                Spacer(Modifier.width(12.dp))
                                Column {
                                    Text("${m.fullName}, ${m.age ?: ""}", fontWeight = FontWeight.SemiBold)
                                    Text(m.city.ifBlank { m.location }, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SavedProfilesScreen(
    onBack: () -> Unit,
    onOpenChat: (String) -> Unit = {}
) {
    val userViewModel: UserViewModel = hiltViewModel()
    val matchViewModel: MatchViewModel = hiltViewModel()
    val authViewModel: AuthViewModel = hiltViewModel()
    val saved by userViewModel.savedProfiles.observeAsState(emptyList())
    val matches by matchViewModel.matches.observeAsState(emptyList())
    val myAuthUser by authViewModel.userData.observeAsState()
    val matchedUidToMatchId = remember(matches, myAuthUser?.uid) {
        matches.associate { it.resolvePartnerUid(myAuthUser?.uid) to it.id }.filterKeys { it.isNotBlank() }
    }
    val scope = rememberCoroutineScope()
    var loading by remember { mutableStateOf(true) }
    var detailUser by remember { mutableStateOf<ProfileUserData?>(null) }

    LaunchedEffect(Unit) {
        matchViewModel.loadMatches()
        userViewModel.loadSavedProfiles()
        loading = false
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Saved Profiles") },
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") }
                }
            )
        }
    ) { padding ->
        if (loading) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        } else if (saved.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Icon(Icons.Filled.BookmarkBorder, null, modifier = Modifier.size(56.dp), tint = MaterialTheme.colorScheme.primary.copy(alpha = 0.4f))
                    Spacer(Modifier.height(8.dp))
                    Text("No saved profiles yet", fontWeight = FontWeight.SemiBold, fontSize = 18.sp)
                    Text("Bookmark profiles from Discover to revisit them later.", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(padding),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                items(saved, key = { it.profile.uid }) { entry ->
                    val p = entry.profile
                    Card(
                        modifier = Modifier.fillMaxWidth().clickable { detailUser = p },
                        shape = RoundedCornerShape(16.dp)
                    ) {
                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            ProfileAvatar(url = p.primaryPhoto, name = p.fullName, size = 54.dp, verified = p.isVerified)
                            Spacer(Modifier.width(12.dp))
                            Column(Modifier.weight(1f)) {
                                Text("${p.fullName}, ${p.age ?: ""}", fontWeight = FontWeight.SemiBold)
                                Text(p.city.ifBlank { p.location }, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            IconButton(onClick = {
                                scope.launch {
                                    userViewModel.removeSavedProfile(p.uid)
                                    userViewModel.loadSavedProfiles()
                                }
                            }) {
                                Icon(Icons.Filled.BookmarkRemove, contentDescription = "Unsave", tint = MaterialTheme.colorScheme.error)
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
            detailLikeState = userViewModel.getLikeState(p.uid).dataOrNull
        }
        val resolvedMatchId = matchedUidToMatchId[p.uid] ?: detailLikeState?.matchId
        ProfileDetailSheet(
            profile = p,
            isSaved = true,
            isMatched = !resolvedMatchId.isNullOrBlank(),
            likeState = detailLikeState,
            onDismiss = { detailUser = null },
            onLike = { scope.launch { userViewModel.swipe(p.uid, "like") } },
            onPass = { scope.launch { userViewModel.swipe(p.uid, "pass") } },
            onMessage = resolvedMatchId?.let { id -> { onOpenChat(id) } },
            onToggleSave = {
                scope.launch {
                    userViewModel.removeSavedProfile(p.uid)
                    userViewModel.loadSavedProfiles()
                    detailUser = null
                }
            }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PublicProfileScreen(
    uid: String,
    onBack: () -> Unit,
    onOpenChat: (String) -> Unit = {},
    onOpenGifts: (String, String?) -> Unit = { _, _ -> }
) {
    val userViewModel: UserViewModel = hiltViewModel()
    val matchViewModel: MatchViewModel = hiltViewModel()
    val authViewModel: AuthViewModel = hiltViewModel()
    val matches by matchViewModel.matches.observeAsState(emptyList())
    val myAuthUser by authViewModel.userData.observeAsState()
    val matchedUidToMatchId = remember(matches, myAuthUser?.uid) {
        matches.associate { it.resolvePartnerUid(myAuthUser?.uid) to it.id }.filterKeys { it.isNotBlank() }
    }
    var profile by remember { mutableStateOf<ProfileUserData?>(null) }
    var likeState by remember { mutableStateOf<LikeStateResponse?>(null) }
    var loading by remember { mutableStateOf(true) }
    val scope = rememberCoroutineScope()

    LaunchedEffect(uid) {
        matchViewModel.loadMatches()
        userViewModel.getProfile(uid).onSuccess { profile = it }
        likeState = userViewModel.getLikeState(uid).dataOrNull
        loading = false
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(profile?.fullName ?: "Profile") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
            when {
                loading -> CircularProgressIndicator()
                profile == null -> Text("Profile not found.")
                else -> {
                    val resolvedMatchId = matchedUidToMatchId[uid] ?: likeState?.matchId
                    ProfileDetailSheet(
                        profile = profile!!,
                        isMatched = !resolvedMatchId.isNullOrBlank(),
                        likeState = likeState,
                        onDismiss = onBack,
                        dismissOnAction = false,
                        onLike = { scope.launch { userViewModel.swipe(uid, "like"); onBack() } },
                        onPass = { scope.launch { userViewModel.swipe(uid, "pass"); onBack() } },
                        onMessage = resolvedMatchId?.let { id -> { onOpenChat(id) } },
                        onSendGift = if (uid != myAuthUser?.uid) { { onOpenGifts(uid, resolvedMatchId) } } else null
                    )
                }
            }
        }
    }
}
