package online.meetzo.app.ui.components

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.pager.HorizontalPager
import androidx.compose.foundation.pager.rememberPagerState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ExitToApp
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import coil.compose.AsyncImage
import online.meetzo.app.networking.apis.LikeStateResponse
import online.meetzo.app.networking.apis.ProfileUserData
import online.meetzo.app.networking.apis.PublicConfigResponse
import online.meetzo.app.utils.AudioRecorderPlayer
import online.meetzo.app.utils.DiscoverFilterState
import online.meetzo.app.utils.PLAY_STORE_APP_URL
import online.meetzo.app.utils.ProfileOptions

@Composable
fun ProfileAvatar(
    url: String?,
    name: String,
    size: Dp = 52.dp,
    verified: Boolean = false,
    online: Boolean = false
) {
    Box(modifier = Modifier.size(size)) {
        Box(
            modifier = Modifier
                .fillMaxSize()
                .clip(CircleShape)
                .background(MaterialTheme.colorScheme.primaryContainer),
            contentAlignment = Alignment.Center
        ) {
            if (!url.isNullOrBlank()) {
                AsyncImage(
                    model = url,
                    contentDescription = name,
                    contentScale = ContentScale.Crop,
                    modifier = Modifier.fillMaxSize()
                )
            } else {
                Text(
                    text = name.take(1).uppercase().ifBlank { "M" },
                    fontWeight = FontWeight.Bold,
                    fontSize = (size.value * 0.4f).sp,
                    color = MaterialTheme.colorScheme.onPrimaryContainer
                )
            }
        }
        if (online) {
            Box(
                modifier = Modifier
                    .size(size * 0.26f)
                    .align(Alignment.BottomEnd)
                    .clip(CircleShape)
                    .background(Color(0xFF22C55E))
            )
        } else if (verified) {
            Icon(
                imageVector = Icons.Filled.Verified,
                contentDescription = "Verified",
                tint = Color(0xFF3B82F6),
                modifier = Modifier
                    .size(size * 0.32f)
                    .align(Alignment.BottomEnd)
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun ProfileDetailSheet(
    profile: ProfileUserData,
    isSaved: Boolean = false,
    isMatched: Boolean = false,
    myInterests: List<String> = emptyList(),
    likeState: LikeStateResponse? = null,
    dismissOnAction: Boolean = true,
    onDismiss: () -> Unit,
    onLike: (() -> Unit)? = null,
    onPass: (() -> Unit)? = null,
    onSuperLike: (() -> Unit)? = null,
    onMessage: (() -> Unit)? = null,
    onToggleSave: (() -> Unit)? = null,
    onCompliment: (() -> Unit)? = null,
    onSendGift: (() -> Unit)? = null,
    onShare: (() -> Unit)? = null,
    onReport: ((String, String?) -> Unit)? = null,
    onBlock: (() -> Unit)? = null,
    onCompatibilityFeedback: ((Boolean) -> Unit)? = null
) {
    val context = LocalContext.current
    val player = remember { AudioRecorderPlayer(context) }
    var playingVoice by remember { mutableStateOf(false) }
    var showReportDialog by remember { mutableStateOf(false) }
    var showBlockDialog by remember { mutableStateOf(false) }

    DisposableEffect(Unit) {
        onDispose { player.release() }
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        contentWindowInsets = { rememberSafeSheetBottomInsets() }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(bottom = 32.dp)
        ) {
            // Photo carousel
            if (profile.photos.isNotEmpty()) {
                val pagerState = rememberPagerState(pageCount = { profile.photos.size })
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(380.dp)
                ) {
                    HorizontalPager(state = pagerState, modifier = Modifier.fillMaxSize()) { idx ->
                        AsyncImage(
                            model = profile.photos[idx],
                            contentDescription = profile.fullName,
                            contentScale = ContentScale.Crop,
                            modifier = Modifier.fillMaxSize()
                        )
                    }
                    Row(
                        modifier = Modifier
                            .align(Alignment.TopCenter)
                            .fillMaxWidth()
                            .padding(12.dp),
                        horizontalArrangement = Arrangement.spacedBy(4.dp)
                    ) {
                        repeat(profile.photos.size) { i ->
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .height(4.dp)
                                    .clip(RoundedCornerShape(2.dp))
                                    .background(
                                        if (i == pagerState.currentPage) Color.White
                                        else Color.White.copy(alpha = 0.4f)
                                    )
                            )
                        }
                    }
                }
            }

            Column(modifier = Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(14.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(
                                text = buildString {
                                    append(profile.fullName.ifBlank { "Meetzo Member" })
                                    profile.age?.let { append(", $it") }
                                },
                                fontSize = 26.sp,
                                fontWeight = FontWeight.Bold
                            )
                            if (profile.isVerified) {
                                Icon(Icons.Filled.Verified, contentDescription = "Verified", tint = Color(0xFF3B82F6), modifier = Modifier.size(22.dp))
                            }
                        }
                        val sub = buildList {
                            if (profile.city.isNotBlank()) add(profile.city)
                            if (profile.location.isNotBlank()) add(profile.location)
                            profile.distanceKm?.let { add("${it.toInt()} km away") }
                        }.joinToString(" · ")
                        if (sub.isNotBlank()) {
                            Text(sub, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 14.sp)
                        }
                    }

                    Row {
                        onToggleSave?.let {
                            IconButton(onClick = it) {
                                Icon(
                                    imageVector = if (isSaved) Icons.Filled.Bookmark else Icons.Filled.BookmarkBorder,
                                    contentDescription = "Save profile",
                                    tint = if (isSaved) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                        onShare?.let {
                            IconButton(onClick = it) {
                                Icon(Icons.Filled.Share, contentDescription = "Share profile")
                            }
                        }
                    }
                }

                if (likeState?.likedMe == true) {
                    Surface(
                        color = MaterialTheme.colorScheme.primaryContainer,
                        shape = RoundedCornerShape(999.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            Icon(Icons.Filled.Favorite, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(16.dp))
                            Text("Liked your profile", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        }
                    }
                }

                ProfileUidRow(profile.uid)

                // Voice Intro
                if (!profile.voiceIntroUrl.isNullOrBlank()) {
                    OutlinedCard(modifier = Modifier.fillMaxWidth()) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.SpaceBetween
                        ) {
                            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                                Icon(Icons.Filled.GraphicEq, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                                Spacer(Modifier.width(8.dp))
                                Text(if (playingVoice) "Playing voice intro..." else "Listen to voice intro", fontWeight = FontWeight.Medium)
                            }
                            IconButton(onClick = {
                                if (playingVoice) {
                                    player.stopPlayback()
                                    playingVoice = false
                                } else {
                                    playingVoice = true
                                    player.playUrl(
                                        profile.voiceIntroUrl,
                                        onCompletion = { playingVoice = false },
                                        onError = { playingVoice = false }
                                    )
                                }
                            }) {
                                Icon(if (playingVoice) Icons.Filled.Stop else Icons.Filled.PlayArrow, contentDescription = "Play voice intro")
                            }
                        }
                    }
                }

                if (profile.bio.isNotBlank()) {
                    Text("About", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                    Text(profile.bio, fontSize = 15.sp, color = MaterialTheme.colorScheme.onSurface)
                }

                // Lifestyle & Details
                val details = buildList {
                    if (profile.occupation.isNotBlank()) add("Work" to profile.occupation)
                    if (profile.education.isNotBlank()) add("Education" to profile.education)
                    profile.height?.let { add("Height" to "$it cm") }
                    profile.gender?.let { add("Gender" to ProfileOptions.labelFor(ProfileOptions.genders, it)) }
                    profile.lookingFor?.let { add("Looking for" to ProfileOptions.labelFor(ProfileOptions.lookingFor, it)) }
                    profile.drinking?.let { add("Drinking" to ProfileOptions.labelFor(ProfileOptions.drinking, it)) }
                    profile.smoking?.let { add("Smoking" to ProfileOptions.labelFor(ProfileOptions.smoking, it)) }
                    profile.exercise?.let { add("Exercise" to ProfileOptions.labelFor(ProfileOptions.exercise, it)) }
                    profile.diet?.let { add("Diet" to ProfileOptions.labelFor(ProfileOptions.diet, it)) }
                    profile.kids?.let { add("Kids" to ProfileOptions.labelFor(ProfileOptions.kids, it)) }
                    profile.religion?.let { add("Religion" to ProfileOptions.labelFor(ProfileOptions.religions, it)) }
                    profile.zodiac?.let { add("Zodiac" to ProfileOptions.labelFor(ProfileOptions.zodiacs, it)) }
                }
                if (details.isNotEmpty()) {
                    Text("Essentials & Lifestyle", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        details.forEach { (k, v) ->
                            Surface(
                                shape = RoundedCornerShape(10.dp),
                                color = MaterialTheme.colorScheme.surfaceVariant
                            ) {
                                Text("$k: $v", fontSize = 12.sp, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
                            }
                        }
                    }
                }

                if (profile.interests.isNotEmpty()) {
                    val sharedSet = remember(myInterests) { myInterests.map { it.lowercase() }.toSet() }
                    val sharedCount = remember(profile.interests, sharedSet) {
                        profile.interests.count { it.lowercase() in sharedSet }
                    }
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Interests", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                        if (sharedCount > 0) {
                            Text(
                                "$sharedCount shared",
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = MaterialTheme.colorScheme.primary
                            )
                        }
                    }
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        profile.interests.forEach { interest ->
                            val isShared = interest.lowercase() in sharedSet
                            Surface(
                                shape = RoundedCornerShape(999.dp),
                                color = if (isShared) MaterialTheme.colorScheme.secondaryContainer else MaterialTheme.colorScheme.surfaceVariant,
                                border = if (isShared) BorderStroke(1.dp, online.meetzo.app.ui.theme.MeetzoGold) else null
                            ) {
                                Text(
                                    text = if (isShared) "★ $interest" else interest,
                                    fontSize = 12.sp,
                                    fontWeight = if (isShared) FontWeight.SemiBold else FontWeight.Normal,
                                    modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                                )
                            }
                        }
                    }
                }

                if (profile.languages.isNotEmpty()) {
                    Text("Languages", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                    Text(
                        profile.languages.joinToString(", ") { ProfileOptions.labelFor(ProfileOptions.languages, it) },
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }

                if (profile.promptAnswers.isNotEmpty()) {
                    Text("Prompts", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                    profile.promptAnswers.forEach { ans ->
                        Card(
                            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(14.dp)) {
                                Text(ans.promptText, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Spacer(Modifier.height(4.dp))
                                Text(ans.answerText, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                            }
                        }
                    }
                }

                val alreadyMatched = isMatched ||
                    likeState?.matched == true ||
                    (likeState?.iLiked == true && likeState.likedMe)
                val alreadyLiked = !alreadyMatched && likeState?.iLiked == true

                // Action row
                if (alreadyMatched) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = MaterialTheme.colorScheme.primaryContainer
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Icon(
                                    Icons.Filled.Favorite,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.size(16.dp)
                                )
                                Text(
                                    "Matched",
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 13.sp,
                                    color = MaterialTheme.colorScheme.onPrimaryContainer,
                                    maxLines = 1,
                                    softWrap = false
                                )
                            }
                        }
                        onMessage?.let { openChat ->
                            Button(
                                onClick = { openChat(); if (dismissOnAction) onDismiss() },
                                modifier = Modifier.weight(1f),
                                contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp)
                            ) {
                                Icon(Icons.Filled.ChatBubbleOutline, contentDescription = null, modifier = Modifier.size(18.dp))
                                Spacer(Modifier.width(6.dp))
                                Text("Message", maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                    onSendGift?.let {
                        OutlinedButton(
                            onClick = it,
                            modifier = Modifier.fillMaxWidth(),
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 10.dp)
                        ) {
                            Icon(Icons.Filled.CardGiftcard, contentDescription = null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Send Gift", maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                        }
                    }
                } else if (alreadyLiked) {
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Surface(
                            shape = RoundedCornerShape(999.dp),
                            color = MaterialTheme.colorScheme.secondaryContainer
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 14.dp, vertical = 10.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Icon(
                                    if (likeState?.superLike == true) Icons.Filled.Star else Icons.Filled.Favorite,
                                    contentDescription = null,
                                    tint = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier.size(16.dp)
                                )
                                Text(
                                    if (likeState?.superLike == true) "Super Liked" else "Liked",
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 13.sp,
                                    color = MaterialTheme.colorScheme.onSecondaryContainer,
                                    maxLines = 1,
                                    softWrap = false
                                )
                            }
                        }
                        onSendGift?.let {
                            OutlinedButton(
                                onClick = it,
                                modifier = Modifier.weight(1f),
                                contentPadding = PaddingValues(horizontal = 10.dp, vertical = 10.dp)
                            ) {
                                Icon(Icons.Filled.CardGiftcard, contentDescription = null, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Send Gift", maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                } else if (onLike != null || onPass != null || onSuperLike != null || onCompliment != null || onSendGift != null) {
                    if (onPass != null || onSuperLike != null || onLike != null) {
                        Row(
                            modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            onPass?.let {
                                OutlinedButton(
                                    onClick = { it(); if (dismissOnAction) onDismiss() },
                                    modifier = Modifier.weight(1f),
                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 10.dp)
                                ) {
                                    Icon(Icons.Filled.Close, contentDescription = null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Pass", maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                                }
                            }
                            onSuperLike?.let {
                                FilledTonalButton(
                                    onClick = { it(); if (dismissOnAction) onDismiss() },
                                    modifier = Modifier.weight(1f),
                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 10.dp)
                                ) {
                                    Icon(Icons.Filled.Star, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Super", maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                                }
                            }
                            onLike?.let {
                                Button(
                                    onClick = { it(); if (dismissOnAction) onDismiss() },
                                    modifier = Modifier.weight(1f),
                                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 10.dp)
                                ) {
                                    Icon(Icons.Filled.Favorite, contentDescription = null, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Like", maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                    if (onCompliment != null || onSendGift != null) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            onCompliment?.let {
                                OutlinedButton(
                                    onClick = it,
                                    modifier = Modifier.weight(1f),
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 10.dp)
                                ) {
                                    Icon(Icons.Filled.AutoAwesome, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Compliment", maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                                }
                            }
                            onSendGift?.let {
                                OutlinedButton(
                                    onClick = it,
                                    modifier = Modifier.weight(1f),
                                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 10.dp)
                                ) {
                                    Icon(Icons.Filled.CardGiftcard, contentDescription = null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(4.dp))
                                    Text("Send Gift", maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                                }
                            }
                        }
                    }
                }

                // Safety actions
                if (onReport != null || onBlock != null || (!alreadyMatched && onCompatibilityFeedback != null)) {
                    HorizontalDivider(modifier = Modifier.padding(vertical = 4.dp))
                    if (!alreadyMatched) {
                        onCompatibilityFeedback?.let { fb ->
                            var rated by remember(profile.uid) { mutableStateOf<Boolean?>(null) }
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(bottom = 4.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text(
                                    text = when (rated) {
                                        true -> "Thanks! Noted as a helpful match."
                                        false -> "Thanks! We'll tune future matches."
                                        null -> "Is this match suggestion helpful?"
                                    },
                                    fontSize = 12.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.weight(1f).padding(end = 8.dp)
                                )
                                if (rated == null) {
                                    Row {
                                        TextButton(onClick = { rated = true; fb(true) }) { Text("Yes", maxLines = 1, softWrap = false) }
                                        TextButton(onClick = { rated = false; fb(false) }) { Text("No", maxLines = 1, softWrap = false) }
                                    }
                                }
                            }
                        }
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceEvenly
                    ) {
                        onReport?.let {
                            TextButton(onClick = { showReportDialog = true }) {
                                Icon(Icons.Filled.Flag, contentDescription = null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Report", color = MaterialTheme.colorScheme.error)
                            }
                        }
                        onBlock?.let {
                            TextButton(onClick = { showBlockDialog = true }) {
                                Icon(Icons.Filled.Block, contentDescription = null, tint = MaterialTheme.colorScheme.error, modifier = Modifier.size(16.dp))
                                Spacer(Modifier.width(4.dp))
                                Text("Block", color = MaterialTheme.colorScheme.error)
                            }
                        }
                    }
                }
            }
        }
    }

    if (showReportDialog && onReport != null) {
        var selectedReason by remember { mutableStateOf(ProfileOptions.reportReasons.first().first) }
        var details by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showReportDialog = false },
            title = { Text("Report ${profile.fullName}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    ProfileOptions.reportReasons.forEach { (key, label) ->
                        Row(
                            modifier = Modifier.fillMaxWidth().clickable { selectedReason = key },
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            RadioButton(selected = selectedReason == key, onClick = { selectedReason = key })
                            Text(label, fontSize = 14.sp)
                        }
                    }
                    OutlinedTextField(
                        value = details,
                        onValueChange = { details = it },
                        label = { Text("Additional details (optional)") },
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    onReport(selectedReason, details.ifBlank { null })
                    showReportDialog = false
                    onDismiss()
                }) { Text("Submit Report", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { showReportDialog = false }) { Text("Cancel") }
            }
        )
    }

    if (showBlockDialog && onBlock != null) {
        AlertDialog(
            onDismissRequest = { showBlockDialog = false },
            title = { Text("Block ${profile.fullName}?") },
            text = { Text("They will no longer see your profile or be able to message you.") },
            confirmButton = {
                TextButton(onClick = {
                    onBlock()
                    showBlockDialog = false
                    onDismiss()
                }) { Text("Block", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { showBlockDialog = false }) { Text("Cancel") }
            }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun GlobalFilterSheet(
    current: DiscoverFilterState,
    userCountry: String? = null,
    userViewModel: online.meetzo.app.viewmodel.UserViewModel,
    onApply: (DiscoverFilterState) -> Unit,
    onDismiss: () -> Unit
) {
    var state by remember(current) { mutableStateOf(current.normalized()) }
    var countrySearch by remember { mutableStateOf("") }
    var expandedPreferenceGroup by remember { mutableStateOf<String?>(null) }
    val normalizedUserCountry = remember(userCountry) { userCountry?.trim().orEmpty() }
    val selectedCountries = state.effectiveCountries()
    val locationMode = when {
        state.anywhere -> "global"
        state.locationTarget == "location" -> "nearby"
        else -> "country"
    }
    val filteredCountries = remember(countrySearch) {
        val q = countrySearch.trim()
        if (q.isEmpty()) ProfileOptions.countries
        else ProfileOptions.countries.filter { it.contains(q, ignoreCase = true) }
    }
    val activeCount = state.countActive()

    ModalBottomSheet(
        onDismissRequest = onDismiss,
        sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        contentWindowInsets = { rememberSafeSheetBottomInsets() }
    ) {
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 20.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text("Discovery Filters", fontSize = 20.sp, fontWeight = FontWeight.Bold)
                    Text(
                        text = if (activeCount == 0) "Global default active" else "$activeCount active filter${if (activeCount == 1) "" else "s"}",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                }
                TextButton(onClick = {
                    state = DiscoverFilterState()
                    countrySearch = ""
                }) {
                    Text("Reset")
                }
            }

            SavedDiscoverySearchPanel(
                filters = state.normalized(),
                viewModel = userViewModel,
                onSelect = { selected -> state = selected; countrySearch = "" }
            )

            Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Text("Location Scope", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    FilterChip(
                        selected = locationMode == "global",
                        onClick = {
                            state = state.copy(anywhere = true, locationTarget = "country", country = "", countries = emptyList())
                            countrySearch = ""
                        },
                        leadingIcon = { Icon(Icons.Filled.Public, contentDescription = null, modifier = Modifier.size(16.dp)) },
                        label = { Text("Global", maxLines = 1) },
                        modifier = Modifier.weight(1f)
                    )
                    FilterChip(
                        selected = locationMode == "country",
                        onClick = {
                            state = state.copy(
                                anywhere = false,
                                locationTarget = "country",
                                countries = selectedCountries,
                                country = if (selectedCountries.size == 1) selectedCountries.first() else ""
                            )
                        },
                        leadingIcon = { Icon(Icons.Filled.LocationOn, contentDescription = null, modifier = Modifier.size(16.dp)) },
                        label = {
                            Text(
                                text = if (selectedCountries.size == 1) selectedCountries.first()
                                else if (selectedCountries.size > 1) "Country (${selectedCountries.size})"
                                else "Country",
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        },
                        modifier = Modifier.weight(1f)
                    )
                    FilterChip(
                        selected = locationMode == "nearby",
                        onClick = {
                            state = state.copy(anywhere = false, locationTarget = "location", country = "", countries = emptyList())
                        },
                        leadingIcon = { Icon(Icons.Filled.MyLocation, contentDescription = null, modifier = Modifier.size(16.dp)) },
                        label = { Text("Nearby", maxLines = 1) },
                        modifier = Modifier.weight(1f)
                    )
                }

                when (locationMode) {
                    "global" -> {
                        Surface(
                            color = MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.35f),
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Global discovery is active by default", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                Text(
                                    "Showing compatible people from every country worldwide. Select a specific country below if you want to narrow your feed.",
                                    fontSize = 12.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                OutlinedButton(
                                    onClick = {
                                        state = state.copy(anywhere = false, locationTarget = "country")
                                    },
                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                                ) {
                                    Icon(Icons.Filled.LocationOn, contentDescription = null, modifier = Modifier.size(15.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("Select a specific country", fontSize = 12.sp)
                                }
                            }
                        }
                    }

                    "nearby" -> {
                        Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Text("Distance from GPS location", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                Text("${state.distance} km", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                            }
                            MeetzoSlider(
                                value = state.distance.toFloat(),
                                onValueChange = { state = state.copy(distance = it.toInt()) },
                                valueRange = 5f..200f
                            )
                            LazyRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                items(listOf(10, 25, 50, 100, 200)) { km ->
                                    FilterChip(
                                        selected = state.distance == km,
                                        onClick = { state = state.copy(distance = km) },
                                        label = { Text("$km km", fontSize = 12.sp) }
                                    )
                                }
                            }
                        }
                    }

                    else -> {
                        Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                if (normalizedUserCountry.isNotEmpty()) {
                                    val isMine = normalizedUserCountry in selectedCountries
                                    FilterChip(
                                        selected = isMine,
                                        onClick = {
                                            val updated = if (isMine) selectedCountries - normalizedUserCountry else (selectedCountries + normalizedUserCountry).take(20)
                                            state = state.copy(
                                                countries = updated,
                                                country = if (updated.size == 1) updated.first() else ""
                                            )
                                        },
                                        leadingIcon = { Icon(Icons.Filled.LocationOn, contentDescription = null, modifier = Modifier.size(14.dp)) },
                                        label = { Text("My Country: $normalizedUserCountry", fontSize = 12.sp) }
                                    )
                                } else {
                                    Text("Select one or more countries", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                TextButton(onClick = {
                                    state = state.copy(anywhere = true, locationTarget = "country", country = "", countries = emptyList())
                                }) {
                                    Text("Switch to Global", fontSize = 12.sp)
                                }
                            }

                            if (selectedCountries.isNotEmpty()) {
                                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                    selectedCountries.forEach { selected ->
                                        FilterChip(
                                            selected = true,
                                            onClick = {
                                                val updated = selectedCountries - selected
                                                state = state.copy(
                                                    countries = updated,
                                                    country = if (updated.size == 1) updated.first() else ""
                                                )
                                            },
                                            label = { Text(selected, fontSize = 12.sp) },
                                            trailingIcon = { Icon(Icons.Filled.Close, contentDescription = "Remove $selected", modifier = Modifier.size(14.dp)) }
                                        )
                                    }
                                }
                            }

                            OutlinedTextField(
                                value = countrySearch,
                                onValueChange = { countrySearch = it },
                                placeholder = { Text("Search country...") },
                                leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null, modifier = Modifier.size(18.dp)) },
                                trailingIcon = if (countrySearch.isNotEmpty()) {
                                    {
                                        IconButton(onClick = { countrySearch = "" }) {
                                            Icon(Icons.Filled.Close, contentDescription = "Clear", modifier = Modifier.size(16.dp))
                                        }
                                    }
                                } else null,
                                singleLine = true,
                                shape = RoundedCornerShape(12.dp),
                                modifier = Modifier.fillMaxWidth()
                            )

                            Surface(
                                shape = RoundedCornerShape(12.dp),
                                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                                modifier = Modifier.fillMaxWidth().heightIn(max = 210.dp)
                            ) {
                                if (filteredCountries.isEmpty()) {
                                    Box(modifier = Modifier.fillMaxWidth().padding(16.dp), contentAlignment = Alignment.Center) {
                                        Text("No matching countries", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                } else {
                                    LazyColumn {
                                        items(filteredCountries, key = { it }) { country ->
                                            val isSelected = country in selectedCountries
                                            Row(
                                                modifier = Modifier
                                                    .fillMaxWidth()
                                                    .clickable {
                                                        val updated = if (isSelected) selectedCountries - country else (selectedCountries + country).take(20)
                                                        state = state.copy(
                                                            countries = updated,
                                                            country = if (updated.size == 1) updated.first() else ""
                                                        )
                                                    }
                                                    .background(if (isSelected) MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.35f) else Color.Transparent)
                                                    .padding(horizontal = 14.dp, vertical = 10.dp),
                                                horizontalArrangement = Arrangement.SpaceBetween,
                                                verticalAlignment = Alignment.CenterVertically
                                            ) {
                                                Text(
                                                    text = country,
                                                    fontSize = 14.sp,
                                                    fontWeight = if (isSelected) FontWeight.SemiBold else FontWeight.Normal,
                                                    color = if (isSelected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface
                                                )
                                                if (isSelected) {
                                                    Icon(Icons.Filled.Check, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(18.dp))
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

            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                Text(online.meetzo.app.utils.I18nManager.t("filters.gender", "Gender"), fontWeight = FontWeight.Medium)
                FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    listOf(
                        "" to ("common.default" to "Default"),
                        "everyone" to ("filters.everyone" to "Everyone"),
                        "woman" to ("filters.women" to "Women"),
                        "man" to ("filters.men" to "Men"),
                        "non_binary" to ("labels.nonBinary" to "Non-binary")
                    ).forEach { (value, label) ->
                        FilterChip(selected = state.gender == value, onClick = { state = state.copy(gender = value) },
                            label = { Text(online.meetzo.app.utils.I18nManager.t(label.first, label.second)) })
                    }
                }
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    Text(online.meetzo.app.utils.I18nManager.t("filters.ageRange", "Age range"), fontWeight = FontWeight.Medium)
                    Switch(checked = state.ageMin != null || state.ageMax != null, onCheckedChange = { enabled ->
                        state = state.copy(ageMin = if (enabled) 18 else null, ageMax = if (enabled) 60 else null)
                    })
                }
                if (state.ageMin != null || state.ageMax != null) {
                    val minAge = state.ageMin ?: 18
                    val maxAge = state.ageMax ?: 60
                    Text("$minAge – $maxAge", fontSize = 13.sp)
                    MeetzoRangeSlider(value = minAge.toFloat()..maxAge.toFloat(), valueRange = 18f..60f,
                        onValueChange = { state = state.copy(ageMin = it.start.toInt(), ageMax = it.endInclusive.toInt()) })
                }
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Verified Profiles Only", fontWeight = FontWeight.Medium)
                Switch(checked = state.verifiedOnly, onCheckedChange = { state = state.copy(verifiedOnly = it) })
            }

            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text("Active Recently", fontWeight = FontWeight.Medium)
                Switch(checked = state.activeRecently, onCheckedChange = { state = state.copy(activeRecently = it) })
            }

            Column {
                Text("Height Range: ${state.heightMin} cm – ${state.heightMax} cm", fontWeight = FontWeight.Medium)
                MeetzoRangeSlider(
                    value = state.heightMin.toFloat()..state.heightMax.toFloat(),
                    onValueChange = { range ->
                        state = state.copy(heightMin = range.start.toInt(), heightMax = range.endInclusive.toInt())
                    },
                    valueRange = 140f..210f
                )
            }

            Text("Interests", fontWeight = FontWeight.Medium)
            FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                ProfileOptions.popularInterests.take(15).forEach { tag ->
                    val selected = tag in state.interests
                    FilterChip(
                        selected = selected,
                        onClick = {
                            val next = if (selected) state.interests - tag else state.interests + tag
                            state = state.copy(interests = next)
                        },
                        label = { Text(tag, fontSize = 12.sp) }
                    )
                }
            }

            Text(online.meetzo.app.utils.I18nManager.t("filters.preferences", "Preferences"), fontWeight = FontWeight.Medium)
            ProfileOptions.discoveryPreferenceGroups.forEach { (column, label, options) ->
                val selectedCount = state.preferences.count { it.startsWith("$column:") }
                val groupLabel = online.meetzo.app.utils.I18nManager.t("profile.$column", label)
                Row(
                    modifier = Modifier.fillMaxWidth().clickable {
                        expandedPreferenceGroup = if (expandedPreferenceGroup == column) null else column
                    }.padding(vertical = 8.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Text(if (selectedCount > 0) "$groupLabel ($selectedCount)" else groupLabel)
                    Icon(if (expandedPreferenceGroup == column) Icons.Filled.ExpandLess else Icons.Filled.ExpandMore, contentDescription = null)
                }
                if (expandedPreferenceGroup == column) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        options.forEach { (key, optionLabel) ->
                            val tag = "$column:$key"
                            val selected = tag in state.preferences
                            FilterChip(
                                selected = selected,
                                enabled = selected || state.preferences.size < 40,
                                onClick = {
                                    state = state.copy(preferences = if (selected) state.preferences - tag else state.preferences + tag)
                                },
                                label = { Text(online.meetzo.app.utils.I18nManager.t("labels.${ProfileOptions.optionLabelKey(key)}", optionLabel), fontSize = 12.sp) }
                            )
                        }
                    }
                }
            }

            Button(
                onClick = { onApply(state.normalized()) },
                modifier = Modifier.fillMaxWidth().height(50.dp),
                shape = RoundedCornerShape(14.dp)
            ) {
                Text(
                    if (activeCount > 0) "Apply Filters ($activeCount)" else "Apply Global Discovery",
                    fontWeight = FontWeight.SemiBold
                )
            }
            Spacer(Modifier.height(16.dp))
        }
    }
}

/** Sleek 4dp rounded slider replacing chunky Material3 expressive track bars. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MeetzoSlider(
    value: Float,
    onValueChange: (Float) -> Unit,
    valueRange: ClosedFloatingPointRange<Float>,
    modifier: Modifier = Modifier,
    enabled: Boolean = true,
    thumbColor: Color = MaterialTheme.colorScheme.primary,
    activeTrackColor: Color = thumbColor,
    inactiveTrackColor: Color = MaterialTheme.colorScheme.outlineVariant
) {
    Slider(
        value = value,
        onValueChange = onValueChange,
        valueRange = valueRange,
        enabled = enabled,
        modifier = modifier.height(28.dp),
        thumb = {
            Box(
                modifier = Modifier
                    .size(18.dp)
                    .clip(CircleShape)
                    .background(if (enabled) thumbColor else thumbColor.copy(alpha = 0.4f))
                    .border(2.dp, Color.White, CircleShape)
            )
        },
        track = { state ->
            val span = (state.valueRange.endInclusive - state.valueRange.start).coerceAtLeast(0.0001f)
            val fraction = ((state.value - state.valueRange.start) / span).coerceIn(0f, 1f)
            Canvas(modifier = Modifier.fillMaxWidth().height(4.dp)) {
                val cy = size.height / 2f
                drawLine(
                    color = inactiveTrackColor,
                    start = Offset(0f, cy),
                    end = Offset(size.width, cy),
                    strokeWidth = 4.dp.toPx(),
                    cap = StrokeCap.Round
                )
                drawLine(
                    color = if (enabled) activeTrackColor else activeTrackColor.copy(alpha = 0.4f),
                    start = Offset(0f, cy),
                    end = Offset(size.width * fraction, cy),
                    strokeWidth = 4.dp.toPx(),
                    cap = StrokeCap.Round
                )
            }
        }
    )
}

/** Sleek 4dp rounded dual-thumb range slider replacing tall M3 expressive range bars. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MeetzoRangeSlider(
    value: ClosedFloatingPointRange<Float>,
    onValueChange: (ClosedFloatingPointRange<Float>) -> Unit,
    valueRange: ClosedFloatingPointRange<Float>,
    modifier: Modifier = Modifier,
    thumbColor: Color = MaterialTheme.colorScheme.primary,
    activeTrackColor: Color = thumbColor,
    inactiveTrackColor: Color = MaterialTheme.colorScheme.outlineVariant
) {
    RangeSlider(
        value = value,
        onValueChange = onValueChange,
        valueRange = valueRange,
        modifier = modifier.height(28.dp),
        startThumb = {
            Box(
                modifier = Modifier
                    .size(18.dp)
                    .clip(CircleShape)
                    .background(thumbColor)
                    .border(2.dp, Color.White, CircleShape)
            )
        },
        endThumb = {
            Box(
                modifier = Modifier
                    .size(18.dp)
                    .clip(CircleShape)
                    .background(thumbColor)
                    .border(2.dp, Color.White, CircleShape)
            )
        },
        track = { state ->
            val span = (state.valueRange.endInclusive - state.valueRange.start).coerceAtLeast(0.0001f)
            val startFrac = ((state.activeRangeStart - state.valueRange.start) / span).coerceIn(0f, 1f)
            val endFrac = ((state.activeRangeEnd - state.valueRange.start) / span).coerceIn(startFrac, 1f)
            Canvas(modifier = Modifier.fillMaxWidth().height(4.dp)) {
                val cy = size.height / 2f
                drawLine(
                    color = inactiveTrackColor,
                    start = Offset(0f, cy),
                    end = Offset(size.width, cy),
                    strokeWidth = 4.dp.toPx(),
                    cap = StrokeCap.Round
                )
                drawLine(
                    color = activeTrackColor,
                    start = Offset(size.width * startFrac, cy),
                    end = Offset(size.width * endFrac, cy),
                    strokeWidth = 4.dp.toPx(),
                    cap = StrokeCap.Round
                )
            }
        }
    )
}

private data class DrawerMenuItem(
    val title: String,
    val route: String,
    val icon: ImageVector,
    val badgeCount: Int = 0
)

@Composable
fun AppFeaturesDrawer(
    profile: ProfileUserData?,
    publicConfig: PublicConfigResponse?,
    currentRoute: String? = null,
    unreadNotifications: Int = 0,
    claimableRewards: Int = 0,
    onNavigate: (String) -> Unit,
    onOpenFilters: () -> Unit,
    onOpenFeedback: (() -> Unit)? = null,
    onSignOut: () -> Unit,
    onClose: () -> Unit
) {
    val context = LocalContext.current
    ModalDrawerSheet(modifier = Modifier.width(310.dp)) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(16.dp),
            verticalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.padding(bottom = 12.dp)) {
                ProfileAvatar(url = profile?.primaryPhoto, name = profile?.fullName.orEmpty(), size = 54.dp, verified = profile?.isVerified == true)
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(
                        text = profile?.fullName?.ifBlank { "Meetzo Member" } ?: "Meetzo Member",
                        fontWeight = FontWeight.Bold,
                        fontSize = 18.sp,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis
                    )
                    Text(
                        text = if (profile?.isPremiumActive == true) "Premium Active" else "Free Member",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.primary
                    )
                }
            }

            if (publicConfig?.announcement != null) {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
                    modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp)
                ) {
                    Text(
                        text = publicConfig.announcement.text,
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                        modifier = Modifier.padding(10.dp)
                    )
                }
            }

            DrawerSectionHeader("Membership & Rewards")
            listOf(
                DrawerMenuItem("Meetzo Premium", "premium", Icons.Filled.WorkspacePremium),
                DrawerMenuItem("Purchases & Refunds", "purchases", Icons.Filled.ReceiptLong),
                DrawerMenuItem("Referral Program", "referral", Icons.Filled.CardGiftcard),
                DrawerMenuItem("Virtual Gifts", "gifts", Icons.Filled.Redeem),
                DrawerMenuItem("Marketplace", "marketplace", Icons.Filled.Storefront),
                DrawerMenuItem("Gamification & Shop", "gamification", Icons.Filled.EmojiEvents, badgeCount = claimableRewards),
                DrawerMenuItem("Loyalty & Points", "loyalty", Icons.Filled.Loyalty)
            ).forEach { item ->
                DrawerNavRow(item) { onClose(); onNavigate(item.route) }
            }

            DrawerSectionHeader("Social & Connections")
            listOf(
                DrawerMenuItem("Saved Profiles", "saved", Icons.Filled.Bookmark),
                DrawerMenuItem("Couple Space", "couple", Icons.Filled.Favorite),
                DrawerMenuItem("Time Capsules", "capsules", Icons.Filled.Mail),
                DrawerMenuItem("Group Chats", "group-chats", Icons.Filled.Forum),
                DrawerMenuItem("Community Groups", "community-groups", Icons.Filled.Groups),
                DrawerMenuItem("Date Debriefs", "debrief", Icons.Filled.MenuBook),
                DrawerMenuItem("Couple Rankings", "couple/rankings", Icons.Filled.Leaderboard),
                DrawerMenuItem("Dates & Concierge", "dates", Icons.Filled.EventAvailable),
                DrawerMenuItem("Events & Speed Dating", "events", Icons.Filled.Celebration),
                DrawerMenuItem("Community & Circles", "community", Icons.Filled.Groups),
                DrawerMenuItem("Mentorship & Experts", "mentorship", Icons.Filled.School),
                DrawerMenuItem("Relationship Hub", "relationship", Icons.Filled.Diversity1),
                DrawerMenuItem("Connection Intelligence", "connection-intelligence", Icons.Filled.Psychology),
                DrawerMenuItem("Travel Mode & Safety", "travel", Icons.Filled.FlightTakeoff)
            ).forEach { item ->
                DrawerNavRow(item) { onClose(); onNavigate(item.route) }
            }

            DrawerSectionHeader("Growth & Wellness")
            listOf(
                DrawerMenuItem("AI Profile Coach", "profile/coach", Icons.Filled.AutoAwesome),
                DrawerMenuItem("AI Dating Coach", "ai-coach", Icons.Filled.AutoAwesome),
                // No separate "Profile Optimizer" entry: the profile/optimizer
                // route aliases to ProfileCoachScreen (same as profile/coach
                // above), and its dedicated screen exists only as a broken
                // .disabled draft. Listing both made the drawer show the
                // same destination twice under different names.
                DrawerMenuItem("Question Match", "questions", Icons.Filled.Quiz),
                DrawerMenuItem("Virtual Events", "virtual-events", Icons.Filled.Event),
                DrawerMenuItem("Social Proof", "social-proof", Icons.Filled.Verified),
                DrawerMenuItem("Wellness & Mood", "wellness", Icons.Filled.SelfImprovement),
                DrawerMenuItem("Spotlight Analytics", "settings/spotlight-analytics", Icons.Filled.Insights)
            ).forEach { item ->
                DrawerNavRow(item) { onClose(); onNavigate(item.route) }
            }

            DrawerSectionHeader("Safety & Controls")
            NavigationDrawerItem(
                label = { Text("Discovery Filters") },
                selected = false,
                onClick = { onClose(); onOpenFilters() },
                icon = { Icon(Icons.Filled.Tune, contentDescription = null) }
            )
            listOf(
                DrawerMenuItem("Safety Center & SOS", "safety", Icons.Filled.Shield),
                DrawerMenuItem("Date Safety Planner", "safety/plan", Icons.Filled.Security),
                DrawerMenuItem("Trusted Contacts", "safety/trusted-contact", Icons.Filled.ContactEmergency),
                DrawerMenuItem("Notifications", "notifications", Icons.Filled.Notifications, badgeCount = unreadNotifications),
                DrawerMenuItem("Privacy Control Center", "privacy/controls", Icons.Filled.PrivacyTip),
                DrawerMenuItem("Data Export", "settings/data-export", Icons.Filled.Download),
                DrawerMenuItem("Activity Log", "settings/activity-log", Icons.Filled.History),
                DrawerMenuItem("Rate Limits", "settings/rate-limits", Icons.Filled.Speed),
                DrawerMenuItem("Accessibility", "accessibility", Icons.Filled.AccessibilityNew),
                DrawerMenuItem("Webhooks & API", "integrations", Icons.Filled.Webhook),
                DrawerMenuItem("Settings", "settings", Icons.Filled.Settings)
            ).forEach { item ->
                DrawerNavRow(item) { onClose(); onNavigate(item.route) }
            }

            DrawerSectionHeader("Support & Legal")
            listOf(
                DrawerMenuItem("Support Center", "support", Icons.Filled.SupportAgent),
                DrawerMenuItem("Moderation Appeal", "appeal", Icons.Filled.Gavel),
                DrawerMenuItem("Safety & Guidelines", "legal/guidelines", Icons.Filled.Policy),
                DrawerMenuItem("Terms & Privacy", "legal/terms", Icons.Filled.Description)
            ).forEach { item ->
                DrawerNavRow(item, selected = currentRoute == item.route) { onClose(); onNavigate(item.route) }
            }
            NavigationDrawerItem(
                label = { Text("Invite Friends (Google Play)", fontSize = 14.sp) },
                selected = false,
                onClick = {
                    onClose()
                    val code = profile?.referralCode.orEmpty()
                    val msg = if (code.isNotBlank()) {
                        "Join me on Meetzo! Use my invite code $code and download the app: $PLAY_STORE_APP_URL"
                    } else {
                        "Join me on Meetzo! Download the app on Google Play: $PLAY_STORE_APP_URL"
                    }
                    val share = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_TEXT, msg)
                    }
                    context.startActivity(Intent.createChooser(share, "Invite Friends to Meetzo"))
                },
                icon = { Icon(Icons.Filled.Share, contentDescription = null, modifier = Modifier.size(20.dp)) }
            )
            NavigationDrawerItem(
                label = { Text("Rate on Google Play", fontSize = 14.sp) },
                selected = false,
                onClick = {
                    onClose()
                    runCatching {
                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(PLAY_STORE_APP_URL)))
                    }
                },
                icon = { Icon(Icons.Filled.Shop, contentDescription = null, modifier = Modifier.size(20.dp)) }
            )
            onOpenFeedback?.let { openFb ->
                NavigationDrawerItem(
                    label = { Text("Send Feedback", fontSize = 14.sp) },
                    selected = false,
                    onClick = { onClose(); openFb() },
                    icon = { Icon(Icons.Filled.Feedback, contentDescription = null, modifier = Modifier.size(20.dp)) }
                )
            }

            HorizontalDivider(modifier = Modifier.padding(vertical = 8.dp))
            NavigationDrawerItem(
                label = { Text("Sign Out", color = MaterialTheme.colorScheme.error) },
                selected = false,
                onClick = { onClose(); onSignOut() },
                icon = { Icon(Icons.AutoMirrored.Filled.ExitToApp, contentDescription = null, tint = MaterialTheme.colorScheme.error) }
            )
        }
    }
}

/**
 * Reusable two-step confirmation dialog to protect destructive actions
 * (sign out, cache/data clear, revoke sessions, end couple space, delete).
 */
@Composable
fun TwoStepConfirmationDialog(
    visible: Boolean,
    title: String,
    stepOneMessage: String,
    stepTwoTitle: String = "Final confirmation",
    stepTwoMessage: String,
    continueLabel: String = "Continue",
    finalConfirmLabel: String = "Confirm",
    isDestructive: Boolean = true,
    onDismiss: () -> Unit,
    onConfirmed: () -> Unit
) {
    if (!visible) return
    var step by remember { mutableIntStateOf(1) }
    LaunchedEffect(visible) { if (visible) step = 1 }

    AlertDialog(
        onDismissRequest = {
            step = 1
            onDismiss()
        },
        icon = {
            Icon(
                imageVector = if (isDestructive) Icons.Filled.Warning else Icons.Filled.Info,
                contentDescription = null,
                tint = if (isDestructive) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary
            )
        },
        title = {
            Text(
                text = if (step == 1) "$title (Step 1 of 2)" else "$stepTwoTitle (Step 2 of 2)",
                fontWeight = FontWeight.Bold
            )
        },
        text = {
            Text(text = if (step == 1) stepOneMessage else stepTwoMessage)
        },
        confirmButton = {
            if (step == 1) {
                Button(onClick = { step = 2 }) {
                    Text(continueLabel)
                }
            } else {
                Button(
                    onClick = {
                        step = 1
                        onConfirmed()
                    },
                    colors = if (isDestructive) {
                        ButtonDefaults.buttonColors(
                            containerColor = MaterialTheme.colorScheme.error,
                            contentColor = MaterialTheme.colorScheme.onError
                        )
                    } else {
                        ButtonDefaults.buttonColors()
                    }
                ) {
                    Text(finalConfirmLabel)
                }
            }
        },
        dismissButton = {
            TextButton(onClick = {
                if (step == 2) step = 1 else {
                    step = 1
                    onDismiss()
                }
            }) {
                Text(if (step == 2) "Go Back" else "Cancel")
            }
        }
    )
}

@Composable
private fun DrawerSectionHeader(title: String) {
    Text(
        text = title.uppercase(),
        fontSize = 11.sp,
        fontWeight = FontWeight.Bold,
        color = MaterialTheme.colorScheme.primary,
        modifier = Modifier.padding(start = 12.dp, top = 12.dp, bottom = 4.dp)
    )
}

@Composable
private fun DrawerNavRow(item: DrawerMenuItem, selected: Boolean = false, onClick: () -> Unit) {
    NavigationDrawerItem(
        label = { Text(item.title, fontSize = 14.sp, fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal, maxLines = 1, overflow = TextOverflow.Ellipsis) },
        selected = selected,
        onClick = onClick,
        icon = { Icon(item.icon, contentDescription = null, modifier = Modifier.size(20.dp)) },
        badge = if (item.badgeCount > 0) {
            {
                Badge {
                    Text(if (item.badgeCount > 99) "99+" else "${item.badgeCount}", fontSize = 10.sp)
                }
            }
        } else null
    )
}

@Composable
fun ProfileUidRow(uid: String, modifier: Modifier = Modifier) {
    if (uid.isBlank()) return
    val context = LocalContext.current
    var copied by remember(uid) { mutableStateOf(false) }
    Row(
        modifier = modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        Column(Modifier.weight(1f)) {
            Text("UID", style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            Text(uid, style = MaterialTheme.typography.bodySmall)
        }
        TextButton(onClick = {
            val clipboard = context.getSystemService(android.content.ClipboardManager::class.java)
            clipboard?.setPrimaryClip(android.content.ClipData.newPlainText("Meetzo UID", uid))
            copied = clipboard != null
        }) {
            Icon(Icons.Filled.ContentCopy, null, modifier = Modifier.size(15.dp))
            Spacer(Modifier.width(4.dp))
            Text(if (copied) "Copied" else "Copy")
        }
    }
}
