package online.meetzo.app.ui.screens.matches

import android.net.Uri

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.MatchData
import online.meetzo.app.networking.apis.ProfileUserData
import online.meetzo.app.ui.components.ProfileAvatar
import online.meetzo.app.viewmodel.AuthViewModel
import online.meetzo.app.viewmodel.MatchViewModel
import online.meetzo.app.viewmodel.UserViewModel

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MatchesScreen(navController: NavController) {
    val matchViewModel: MatchViewModel = hiltViewModel()
    val userViewModel: UserViewModel = hiltViewModel()
    val authViewModel: AuthViewModel = hiltViewModel()

    val matches by matchViewModel.matches.observeAsState(emptyList())
    val isLoading by matchViewModel.isLoading.observeAsState(false)
    val errorMessage by matchViewModel.errorMessage.observeAsState()
    val currentUser by authViewModel.userData.observeAsState()

    var partnerProfiles by remember { mutableStateOf<Map<String, ProfileUserData>>(emptyMap()) }

    LaunchedEffect(Unit) {
        matchViewModel.loadMatches()
    }

    LaunchedEffect(matches, currentUser?.uid) {
        val uids = matches.map { it.resolvePartnerUid(currentUser?.uid) }.filter { it.isNotBlank() }.distinct()
        if (uids.isNotEmpty()) {
            val loaded = uids.map { uid ->
                async { uid to userViewModel.getProfile(uid).dataOrNull }
            }.awaitAll().mapNotNull { (uid, p) -> p?.let { uid to it } }.toMap()
            partnerProfiles = loaded
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = {
                    Text(
                        text = "Matches",
                        fontWeight = FontWeight.Bold
                    )
                },
                navigationIcon = {
                    IconButton(onClick = { navController.popBackStack() }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                }
            )
        }
    ) { padding ->
        Column(modifier = Modifier.fillMaxSize().padding(padding)) {
            when {
                isLoading && matches.isEmpty() -> {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                }
                matches.isEmpty() -> {
                    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                        Column(horizontalAlignment = Alignment.CenterHorizontally) {
                            Icon(
                                imageVector = Icons.Filled.Favorite,
                                contentDescription = null,
                                modifier = Modifier.size(64.dp),
                                tint = MaterialTheme.colorScheme.primary.copy(alpha = 0.4f)
                            )
                            Text(
                                text = "No matches yet",
                                fontSize = 20.sp,
                                fontWeight = FontWeight.SemiBold,
                                modifier = Modifier.padding(top = 12.dp)
                            )
                            Text(
                                text = errorMessage ?: "Start swiping in Discover to find someone.",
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
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        items(matches, key = { it.id }) { match ->
                            val partnerUid = match.resolvePartnerUid(currentUser?.uid)
                            val partner = partnerProfiles[partnerUid]
                            val isUnread = currentUser?.uid?.let { it in match.unreadBy } == true
                            MatchRow(
                                match = match,
                                partner = partner,
                                isUnread = isUnread,
                                onClick = { navController.navigate("chat/${Uri.encode(match.id)}") }
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun MatchRow(
    match: MatchData,
    partner: ProfileUserData?,
    isUnread: Boolean,
    onClick: () -> Unit
) {
    Card(
        modifier = Modifier
            .fillMaxWidth()
            .clickable(onClick = onClick),
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 2.dp)
    ) {
        Row(
            modifier = Modifier.padding(12.dp),
            verticalAlignment = Alignment.CenterVertically
        ) {
            ProfileAvatar(
                url = partner?.primaryPhoto,
                name = partner?.fullName ?: "M",
                size = 58.dp,
                verified = partner?.isVerified == true
            )
            Spacer(modifier = Modifier.width(14.dp))
            Column(modifier = Modifier.weight(1f)) {
                Text(
                    text = buildString {
                        append(partner?.fullName?.ifBlank { "Meetzo Member" } ?: "Meetzo Member")
                        partner?.age?.let { append(", $it") }
                    },
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = MaterialTheme.colorScheme.onSurface
                )
                Text(
                    text = match.lastMessage ?: if (isUnread) "New message" else "Say hello",
                    fontSize = 13.sp,
                    color = if (isUnread) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(top = 2.dp)
                )
            }
            (match.lastMessageAt ?: match.createdAt).takeIf { it.isNotBlank() }?.let {
                Text(
                    text = formatRelativeTime(it),
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }
    }
}

internal fun formatRelativeTime(timestamp: String): String {
    return try {
        val formats = listOf(
            "yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",
            "yyyy-MM-dd'T'HH:mm:ss'Z'",
            "yyyy-MM-dd HH:mm:ss"
        )
        val date = formats.firstNotNullOfOrNull { pattern ->
            runCatching {
                java.text.SimpleDateFormat(pattern, java.util.Locale.US).apply {
                    timeZone = java.util.TimeZone.getTimeZone("UTC")
                }.parse(timestamp)
            }.getOrNull()
        } ?: return ""

        val diff = System.currentTimeMillis() - date.time
        when {
            diff < 60_000 -> "Just now"
            diff < 3_600_000 -> "${diff / 60_000}m ago"
            diff < 86_400_000 -> "${diff / 3_600_000}h ago"
            diff < 604_800_000 -> "${diff / 86_400_000}d ago"
            else -> java.text.SimpleDateFormat("MMM d", java.util.Locale.getDefault()).format(date)
        }
    } catch (_: Exception) {
        ""
    }
}
