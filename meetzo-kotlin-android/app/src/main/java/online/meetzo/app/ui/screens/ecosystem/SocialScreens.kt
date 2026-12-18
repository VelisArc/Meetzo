package online.meetzo.app.ui.screens.ecosystem

import android.app.DatePickerDialog
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.HelpOutline
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import coil.compose.AsyncImage
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import online.meetzo.app.BuildConfig
import online.meetzo.app.utils.ImageCompressor
import java.time.LocalDate
import java.time.ZoneId
import kotlin.math.roundToInt
import online.meetzo.app.networking.apis.*
import online.meetzo.app.ui.components.*
import online.meetzo.app.ui.theme.MeetzoEmerald
import online.meetzo.app.ui.theme.MeetzoGold
import online.meetzo.app.ui.theme.MeetzoGoldDark
import online.meetzo.app.ui.theme.MeetzoGoldLight
import online.meetzo.app.ui.theme.MeetzoInk
import online.meetzo.app.ui.theme.MeetzoPlum
import online.meetzo.app.ui.theme.MeetzoRoyalDark
import online.meetzo.app.viewmodel.MatchViewModel
import online.meetzo.app.viewmodel.SocialViewModel

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun CoupleSpaceScreen(
    navController: NavController,
    onBack: () -> Unit
) {
    val vm: SocialViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()

    var spaces by remember { mutableStateOf<List<CoupleSpaceDto>>(emptyList()) }
    var eligible by remember { mutableStateOf<List<EligibleMatchDto>>(emptyList()) }
    var selectedId by remember { mutableStateOf<String?>(null) }
    var detail by remember { mutableStateOf<CoupleSpaceDetailResponse?>(null) }
    var memories by remember { mutableStateOf<List<CoupleMemoryDto>>(emptyList()) }
    var milestones by remember { mutableStateOf<List<CoupleMilestoneDto>>(emptyList()) }
    var goals by remember { mutableStateOf<List<CoupleGoalDto>>(emptyList()) }
    var pulse by remember { mutableStateOf<CouplePulseResponse?>(null) }
    var pulseLoadedFor by remember { mutableStateOf<String?>(null) }
    var pulseLoading by remember { mutableStateOf(false) }
    var pulseSubmitting by remember { mutableStateOf(false) }
    var pulseError by remember { mutableStateOf<String?>(null) }
    var updatingPulseActionId by remember { mutableStateOf<String?>(null) }
    var tab by remember { mutableIntStateOf(0) } // 0 Overview, 1 Memories, 2 Milestones, 3 Goals, 4 Pulse
    var loading by remember { mutableStateOf(true) }
    var notice by remember { mutableStateOf<String?>(null) }

    var showCreate by remember { mutableStateOf(false) }
    var showAddMemory by remember { mutableStateOf(false) }
    var showAddMilestone by remember { mutableStateOf(false) }
    var showAddGoal by remember { mutableStateOf(false) }
    var showEndSpaceConfirm by remember { mutableStateOf(false) }
    var statusConfirm by remember { mutableStateOf<Pair<String, Boolean>?>(null) }
    var showSpaceSettings by remember { mutableStateOf(false) }
    var savingSpace by remember { mutableStateOf(false) }
    var detailJob by remember { mutableStateOf<Job?>(null) }
    var promptDraft by remember { mutableStateOf("") }

    fun loadPulse(id: String) {
        pulseLoading = true
        pulseError = null
        scope.launch {
            vm.getCouplePulse(id).onSuccess {
                pulse = it
                pulseLoadedFor = id
            }.onFailure {
                pulseError = it.message ?: "Unable to load Couple Pulse"
            }
            pulseLoading = false
        }
    }

    fun loadDetail(id: String) {
        detailJob?.cancel()
        if (detail?.space?.id != id) {
            detail = null
            memories = emptyList()
            milestones = emptyList()
            goals = emptyList()
            pulse = null
            pulseLoadedFor = null
            pulseError = null
        }
        detailJob = scope.launch {
            vm.getSpaceDetail(id)
                .onSuccess { detail = it }
                .onFailure { notice = it.message ?: "Could not load this space." }
            vm.getMemories(id).onSuccess { memories = it }.onFailure { notice = it.message }
            vm.getMilestones(id).onSuccess { milestones = it }.onFailure { notice = it.message }
            vm.getGoals(id).onSuccess { goals = it }.onFailure { notice = it.message }
        }
    }

    fun loadAll() {
        scope.launch {
            loading = true
            vm.getSpaces().onSuccess { list ->
                spaces = list
                val target = selectedId?.takeIf { id -> list.any { it.id == id } } ?: list.firstOrNull()?.id
                selectedId = target
                if (target != null) loadDetail(target)
            }.onFailure { notice = it.message ?: "Could not load Couple Space." }
            vm.getEligibleMatches().onSuccess { eligible = it }
            loading = false
        }
    }

    LaunchedEffect(Unit) { loadAll() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Couple Space") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = {
                    TextButton(onClick = { navController.navigate("couple/rankings") }) { Text("Rankings") }
                    IconButton(onClick = { showCreate = true }) { Icon(Icons.Filled.Add, "Create") }
                }
            )
        }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding()) {
            notice?.let { Text(it, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }

            if (loading) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            } else if (spaces.isEmpty()) {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp)
                ) {
                    item {
                        PremiumHeroBanner(
                            title = "Private Couple Space",
                            subtitle = "Build your shared timeline with private memories, relationship milestones, shared goals, and weekly connection pulse check-ins.",
                            badgeText = "VIP Sanctuary",
                            icon = Icons.Filled.Favorite,
                            gradientColors = listOf(MeetzoInk, MeetzoPlum, MeetzoRoyalDark),
                            actionContent = {
                                Button(
                                    onClick = { showCreate = true },
                                    modifier = Modifier.fillMaxWidth(),
                                    shape = RoundedCornerShape(14.dp),
                                    colors = ButtonDefaults.buttonColors(containerColor = MeetzoGold, contentColor = MeetzoInk)
                                ) {
                                    Icon(Icons.Filled.Favorite, null, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(8.dp))
                                    Text("Create Couple Space", fontWeight = FontWeight.Bold)
                                }
                            }
                        )
                    }
                    item {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            ElevatedCard(Modifier.weight(1f), shape = RoundedCornerShape(16.dp)) {
                                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Icon(Icons.Filled.PhotoAlbum, null, tint = MeetzoGoldDark)
                                    Text("Memories", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                    Text("Save shared moments & places.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                            ElevatedCard(Modifier.weight(1f), shape = RoundedCornerShape(16.dp)) {
                                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Icon(Icons.Filled.EmojiEvents, null, tint = MeetzoEmerald)
                                    Text("Milestones", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                    Text("Celebrate anniversaries & firsts.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                    item {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            ElevatedCard(Modifier.weight(1f), shape = RoundedCornerShape(16.dp)) {
                                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Icon(Icons.Filled.Flag, null, tint = MaterialTheme.colorScheme.primary)
                                    Text("Shared Goals", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                    Text("Track bucket list plans together.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                            ElevatedCard(Modifier.weight(1f), shape = RoundedCornerShape(16.dp)) {
                                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Icon(Icons.Filled.FavoriteBorder, null, tint = Color(0xFFEC4899))
                                    Text("Couple Pulse", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                    Text("Weekly vibe & alignment check-in.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                }
            } else {
                val space = detail?.space?.takeIf { it.id == selectedId } ?: spaces.firstOrNull { it.id == selectedId } ?: spaces.first()
                val writable = space.status == "active" && detail?.readOnly != true
                if (spaces.size > 1) {
                    Row(
                        Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        spaces.forEach { option ->
                            FilterChip(
                                selected = option.id == space.id,
                                onClick = {
                                    selectedId = option.id
                                    tab = 0
                                    promptDraft = ""
                                    loadDetail(option.id)
                                },
                                label = { Text(option.title.ifBlank { option.partner?.name ?: "Couple Space" }) }
                            )
                        }
                    }
                }
                ScrollableTabRow(selectedTabIndex = tab, edgePadding = 8.dp) {
                    listOf("Home", "Memories", "Milestones", "Goals", "Pulse").forEachIndexed { idx, label ->
                        Tab(
                            selected = tab == idx,
                            onClick = {
                                tab = idx
                                if (idx == 4 && !pulseLoading) {
                                    loadPulse(space.id)
                                }
                            },
                            text = { Text(label, fontSize = 13.sp, fontWeight = if (tab == idx) FontWeight.Bold else FontWeight.Medium) }
                        )
                    }
                }

                LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    when (tab) {
                        0 -> {
                            space.partner?.let { partner ->
                                item {
                                    ElevatedCard(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .let { mod ->
                                                if (partner.uid.isNotBlank()) mod.clickable { navController.navigate("profile/view/${Uri.encode(partner.uid)}") } else mod
                                            },
                                        shape = RoundedCornerShape(18.dp)
                                    ) {
                                        Row(
                                            modifier = Modifier.padding(14.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(12.dp)
                                        ) {
                                            MeetzoUserAvatar(
                                                photoUrl = partner.photo,
                                                name = partner.name,
                                                size = 52.dp,
                                                onClick = partner.uid.takeIf { it.isNotBlank() }?.let { uid -> { navController.navigate("profile/view/${Uri.encode(uid)}") } }
                                            )
                                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                                Text("Connected Partner", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = MaterialTheme.colorScheme.primary)
                                                Text(partner.name.ifBlank { "Meetzo Member" }, fontWeight = FontWeight.Bold, fontSize = 16.sp, maxLines = 1, overflow = TextOverflow.Ellipsis)
                                                if (partner.city.isNotBlank()) {
                                                    Text(partner.city, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                                                }
                                            }
                                            if (partner.uid.isNotBlank()) {
                                                OutlinedButton(
                                                    onClick = { navController.navigate("profile/view/${Uri.encode(partner.uid)}") },
                                                    contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                                                ) {
                                                    Text("Profile", fontSize = 12.sp)
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                            item {
                                PremiumHeroBanner(
                                    title = space.title.ifBlank { "Our Couple Space" },
                                    subtitle = space.partner?.name ?: "Shared space",
                                    badgeText = if (space.status == "active") "${space.stats.weeklyStreak} wk streak" else space.status.uppercase(),
                                    icon = Icons.Filled.Favorite,
                                    gradientColors = coupleThemeColors(space.theme),
                                    stats = listOf(
                                        HeroStat("Days Together", "${space.stats.daysTogether}"),
                                        HeroStat("Memories", "${memories.size}"),
                                        HeroStat("Goals Done", "${goals.count { it.status == "done" || it.status == "completed" }}/${goals.size}")
                                    ),
                                    actionContent = {
                                        if (space.status == "pending" && space.myConsent == "pending") {
                                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                                                Button(
                                                    onClick = { scope.launch { vm.respondConsent(space.id, "accept"); loadAll() } },
                                                    modifier = Modifier.weight(1f),
                                                    colors = ButtonDefaults.buttonColors(containerColor = MeetzoGold, contentColor = MeetzoInk)
                                                ) { Text("Accept Invite", fontWeight = FontWeight.Bold) }
                                                OutlinedButton(
                                                    onClick = { scope.launch { vm.respondConsent(space.id, "decline"); loadAll() } },
                                                    modifier = Modifier.weight(1f)
                                                ) { Text("Decline") }
                                            }
                                        } else {
                                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                space.partner?.takeIf { it.uid.isNotBlank() }?.let { partner ->
                                                    OutlinedButton(onClick = { navController.navigate("profile/view/${Uri.encode(partner.uid)}") }) {
                                                        Text("View profile", color = Color.White)
                                                    }
                                                }
                                                if (space.status == "active" || space.status == "paused") {
                                                    OutlinedButton(onClick = { showSpaceSettings = true }) {
                                                        Text("Customise", color = Color.White)
                                                    }
                                                    if (space.status == "active") {
                                                        OutlinedButton(onClick = { statusConfirm = space.id to true }) {
                                                            Text("Pause", color = Color.White)
                                                        }
                                                    } else {
                                                        Button(onClick = { statusConfirm = space.id to false }) { Text("Resume") }
                                                    }
                                                    OutlinedButton(onClick = { showEndSpaceConfirm = true }) {
                                                        Text("End space", color = Color(0xFFFCA5A5))
                                                    }
                                                }
                                            }
                                        }
                                    }
                                )
                            }
                            detail?.prompt?.let { prompt ->
                                item {
                                    ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp)) {
                                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                Icon(Icons.Filled.AutoAwesome, null, tint = MeetzoGoldDark, modifier = Modifier.size(18.dp))
                                                Text("Daily Couple Prompt", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                                            }
                                            Text(prompt.text, fontSize = 15.sp, fontWeight = FontWeight.Medium)
                                            if (prompt.myAnswer.isNullOrBlank()) {
                                                OutlinedTextField(value = promptDraft, onValueChange = { promptDraft = it }, label = { Text("Write your answer") }, modifier = Modifier.fillMaxWidth())
                                                Button(onClick = {
                                                    scope.launch {
                                                        vm.answerPrompt(space.id, prompt.id, promptDraft.trim())
                                                        promptDraft = ""
                                                        loadDetail(space.id)
                                                    }
                                                }, enabled = promptDraft.isNotBlank(), modifier = Modifier.fillMaxWidth()) { Text("Share Answer") }
                                            } else {
                                                Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                                                    Text("You: ${prompt.myAnswer}", fontSize = 13.sp, modifier = Modifier.padding(10.dp))
                                                }
                                                prompt.partnerAnswer?.let { pAns ->
                                                    Surface(color = MeetzoGoldLight, shape = RoundedCornerShape(12.dp), modifier = Modifier.fillMaxWidth()) {
                                                        Text("${space.partner?.name ?: "Partner"}: $pAns", fontSize = 13.sp, color = MeetzoInk, modifier = Modifier.padding(10.dp))
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        1 -> {
                            item {
                                Button(onClick = { showAddMemory = true }, enabled = writable, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
                                    Icon(Icons.Filled.AddAPhoto, null, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(8.dp))
                                    Text("Capture Shared Memory", fontWeight = FontWeight.Bold)
                                }
                            }
                            if (memories.isEmpty()) {
                                item {
                                    PremiumEmptyState(
                                        icon = Icons.Filled.PhotoAlbum,
                                        title = "No Memories Captured Yet",
                                        subtitle = "Add your favorite trips, dates, or small moments together."
                                    )
                                }
                            } else {
                                items(memories, key = { it.id }) { m ->
                                    ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
                                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            m.photoUrl?.takeIf { it.isNotBlank() }?.let { photo ->
                                                val url = if (photo.startsWith("/api/couple/memories/")) {
                                                    BuildConfig.API_URL.trimEnd('/') + photo
                                                } else photo
                                                AsyncImage(
                                                    model = url,
                                                    contentDescription = m.title,
                                                    modifier = Modifier.fillMaxWidth().aspectRatio(4f / 3f).clip(RoundedCornerShape(13.dp)),
                                                    contentScale = ContentScale.Crop
                                                )
                                            }
                                            Text(m.title, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                                            if (m.body.isNotBlank()) Text(m.body, fontSize = 13.sp)
                                            Text("${m.memoryOn}${if (m.place.isNotBlank()) " · 📍 ${m.place}" else ""}", fontSize = 12.sp, color = MeetzoGoldDark, fontWeight = FontWeight.Medium)
                                        }
                                    }
                                }
                            }
                        }
                        2 -> {
                            item {
                                Button(onClick = { showAddMilestone = true }, enabled = writable, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
                                    Icon(Icons.Filled.EmojiEvents, null, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(8.dp))
                                    Text("Record Milestone", fontWeight = FontWeight.Bold)
                                }
                            }
                            if (milestones.isEmpty()) {
                                item {
                                    PremiumEmptyState(
                                        icon = Icons.Filled.EmojiEvents,
                                        title = "No Milestones Recorded Yet",
                                        subtitle = "Celebrate anniversaries, first trips, and meaningful dates."
                                    )
                                }
                            } else {
                                items(milestones, key = { it.id }) { ms ->
                                    ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
                                        Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                            Box(
                                                modifier = Modifier.size(40.dp).clip(RoundedCornerShape(12.dp)).background(MeetzoGoldLight),
                                                contentAlignment = Alignment.Center
                                            ) {
                                                Icon(Icons.Filled.Celebration, null, tint = MeetzoGoldDark)
                                            }
                                            Column(Modifier.weight(1f)) {
                                                Text(ms.title, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                                                Text(ms.happenedOn, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                                if (ms.description.isNotBlank()) Text(ms.description, fontSize = 13.sp)
                                                if (ms.recurrence != "none") Text(ms.recurrence.replaceFirstChar(Char::uppercase), fontSize = 12.sp, color = MeetzoGoldDark)
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        3 -> {
                            if (goals.isNotEmpty()) {
                                val completedCount = goals.count { it.status == "done" || it.status == "completed" }
                                item {
                                    ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
                                        Column(Modifier.padding(14.dp)) {
                                            AnimatedXpBar(
                                                label = "Shared Bucket List Progress ($completedCount/${goals.size})",
                                                current = completedCount,
                                                target = goals.size.coerceAtLeast(1),
                                                progressColor = MeetzoEmerald,
                                                trackColor = MaterialTheme.colorScheme.surfaceVariant,
                                                textColor = MaterialTheme.colorScheme.onSurface
                                            )
                                        }
                                    }
                                }
                            }
                            item {
                                Button(onClick = { showAddGoal = true }, enabled = writable, modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
                                    Icon(Icons.Filled.Flag, null, modifier = Modifier.size(18.dp))
                                    Spacer(Modifier.width(8.dp))
                                    Text("Add Shared Goal", fontWeight = FontWeight.Bold)
                                }
                            }
                            if (goals.isEmpty()) {
                                item {
                                    PremiumEmptyState(
                                        icon = Icons.Filled.Flag,
                                        title = "No Shared Goals Yet",
                                        subtitle = "Add trips, habits, and experiences you want to accomplish together."
                                    )
                                }
                            } else {
                                items(goals, key = { it.id }) { g ->
                                    ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
                                        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                            Checkbox(
                                                checked = g.status == "completed",
                                                onCheckedChange = { done ->
                                                    scope.launch {
                                                        vm.updateGoalStatus(g.id, if (done) "completed" else "open")
                                                        loadDetail(space.id)
                                                    }
                                                }
                                            )
                                            Text(
                                                g.title,
                                                fontWeight = if (g.status == "completed") FontWeight.Medium else FontWeight.SemiBold,
                                                modifier = Modifier.weight(1f)
                                            )
                                            if (g.status == "completed") {
                                                Icon(Icons.Filled.CheckCircle, null, tint = MeetzoEmerald, modifier = Modifier.size(20.dp))
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        else -> {
                            item {
                                PulseTabContent(
                                    pulse = pulse,
                                    loading = pulseLoading,
                                    error = pulseError,
                                    readOnly = detail?.readOnly == true || space.status != "active",
                                    submitting = pulseSubmitting,
                                    updatingActionId = updatingPulseActionId,
                                    onRetry = { loadPulse(space.id) },
                                    onSubmit = { request ->
                                        pulseSubmitting = true
                                        pulseError = null
                                        vm.submitCouplePulse(space.id, request)
                                            .onSuccess {
                                                pulse = it.pulse
                                                pulseLoadedFor = space.id
                                                notice = "Weekly pulse check-in saved"
                                            }
                                            .onFailure {
                                                pulseError = it.message ?: "Unable to submit pulse check-in"
                                            }
                                        pulseSubmitting = false
                                    },
                                    onAction = { actionId, status ->
                                        updatingPulseActionId = actionId
                                        pulseError = null
                                        vm.updateCouplePulseAction(actionId, status)
                                            .onSuccess { response ->
                                                val updatedAction = response.action
                                                pulse = pulse?.let { current ->
                                                    current.copy(
                                                        actions = current.actions.map { action ->
                                                            if (action.id == actionId) {
                                                                updatedAction ?: action.copy(
                                                                    status = status,
                                                                    completedAt = if (status == "completed") action.completedAt else null
                                                                )
                                                            } else {
                                                                action
                                                            }
                                                        }
                                                    )
                                                }
                                            }
                                            .onFailure {
                                                pulseError = it.message ?: "Unable to update pulse action"
                                            }
                                        updatingPulseActionId = null
                                    }
                                )
                            }
                        }
                    }
                }
            }
        }
    }

    TwoStepConfirmationDialog(
        visible = showEndSpaceConfirm && selectedId != null,
        title = "End Couple Space?",
        stepOneMessage = "Ending this space archives shared memories, milestones, goals, and streak tracking.",
        stepTwoTitle = "Final confirmation",
        stepTwoMessage = "Are you sure you want to end this Couple Space?",
        finalConfirmLabel = "End Space",
        onDismiss = { showEndSpaceConfirm = false },
        onConfirmed = {
            val id = selectedId
            showEndSpaceConfirm = false
            if (!id.isNullOrBlank()) {
                scope.launch { vm.endSpace(id); loadAll() }
            }
        }
    )

    if (showCreate) {
        var title by remember { mutableStateOf("") }
        var chosenMatchId by remember { mutableStateOf(eligible.firstOrNull()?.matchId.orEmpty()) }
        AlertDialog(
            onDismissRequest = { showCreate = false },
            title = { Text("Create Couple Space") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (eligible.isEmpty()) Text("No eligible matches available.")
                    eligible.forEach { m ->
                        Row(Modifier.fillMaxWidth().clickable { chosenMatchId = m.matchId }, verticalAlignment = Alignment.CenterVertically) {
                            RadioButton(selected = chosenMatchId == m.matchId, onClick = { chosenMatchId = m.matchId })
                            Text(m.partner.name.ifBlank { m.matchId })
                        }
                    }
                    OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Space Title") })
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        scope.launch {
                            vm.createSpace(chosenMatchId, title.trim().ifBlank { null })
                                .onSuccess { showCreate = false; loadAll() }
                                .onFailure { notice = it.message }
                        }
                    },
                    enabled = chosenMatchId.isNotBlank()
                ) { Text("Create") }
            },
            dismissButton = { TextButton(onClick = { showCreate = false }) { Text("Cancel") } }
        )
    }

    statusConfirm?.let { (spaceId, pause) ->
        AlertDialog(
            onDismissRequest = { if (!savingSpace) statusConfirm = null },
            title = { Text(if (pause) "Pause Couple Space?" else "Resume Couple Space?") },
            text = { Text(if (pause) "Both of you can view the history. New memories and changes are paused until you resume." else "Both of you can add memories, milestones and goals again.") },
            confirmButton = {
                Button(onClick = {
                    savingSpace = true
                    scope.launch {
                        try {
                            val change = if (pause) vm.pauseSpace(spaceId) else vm.resumeSpace(spaceId)
                            change.onSuccess { statusConfirm = null; loadAll() }
                                .onFailure { notice = it.message }
                        } finally { savingSpace = false }
                    }
                }, enabled = !savingSpace) { Text(if (pause) "Pause space" else "Resume space") }
            },
            dismissButton = { TextButton(onClick = { statusConfirm = null }, enabled = !savingSpace) { Text("Cancel") } }
        )
    }

    val editableSpace = detail?.space?.takeIf { it.id == selectedId } ?: spaces.firstOrNull { it.id == selectedId }
    if (showSpaceSettings && editableSpace != null) {
        val space = editableSpace
        var title by remember(space.id) { mutableStateOf(space.title) }
        var theme by remember(space.id) { mutableStateOf(space.theme) }
        var anniversary by remember(space.id) { mutableStateOf(space.anniversaryOn.orEmpty()) }
        var zone by remember(space.id) { mutableStateOf(space.timezone) }
        var error by remember(space.id) { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { if (!savingSpace) showSpaceSettings = false },
            title = { Text("Customise Couple Space") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(title, { title = it.take(120) }, label = { Text("Space name") }, singleLine = true)
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("rose", "sunset", "ocean", "forest", "midnight", "lavender").forEach { option ->
                            FilterChip(selected = theme == option, onClick = { theme = option }, label = { Text(option.replaceFirstChar(Char::uppercase)) })
                        }
                    }
                    CoupleDateField("Anniversary", anniversary) { anniversary = it }
                    if (anniversary.isNotBlank()) TextButton(onClick = { anniversary = "" }) { Text("Clear date") }
                    OutlinedTextField(zone, { zone = it }, label = { Text("Time zone") }, singleLine = true)
                    TextButton(onClick = { zone = ZoneId.systemDefault().id }) { Text("Use device time zone") }
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = {
                Button(onClick = {
                    savingSpace = true
                    scope.launch {
                        try {
                            vm.updateSpace(space.id, UpdateCoupleSpaceRequest(title.trim(), theme, anniversary, zone.trim()))
                                .onSuccess { showSpaceSettings = false; loadAll() }
                                .onFailure { error = it.message ?: "Could not save changes." }
                        } finally { savingSpace = false }
                    }
                }, enabled = !savingSpace && zone.isNotBlank()) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { showSpaceSettings = false }, enabled = !savingSpace) { Text("Cancel") } }
        )
    }

    if (showAddMemory && selectedId != null) {
        val context = LocalContext.current
        var title by remember(selectedId) { mutableStateOf("") }
        var story by remember(selectedId) { mutableStateOf("") }
        var place by remember(selectedId) { mutableStateOf("") }
        var date by remember(selectedId) { mutableStateOf(LocalDate.now().toString()) }
        var photo by remember(selectedId) { mutableStateOf<Uri?>(null) }
        var error by remember(selectedId) { mutableStateOf<String?>(null) }
        val picker = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri ->
            if (uri != null) photo = uri
        }
        AlertDialog(
            onDismissRequest = { if (!savingSpace) showAddMemory = false },
            title = { Text("Capture a memory") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(title, { title = it.take(120) }, label = { Text("Title") }, singleLine = true)
                    OutlinedTextField(story, { story = it.take(4000) }, label = { Text("Story") }, maxLines = 3)
                    OutlinedTextField(place, { place = it.take(160) }, label = { Text("Place") }, singleLine = true)
                    CoupleDateField("Memory date", date) { date = it }
                    photo?.let { AsyncImage(it, contentDescription = "Selected photo", modifier = Modifier.fillMaxWidth().height(120.dp), contentScale = ContentScale.Crop) }
                    TextButton(onClick = { picker.launch("image/*") }, enabled = !savingSpace) { Text(if (photo == null) "Add photo" else "Change photo") }
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = {
                Button(onClick = {
                    val spaceId = selectedId ?: return@Button
                    savingSpace = true
                    error = null
                    scope.launch {
                        try {
                            val chosen = photo
                            val bytes = chosen?.let { uri ->
                                withContext(Dispatchers.IO) { ImageCompressor.compressUriToJpegBytes(context, uri, 1440, 1_800_000) }
                            }
                            if (chosen != null && (bytes == null || bytes.size > 1_800_000)) {
                                error = "Could not prepare this photo. Choose another photo."
                                return@launch
                            }
                            vm.createMemory(spaceId, title.trim(), story.trim(), date, place.trim(), bytes)
                                .onSuccess { showAddMemory = false; loadDetail(spaceId) }
                                .onFailure { error = it.message ?: "Could not save memory." }
                        } finally { savingSpace = false }
                    }
                }, enabled = !savingSpace && title.isNotBlank()) { Text(if (savingSpace) "Saving…" else "Save") }
            },
            dismissButton = { TextButton(onClick = { showAddMemory = false }, enabled = !savingSpace) { Text("Cancel") } }
        )
    }

    if (showAddMilestone && selectedId != null) {
        var title by remember(selectedId) { mutableStateOf("") }
        var description by remember(selectedId) { mutableStateOf("") }
        var date by remember(selectedId) { mutableStateOf(LocalDate.now().toString()) }
        var recurrence by remember(selectedId) { mutableStateOf("none") }
        var error by remember(selectedId) { mutableStateOf<String?>(null) }
        AlertDialog(
            onDismissRequest = { if (!savingSpace) showAddMilestone = false },
            title = { Text("Add milestone") },
            text = {
                Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(title, { title = it.take(120) }, label = { Text("Milestone title") }, singleLine = true)
                    OutlinedTextField(description, { description = it.take(2000) }, label = { Text("Description") }, maxLines = 3)
                    CoupleDateField("Milestone date", date) { date = it }
                    Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("none" to "Once", "monthly" to "Monthly", "yearly" to "Yearly").forEach { (key, label) ->
                            FilterChip(selected = recurrence == key, onClick = { recurrence = key }, label = { Text(label) })
                        }
                    }
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = {
                Button(onClick = {
                    val spaceId = selectedId ?: return@Button
                    savingSpace = true
                    scope.launch {
                        try {
                            vm.createMilestone(spaceId, title.trim(), date, description.trim(), recurrence)
                                .onSuccess { showAddMilestone = false; loadDetail(spaceId) }
                                .onFailure { error = it.message ?: "Could not save milestone." }
                        } finally { savingSpace = false }
                    }
                }, enabled = !savingSpace && title.isNotBlank()) { Text(if (savingSpace) "Saving…" else "Save") }
            },
            dismissButton = { TextButton(onClick = { showAddMilestone = false }, enabled = !savingSpace) { Text("Cancel") } }
        )
    }

    if (showAddGoal && selectedId != null) {
        var title by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showAddGoal = false },
            title = { Text("Add Goal") },
            text = { OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Shared goal") }) },
            confirmButton = {
                TextButton(onClick = {
                    scope.launch {
                        val sid = selectedId ?: return@launch
                        vm.createGoal(sid, title.trim())
                            .onSuccess {
                                showAddGoal = false
                                loadDetail(sid)
                            }
                            .onFailure { notice = it.message ?: "Could not save goal" }
                    }
                }, enabled = title.isNotBlank()) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { showAddGoal = false }) { Text("Cancel") } }
        )
    }
}

@Composable
private fun PulseTabContent(
    pulse: CouplePulseResponse?,
    loading: Boolean,
    error: String?,
    readOnly: Boolean,
    submitting: Boolean,
    updatingActionId: String?,
    onRetry: () -> Unit,
    onSubmit: suspend (CreateCouplePulseRequest) -> Unit,
    onAction: suspend (String, String) -> Unit
) {
    val scope = rememberCoroutineScope()

    if (pulse == null) {
        Card(Modifier.fillMaxWidth()) {
            Column(
                Modifier.fillMaxWidth().padding(20.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
                verticalArrangement = Arrangement.spacedBy(10.dp)
            ) {
                if (loading) {
                    CircularProgressIndicator()
                    Text("Loading Couple Pulse…")
                } else {
                    Text("Couple Pulse is unavailable", fontWeight = FontWeight.Bold)
                    error?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                    Button(onClick = onRetry) { Text("Try again") }
                }
            }
        }
        return
    }

    val currentPulse = pulse
    Column(Modifier.fillMaxWidth(), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        if (loading) {
            LinearProgressIndicator(Modifier.fillMaxWidth())
        }
        error?.let { message ->
            Card(Modifier.fillMaxWidth(), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)) {
                Text(
                    message,
                    modifier = Modifier.fillMaxWidth().padding(14.dp),
                    color = MaterialTheme.colorScheme.onErrorContainer
                )
            }
        }

        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                Text("Couple Pulse", fontWeight = FontWeight.Bold, fontSize = 20.sp)
                if (currentPulse.period.isNotBlank()) {
                    Text("Period ${currentPulse.period}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                Text(
                    currentPulse.score?.let { "Overall score: ${formatPulseNumber(it)}/100" } ?: "Overall score: waiting for both check-ins",
                    fontWeight = FontWeight.SemiBold,
                    fontSize = 18.sp
                )
                Text(
                    "Trend: ${currentPulse.trend.replace('_', ' ').replaceFirstChar { it.uppercase() }}",
                    color = MaterialTheme.colorScheme.primary
                )
                Text(
                    "Status: ${currentPulse.status.replace('_', ' ').replaceFirstChar { it.uppercase() }}",
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        }

        val statusMessage = when (currentPulse.status) {
            "needs_input" -> if (readOnly) {
                "Read-only: this Couple Space is not accepting new check-ins."
            } else if (currentPulse.mine != null && currentPulse.mine.shareWithPartner != true) {
                "Your ratings are saved privately. Update them below and enable sharing when you are ready."
            } else {
                "Your weekly check-in is ready. Rate each dimension before sharing it with your partner."
            }
            "waiting_partner" ->
                "Waiting for partner: your check-in is saved, and shared results will appear after your partner completes their check-in."
            "ready" ->
                "Read-only: both check-ins are complete for this period. Review the shared results below."
            else ->
                "This pulse period is read-only."
        }
        Card(
            Modifier.fillMaxWidth(),
            colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer)
        ) {
            Text(
                statusMessage,
                modifier = Modifier.fillMaxWidth().padding(14.dp),
                color = MaterialTheme.colorScheme.onSecondaryContainer
            )
        }

        PulseCheckInForm(
            pulse = currentPulse,
            readOnly = readOnly,
            submitting = submitting,
            onSubmit = onSubmit
        )

        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Six dimensions", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                val dimensions = listOf(
                    "Connection" to currentPulse.dimensions.connection,
                    "Communication" to currentPulse.dimensions.communication,
                    "Trust" to currentPulse.dimensions.trust,
                    "Support" to currentPulse.dimensions.support,
                    "Fun" to currentPulse.dimensions.funValue,
                    "Growth" to currentPulse.dimensions.growth
                )
                BoxWithConstraints(Modifier.fillMaxWidth()) {
                    val columns = if (maxWidth >= 600.dp) 2 else 1
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        dimensions.chunked(columns).forEach { row ->
                            Row(
                                Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                row.forEach { (label, dimension) ->
                                    PulseDimensionCard(
                                        label = label,
                                        dimension = dimension,
                                        modifier = Modifier.weight(1f)
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }

        Card(Modifier.fillMaxWidth()) {
            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Text("Shared reflections", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                val hasReflections = currentPulse.reflections.mine != null || currentPulse.reflections.partner != null
                if (!hasReflections) {
                    Text(
                        "No reflections have been shared yet.",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                } else {
                    val mineLabel = if (currentPulse.mine?.shareWithPartner == true) {
                        "You (shared)"
                    } else {
                        "You (private until shared)"
                    }
                    PulseReflectionBlock(mineLabel, currentPulse.reflections.mine)
                    PulseReflectionBlock("Partner (shared)", currentPulse.reflections.partner)
                }
            }
        }

        Text("Conversation starters", fontWeight = FontWeight.Bold, fontSize = 17.sp)
        if (currentPulse.conversationStarters.isEmpty()) {
            Card(Modifier.fillMaxWidth()) {
                Text(
                    "No conversation starters yet.",
                    modifier = Modifier.padding(14.dp),
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        } else {
            currentPulse.conversationStarters.forEach { starter ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text(starter.title, fontWeight = FontWeight.SemiBold)
                        if (starter.description.isNotBlank()) Text(starter.description, fontSize = 13.sp)
                        val metadata = listOf(starter.category, starter.priority?.takeIf { it.isNotBlank() }?.let { "Priority $it" })
                            .filterNotNull()
                            .filter { it.isNotBlank() }
                            .joinToString(" · ")
                        if (metadata.isNotBlank()) {
                            Text(metadata, fontSize = 11.sp, color = MaterialTheme.colorScheme.primary)
                        }
                    }
                }
            }
        }

        Text("Couple actions", fontWeight = FontWeight.Bold, fontSize = 17.sp)
        if (currentPulse.actions.isEmpty()) {
            Card(Modifier.fillMaxWidth()) {
                Text(
                    "No actions yet.",
                    modifier = Modifier.padding(14.dp),
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        } else {
            currentPulse.actions.forEach { action ->
                val completed = action.status == "completed"
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.Top) {
                        Checkbox(
                            checked = completed,
                            onCheckedChange = { checked ->
                                val nextStatus = if (checked) "completed" else "open"
                                scope.launch { onAction(action.id, nextStatus) }
                            },
                            enabled = !readOnly && updatingActionId == null
                        )
                        Column(
                            Modifier.weight(1f),
                            verticalArrangement = Arrangement.spacedBy(4.dp)
                        ) {
                            Text(action.title, fontWeight = FontWeight.SemiBold)
                            if (action.description.isNotBlank()) Text(action.description, fontSize = 13.sp)
                            val owner = pulseActionOwner(action.assignedTo)
                            Text(
                                listOf(action.category, owner).filter { it.isNotBlank() }.joinToString(" · "),
                                fontSize = 11.sp,
                                color = MaterialTheme.colorScheme.primary
                            )
                            if (completed && !action.completedAt.isNullOrBlank()) {
                                Text("Completed ${action.completedAt}", fontSize = 11.sp)
                            }
                            if (updatingActionId == action.id) {
                                CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                            }
                        }
                    }
                }
            }
        }

        Text("Weekly history", fontWeight = FontWeight.Bold, fontSize = 17.sp)
        if (currentPulse.history.isEmpty()) {
            Card(Modifier.fillMaxWidth()) {
                Text(
                    "No pulse history yet.",
                    modifier = Modifier.padding(14.dp),
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        } else {
            currentPulse.history.forEach { history ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                        Text(history.period, fontWeight = FontWeight.SemiBold)
                        Text(
                            "Score ${formatPulseNumber(history.score)} · ${history.participantCount} participant${if (history.participantCount == 1) "" else "s"}",
                            fontSize = 13.sp
                        )
                        if (history.createdAt.isNotBlank()) {
                            Text(history.createdAt, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun PulseDimensionCard(
    label: String,
    dimension: CouplePulseDimensionDto,
    modifier: Modifier = Modifier
) {
    Card(modifier = modifier) {
        Column(Modifier.padding(12.dp), verticalArrangement = Arrangement.spacedBy(3.dp)) {
            Text(label, fontWeight = FontWeight.SemiBold)
            Text("You: ${formatPulseNumber(dimension.mine)}", fontSize = 13.sp)
            Text("Partner: ${formatPulseNumber(dimension.partner)}", fontSize = 13.sp)
            Text("Average: ${formatPulseNumber(dimension.average)}", fontSize = 12.sp)
            Text("Gap: ${formatPulseNumber(dimension.gap)}", fontSize = 12.sp)
        }
    }
}

@Composable
private fun PulseReflectionBlock(label: String, reflection: CouplePulseReflectionDto?) {
    Column(verticalArrangement = Arrangement.spacedBy(3.dp)) {
        Text(label, fontWeight = FontWeight.SemiBold)
        if (reflection == null) {
            Text("Not shared", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        } else {
            Text(
                "Gratitude: ${reflection.gratitude.ifBlank { "—" }}",
                fontSize = 13.sp
            )
            Text(
                "Concern: ${reflection.concern.ifBlank { "—" }}",
                fontSize = 13.sp
            )
        }
    }
}

@Composable
private fun PulseCheckInForm(
    pulse: CouplePulseResponse,
    readOnly: Boolean,
    submitting: Boolean,
    onSubmit: suspend (CreateCouplePulseRequest) -> Unit
) {
    val scope = rememberCoroutineScope()
    val stateKey = "${pulse.period}:${pulse.mine?.id.orEmpty()}:${pulse.mine?.updatedAt.orEmpty()}"
    var connection by remember(stateKey) { mutableStateOf(pulse.mine?.connection?.roundToInt()) }
    var communication by remember(stateKey) { mutableStateOf(pulse.mine?.communication?.roundToInt()) }
    var trust by remember(stateKey) { mutableStateOf(pulse.mine?.trust?.roundToInt()) }
    var support by remember(stateKey) { mutableStateOf(pulse.mine?.support?.roundToInt()) }
    var funValue by remember(stateKey) { mutableStateOf(pulse.mine?.funValue?.roundToInt()) }
    var growth by remember(stateKey) { mutableStateOf(pulse.mine?.growth?.roundToInt()) }
    var gratitude by remember(stateKey) { mutableStateOf(pulse.mine?.gratitude.orEmpty()) }
    var concern by remember(stateKey) { mutableStateOf(pulse.mine?.concern.orEmpty()) }
    var privateNote by remember(stateKey) { mutableStateOf("") }
    var shareWithPartner by remember(stateKey) { mutableStateOf(pulse.mine?.shareWithPartner == true) }
    var formError by remember(stateKey) { mutableStateOf<String?>(null) }

    val editable = pulse.status == "needs_input" && !readOnly

    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Weekly check-in", fontWeight = FontWeight.Bold, fontSize = 17.sp)
            if (!editable) {
                Text(
                    if (pulse.status == "waiting_partner") {
                        "Waiting for partner — this check-in is read-only for the current period."
                    } else {
                        "This check-in is read-only for the current period."
                    },
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            } else {
                Text(
                    "Rate each dimension from 1 (needs attention) to 5 (thriving).",
                    fontSize = 13.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )

                PulseScorePicker("Connection", connection, editable) { connection = it }
                PulseScorePicker("Communication", communication, editable) { communication = it }
                PulseScorePicker("Trust", trust, editable) { trust = it }
                PulseScorePicker("Support", support, editable) { support = it }
                PulseScorePicker("Fun", funValue, editable) { funValue = it }
                PulseScorePicker("Growth", growth, editable) { growth = it }

                OutlinedTextField(
                    value = gratitude,
                    onValueChange = { gratitude = it },
                    label = { Text("What are you grateful for?") },
                    modifier = Modifier.fillMaxWidth(),
                    minLines = 2,
                    enabled = editable
                )
                OutlinedTextField(
                    value = concern,
                    onValueChange = { concern = it },
                    label = { Text("What would you like support with?") },
                    modifier = Modifier.fillMaxWidth(),
                    minLines = 2,
                    enabled = editable
                )
                OutlinedTextField(
                    value = privateNote,
                    onValueChange = { privateNote = it },
                    label = { Text("Private note (only you can see this)") },
                    modifier = Modifier.fillMaxWidth(),
                    minLines = 2,
                    enabled = editable
                )

                Row(
                    Modifier.fillMaxWidth(),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(Modifier.weight(1f)) {
                        Text("Share with partner", fontWeight = FontWeight.SemiBold)
                        Text(
                            if (shareWithPartner) {
                                "Your ratings and reflections will be shared when you submit."
                            } else {
                                "Your ratings and reflections will stay private."
                            },
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                    Switch(
                        checked = shareWithPartner,
                        onCheckedChange = { shareWithPartner = it },
                        enabled = editable
                    )
                }

                formError?.let {
                    Text(it, color = MaterialTheme.colorScheme.error, fontSize = 13.sp)
                }

                Button(
                    onClick = {
                        formError = null
                        val connectionValue = connection
                        val communicationValue = communication
                        val trustValue = trust
                        val supportValue = support
                        val funScore = funValue
                        val growthValue = growth
                        if (
                            connectionValue == null || communicationValue == null || trustValue == null ||
                            supportValue == null || funScore == null || growthValue == null
                        ) {
                            formError = "Rate all six dimensions before submitting."
                        } else {
                            val request = CreateCouplePulseRequest(
                                connection = connectionValue,
                                communication = communicationValue,
                                trust = trustValue,
                                support = supportValue,
                                funValue = funScore,
                                growth = growthValue,
                                gratitude = gratitude.trim(),
                                concern = concern.trim(),
                                privateNote = privateNote.trim(),
                                shareWithPartner = shareWithPartner
                            )
                            scope.launch { onSubmit(request) }
                        }
                    },
                    enabled = editable && !submitting,
                    modifier = Modifier.fillMaxWidth()
                ) {
                    if (submitting) {
                        CircularProgressIndicator(Modifier.size(18.dp), strokeWidth = 2.dp)
                        Spacer(Modifier.width(8.dp))
                        Text("Saving…")
                    } else {
                        Text(if (shareWithPartner) "Share & submit check-in" else "Save private check-in")
                    }
                }
            }
        }
    }
}

@Composable
private fun PulseScorePicker(
    label: String,
    score: Int?,
    enabled: Boolean,
    onScoreChange: (Int) -> Unit
) {
    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
        Text(
            "$label${score?.let { ": $it / 5" } ?: ": not rated"}",
            fontWeight = FontWeight.Medium
        )
        @OptIn(ExperimentalLayoutApi::class)
        FlowRow(
            Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp)
        ) {
            (1..5).forEach { value ->
                FilterChip(
                    selected = score == value,
                    onClick = { onScoreChange(value) },
                    enabled = enabled,
                    label = { Text(value.toString(), maxLines = 1) }
                )
            }
        }
    }
}

private fun formatPulseNumber(value: Double?): String {
    if (value == null) return "—"
    val rounded = (value * 10).roundToInt() / 10.0
    return if (rounded % 1.0 == 0.0) rounded.toInt().toString() else rounded.toString()
}

private fun pulseActionOwner(assignedTo: String?): String = when (assignedTo?.lowercase()) {
    "me", "mine", "self" -> "You"
    "partner" -> "Partner"
    "both", "shared" -> "Both"
    else -> assignedTo.orEmpty()
}

@Composable
private fun CoupleDateField(label: String, value: String, onPick: (String) -> Unit) {
    val context = LocalContext.current
    OutlinedButton(onClick = {
        val date = runCatching { LocalDate.parse(value) }.getOrElse { LocalDate.now() }
        DatePickerDialog(context, { _, year, month, day ->
            onPick(LocalDate.of(year, month + 1, day).toString())
        }, date.year, date.monthValue - 1, date.dayOfMonth).show()
    }) {
        Icon(Icons.Filled.CalendarMonth, null, modifier = Modifier.size(16.dp))
        Spacer(Modifier.width(6.dp))
        Text(if (value.isBlank()) label else "$label · $value")
    }
}

private fun coupleThemeColors(theme: String): List<Color> = when (theme) {
    "sunset" -> listOf(Color(0xFF733629), Color(0xFF893B4E), Color(0xFF9A4F4F))
    "ocean" -> listOf(Color(0xFF0B405F), Color(0xFF185B77), Color(0xFF444884))
    "forest" -> listOf(Color(0xFF103F3C), Color(0xFF296252), Color(0xFF245468))
    "midnight" -> listOf(Color(0xFF202444), Color(0xFF393160), Color(0xFF38284D))
    "lavender" -> listOf(Color(0xFF483479), Color(0xFF644689), Color(0xFF785184))
    else -> listOf(MeetzoInk, MeetzoPlum, MeetzoRoyalDark)
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun CoupleRankingsScreen(onBack: () -> Unit, onOpenProfile: (String) -> Unit) {
    val vm: SocialViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var ranking by remember { mutableStateOf<CoupleRankingResponse?>(null) }
    var spaces by remember { mutableStateOf<List<CoupleSpaceDto>>(emptyList()) }
    var period by remember { mutableStateOf("week") }
    var selectedCountry by remember { mutableStateOf("") }
    var page by remember { mutableIntStateOf(1) }
    var loadingJob by remember { mutableStateOf<Job?>(null) }
    var loading by remember { mutableStateOf(true) }
    var error by remember { mutableStateOf<String?>(null) }
    var showRulesDialog by remember { mutableStateOf(false) }
    var selectedCoupleForProfile by remember { mutableStateOf<CoupleRankingEntryDto?>(null) }

    fun load(p: String = period, c: String = selectedCountry, nextPage: Int = page) {
        loadingJob?.cancel()
        page = nextPage
        loadingJob = scope.launch {
            loading = ranking == null
            error = null
            vm.getSpaces().onSuccess { res -> spaces = res.filter { it.status == "active" } }
            vm.getCoupleRanking(p, c, page)
                .onSuccess { ranking = it }
                .onFailure { error = it.message ?: "Failed to load couple rankings" }
            loading = false
        }
    }

    LaunchedEffect(Unit) { load() }

    val activeSpace = spaces.firstOrNull()
    val joined = activeSpace != null && (ranking?.joined?.contains(activeSpace.id) == true || ranking?.optedIn == true)
    val sharing = activeSpace != null && ranking?.sharing?.contains(activeSpace.id) == true
    val entries = ranking?.allEntries.orEmpty()
    val ownEntry = entries.firstOrNull { it.own }
    val podiumEntries = if (page == 1 && entries.size >= 2) entries.take(3) else emptyList()
    val listEntries = if (podiumEntries.isNotEmpty()) entries.drop(3) else entries

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Couple Rankings", fontWeight = FontWeight.Bold, maxLines = 1, overflow = TextOverflow.Ellipsis) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = {
                    IconButton(onClick = { showRulesDialog = true }) {
                        Icon(Icons.AutoMirrored.Filled.HelpOutline, "How points work")
                    }
                    IconButton(onClick = { load() }) { Icon(Icons.Filled.Refresh, "Refresh") }
                }
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            error?.let { err ->
                item { PremiumNoticeBanner(message = err, isError = true, onDismiss = { error = null }) }
            }

            if (activeSpace != null) {
                item {
                    Surface(
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(16.dp),
                        color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.55f)
                    ) {
                        Column(
                            modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                            verticalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                val ownP1 = ownEntry?.profiles?.getOrNull(0)
                                val ownP2 = ownEntry?.profiles?.getOrNull(1)
                                if (ownP1 != null || ownP2 != null) {
                                    Box(Modifier.width(52.dp), contentAlignment = Alignment.CenterStart) {
                                        Box(Modifier.align(Alignment.CenterStart)) {
                                            MeetzoUserAvatar(photoUrl = ownP1?.photo, name = ownP1?.name ?: activeSpace.title, size = 32.dp)
                                        }
                                        if (ownP2 != null) {
                                            Box(Modifier.align(Alignment.CenterEnd)) {
                                                MeetzoUserAvatar(photoUrl = ownP2.photo, name = ownP2.name, size = 32.dp)
                                            }
                                        }
                                    }
                                } else {
                                    MeetzoUserAvatar(photoUrl = activeSpace.partner?.photo, name = activeSpace.partner?.name ?: activeSpace.title, size = 36.dp)
                                }
                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    Text(
                                        activeSpace.title.ifBlank { activeSpace.partner?.name ?: "Your Couple Space" },
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 14.sp,
                                        maxLines = 1,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                    Text(
                                        if (joined) (if (sharing) "Ranked · Profiles public" else "Ranked · Anonymous") else "Opted out of rankings",
                                        fontSize = 11.sp,
                                        color = MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                                ownEntry?.let { mine ->
                                    Surface(color = MeetzoGoldLight, shape = RoundedCornerShape(999.dp)) {
                                        Text(
                                            "#${mine.rank} · ${mine.score} pts",
                                            fontSize = 11.sp,
                                            fontWeight = FontWeight.ExtraBold,
                                            color = MeetzoGoldDark,
                                            modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                        )
                                    }
                                }
                            }
                            Row(
                                horizontalArrangement = Arrangement.spacedBy(8.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                if (joined) {
                                    FilterChip(
                                        selected = sharing,
                                        onClick = {
                                            scope.launch {
                                                vm.updateRankingOptIn(activeSpace.id, true, !sharing)
                                                    .onSuccess { load() }
                                                    .onFailure { error = it.message ?: "Failed to update sharing" }
                                            }
                                        },
                                        label = { Text(if (sharing) "Public Profile" else "Private (Anonymous)", fontSize = 12.sp) }
                                    )
                                }
                                FilterChip(
                                    selected = joined,
                                    onClick = {
                                        scope.launch {
                                            vm.updateRankingOptIn(activeSpace.id, !joined, sharing)
                                                .onSuccess { load() }
                                                .onFailure { error = it.message ?: "Failed to update opt-in" }
                                        }
                                    },
                                    label = { Text(if (joined) "Joined Leaderboard" else "Join Leaderboard", fontSize = 12.sp) }
                                )
                            }
                        }
                    }
                }
            }

            item {
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    listOf("week" to "7d", "month" to "30d", "year" to "1y").forEach { (key, label) ->
                        FilterChip(
                            selected = period == key,
                            onClick = { period = key; load(key, selectedCountry, 1) },
                            label = { Text(label, fontSize = 12.sp) }
                        )
                    }
                    ranking?.countries.orEmpty().take(5).forEach { country ->
                        FilterChip(
                            selected = selectedCountry == country,
                            onClick = {
                                val next = if (selectedCountry == country) "" else country
                                selectedCountry = next
                                load(period, next, 1)
                            },
                            label = { Text(country, fontSize = 12.sp) }
                        )
                    }
                    Text(
                        "· ${ranking?.total ?: entries.size} couples",
                        fontSize = 11.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = MaterialTheme.colorScheme.onSurfaceVariant,
                        modifier = Modifier.padding(start = 4.dp)
                    )
                }
            }

            if (loading && ranking == null) {
                item { Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) { CircularProgressIndicator() } }
            } else if (entries.isEmpty()) {
                item {
                    PremiumEmptyState(
                        icon = Icons.Filled.Leaderboard,
                        title = "No Couple Entries Yet",
                        subtitle = "Active couples who opt in will appear here."
                    )
                }
            } else {
                if (podiumEntries.isNotEmpty()) {
                    item {
                        MetallicLeaderboardPodium(
                            entries = podiumEntries.map { e ->
                                val p1 = e.profiles.getOrNull(0)
                                val p2 = e.profiles.getOrNull(1)
                                PodiumEntry(
                                    rank = e.rank.coerceAtLeast(1),
                                    title = e.displayTitle,
                                    subtitle = if (e.daysTogether > 0) "${e.daysTogether}d together" else e.countries.firstOrNull().orEmpty(),
                                    metric = "${e.score} pts",
                                    isOwn = e.own,
                                    uid = p1?.uid.orEmpty(),
                                    avatarUrl = p1?.photo,
                                    secondaryUid = p2?.uid.orEmpty(),
                                    secondaryAvatarUrl = p2?.photo,
                                    tier = e.tier
                                )
                            },
                            onEntryClick = { pod ->
                                val clicked = podiumEntries.firstOrNull { it.rank == pod.rank }
                                if (clicked != null && clicked.profiles.isNotEmpty()) {
                                    if (clicked.profiles.size == 1) onOpenProfile(clicked.profiles.first().uid)
                                    else selectedCoupleForProfile = clicked
                                }
                            }
                        )
                    }
                }
                items(listEntries, key = { "${it.rank}_${it.alias}_${it.title}" }) { entry ->
                    val p1 = entry.profiles.getOrNull(0)
                    val p2 = entry.profiles.getOrNull(1)
                    ElevatedCard(
                        modifier = Modifier
                            .fillMaxWidth()
                            .let { mod ->
                                if (entry.profiles.isNotEmpty()) {
                                    mod.clickable {
                                        if (entry.profiles.size == 1) onOpenProfile(entry.profiles.first().uid)
                                        else selectedCoupleForProfile = entry
                                    }
                                } else mod
                            },
                        shape = RoundedCornerShape(14.dp)
                    ) {
                        Row(
                            modifier = Modifier.padding(horizontal = 12.dp, vertical = 10.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(10.dp)
                        ) {
                            MetallicRankBadge(entry.rank, size = 30.dp)
                            if (p1 != null || p2 != null) {
                                Box(Modifier.width(58.dp), contentAlignment = Alignment.CenterStart) {
                                    Box(Modifier.align(Alignment.CenterStart)) {
                                        MeetzoUserAvatar(
                                            photoUrl = p1?.photo,
                                            name = p1?.name ?: entry.displayTitle,
                                            size = 34.dp,
                                            onClick = p1?.uid?.takeIf { it.isNotBlank() }?.let { uid -> { onOpenProfile(uid) } }
                                        )
                                    }
                                    if (p2 != null) {
                                        Box(Modifier.align(Alignment.CenterEnd)) {
                                            MeetzoUserAvatar(
                                                photoUrl = p2.photo,
                                                name = p2.name,
                                                size = 34.dp,
                                                onClick = p2.uid.takeIf { it.isNotBlank() }?.let { uid -> { onOpenProfile(uid) } }
                                            )
                                        }
                                    }
                                }
                            } else {
                                MeetzoUserAvatar(photoUrl = null, name = entry.displayTitle, size = 34.dp)
                            }
                            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(
                                        entry.displayTitle,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 14.sp,
                                        maxLines = 1,
                                        modifier = Modifier.weight(1f, fill = false)
                                    )
                                    if (entry.profiles.any { it.verified }) {
                                        Icon(Icons.Filled.Verified, contentDescription = "Verified", tint = Color(0xFF0284C7), modifier = Modifier.size(14.dp))
                                    }
                                }
                                val meta = buildList {
                                    if (entry.tier.isNotBlank()) add(entry.tier)
                                    if (entry.own) add("You")
                                    if (entry.daysTogether > 0) add("🔥 ${entry.daysTogether}d")
                                    if (entry.loyaltyIndex > 0) add("${entry.loyaltyIndex}%")
                                    if (entry.countries.isNotEmpty()) add(entry.countries.joinToString(", "))
                                }.joinToString(" · ")
                                if (meta.isNotBlank()) {
                                    Text(meta, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 1)
                                }
                            }
                            Surface(color = MeetzoGoldLight, shape = RoundedCornerShape(999.dp)) {
                                Text(
                                    "${entry.score} pts",
                                    fontWeight = FontWeight.ExtraBold,
                                    fontSize = 12.sp,
                                    color = MeetzoGoldDark,
                                    modifier = Modifier.padding(horizontal = 9.dp, vertical = 4.dp)
                                )
                            }
                        }
                    }
                }
            }
            val totalPages = ((ranking?.total ?: 0) + 24) / 25
            if (totalPages > 1) item {
                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                    TextButton(onClick = { load(nextPage = page - 1) }, enabled = page > 1) { Text("Previous") }
                    Text("$page / $totalPages")
                    TextButton(onClick = { load(nextPage = page + 1) }, enabled = page < totalPages) { Text("Next") }
                }
            }
        }
    }

    if (showRulesDialog) {
        AlertDialog(
            onDismissRequest = { showRulesDialog = false },
            title = { Text("How Couple Ranking Works") },
            text = {
                Text(
                    "Both partners opt in. Your Couple Space starts at 10 points, gains +1 on days you both chat in your Couple Space, and deducts points for outside matches, new friend links, or outside chats. Only on-Meetzo activity counts.",
                    fontSize = 13.sp
                )
            },
            confirmButton = { TextButton(onClick = { showRulesDialog = false }) { Text("Got it") } }
        )
    }

    selectedCoupleForProfile?.let { couple ->
        AlertDialog(
            onDismissRequest = { selectedCoupleForProfile = null },
            title = { Text("View Partner Profile") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    couple.profiles.filter { it.uid.isNotBlank() }.forEach { member ->
                        Surface(
                            modifier = Modifier.fillMaxWidth().clickable {
                                selectedCoupleForProfile = null
                                onOpenProfile(member.uid)
                            },
                            shape = RoundedCornerShape(12.dp),
                            color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.5f)
                        ) {
                            Row(Modifier.padding(10.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                MeetzoUserAvatar(photoUrl = member.photo, name = member.name, size = 38.dp)
                                Column(Modifier.weight(1f)) {
                                    Text(member.name.ifBlank { "Meetzo Member" }, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                    Text("Tap to open profile", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Icon(Icons.Filled.ChevronRight, null)
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { selectedCoupleForProfile = null }) { Text("Close") } }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MeetupConciergeScreen(onBack: () -> Unit) {
    val vm: SocialViewModel = hiltViewModel()
    val matchVm: MatchViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var tab by remember { mutableIntStateOf(0) } // 0 Plans, 1 Venues, 2 Availability
    var proposals by remember { mutableStateOf<List<MeetupProposalDto>>(emptyList()) }
    var venues by remember { mutableStateOf<List<MeetupVenueDto>>(emptyList()) }
    var windows by remember { mutableStateOf<List<AvailabilityWindowDto>>(emptyList()) }
    var stats by remember { mutableStateOf<MeetupStatsDto?>(null) }
    var showPropose by remember { mutableStateOf(false) }

    fun loadAll() {
        scope.launch {
            matchVm.loadMatches()
            vm.getProposals().onSuccess { proposals = it }
            vm.getVenues().onSuccess { venues = it }
            vm.getAvailability().onSuccess { windows = it }
            vm.getMeetupStats().onSuccess { stats = it }
        }
    }

    LaunchedEffect(Unit) { loadAll() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Dates & Meetup Concierge") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = { IconButton(onClick = { showPropose = true }) { Icon(Icons.Filled.Add, "Propose Date") } }
            )
        }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            TabRow(selectedTabIndex = tab) {
                listOf("Proposals", "Venues", "Availability").forEachIndexed { i, title ->
                    Tab(selected = tab == i, onClick = { tab = i }, text = { Text(title) })
                }
            }
            when (tab) {
                0 -> LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    stats?.let { s ->
                        item {
                            Text("Total Dates: ${s.total} · Favorite Venues: ${s.favoriteVenues}", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                    if (proposals.isEmpty()) item { Text("No date proposals yet. Tap + to propose one!") }
                    items(proposals, key = { it.id }) { p ->
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("${p.activity.replaceFirstChar { it.uppercase() }} with ${p.counterpartName}", fontWeight = FontWeight.Bold)
                                Text("${p.venue.label} · ${p.scheduledAt}", fontSize = 13.sp)
                                Text("Status: ${p.status}", fontSize = 12.sp, color = MaterialTheme.colorScheme.primary)
                                if (p.status == "pending") {
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        if (p.role == "recipient") {
                                            Button(onClick = { scope.launch { vm.actOnProposal(p.id, "accept"); loadAll() } }) { Text("Accept") }
                                            OutlinedButton(onClick = { scope.launch { vm.actOnProposal(p.id, "decline"); loadAll() } }) { Text("Decline") }
                                        } else {
                                            OutlinedButton(onClick = { scope.launch { vm.actOnProposal(p.id, "cancel"); loadAll() } }) { Text("Cancel") }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
                1 -> LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(venues, key = { it.id }) { v ->
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp)) {
                                Text(v.name, fontWeight = FontWeight.Bold)
                                Text("${v.category} · ${v.address}, ${v.city}", fontSize = 13.sp)
                                if (v.description.isNotBlank()) Text(v.description, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
                else -> LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    item {
                        Button(onClick = {
                            scope.launch {
                                val next = windows + AvailabilityWindowDto(weekday = 6, startMinute = 18 * 60, endMinute = 21 * 60)
                                vm.saveAvailability(next).onSuccess { windows = it }
                            }
                        }, modifier = Modifier.fillMaxWidth()) { Text("Add Saturday Evening Window (18:00–21:00)") }
                    }
                    items(windows) { w ->
                        Card(Modifier.fillMaxWidth()) {
                            Text("Day ${w.weekday}: ${w.startMinute / 60}:00 – ${w.endMinute / 60}:00 (${w.timezone})", modifier = Modifier.padding(14.dp))
                        }
                    }
                }
            }
        }
    }

    if (showPropose) {
        val matches = matchVm.matches.value.orEmpty()
        var matchId by remember { mutableStateOf(matches.firstOrNull()?.id.orEmpty()) }
        var venueLabel by remember { mutableStateOf("") }
        var activity by remember { mutableStateOf("coffee") }
        AlertDialog(
            onDismissRequest = { showPropose = false },
            title = { Text("Propose a Date") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = matchId, onValueChange = { matchId = it }, label = { Text("Match ID") })
                    OutlinedTextField(value = activity, onValueChange = { activity = it }, label = { Text("Activity (coffee/meal/walk)") })
                    OutlinedTextField(value = venueLabel, onValueChange = { venueLabel = it }, label = { Text("Venue name") })
                }
            },
            confirmButton = {
                Button(onClick = {
                    val whenIso = java.time.Instant.now().plusSeconds(86_400).toString()
                    scope.launch {
                        vm.createProposal(CreateMeetupProposalRequest(matchId = matchId.trim(), scheduledAt = whenIso, activity = activity.trim(), venueLabel = venueLabel.trim()))
                        showPropose = false
                        loadAll()
                    }
                }, enabled = matchId.isNotBlank() && venueLabel.isNotBlank()) { Text("Send Proposal") }
            },
            dismissButton = { TextButton(onClick = { showPropose = false }) { Text("Cancel") } }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EventsScreen(onBack: () -> Unit) {
    val vm: SocialViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var events by remember { mutableStateOf<List<EventDto>>(emptyList()) }
    var communityEvents by remember { mutableStateOf<List<EventDto>>(emptyList()) }
    var notice by remember { mutableStateOf<String?>(null) }
    var showCreate by remember { mutableStateOf(false) }
    var checkinEvent by remember { mutableStateOf<EventDto?>(null) }
    var checkinToken by remember { mutableStateOf("") }

    fun loadAll() {
        scope.launch {
            vm.getEvents().onSuccess { events = it }
            vm.discoverCommunityEvents().onSuccess { communityEvents = it }
        }
    }

    LaunchedEffect(Unit) { loadAll() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Events & Speed Dating") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = { IconButton(onClick = { showCreate = true }) { Icon(Icons.Filled.Add, "Create Event") } }
            )
        }
    ) { padding ->
        LazyColumn(modifier = Modifier.fillMaxSize().padding(padding), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            notice?.let { n -> item { Text(n, color = MaterialTheme.colorScheme.primary) } }
            item {
                Button(onClick = {
                    scope.launch {
                        vm.createSpeedDating("Weekend Mixer").onSuccess { notice = "Speed dating session ready: ${it?.title}" }
                    }
                }, modifier = Modifier.fillMaxWidth()) { Text("Quick Start Speed Dating Mixer") }
            }
            // The two lists come from different backends with different
            // contracts: community events RSVP via /community/events/:id/rsvp
            // and check in with a host-issued token, while general Meetzo
            // events only support location check-in (no RSVP endpoint).
            // Tag each row with its source so actions hit the right API —
            // previously every row got community RSVP + location check-in.
            val combined = (communityEvents.map { it to true } + events.map { it to false }).distinctBy { it.first.id }
            if (combined.isEmpty()) item { Text("No upcoming events found.") }
            items(combined, key = { it.first.id }) { (ev, isCommunity) ->
                val joined = ev.myRsvp == "going" || ev.myRsvp == "waitlisted" || ev.myRsvp == "checked_in"
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(ev.title, fontWeight = FontWeight.Bold, fontSize = 16.sp)
                        Text("${if (isCommunity) "Community" else "Meetzo"} · ${ev.location} · ${ev.startsAt}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        if (ev.description.isNotBlank()) Text(ev.description, fontSize = 13.sp)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            if (isCommunity) {
                                Button(onClick = {
                                    scope.launch {
                                        vm.rsvpCommunityEvent(ev.id, if (joined) "cancel" else "going")
                                            .onSuccess {
                                                notice = if (joined) "RSVP cancelled" else "RSVP Going!"
                                                loadAll()
                                            }
                                            .onFailure { notice = it.message ?: "Could not update RSVP" }
                                    }
                                }) { Text(if (joined) "Cancel RSVP" else "RSVP Going") }
                            }
                            OutlinedButton(onClick = {
                                if (isCommunity) {
                                    checkinToken = ""
                                    checkinEvent = ev
                                } else {
                                    scope.launch {
                                        vm.checkinToEvent(ev.id, ev.location)
                                            .onSuccess { notice = "Checked in!" }
                                            .onFailure { notice = it.message ?: "Check-in failed" }
                                    }
                                }
                            }) { Text("Check In") }
                        }
                    }
                }
            }
        }
    }

    if (showCreate) {
        var title by remember { mutableStateOf("") }
        var desc by remember { mutableStateOf("") }
        var loc by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showCreate = false },
            title = { Text("Create Community Event") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Title") })
                    OutlinedTextField(value = desc, onValueChange = { desc = it }, label = { Text("Description") })
                    OutlinedTextField(value = loc, onValueChange = { loc = it }, label = { Text("Location / City") })
                }
            },
            confirmButton = {
                Button(onClick = {
                    val start = java.time.Instant.now().plusSeconds(172_800).toString()
                    scope.launch {
                        vm.createCommunityEvent(CreateCommunityEventRequest(title.trim(), desc.trim(), "social", loc.trim(), loc.trim(), start))
                            .onSuccess {
                                showCreate = false
                                notice = "Event created"
                                loadAll()
                            }
                            .onFailure { notice = it.message ?: "Could not create event" }
                    }
                }, enabled = title.isNotBlank() && loc.isNotBlank()) { Text("Create") }
            },
            dismissButton = { TextButton(onClick = { showCreate = false }) { Text("Cancel") } }
        )
    }

    checkinEvent?.let { ev ->
        AlertDialog(
            onDismissRequest = { checkinEvent = null },
            title = { Text("Check in to ${ev.title}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("Enter the check-in code shown by the host (QR code at the venue).")
                    OutlinedTextField(value = checkinToken, onValueChange = { checkinToken = it.trim() }, label = { Text("Check-in code") }, singleLine = true)
                }
            },
            confirmButton = {
                Button(onClick = {
                    scope.launch {
                        vm.checkinCommunityEvent(ev.id, checkinToken.trim())
                            .onSuccess {
                                notice = "Checked in to ${ev.title}!"
                                checkinEvent = null
                                loadAll()
                            }
                            .onFailure { notice = it.message ?: "Check-in failed" }
                    }
                }, enabled = checkinToken.isNotBlank()) { Text("Check In") }
            },
            dismissButton = { TextButton(onClick = { checkinEvent = null }) { Text("Cancel") } }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun CommunityScreen(onBack: () -> Unit) {
    val vm: SocialViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var tab by remember { mutableIntStateOf(0) } // 0 Feed, 1 Circles, 2 Challenges
    var posts by remember { mutableStateOf<List<CommunityPostDto>>(emptyList()) }
    var communities by remember { mutableStateOf<List<CommunityDto>>(emptyList()) }
    var challenges by remember { mutableStateOf<List<CommunityChallengeDto>>(emptyList()) }
    var showCreatePost by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }

    fun loadAll() {
        scope.launch {
            vm.getCommunityFeed().onSuccess { posts = it }
            vm.getCommunities().onSuccess { communities = it }
            vm.getCommunityChallenges().onSuccess { challenges = it }
        }
    }

    LaunchedEffect(Unit) { loadAll() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Community & Circles") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = { IconButton(onClick = { showCreatePost = true }) { Icon(Icons.Filled.Add, "New Post") } }
            )
        }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            TabRow(selectedTabIndex = tab) {
                listOf("Feed", "Circles", "Challenges").forEachIndexed { i, title ->
                    Tab(selected = tab == i, onClick = { tab = i }, text = { Text(title) })
                }
            }
            notice?.let { Text(it, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(horizontal = 16.dp, vertical = 4.dp)) }
            when (tab) {
                0 -> LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(posts, key = { it.id }) { post ->
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                if (post.title.isNotBlank()) Text(post.title, fontWeight = FontWeight.Bold)
                                Text(post.content, fontSize = 14.sp)
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    TextButton(onClick = { scope.launch { vm.likeCommunityPost(post.id); loadAll() } }) {
                                        Icon(Icons.Filled.ThumbUp, null, modifier = Modifier.size(16.dp))
                                        Spacer(Modifier.width(4.dp))
                                        Text("${post.displayLikes}")
                                    }
                                    post.authorName?.let { Text("by $it", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                                }
                            }
                        }
                    }
                }
                1 -> LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(communities, key = { it.id }) { c ->
                        Card(Modifier.fillMaxWidth()) {
                            Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(c.name, fontWeight = FontWeight.Bold)
                                    Text(c.description, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Text("${c.memberCount} members", fontSize = 11.sp)
                                }
                                Button(onClick = {
                                    scope.launch {
                                        if (c.joined) vm.leaveCommunity(c.id) else vm.joinCommunity(c.id)
                                        loadAll()
                                    }
                                }) { Text(if (c.joined) "Leave" else "Join") }
                            }
                        }
                    }
                }
                else -> LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(challenges, key = { it.id }) { ch ->
                        Card(Modifier.fillMaxWidth()) {
                            Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text(ch.title, fontWeight = FontWeight.Bold)
                                    Text(ch.description, fontSize = 13.sp)
                                }
                                if (!ch.joined) {
                                    Button(onClick = { scope.launch { vm.joinCommunityChallenge(ch.id); loadAll() } }) { Text("Join") }
                                } else {
                                    Text("${ch.progress}/${ch.target}", fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    if (showCreatePost) {
        var title by remember { mutableStateOf("") }
        var content by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = { showCreatePost = false },
            title = { Text("Create Community Post") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(value = title, onValueChange = { title = it }, label = { Text("Title") })
                    OutlinedTextField(value = content, onValueChange = { content = it }, label = { Text("Share something...") }, minLines = 3)
                }
            },
            confirmButton = {
                Button(onClick = {
                    scope.launch {
                        vm.createCommunityPost(title.trim(), content.trim())
                            .onSuccess {
                                showCreatePost = false
                                loadAll()
                            }
                            .onFailure { notice = it.message ?: "Could not publish post" }
                    }
                }, enabled = content.isNotBlank()) { Text("Post") }
            },
            dismissButton = { TextButton(onClick = { showCreatePost = false }) { Text("Cancel") } }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MentorshipScreen(onBack: () -> Unit) {
    val vm: SocialViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var mentors by remember { mutableStateOf<List<MentorDto>>(emptyList()) }
    var requests by remember { mutableStateOf<List<MentorshipRequestDto>>(emptyList()) }
    var notice by remember { mutableStateOf<String?>(null) }
    var selectedMentor by remember { mutableStateOf<MentorDto?>(null) }
    var topicInput by remember { mutableStateOf("") }

    fun loadAll() {
        scope.launch {
            vm.getMentors().onSuccess { mentors = it }
            vm.getMentorshipRequests().onSuccess { requests = it }
        }
    }

    LaunchedEffect(Unit) { loadAll() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Mentorship & Experts") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        LazyColumn(modifier = Modifier.fillMaxSize().padding(padding), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            notice?.let { n -> item { Text(n, color = MaterialTheme.colorScheme.primary) } }
            item { Text("Dating & Relationship Mentors", fontWeight = FontWeight.Bold, fontSize = 17.sp) }
            items(mentors, key = { it.uid }) { m ->
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(m.name ?: "Mentor", fontWeight = FontWeight.Bold)
                            Text(m.displayExpertise.joinToString(", "), fontSize = 12.sp, color = MaterialTheme.colorScheme.primary)
                            m.bio?.let { Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        }
                        Button(onClick = {
                            topicInput = ""
                            selectedMentor = m
                        }) { Text("Request") }
                    }
                }
            }
            if (requests.isNotEmpty()) {
                item { Text("Your Requests", fontWeight = FontWeight.Bold, fontSize = 17.sp, modifier = Modifier.padding(top = 8.dp)) }
                items(requests, key = { it.id }) { req ->
                    Card(Modifier.fillMaxWidth()) {
                        Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text(req.mentorName ?: req.mentorUid, modifier = Modifier.weight(1f))
                            Spacer(Modifier.width(8.dp))
                            Text(req.status, color = MaterialTheme.colorScheme.primary)
                        }
                    }
                }
            }
        }
    }

    selectedMentor?.let { mentor ->
        AlertDialog(
            onDismissRequest = { selectedMentor = null },
            title = { Text("Request mentorship") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("What would you like help with? Separate topics with commas.")
                    OutlinedTextField(
                        value = topicInput,
                        onValueChange = { topicInput = it },
                        label = { Text("Topics (e.g. Confidence, Communication)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                }
            },
            confirmButton = {
                Button(onClick = {
                    val topics = topicInput.split(",").map { it.trim() }.filter { it.isNotBlank() }
                    scope.launch {
                        vm.requestMentorship(mentor.uid, topics)
                            .onSuccess {
                                notice = "Mentorship requested!"
                                selectedMentor = null
                                loadAll()
                            }
                            .onFailure { notice = it.message }
                    }
                }, enabled = topicInput.isNotBlank()) { Text("Send request") }
            },
            dismissButton = { TextButton(onClick = { selectedMentor = null }) { Text("Cancel") } }
        )
    }
}
