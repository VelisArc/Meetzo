package online.meetzo.app.ui.screens.features

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.navigation.NavController
import androidx.navigation.compose.rememberNavController
import online.meetzo.app.networking.apis.SocialProofApiService
import online.meetzo.app.ui.components.*
import online.meetzo.app.ui.theme.*
import online.meetzo.app.viewmodel.SocialProofViewModel

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun SocialProofScreen(
    navController: NavController = rememberNavController(),
    viewModel: SocialProofViewModel = hiltViewModel()
) {
    val state by viewModel.uiState.collectAsStateWithLifecycle()
    var showAddDialog by remember { mutableStateOf(false) }
    var platformInput by remember { mutableStateOf("instagram") }
    var usernameInput by remember { mutableStateOf("") }
    var urlInput by remember { mutableStateOf("") }

    LaunchedEffect(Unit) { viewModel.loadData() }

    val trustScoreVal = state.trustScore?.overallScore ?: 0
    val trustTier = state.trustScore?.tier?.replaceFirstChar { it.uppercase() } ?: "Starter"

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Trust & Social Proof") },
                navigationIcon = {
                    IconButton(onClick = { navController.popBackStack() }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    IconButton(onClick = { viewModel.loadData() }, enabled = !state.isLoading) {
                        Icon(Icons.Filled.Refresh, contentDescription = "Refresh")
                    }
                }
            )
        }
    ) { insets ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(insets)
        ) {
            SecondaryTabRow(selectedTabIndex = state.activeTab.ordinal) {
                SocialProofViewModel.TabType.entries.forEach { tab ->
                    val label = when (tab) {
                        SocialProofViewModel.TabType.BADGES -> "Badges"
                        SocialProofViewModel.TabType.LINKS -> "Links"
                        SocialProofViewModel.TabType.TRUST -> "Trust"
                        SocialProofViewModel.TabType.ENDORSEMENTS -> "Praise"
                    }
                    Tab(
                        selected = state.activeTab == tab,
                        onClick = { viewModel.setActiveTab(tab) },
                        text = { Text(label, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                    )
                }
            }

            LazyColumn(
                modifier = Modifier.fillMaxSize(),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                state.error?.let { err ->
                    item { PremiumNoticeBanner(message = err, isError = true, onDismiss = { viewModel.clearNotice() }) }
                }
                state.notice?.let { msg ->
                    item { PremiumNoticeBanner(message = msg, isError = false, onDismiss = { viewModel.clearNotice() }) }
                }

                item {
                    PremiumHeroBanner(
                        title = "Trust Score: $trustScoreVal / 100",
                        subtitle = "Verified authenticity helps matches connect with confidence.",
                        badgeText = "$trustTier Trust Tier",
                        icon = Icons.Filled.VerifiedUser,
                        stats = listOf(
                            HeroStat("Badges", "${state.badges.verified.size}/${state.badges.all.size}"),
                            HeroStat("Links", "${state.socialLinks.verified.size}"),
                            HeroStat("Endorsed", "${state.endorsements.size}")
                        ),
                        actionContent = {
                            AnimatedXpBar(
                                label = "Authenticity Progress",
                                current = trustScoreVal,
                                target = 100
                            )
                        }
                    )
                }

                if (state.isLoading && state.badges.all.isEmpty() && state.trustScore == null) {
                    item {
                        Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator()
                        }
                    }
                } else {
                    when (state.activeTab) {
                        SocialProofViewModel.TabType.BADGES -> {
                            item {
                                Text("Request Verification", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                                Spacer(Modifier.height(6.dp))
                                FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    listOf("photo" to "Photo Selfie", "id" to "Government ID", "social" to "Social Profile", "work" to "Occupation").forEach { (key, title) ->
                                        AssistChip(
                                            onClick = { viewModel.requestVerification(key) },
                                            label = { Text(title) },
                                            leadingIcon = { Icon(Icons.Filled.Verified, null, modifier = Modifier.size(16.dp)) }
                                        )
                                    }
                                }
                            }
                            if (state.badges.all.isEmpty()) {
                                item {
                                    PremiumEmptyState(
                                        icon = Icons.Filled.Verified,
                                        title = "No Verification Badges Yet",
                                        subtitle = "Request a verification badge above to boost your match trust score."
                                    )
                                }
                            } else {
                                items(state.badges.all, key = { it.id }) { badge ->
                                    BadgeRowCard(badge)
                                }
                            }
                        }

                        SocialProofViewModel.TabType.LINKS -> {
                            item {
                                Button(
                                    onClick = { showAddDialog = true },
                                    modifier = Modifier.fillMaxWidth(),
                                    shape = RoundedCornerShape(14.dp)
                                ) {
                                    Icon(Icons.Filled.AddLink, null)
                                    Spacer(Modifier.width(8.dp))
                                    Text("Add Verified Social Link")
                                }
                            }
                            if (state.socialLinks.all.isEmpty()) {
                                item {
                                    PremiumEmptyState(
                                        icon = Icons.Filled.Link,
                                        title = "No Connected Social Links",
                                        subtitle = "Add Instagram, Spotify, LinkedIn or X to build verified social proof."
                                    )
                                }
                            } else {
                                items(state.socialLinks.all, key = { it.id }) { link ->
                                    SocialLinkCard(
                                        link = link,
                                        verifying = state.verifyingLinkId == link.id,
                                        onVerify = { viewModel.verifySocialLink(link.id, "oauth") },
                                        onRemove = { viewModel.removeSocialLink(link.id) }
                                    )
                                }
                            }
                        }

                        SocialProofViewModel.TabType.TRUST -> {
                            val ts = state.trustScore
                            if (ts == null) {
                                item {
                                    PremiumEmptyState(
                                        icon = Icons.Filled.Shield,
                                        title = "Trust Breakdown Unavailable",
                                        subtitle = "Refresh to compute your latest authenticity metrics.",
                                        actionLabel = "Refresh",
                                        onAction = { viewModel.loadData() }
                                    )
                                }
                            } else {
                                item {
                                    val bd = ts.breakdown
                                    val rows = listOf(
                                        "Profile Completeness" to bd.profileCompleteness,
                                        "Verification Badges" to bd.verificationBadges,
                                        "Social Links" to bd.socialLinks,
                                        "Account Age" to bd.accountAge,
                                        "Activity Level" to bd.activityLevel,
                                        "Positive Interactions" to bd.positiveInteractions,
                                        "Response Rate" to bd.responseRate,
                                        "Safety Record" to bd.reportHistory
                                    )
                                    ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp)) {
                                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                                            Text("Score Factors", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                                            rows.forEach { (label, score) ->
                                                AnimatedXpBar(
                                                    label = label,
                                                    current = score.coerceAtLeast(0),
                                                    target = 100,
                                                    progressColor = MeetzoEmerald,
                                                    trackColor = MaterialTheme.colorScheme.surfaceVariant,
                                                    textColor = MaterialTheme.colorScheme.onSurface
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                        }

                        SocialProofViewModel.TabType.ENDORSEMENTS -> {
                            if (state.endorsements.isEmpty()) {
                                item {
                                    PremiumEmptyState(
                                        icon = Icons.Filled.VolunteerActivism,
                                        title = "No Endorsements Yet",
                                        subtitle = "Verified friends and respectful dates can endorse your authenticity."
                                    )
                                }
                            } else {
                                items(state.endorsements, key = { it.id }) { item ->
                                    ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
                                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                                Text(item.fromName ?: "Meetzo Member", fontWeight = FontWeight.Bold, fontSize = 15.sp)
                                                Surface(color = MeetzoGoldLight, shape = RoundedCornerShape(999.dp)) {
                                                    Text(
                                                        item.type.replace('_', ' ').replaceFirstChar { it.uppercase() },
                                                        fontSize = 11.sp,
                                                        fontWeight = FontWeight.SemiBold,
                                                        color = MeetzoGoldDark,
                                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 3.dp)
                                                    )
                                                }
                                            }
                                            item.message?.takeIf { it.isNotBlank() }?.let {
                                                Text("“$it”", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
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
    }

    if (showAddDialog) {
        AlertDialog(
            onDismissRequest = { showAddDialog = false },
            title = { Text("Add Social Link") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("instagram", "spotify", "linkedin", "x").forEach { p ->
                            FilterChip(
                                selected = platformInput == p,
                                onClick = { platformInput = p },
                                label = { Text(p.replaceFirstChar { it.uppercase() }) }
                            )
                        }
                    }
                    OutlinedTextField(
                        value = usernameInput,
                        onValueChange = { usernameInput = it },
                        label = { Text("Username / Handle") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = urlInput,
                        onValueChange = { urlInput = it },
                        label = { Text("Profile URL (optional)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        viewModel.addSocialLink(platformInput, usernameInput.trim(), urlInput.trim().ifBlank { null })
                        usernameInput = ""
                        urlInput = ""
                        showAddDialog = false
                    },
                    enabled = usernameInput.isNotBlank()
                ) { Text("Add") }
            },
            dismissButton = { TextButton(onClick = { showAddDialog = false }) { Text("Cancel") } }
        )
    }
}

@Composable
private fun BadgeRowCard(badge: SocialProofApiService.VerificationBadge) {
    val verified = badge.status.equals("verified", ignoreCase = true) || badge.status.equals("approved", ignoreCase = true)
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(16.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, if (verified) MeetzoEmerald.copy(alpha = 0.45f) else MaterialTheme.colorScheme.outlineVariant)
    ) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(40.dp)
                    .clip(CircleShape)
                    .background(if (verified) MeetzoEmerald.copy(alpha = 0.14f) else MaterialTheme.colorScheme.surfaceVariant),
                contentAlignment = Alignment.Center
            ) {
                Icon(
                    imageVector = if (verified) Icons.Filled.Verified else Icons.Filled.HourglassTop,
                    contentDescription = null,
                    tint = if (verified) MeetzoEmerald else MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
            Column(Modifier.weight(1f)) {
                Text(badge.type.replace('_', ' ').replaceFirstChar { it.uppercase() }, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                Text("Provider: ${badge.provider} · ${badge.status}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Surface(
                color = if (verified) Color(0xFFECFDF5) else MeetzoGoldLight,
                shape = RoundedCornerShape(999.dp)
            ) {
                Text(
                    badge.status.replaceFirstChar { it.uppercase() },
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    color = if (verified) Color(0xFF065F46) else MeetzoGoldDark,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                )
            }
        }
    }
}

@Composable
private fun SocialLinkCard(
    link: SocialProofApiService.SocialLink,
    verifying: Boolean,
    onVerify: () -> Unit,
    onRemove: () -> Unit
) {
    ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
        Row(
            modifier = Modifier.padding(14.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            Icon(Icons.Filled.Public, contentDescription = null, tint = if (link.verified) MeetzoEmerald else MaterialTheme.colorScheme.onSurfaceVariant)
            Column(Modifier.weight(1f)) {
                Text("${link.platform.replaceFirstChar { it.uppercase() }} · @${link.username}", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                if (link.url.isNotBlank()) {
                    Text(link.url, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
                }
            }
            if (!link.verified) {
                FilledTonalButton(onClick = onVerify, enabled = !verifying) {
                    Text(if (verifying) "…" else "Verify", fontSize = 12.sp)
                }
            } else {
                Icon(Icons.Filled.CheckCircle, contentDescription = "Verified", tint = MeetzoEmerald, modifier = Modifier.size(20.dp))
            }
            IconButton(onClick = onRemove) {
                Icon(Icons.Filled.DeleteOutline, contentDescription = "Remove", tint = MaterialTheme.colorScheme.error)
            }
        }
    }
}
