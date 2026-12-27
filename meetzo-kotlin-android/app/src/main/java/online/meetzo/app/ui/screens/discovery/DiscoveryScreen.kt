package online.meetzo.app.ui.screens.discovery

import android.net.Uri

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.Bolt
import androidx.compose.material.icons.filled.Close
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.Info
import androidx.compose.material.icons.filled.LocationOn
import androidx.compose.material.icons.filled.Message
import androidx.compose.material.icons.filled.MyLocation
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Public
import androidx.compose.material.icons.filled.Refresh
import androidx.compose.material.icons.filled.Replay
import androidx.compose.material.icons.filled.Star
import androidx.compose.material.icons.filled.Tune
import androidx.compose.material.icons.filled.Verified
import androidx.compose.material.icons.filled.WorkspacePremium
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import coil.compose.AsyncImage
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.LikeStateResponse
import online.meetzo.app.networking.apis.ProfileUserData
import online.meetzo.app.ui.components.ProfileDetailSheet
import online.meetzo.app.utils.AppPreferences
import online.meetzo.app.utils.GeoHelper
import online.meetzo.app.viewmodel.AuthViewModel
import online.meetzo.app.viewmodel.MatchViewModel
import online.meetzo.app.viewmodel.UserViewModel
import kotlin.math.abs
import kotlin.math.roundToInt

@Composable
fun DiscoveryScreen(
    navController: NavController,
    onOpenFilters: () -> Unit = {}
) {
    val viewModel: UserViewModel = hiltViewModel()
    val matchViewModel: MatchViewModel = hiltViewModel()
    val authViewModel: AuthViewModel = hiltViewModel()
    val users by viewModel.swipeDeck.observeAsState(emptyList())
    val matches by matchViewModel.matches.observeAsState(emptyList())
    val myAuthUser by authViewModel.userData.observeAsState()
    val matchedUidToMatchId = remember(matches, myAuthUser?.uid) {
        matches.associate { it.resolvePartnerUid(myAuthUser?.uid) to it.id }.filterKeys { it.isNotBlank() }
    }
    val visibleUsers = remember(users, matchedUidToMatchId) {
        users.filter { it.uid !in matchedUidToMatchId }
    }
    val myProfile by viewModel.myProfile.observeAsState()
    val filterState by viewModel.filterState.observeAsState()
    val isLoading by viewModel.isLoading.observeAsState(false)
    val errorMessage by viewModel.errorMessage.observeAsState()

    var currentIndex by remember { mutableIntStateOf(0) }
    var lastSwipedUid by remember { mutableStateOf<String?>(null) }
    var swiping by remember { mutableStateOf(false) }
    var detailProfile by remember { mutableStateOf<ProfileUserData?>(null) }
    var matchCelebration by remember { mutableStateOf<Pair<ProfileUserData, String>?>(null) }
    var complimentTarget by remember { mutableStateOf<ProfileUserData?>(null) }
    var complimentText by remember { mutableStateOf("") }
    var showLimitDialog by remember { mutableStateOf<String?>(null) }
    var showSetupRequiredDialog by remember { mutableStateOf(false) }
    var feedbackBanner by remember { mutableStateOf<String?>(null) }
    val isBrowseOnly = myProfile != null && myProfile?.hasCompletedOnboarding != true
    val savedProfilesList by viewModel.savedProfiles.observeAsState(emptyList())
    val savedUids = remember(savedProfilesList) { savedProfilesList.map { it.profile.uid }.toSet() }
    var optimisticSavedMap by remember { mutableStateOf<Map<String, Boolean>>(emptyMap()) }

    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    val distanceUnit = remember { AppPreferences(context).distanceUnit }

    LaunchedEffect(Unit) {
        matchViewModel.loadMatches()
        if (users.isEmpty()) {
            viewModel.getDiscover(limit = 20)
        }
    }

    LaunchedEffect(visibleUsers) {
        currentIndex = 0
    }

    fun loadDeck() {
        scope.launch {
            viewModel.getDiscover(
                limit = 20,
                filters = filterState ?: online.meetzo.app.utils.DiscoverFilterState()
            )
        }
    }

    fun advanceOrTopUp() {
        if (currentIndex < visibleUsers.lastIndex) {
            currentIndex++
            if (visibleUsers.size - currentIndex <= 2 && !isLoading) {
                loadDeck()
            }
        } else {
            loadDeck()
        }
    }

    fun performSwipe(action: String) {
        if (isBrowseOnly) {
            showSetupRequiredDialog = true
            return
        }
        val target = visibleUsers.getOrNull(currentIndex) ?: return
        if (swiping) return
        swiping = true
        scope.launch {
            val res = viewModel.swipe(target.uid, action)
            swiping = false
            res.onSuccess { swipeRes ->
                lastSwipedUid = target.uid
                if (swipeRes.matched && !swipeRes.matchId.isNullOrBlank()) {
                    matchCelebration = target to swipeRes.matchId
                    matchViewModel.loadMatches()
                }
                viewModel.loadMyProfile()
                advanceOrTopUp()
            }.onFailure { err ->
                val msg = err.message.orEmpty()
                if (msg.contains("profile_incomplete", ignoreCase = true) || msg.contains("profile setup", ignoreCase = true)) {
                    showSetupRequiredDialog = true
                } else if (msg.contains("limit", ignoreCase = true) || msg.contains("429") || msg.contains("quota", ignoreCase = true)) {
                    showLimitDialog = msg.ifBlank { "You reached your free daily/monthly limit. Upgrade or invite friends for unlimited likes!" }
                } else {
                    feedbackBanner = msg.ifBlank { "Could not process swipe." }
                }
            }
        }
    }

    Column(modifier = Modifier.fillMaxSize().padding(horizontal = 14.dp, vertical = 6.dp)) {
        val activeFilters = (filterState ?: online.meetzo.app.utils.DiscoverFilterState()).normalized()

        if (isBrowseOnly) {
            Surface(
                color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.65f),
                shape = RoundedCornerShape(14.dp),
                modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 7.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(
                        "Browse mode · Complete profile to swipe & chat",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Medium,
                        modifier = Modifier.weight(1f)
                    )
                    Spacer(Modifier.width(8.dp))
                    Button(
                        onClick = { navController.navigate("onboarding") },
                        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
                        modifier = Modifier.height(30.dp)
                    ) {
                        Text("Set Up", fontSize = 11.sp, fontWeight = FontWeight.SemiBold)
                    }
                }
            }
        }

        feedbackBanner?.let { banner ->
            Surface(
                color = MaterialTheme.colorScheme.secondaryContainer,
                shape = RoundedCornerShape(12.dp),
                modifier = Modifier.fillMaxWidth().padding(bottom = 6.dp)
            ) {
                Row(
                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(banner, fontSize = 12.sp, modifier = Modifier.weight(1f))
                    TextButton(onClick = { feedbackBanner = null }) { Text("OK", fontSize = 12.sp) }
                }
            }
        }

        if (errorMessage != null && visibleUsers.isEmpty()) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text(
                        text = errorMessage ?: "Could not load people nearby",
                        color = MaterialTheme.colorScheme.error,
                        textAlign = TextAlign.Center,
                        modifier = Modifier.padding(horizontal = 24.dp)
                    )
                    Spacer(Modifier.height(14.dp))
                    Button(onClick = ::loadDeck) { Text("Try again") }
                }
            }
            return@Column
        }

        if (visibleUsers.isEmpty() || currentIndex !in visibleUsers.indices) {
            Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.padding(24.dp)) {
                    if (isLoading || swiping) {
                        CircularProgressIndicator()
                        Spacer(Modifier.height(12.dp))
                        Text("Finding people near you...", fontSize = 14.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    } else {
                        Text("No one around right now", fontSize = 20.sp, fontWeight = FontWeight.Bold)
                        Spacer(Modifier.height(6.dp))
                        Text(
                            "Try expanding your distance or adjusting your discovery filters.",
                            fontSize = 14.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center
                        )
                        Spacer(Modifier.height(16.dp))
                        Row(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            OutlinedButton(onClick = onOpenFilters) {
                                Icon(Icons.Filled.Tune, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Filters")
                            }
                            if (!activeFilters.anywhere) {
                                OutlinedButton(onClick = {
                                    val resetGlobal = activeFilters.copy(anywhere = true, locationTarget = "country", country = "", countries = emptyList())
                                    viewModel.updateFilters(resetGlobal, myProfile?.uid ?: myAuthUser?.uid)
                                    scope.launch { viewModel.getDiscover(limit = 20, filters = resetGlobal) }
                                }) {
                                    Icon(Icons.Filled.Public, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("Global")
                                }
                            }
                            Button(onClick = ::loadDeck) {
                                Icon(Icons.Filled.Refresh, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Refresh")
                            }
                        }
                    }
                }
            }
            return@Column
        }

        val currentUser = visibleUsers[currentIndex]
        val nextUser = visibleUsers.getOrNull(currentIndex + 1)

        // Stacked Cards Deck
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxWidth()
        ) {
            if (nextUser != null) {
                SwipeProfileCard(
                    user = nextUser,
                    distanceUnit = distanceUnit,
                    isTopCard = false,
                    onSwipeAction = {},
                    onOpenDetails = {},
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(horizontal = 10.dp, vertical = 6.dp)
                        .graphicsLayer { scaleX = 0.96f; scaleY = 0.96f }
                        .alpha(0.75f)
                )
            }

            SwipeProfileCard(
                user = currentUser,
                distanceUnit = distanceUnit,
                isTopCard = true,
                browseOnly = isBrowseOnly,
                onSwipeAction = ::performSwipe,
                onOpenDetails = {
                    detailProfile = currentUser
                    scope.launch { viewModel.recordProfileView(currentUser.uid) }
                },
                modifier = Modifier.fillMaxSize()
            )
        }

        // Bottom 6 Action Controls: Rewind, Pass, Super Like, Compliment, Like, Boost
        BoxWithConstraints(
            modifier = Modifier
                .fillMaxWidth()
                .padding(vertical = 10.dp)
        ) {
            val scale = (maxWidth / 344.dp).coerceIn(0.76f, 1f)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceEvenly,
                verticalAlignment = Alignment.CenterVertically
            ) {
                DeckActionButton(
                    icon = Icons.Filled.Replay,
                    description = "Rewind",
                    tint = Color(0xFFF59E0B),
                    size = (46 * scale).roundToInt(),
                    enabled = !swiping && lastSwipedUid != null,
                    onClick = {
                        val uid = lastSwipedUid ?: return@DeckActionButton
                        scope.launch {
                            viewModel.rewindSwipe(uid).onSuccess {
                                lastSwipedUid = null
                                if (currentIndex > 0) currentIndex--
                                feedbackBanner = "Swiped profile restored"
                            }.onFailure {
                                feedbackBanner = it.message ?: "Rewind unavailable"
                            }
                        }
                    }
                )
                DeckActionButton(
                    icon = Icons.Filled.Close,
                    description = "Pass",
                    tint = MaterialTheme.colorScheme.error,
                    size = (58 * scale).roundToInt(),
                    enabled = !swiping,
                    onClick = { performSwipe("pass") }
                )
                DeckActionButton(
                    icon = Icons.Filled.Star,
                    description = "Super Like",
                    tint = Color(0xFF0EA5E9),
                    size = (48 * scale).roundToInt(),
                    enabled = !swiping,
                    onClick = { performSwipe("super_like") }
                )
                DeckActionButton(
                    icon = Icons.Filled.Message,
                    description = "Compliment",
                    tint = MaterialTheme.colorScheme.secondary,
                    size = (48 * scale).roundToInt(),
                    enabled = !swiping,
                    onClick = {
                        if (isBrowseOnly) {
                            showSetupRequiredDialog = true
                        } else {
                            complimentTarget = currentUser
                            complimentText = ""
                        }
                    }
                )
                DeckActionButton(
                    icon = Icons.Filled.Favorite,
                    description = "Like",
                    tint = MaterialTheme.colorScheme.primary,
                    size = (62 * scale).roundToInt(),
                    enabled = !swiping,
                    onClick = { performSwipe("like") }
                )
                DeckActionButton(
                    icon = Icons.Filled.Bolt,
                    description = "Boost",
                    tint = Color(0xFF9333EA),
                    size = (46 * scale).roundToInt(),
                    enabled = !swiping,
                    onClick = { navController.navigate("premium") }
                )
            }
        }
    }

    detailProfile?.let { profile ->
        val isSaved = optimisticSavedMap[profile.uid] ?: (profile.uid in savedUids)
        var detailLikeState by remember(profile.uid) { mutableStateOf<LikeStateResponse?>(null) }
        LaunchedEffect(profile.uid) {
            detailLikeState = viewModel.getLikeState(profile.uid).dataOrNull
        }
        val resolvedMatchId = matchedUidToMatchId[profile.uid] ?: detailLikeState?.matchId
        ProfileDetailSheet(
            profile = profile,
            isSaved = isSaved,
            isMatched = !resolvedMatchId.isNullOrBlank(),
            likeState = detailLikeState,
            myInterests = myProfile?.interests.orEmpty(),
            onDismiss = { detailProfile = null },
            onLike = { performSwipe("like") },
            onSuperLike = { performSwipe("super_like") },
            onPass = { performSwipe("pass") },
            onMessage = resolvedMatchId?.let { id -> { navController.navigate("chat/${Uri.encode(id)}") } },
            onShare = {
                val share = android.content.Intent(android.content.Intent.ACTION_SEND).apply {
                    type = "text/plain"
                    putExtra(
                        android.content.Intent.EXTRA_TEXT,
                        "Check out ${profile.fullName} on Meetzo: https://meetzo.online/?profile=${profile.uid}\nDownload Meetzo: ${online.meetzo.app.utils.PLAY_STORE_APP_URL}"
                    )
                }
                context.startActivity(android.content.Intent.createChooser(share, "Share Profile"))
            },
            onToggleSave = {
                if (isBrowseOnly) {
                    showSetupRequiredDialog = true
                } else {
                    val nextSaved = !isSaved
                    optimisticSavedMap = optimisticSavedMap + (profile.uid to nextSaved)
                    scope.launch {
                        if (nextSaved) viewModel.saveProfile(profile.uid) else viewModel.removeSavedProfile(profile.uid)
                        feedbackBanner = if (nextSaved) "Saved ${profile.fullName}" else "Removed ${profile.fullName} from saved"
                    }
                }
            },
            onCompliment = {
                detailProfile = null
                if (isBrowseOnly) {
                    showSetupRequiredDialog = true
                } else {
                    complimentTarget = profile
                    complimentText = ""
                }
            },
            onReport = { reason, details ->
                scope.launch {
                    viewModel.reportUser(profile.uid, reason, details)
                    feedbackBanner = "Report submitted. Thank you for keeping Meetzo safe."
                }
            },
            onBlock = {
                scope.launch {
                    viewModel.blockUser(profile.uid)
                    advanceOrTopUp()
                }
            },
            onCompatibilityFeedback = { useful ->
                scope.launch {
                    viewModel.submitCompatibilityFeedback(profile.uid, if (useful) 5 else 1)
                }
            }
        )
    }

    matchCelebration?.let { (matchedUser, matchId) ->
        AlertDialog(
            onDismissRequest = { matchCelebration = null },
            title = { Text("It's a Match!", fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.primary) },
            text = {
                Column(horizontalAlignment = Alignment.CenterHorizontally, modifier = Modifier.fillMaxWidth()) {
                    Row(horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        myProfile?.primaryPhoto?.let {
                            AsyncImage(model = it, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.size(72.dp).clip(CircleShape))
                        }
                        Icon(Icons.Filled.Favorite, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(28.dp))
                        matchedUser.primaryPhoto?.let {
                            AsyncImage(model = it, contentDescription = null, contentScale = ContentScale.Crop, modifier = Modifier.size(72.dp).clip(CircleShape))
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    Text("You and ${matchedUser.fullName} liked each other!", textAlign = TextAlign.Center)
                }
            },
            confirmButton = {
                Button(onClick = {
                    matchCelebration = null
                    navController.navigate("chat/${Uri.encode(matchId)}")
                }) { Text("Say Hello") }
            },
            dismissButton = {
                TextButton(onClick = { matchCelebration = null }) { Text("Keep Swiping") }
            }
        )
    }

    complimentTarget?.let { target ->
        AlertDialog(
            onDismissRequest = { complimentTarget = null },
            title = { Text("Send Compliment to ${target.fullName}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Stand out with a thoughtful note before matching.", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    OutlinedTextField(
                        value = complimentText,
                        onValueChange = { complimentText = it.take(300) },
                        label = { Text("Your message") },
                        minLines = 2,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        val txt = complimentText.trim()
                        complimentTarget = null
                        scope.launch {
                            viewModel.sendCompliment(target.uid, txt)
                                .onSuccess {
                                    feedbackBanner = "Compliment sent to ${target.fullName}!"
                                    advanceOrTopUp()
                                }
                                .onFailure { feedbackBanner = it.message ?: "Failed to send compliment" }
                        }
                    },
                    enabled = complimentText.trim().length >= 2
                ) { Text("Send") }
            },
            dismissButton = { TextButton(onClick = { complimentTarget = null }) { Text("Cancel") } }
        )
    }

    showLimitDialog?.let { limitMsg ->
        AlertDialog(
            onDismissRequest = { showLimitDialog = null },
            title = { Text("Free Limit Reached") },
            text = { Text(limitMsg) },
            confirmButton = {
                Button(onClick = { showLimitDialog = null; navController.navigate("referral") }) {
                    Text("Invite Friends for Free Premium")
                }
            },
            dismissButton = {
                TextButton(onClick = { showLimitDialog = null; navController.navigate("premium") }) {
                    Text("View Plans")
                }
            }
        )
    }

    if (showSetupRequiredDialog) {
        AlertDialog(
            onDismissRequest = { showSetupRequiredDialog = false },
            title = { Text("Complete Profile Setup", fontWeight = FontWeight.Bold) },
            text = {
                Text(
                    "You're currently browsing in view-only mode. Complete your quick profile setup to unlock swiping, liking, compliments, and chat."
                )
            },
            confirmButton = {
                Button(onClick = {
                    showSetupRequiredDialog = false
                    navController.navigate("onboarding")
                }) {
                    Text("Set Up Profile")
                }
            },
            dismissButton = {
                TextButton(onClick = { showSetupRequiredDialog = false }) {
                    Text("Keep Browsing")
                }
            }
        )
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun SwipeProfileCard(
    user: ProfileUserData,
    distanceUnit: String,
    isTopCard: Boolean,
    browseOnly: Boolean = false,
    onSwipeAction: (String) -> Unit,
    onOpenDetails: () -> Unit,
    modifier: Modifier = Modifier
) {
    val scope = rememberCoroutineScope()
    val offsetX = remember(user.uid) { Animatable(0f) }
    val offsetY = remember(user.uid) { Animatable(0f) }
    var photoIndex by remember(user.uid) { mutableIntStateOf(0) }

    val photos = user.photos
    val currentPhoto = photos.getOrNull(photoIndex)
    val distanceText = GeoHelper.formatDistance(user.distanceKm, distanceUnit)

    Card(
        modifier = modifier
            .offset { IntOffset(offsetX.value.roundToInt(), offsetY.value.roundToInt()) }
            .graphicsLayer {
                rotationZ = (offsetX.value / 28f).coerceIn(-16f, 16f)
            }
            .then(
                if (isTopCard) {
                    Modifier
                        .pointerInput(user.uid) {
                            detectDragGestures(
                                onDragEnd = {
                                    scope.launch {
                                        when {
                                            offsetX.value > 180f -> {
                                                if (browseOnly) {
                                                    launch { offsetX.animateTo(0f, tween(200)) }
                                                    launch { offsetY.animateTo(0f, tween(200)) }
                                                } else {
                                                    offsetX.animateTo(1100f, tween(180))
                                                }
                                                onSwipeAction("like")
                                            }
                                            offsetX.value < -180f -> {
                                                if (browseOnly) {
                                                    launch { offsetX.animateTo(0f, tween(200)) }
                                                    launch { offsetY.animateTo(0f, tween(200)) }
                                                } else {
                                                    offsetX.animateTo(-1100f, tween(180))
                                                }
                                                onSwipeAction("pass")
                                            }
                                            offsetY.value < -200f -> {
                                                if (browseOnly) {
                                                    launch { offsetX.animateTo(0f, tween(200)) }
                                                    launch { offsetY.animateTo(0f, tween(200)) }
                                                } else {
                                                    offsetY.animateTo(-1100f, tween(180))
                                                }
                                                onSwipeAction("super_like")
                                            }
                                            else -> {
                                                launch { offsetX.animateTo(0f, tween(200)) }
                                                launch { offsetY.animateTo(0f, tween(200)) }
                                            }
                                        }
                                    }
                                },
                                onDragCancel = {
                                    scope.launch {
                                        launch { offsetX.animateTo(0f, tween(200)) }
                                        launch { offsetY.animateTo(0f, tween(200)) }
                                    }
                                }
                            ) { change, dragAmount ->
                                change.consume()
                                scope.launch {
                                    offsetX.snapTo(offsetX.value + dragAmount.x)
                                    offsetY.snapTo(offsetY.value + dragAmount.y)
                                }
                            }
                        }
                        .pointerInput(user.uid, photos.size) {
                            detectTapGestures { pos ->
                                if (photos.size > 1) {
                                    if (pos.x < size.width / 2f) {
                                        photoIndex = (photoIndex - 1).coerceAtLeast(0)
                                    } else {
                                        photoIndex = (photoIndex + 1).coerceAtMost(photos.lastIndex)
                                    }
                                }
                            }
                        }
                } else Modifier
            ),
        shape = RoundedCornerShape(26.dp),
        elevation = CardDefaults.cardElevation(defaultElevation = 8.dp)
    ) {
        Box(modifier = Modifier.fillMaxSize()) {
          Box(modifier = Modifier.fillMaxSize()) {
            if (currentPhoto != null) {
                AsyncImage(
                    model = currentPhoto,
                    contentDescription = user.fullName,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            } else {
                Box(
                    modifier = Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surfaceVariant),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(Icons.Filled.Person, contentDescription = null, modifier = Modifier.size(96.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.4f))
                }
            }

            // Photo indicator segments
            if (photos.size > 1) {
                Row(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 12.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.spacedBy(4.dp)
                ) {
                    repeat(photos.size) { idx ->
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .height(4.dp)
                                .clip(RoundedCornerShape(2.dp))
                                .background(if (idx == photoIndex) Color.White else Color.White.copy(alpha = 0.4f))
                        )
                    }
                }
            }

            // LIKE / NOPE / SUPER LIKE stamps
            if (isTopCard) {
                val likeAlpha = (offsetX.value / 180f).coerceIn(0f, 1f)
                val nopeAlpha = (-offsetX.value / 180f).coerceIn(0f, 1f)
                val superAlpha = (-offsetY.value / 200f).coerceIn(0f, 1f)

                if (likeAlpha > 0.08f) {
                    SwipeStamp("LIKE", Color(0xFF10B981), likeAlpha, Modifier.align(Alignment.TopStart).padding(24.dp))
                }
                if (nopeAlpha > 0.08f) {
                    SwipeStamp("NOPE", Color(0xFFEF4444), nopeAlpha, Modifier.align(Alignment.TopEnd).padding(24.dp))
                }
                if (superAlpha > 0.08f && abs(offsetX.value) < 120f) {
                    SwipeStamp("SUPER LIKE", Color(0xFF0EA5E9), superAlpha, Modifier.align(Alignment.TopCenter).padding(top = 48.dp))
                }
            }

          }
            // Keep the photo full-bleed and fade only the lower edge behind the text.
            Box(
                modifier = Modifier
                    .align(Alignment.BottomStart)
                    .fillMaxWidth()
                    .background(
                        Brush.verticalGradient(
                            colorStops = arrayOf(
                                0f to Color.Transparent,
                                0.25f to Color.Black.copy(alpha = 0.38f),
                                0.65f to Color.Black.copy(alpha = 0.62f),
                                1f to Color.Black.copy(alpha = 0.75f)
                            )
                        )
                    )
                    .padding(start = 16.dp, end = 12.dp, top = 26.dp, bottom = 14.dp)
            ) {
                Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp), modifier = Modifier.weight(1f)) {
                            Text(
                                text = buildString {
                                    append(user.fullName.ifBlank { "Meetzo Member" })
                                    user.age?.let { append(", $it") }
                                },
                                color = Color.White,
                                fontSize = 22.sp,
                                fontWeight = FontWeight.ExtraBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                                modifier = Modifier.weight(1f, fill = false)
                            )
                            if (user.isVerified) {
                                Icon(Icons.Filled.Verified, contentDescription = "Verified", tint = Color(0xFF38BDF8), modifier = Modifier.size(20.dp))
                            }
                            if (user.isPremiumActive) {
                                Icon(Icons.Filled.WorkspacePremium, contentDescription = "Premium", tint = Color(0xFFFBBF24), modifier = Modifier.size(20.dp))
                            }
                        }
                        IconButton(onClick = onOpenDetails) {
                            Icon(Icons.Filled.Info, contentDescription = "View full profile", tint = Color.White)
                        }
                    }

                    val recentStatus = remember(user.lastSeenAt) {
                        formatRecentActiveWithin24h(user.lastSeenAt)
                    }
                    if (recentStatus != null) {
                        val (statusLabel, isOnlineNow) = recentStatus
                        Surface(
                            color = if (isOnlineNow) Color(0x4010B981) else Color(0x59000000),
                            shape = RoundedCornerShape(50),
                            border = BorderStroke(
                                1.dp,
                                if (isOnlineNow) Color(0x8034D399) else Color(0x33FFFFFF)
                            )
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(5.dp)
                            ) {
                                Box(
                                    modifier = Modifier
                                        .size(6.dp)
                                        .clip(CircleShape)
                                        .background(if (isOnlineNow) Color(0xFF34D399) else Color(0xCC6EE7B7))
                                )
                                Text(
                                    text = statusLabel,
                                    color = if (isOnlineNow) Color(0xFFD1FAE5) else Color.White.copy(alpha = 0.9f),
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    maxLines = 1
                                )
                            }
                        }
                    }

                    val locLine = listOfNotNull(
                        user.city.takeIf { it.isNotBlank() },
                        user.location.takeIf { it.isNotBlank() },
                        distanceText
                    ).distinct().joinToString(" · ")
                    if (locLine.isNotBlank()) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                            Icon(Icons.Filled.LocationOn, contentDescription = null, tint = Color.White.copy(alpha = 0.85f), modifier = Modifier.size(14.dp))
                            Text(locLine, color = Color.White.copy(alpha = 0.9f), fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                        }
                    }

                    val roleLine = listOfNotNull(
                        user.occupation.takeIf { it.isNotBlank() },
                        user.education.takeIf { it.isNotBlank() }
                    ).joinToString(" · ")
                    if (roleLine.isNotBlank()) {
                        Text(roleLine, color = Color.White.copy(alpha = 0.85f), fontSize = 13.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }

                    if (user.bio.isNotBlank()) {
                        Text(user.bio, color = Color.White.copy(alpha = 0.88f), fontSize = 12.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    }

                    if (user.interests.isNotEmpty()) {
                        val visible = user.interests.take(3)
                        val extra = user.interests.size - visible.size
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            visible.forEach { tag ->
                                Surface(color = Color.White.copy(alpha = 0.2f), shape = RoundedCornerShape(50)) {
                                    Text(tag, color = Color.White, fontSize = 11.sp, modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp))
                                }
                            }
                            if (extra > 0) {
                                Surface(color = Color.White.copy(alpha = 0.2f), shape = RoundedCornerShape(50)) {
                                    Text("+$extra", color = Color.White, fontSize = 11.sp, modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp))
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
private fun SwipeStamp(text: String, color: Color, alpha: Float, modifier: Modifier = Modifier) {
    Box(
        modifier = modifier
            .alpha(alpha)
            .border(3.dp, color, RoundedCornerShape(10.dp))
            .background(color.copy(alpha = 0.12f), RoundedCornerShape(10.dp))
            .padding(horizontal = 12.dp, vertical = 6.dp)
    ) {
        Text(text, color = color, fontWeight = FontWeight.ExtraBold, fontSize = 20.sp)
    }
}

@Composable
private fun DeckActionButton(
    icon: ImageVector,
    description: String,
    tint: Color,
    size: Int,
    enabled: Boolean,
    onClick: () -> Unit
) {
    Surface(
        onClick = onClick,
        enabled = enabled,
        shape = CircleShape,
        color = MaterialTheme.colorScheme.surface,
        shadowElevation = 4.dp,
        modifier = Modifier.size(size.dp)
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(icon, contentDescription = description, tint = tint, modifier = Modifier.size((size * 0.48).dp))
        }
    }
}

private const val ONLINE_GRACE_MS = 90_000L
private const val ACTIVE_WINDOW_24H_MS = 24L * 60L * 60L * 1000L

private fun formatRecentActiveWithin24h(lastSeenAt: String?): Pair<String, Boolean>? {
    if (lastSeenAt.isNullOrBlank()) return null
    val millis = runCatching { java.time.Instant.parse(lastSeenAt.trim()).toEpochMilli() }
        .getOrNull() ?: return null
    val elapsed = System.currentTimeMillis() - millis
    if (elapsed > ACTIVE_WINDOW_24H_MS) return null
    if (elapsed < ONLINE_GRACE_MS) return "Online" to true
    val minutes = (elapsed / 60_000L).toInt()
    if (minutes < 60) return "Last seen ${minutes.coerceAtLeast(1)} min ago" to false
    val hours = (minutes / 60).coerceAtMost(24)
    return "Last seen $hours hours ago" to false
}
