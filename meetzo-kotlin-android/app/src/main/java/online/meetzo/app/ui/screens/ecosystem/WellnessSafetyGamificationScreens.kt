package online.meetzo.app.ui.screens.ecosystem

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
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
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.*
import online.meetzo.app.ui.components.*
import online.meetzo.app.ui.theme.*
import online.meetzo.app.utils.GeoLocationResult
import online.meetzo.app.utils.LocationHelper
import online.meetzo.app.viewmodel.MatchViewModel
import online.meetzo.app.viewmodel.UserViewModel
import online.meetzo.app.viewmodel.WellnessSafetyViewModel

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun WellnessScreen(onBack: () -> Unit) {
    val vm: WellnessSafetyViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()

    var selectedMood by remember { mutableStateOf("happy") }
    var intensity by remember { mutableIntStateOf(7) }
    var note by remember { mutableStateOf("") }
    var analytics by remember { mutableStateOf<MoodAnalyticsResponse?>(null) }
    var insights by remember { mutableStateOf<List<WellnessInsightDto>>(emptyList()) }
    var health by remember { mutableStateOf<RelationshipHealthResponse?>(null) }
    var breakupTips by remember { mutableStateOf<List<String>>(emptyList()) }
    var notice by remember { mutableStateOf<String?>(null) }

    val moods = listOf(
        "happy" to "😊 Happy",
        "excited" to "🎉 Excited",
        "relaxed" to "🧘 Relaxed",
        "energetic" to "⚡ Energetic",
        "neutral" to "😐 Neutral",
        "tired" to "😪 Tired",
        "anxious" to "😰 Anxious",
        "stressed" to "😣 Stressed",
        "sad" to "😢 Sad"
    )

    fun reload() {
        scope.launch {
            vm.getMoodAnalytics("weekly").onSuccess { analytics = it }
            vm.getWellnessInsights().onSuccess { insights = it }
            vm.getRelationshipHealth().onSuccess { health = it }
            vm.getBreakupSupport().onSuccess { breakupTips = it.tips }
        }
    }

    LaunchedEffect(Unit) { reload() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Wellness & Mood") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            notice?.let { n -> item { Text(n, color = MaterialTheme.colorScheme.primary) } }
            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("How are you feeling today?", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            moods.forEach { (key, label) ->
                                FilterChip(selected = selectedMood == key, onClick = { selectedMood = key }, label = { Text(label, fontSize = 12.sp) })
                            }
                        }
                        Text("Intensity: $intensity / 10", fontSize = 13.sp)
                        MeetzoSlider(value = intensity.toFloat(), onValueChange = { intensity = it.toInt() }, valueRange = 1f..10f)
                        OutlinedTextField(value = note, onValueChange = { note = it }, label = { Text("Journal note (optional)") }, modifier = Modifier.fillMaxWidth())
                        Button(onClick = {
                            scope.launch {
                                vm.submitMood(selectedMood, intensity, note.trim().ifBlank { null }).onSuccess {
                                    note = ""
                                    notice = "Mood check-in saved!"
                                    reload()
                                }
                            }
                        }, modifier = Modifier.fillMaxWidth()) { Text("Log Mood Check-in") }
                    }
                }
            }

            analytics?.let { a ->
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("Weekly Mood Summary", fontWeight = FontWeight.Bold)
                            Text("Check-ins: ${a.totalCheckins} · Streak: ${a.streak} days · Trend: ${a.trend}")
                            Text("Average Intensity: ${"%.1f".format(a.avgIntensity)}/10", fontSize = 13.sp)
                        }
                    }
                }
            }

            health?.let { h ->
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("Relationship Health Score: ${h.score}", fontWeight = FontWeight.Bold)
                            if (h.summary.isNotBlank()) Text(h.summary, fontSize = 13.sp)
                        }
                    }
                }
            }

            items(insights, key = { it.id }) { ins ->
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(ins.title, fontWeight = FontWeight.SemiBold)
                            Text(ins.description, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        if (!ins.acknowledged) {
                            TextButton(onClick = { scope.launch { vm.acknowledgeWellnessInsight(ins.id); reload() } }) { Text("Got it") }
                        }
                    }
                }
            }

            if (breakupTips.isNotEmpty()) {
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text("Supportive Care Tips", fontWeight = FontWeight.Bold)
                            breakupTips.forEach { tip -> Text("• $tip", fontSize = 13.sp) }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RelationshipHubScreen(onBack: () -> Unit) {
    val vm: WellnessSafetyViewModel = hiltViewModel()
    val authVm: online.meetzo.app.viewmodel.AuthViewModel = hiltViewModel()
    val userVm: UserViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    val currentUser by authVm.userData.observeAsState()
    var spotlight by remember { mutableStateOf<SpotlightStatusResponse?>(null) }
    var prompts by remember { mutableStateOf<List<RelationshipPromptDto>>(emptyList()) }
    var albums by remember { mutableStateOf<List<PrivateAlbumDto>>(emptyList()) }
    var couples by remember { mutableStateOf<List<RelationshipCoupleDto>>(emptyList()) }
    var coupleInvitations by remember { mutableStateOf<List<RelationshipCoupleInvitationDto>>(emptyList()) }
    var matchedPartnerUids by remember { mutableStateOf<List<String>>(emptyList()) }
    var partnerProfiles by remember { mutableStateOf<Map<String, ProfileUserData>>(emptyMap()) }
    var selectedPartnerUid by remember { mutableStateOf("") }
    var coupleLoading by remember { mutableStateOf(false) }
    var coupleSaving by remember { mutableStateOf(false) }
    var coupleBusyId by remember { mutableStateOf<String?>(null) }
    var partnerMenuExpanded by remember { mutableStateOf(false) }
    var albumTitle by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf<String?>(null) }
    var readiness by remember { mutableStateOf<ConnectionReadinessLatest?>(null) }
    var readinessAnswers = remember { mutableStateListOf<Int>().apply { repeat(8) { add(0) } } }
    var readinessSaving by remember { mutableStateOf(false) }
    val readinessQuestions = listOf(
        "I have made peace with important parts of my past relationship history.",
        "I have a clear sense of who I am and what I want in a relationship.",
        "My current life feels stable enough to make space for a relationship.",
        "I feel emotionally available to get to know someone new.",
        "I can work through disagreements calmly and respectfully.",
        "I have the time and energy to invest in dating.",
        "I trust my judgment when getting to know a new person.",
        "I can communicate my needs and boundaries clearly."
    )

    fun loadAll() {
        scope.launch {
            vm.getSpotlight().onSuccess { spotlight = it }
            vm.getRelationshipPrompts().onSuccess { prompts = it }
            vm.getAlbums().onSuccess { albums = it }
            vm.getConnectionReadiness()
                .onSuccess { readiness = it.latest }
                .onFailure { notice = it.message ?: "Could not load your readiness check-in." }
        }
    }

    fun loadCoupleConsent() {
        val uid = currentUser?.uid ?: return
        scope.launch {
            coupleLoading = true
            vm.getCoupleRelationships().onSuccess { couples = it }
                .onFailure { notice = it.message ?: "Could not load couple relationships." }
            vm.getCoupleInvitations().onSuccess { coupleInvitations = it }
                .onFailure { notice = it.message ?: "Could not load couple invitations." }
            val matchesResult = vm.getMatchesForCouples()
            matchesResult.onFailure { notice = it.message ?: "Could not load your matches." }
            matchesResult.getOrNull()?.let { matches ->
                val partnerUids = matches.map { it.resolvePartnerUid(uid) }
                    .filter { it.isNotBlank() && it != uid }.distinct()
                matchedPartnerUids = partnerUids
                partnerProfiles = partnerUids.map { partnerUid ->
                    async { partnerUid to userVm.getProfile(partnerUid).getOrNull() }
                }.awaitAll().mapNotNull { (partnerUid, profile) -> profile?.let { partnerUid to it } }.toMap()
            }
            coupleLoading = false
        }
    }

    LaunchedEffect(Unit) { loadAll() }
    LaunchedEffect(currentUser?.uid) { if (!currentUser?.uid.isNullOrBlank()) loadCoupleConsent() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Relationship Hub") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        LazyColumn(modifier = Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            notice?.let { n -> item { Text(n, color = MaterialTheme.colorScheme.primary) } }
            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Connection Readiness", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        Text("A private check-in to help you reflect on what you want and what feels manageable. Your answers are used to create supportive guidance, not to judge you.", fontSize = 13.sp)
                        readiness?.let { latest ->
                            Text("Latest check-in: ${latest.score}% · ${latest.archetype.replaceFirstChar { it.uppercase() }}", fontWeight = FontWeight.SemiBold)
                            latest.tips.forEach { tip -> Text("• $tip", fontSize = 13.sp) }
                        }
                        readinessQuestions.forEachIndexed { index, question ->
                            Text(question, fontWeight = FontWeight.Medium, fontSize = 14.sp)
                            Text("1 = Not at all · 5 = Very much", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly, verticalAlignment = Alignment.CenterVertically) {
                                (1..5).forEach { score ->
                                    Column(horizontalAlignment = Alignment.CenterHorizontally) {
                                        RadioButton(
                                            selected = readinessAnswers[index] == score,
                                            onClick = { readinessAnswers[index] = score }
                                        )
                                        Text(score.toString(), fontSize = 10.sp)
                                    }
                                }
                            }
                        }
                        Button(
                            onClick = {
                                scope.launch {
                                    readinessSaving = true
                                    vm.submitConnectionReadiness(readinessAnswers.toList())
                                        .onSuccess { result ->
                                            readiness = ConnectionReadinessLatest(
                                                id = result.id,
                                                score = result.score,
                                                archetype = result.archetype,
                                                tips = result.tips,
                                                createdAt = result.createdAt
                                            )
                                            notice = "Your readiness check-in is saved."
                                        }
                                        .onFailure { notice = it.message ?: "Could not save your check-in." }
                                    readinessSaving = false
                                }
                            },
                            enabled = readinessAnswers.all { it in 1..5 } && !readinessSaving,
                            modifier = Modifier.fillMaxWidth()
                        ) { Text(if (readinessSaving) "Saving…" else "Save check-in") }
                    }
                }
            }
            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Couple Connection", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        Text(
                            "A couple relationship starts only after both matched members agree. Sending an invitation does not activate it.",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        val uid = currentUser?.uid.orEmpty()
                        val unavailable = couples.filter { it.status == "active" }.map {
                            if (it.uidA == uid) it.uidB else it.uidA
                        }.toSet() + coupleInvitations.filter { it.status == "pending" }.map { it.otherUid }
                        val available = matchedPartnerUids.filterNot { it in unavailable }
                        Box {
                            OutlinedButton(
                                onClick = { partnerMenuExpanded = true },
                                enabled = !coupleLoading && !coupleSaving && available.isNotEmpty(),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                val selectedName = partnerProfiles[selectedPartnerUid]?.fullName?.takeIf { it.isNotBlank() }
                                Text(selectedName ?: if (available.isEmpty()) "No available matches" else "Choose a matched partner")
                            }
                            DropdownMenu(expanded = partnerMenuExpanded, onDismissRequest = { partnerMenuExpanded = false }) {
                                available.forEach { partnerUid ->
                                    DropdownMenuItem(
                                        text = { Text(partnerProfiles[partnerUid]?.fullName?.takeIf { it.isNotBlank() } ?: "Matched profile") },
                                        onClick = { selectedPartnerUid = partnerUid; partnerMenuExpanded = false }
                                    )
                                }
                            }
                        }
                        Button(
                            onClick = {
                                val partnerUid = selectedPartnerUid
                                if (partnerUid.isNotBlank()) scope.launch {
                                    coupleSaving = true
                                    vm.requestCoupleRelationship(partnerUid)
                                        .onSuccess { notice = "Invitation sent. Your couple connection will start after they accept."; selectedPartnerUid = ""; loadCoupleConsent() }
                                        .onFailure { notice = it.message ?: "Could not send the invitation." }
                                    coupleSaving = false
                                }
                            },
                            enabled = selectedPartnerUid.isNotBlank() && !coupleSaving && !coupleLoading,
                            modifier = Modifier.fillMaxWidth()
                        ) { Text(if (coupleSaving) "Sending…" else "Send invitation") }
                        if (coupleLoading) LinearProgressIndicator(Modifier.fillMaxWidth())
                        if (couples.any { it.status == "active" }) {
                            Text("Active connections", fontWeight = FontWeight.SemiBold)
                            couples.filter { it.status == "active" }.forEach { couple ->
                                val partnerUid = if (couple.uidA == uid) couple.uidB else couple.uidA
                                Text(partnerProfiles[partnerUid]?.fullName?.takeIf { it.isNotBlank() } ?: "Active couple connection", fontSize = 13.sp)
                            }
                        }
                        if (coupleInvitations.isNotEmpty()) {
                            Text("Invitations", fontWeight = FontWeight.SemiBold)
                            coupleInvitations.forEach { invitation ->
                                Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                                    Column(Modifier.weight(1f)) {
                                        Text(partnerProfiles[invitation.otherUid]?.fullName?.takeIf { it.isNotBlank() } ?: "Matched member", fontWeight = FontWeight.Medium)
                                        Text("${invitation.direction.replaceFirstChar { it.uppercase() }} · ${invitation.status}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                    if (invitation.status == "pending" && invitation.direction == "incoming") {
                                        TextButton(enabled = coupleBusyId != invitation.id, onClick = {
                                            scope.launch {
                                                coupleBusyId = invitation.id
                                                vm.respondToCoupleInvitation(invitation.id, "accept")
                                                    .onSuccess { notice = "Couple invitation accepted."; loadCoupleConsent() }
                                                    .onFailure { notice = it.message ?: "Could not accept invitation." }
                                                coupleBusyId = null
                                            }
                                        }) { Text("Accept") }
                                        TextButton(enabled = coupleBusyId != invitation.id, onClick = {
                                            scope.launch {
                                                coupleBusyId = invitation.id
                                                vm.respondToCoupleInvitation(invitation.id, "decline")
                                                    .onSuccess { notice = "Couple invitation declined."; loadCoupleConsent() }
                                                    .onFailure { notice = it.message ?: "Could not decline invitation." }
                                                coupleBusyId = null
                                            }
                                        }) { Text("Decline") }
                                    } else if (invitation.status == "pending" && invitation.direction == "outgoing") {
                                        TextButton(enabled = coupleBusyId != invitation.id, onClick = {
                                            scope.launch {
                                                coupleBusyId = invitation.id
                                                vm.cancelCoupleInvitation(invitation.id)
                                                    .onSuccess { notice = "Couple invitation cancelled."; loadCoupleConsent() }
                                                    .onFailure { notice = it.message ?: "Could not cancel invitation." }
                                                coupleBusyId = null
                                            }
                                        }) { Text("Cancel") }
                                    }
                                }
                            }
                        }
                    }
                }
            }
            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Profile Spotlight", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        Text(if (spotlight?.active == true) "Spotlight is ACTIVE" else "Boost visibility for 30 minutes")
                        if (spotlight?.active == true) {
                            OutlinedButton(onClick = { scope.launch { vm.cancelSpotlight(); loadAll() } }) { Text("Cancel Spotlight") }
                        } else {
                            Button(onClick = {
                                scope.launch {
                                    vm.activateSpotlight(30).onSuccess { loadAll(); notice = "Spotlight activated!" }
                                        .onFailure { notice = it.message }
                                }
                            }) { Text("Activate Spotlight") }
                        }
                    }
                }
            }

            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Private Albums (${albums.size})", fontWeight = FontWeight.Bold)
                        OutlinedTextField(value = albumTitle, onValueChange = { albumTitle = it }, label = { Text("New album title") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                        Button(onClick = {
                            scope.launch {
                                vm.createAlbum(albumTitle.trim()).onSuccess {
                                    albumTitle = ""
                                    loadAll()
                                }
                            }
                        }, enabled = albumTitle.isNotBlank()) { Text("Create Album") }
                    }
                }
            }

            items(albums, key = { it.id }) { alb ->
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column {
                            Text(alb.title, fontWeight = FontWeight.SemiBold)
                            Text("${alb.itemCount} items", fontSize = 12.sp)
                        }
                        IconButton(onClick = { scope.launch { vm.deleteAlbum(alb.id); loadAll() } }) {
                            Icon(Icons.Filled.Delete, null, tint = MaterialTheme.colorScheme.error)
                        }
                    }
                }
            }

            if (prompts.isNotEmpty()) {
                item { Text("Deep Relationship Prompts", fontWeight = FontWeight.Bold, fontSize = 17.sp) }
                items(prompts, key = { it.id }) { pr ->
                    var ans by remember(pr.id) { mutableStateOf(pr.answer.orEmpty()) }
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Text(pr.question, fontWeight = FontWeight.Medium)
                            OutlinedTextField(value = ans, onValueChange = { ans = it }, label = { Text("Your answer") }, modifier = Modifier.fillMaxWidth())
                            OutlinedButton(onClick = {
                                scope.launch {
                                    vm.answerRelationshipPrompt(pr.id, ans.trim())
                                        .onSuccess { notice = "Saved prompt" }
                                        .onFailure { notice = it.message ?: "Could not save prompt" }
                                }
                            }, enabled = ans.isNotBlank()) { Text("Save") }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SafetyScreen(
    navController: NavController,
    onBack: () -> Unit
) {
    val vm: WellnessSafetyViewModel = hiltViewModel()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var score by remember { mutableStateOf<SafetyScoreResponse?>(null) }
    var resources by remember { mutableStateOf<List<SafetyResourceDto>>(emptyList()) }
    var activeShare by remember { mutableStateOf<LocationShareDto?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        vm.getSafetyScore().onSuccess { score = it }
        vm.getSafetyResources().onSuccess { resources = it }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Safety Center") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        LazyColumn(modifier = Modifier.fillMaxSize().padding(padding), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            notice?.let { n -> item { Text(n, color = MaterialTheme.colorScheme.primary) } }
            item {
                Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer), modifier = Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Emergency SOS", fontWeight = FontWeight.Bold, fontSize = 18.sp, color = MaterialTheme.colorScheme.onErrorContainer)
                        Text("Send an immediate SOS alert with your current location to your trusted contacts.", fontSize = 13.sp, color = MaterialTheme.colorScheme.onErrorContainer)
                        Button(
                            onClick = {
                                scope.launch {
                                    val geo = LocationHelper.getAccuratePosition(context) as? GeoLocationResult.Success
                                    vm.triggerSos(geo?.latitude, geo?.longitude, "SOS triggered from Meetzo Android")
                                        .onSuccess { notice = "SOS alert triggered!" }
                                        .onFailure { notice = it.message ?: "SOS failed" }
                                }
                            },
                            colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error),
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("Trigger SOS Alert") }
                    }
                }
            }

            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Button(onClick = { navController.navigate("safety/plan") }, modifier = Modifier.weight(1f)) {
                        Text("Date Safety Plan", maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                    }
                    OutlinedButton(onClick = { navController.navigate("safety/trusted-contact") }, modifier = Modifier.weight(1f)) {
                        Text("Trusted Contacts", maxLines = 1, softWrap = false, overflow = TextOverflow.Ellipsis)
                    }
                }
            }

            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Live Location Share", fontWeight = FontWeight.Bold)
                        val share = activeShare
                        if (share != null) {
                            Text("Sharing active (${share.status})")
                            OutlinedButton(onClick = {
                                scope.launch {
                                    vm.endLocationShare(share.id).onSuccess { activeShare = null }
                                }
                            }) { Text("Stop Sharing") }
                        } else {
                            OutlinedButton(onClick = {
                                scope.launch {
                                    val geo = LocationHelper.getAccuratePosition(context) as? GeoLocationResult.Success
                                    vm.startLocationShare(120, geo?.latitude, geo?.longitude)
                                        .onSuccess { activeShare = it; notice = "Live location share started (2h)" }
                                        .onFailure { notice = it.message ?: "Open a Date Safety Plan to share live location" }
                                }
                            }) { Text("Share Live Location (2 hours)") }
                        }
                    }
                }
            }

            score?.let { s ->
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("Safety Score: ${s.score}/100 (${s.level})", fontWeight = FontWeight.Bold)
                            s.recommendations.forEach { rec -> Text("• $rec", fontSize = 13.sp) }
                        }
                    }
                }
            }

            items(resources, key = { it.id }) { res ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp)) {
                        Text(res.title, fontWeight = FontWeight.SemiBold)
                        Text(res.description, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        res.phone?.let { Text("Helpline: $it", color = MaterialTheme.colorScheme.primary, fontSize = 13.sp) }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DateSafetyPlanScreen(onBack: () -> Unit) {
    val vm: WellnessSafetyViewModel = hiltViewModel()
    val matchVm: MatchViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current
    var plans by remember { mutableStateOf<List<DatePlanDto>>(emptyList()) }
    var matches by remember { mutableStateOf<List<MatchData>>(emptyList()) }
    var trustedContacts by remember { mutableStateOf<List<TrustedContactDto>>(emptyList()) }
    var checkins by remember { mutableStateOf<List<DateCheckinDto>>(emptyList()) }
    var selectedMatchId by remember { mutableStateOf("") }
    var selectedContactId by remember { mutableStateOf("") }
    var matchMenuExpanded by remember { mutableStateOf(false) }
    var contactMenuExpanded by remember { mutableStateOf(false) }
    var enableEscalation by remember { mutableStateOf(false) }
    var venue by remember { mutableStateOf("") }
    var scheduledAtMillis by remember { mutableLongStateOf(System.currentTimeMillis() + 4 * 60 * 60_000L) }
    var loading by remember { mutableStateOf(false) }
    var busyId by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }

    fun reload() {
        scope.launch {
            loading = true
            matchVm.loadMatches()
                .onSuccess { loaded ->
                    matches = loaded
                    if (selectedMatchId.isBlank() || loaded.none { it.id == selectedMatchId }) {
                        selectedMatchId = loaded.firstOrNull()?.id.orEmpty()
                    }
                }
                .onFailure { notice = it.message ?: "Could not load matches." }
            vm.getDatePlans()
                .onSuccess { plans = it }
                .onFailure { notice = it.message ?: "Could not load date plans." }
            vm.getDateCheckins()
                .onSuccess { checkins = it }
                .onFailure { notice = it.message ?: "Could not load scheduled check-ins." }
            vm.getTrustedContacts()
                .onSuccess { trustedContacts = it }
                .onFailure { notice = it.message ?: "Could not load trusted contacts." }
            loading = false
        }
    }

    LaunchedEffect(Unit) { reload() }

    fun pickScheduledTime() {
        val current = java.time.Instant.ofEpochMilli(scheduledAtMillis)
            .atZone(java.time.ZoneId.systemDefault())
            .toLocalDateTime()
        android.app.DatePickerDialog(
            context,
            { _, year, month, day ->
                android.app.TimePickerDialog(
                    context,
                    { _, hour, minute ->
                        val chosen = java.time.LocalDateTime.of(year, month + 1, day, hour, minute)
                            .atZone(java.time.ZoneId.systemDefault())
                            .toInstant()
                            .toEpochMilli()
                        if (chosen < System.currentTimeMillis() + 5 * 60_000L) {
                            notice = "Choose a date at least five minutes from now."
                        } else {
                            scheduledAtMillis = chosen
                            notice = null
                        }
                    },
                    current.hour,
                    current.minute,
                    android.text.format.DateFormat.is24HourFormat(context)
                ).show()
            },
            current.year,
            current.monthValue - 1,
            current.dayOfMonth
        ).apply {
            datePicker.minDate = System.currentTimeMillis()
            datePicker.maxDate = System.currentTimeMillis() + 90L * 24 * 60 * 60_000L
        }.show()
    }

    fun createPlan() {
        val matchId = selectedMatchId
        if (matchId.isBlank()) {
            notice = "Select a current match before creating a date plan."
            return
        }
        scope.launch {
            busyId = "create"
            vm.createDatePlan(
                CreateDatePlanRequest(
                    matchId = matchId,
                    scheduledAt = java.time.Instant.ofEpochMilli(scheduledAtMillis).toString(),
                    venueLabel = venue.trim()
                )
            ).onSuccess { plan ->
                if (plan == null) {
                    notice = "The server did not return the saved date plan."
                } else {
                    venue = ""
                    notice = "Date safety plan saved."
                    reload()
                }
            }.onFailure { notice = it.message ?: "Could not save the date plan." }
            busyId = null
        }
    }

    fun scheduleArrivalCheckin(plan: DatePlanDto) {
        if (busyId != null) return
        if (checkins.any { it.dateSafetyPlanId == plan.id }) {
            notice = "A check-in is already scheduled for this plan."
            return
        }
        scope.launch {
            busyId = plan.id
            vm.createDateCheckin(
                CreateSafetyDateCheckinRequest(
                    dateSafetyPlanId = plan.id,
                    checkinType = "arrival",
                    scheduledAt = plan.scheduledAt
                )
            ).onSuccess { checkin ->
                if (checkin == null) {
                    notice = "The server did not return the scheduled check-in."
                } else {
                    checkins = listOf(checkin) + checkins
                    notice = "Arrival check-in scheduled."
                }
            }.onFailure { notice = it.message ?: "Could not schedule the check-in." }
            busyId = null
        }
    }

    fun checkInSafe(plan: DatePlanDto, checkin: DateCheckinDto?) {
        if (busyId != null) return
        scope.launch {
            busyId = plan.id
            if (checkin != null && checkin.status in setOf("pending", "missed")) {
                vm.respondToDateCheckin(checkin.id, RespondSafetyDateCheckinRequest(status = "safe"))
                    .onSuccess {
                        checkins = checkins.map { row -> if (row.id == checkin.id) row.copy(status = "responded_safe") else row }
                    }
                    .onFailure {
                        notice = it.message ?: "Could not submit the safety check-in."
                        busyId = null
                        return@launch
                    }
            }
            vm.actOnDatePlan(plan.id, "check-in")
                .onSuccess {
                    notice = "You checked in as safe."
                    reload()
                }
                .onFailure { notice = it.message ?: "Could not update the date plan." }
            busyId = null
        }
    }

    fun reportNeedHelp(checkin: DateCheckinDto) {
        if (busyId != null) return
        scope.launch {
            busyId = checkin.id
            vm.respondToDateCheckin(checkin.id, RespondSafetyDateCheckinRequest(status = "unsafe"))
                .onSuccess {
                    checkins = checkins.map { if (it.id == checkin.id) it.copy(status = "responded_unsafe") else it }
                    notice = "Your help response was recorded. If you are in immediate danger, contact local emergency services."
                }
                .onFailure { notice = it.message ?: "Could not send the help response." }
            busyId = null
        }
    }

    fun cancelPlan(plan: DatePlanDto) {
        if (busyId != null) return
        scope.launch {
            busyId = plan.id
            vm.actOnDatePlan(plan.id, "cancel")
                .onSuccess {
                    notice = "Date plan cancelled."
                    reload()
                }
                .onFailure { notice = it.message ?: "Could not cancel the date plan." }
            busyId = null
        }
    }

    fun sharePlan(plan: DatePlanDto) {
        if (busyId != null) return
        if (selectedContactId.isBlank()) {
            notice = "Choose an accepted trusted contact first."
            return
        }
        scope.launch {
            busyId = plan.id
            vm.shareDatePlan(plan.id, selectedContactId, enableEscalation)
                .onSuccess { result ->
                    notice = if (result.inviteSent) {
                        if (result.escalationEnabled) "Plan shared with a missed check-in alert." else "Plan shared with your trusted contact."
                    } else {
                        "Plan saved, but the invitation email could not be sent."
                    }
                }
                .onFailure { notice = it.message ?: "Could not share the date plan." }
            busyId = null
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Date Safety Planner") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        LazyColumn(modifier = Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            notice?.let { n -> item { Text(n, color = MaterialTheme.colorScheme.primary) } }
            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Create Date Safety Plan", fontWeight = FontWeight.Bold)
                        OutlinedButton(onClick = { matchMenuExpanded = true }, modifier = Modifier.fillMaxWidth(), enabled = matches.isNotEmpty()) {
                            Text(matches.firstOrNull { it.id == selectedMatchId }?.partner?.takeIf { it.isNotBlank() } ?: "Select a current match")
                        }
                        DropdownMenu(expanded = matchMenuExpanded, onDismissRequest = { matchMenuExpanded = false }) {
                            matches.forEach { match ->
                                DropdownMenuItem(
                                    text = { Text(match.partner.ifBlank { "Match ${match.id.take(8)}" }) },
                                    onClick = { selectedMatchId = match.id; matchMenuExpanded = false }
                                )
                            }
                        }
                        if (matches.isEmpty() && !loading) {
                            Text("A current match is required to create a date plan.", style = MaterialTheme.typography.bodySmall)
                        }
                        OutlinedButton(onClick = ::pickScheduledTime, modifier = Modifier.fillMaxWidth()) {
                            Text("Date and time: ${java.text.DateFormat.getDateTimeInstance().format(java.util.Date(scheduledAtMillis))}")
                        }
                        OutlinedTextField(value = venue, onValueChange = { venue = it.take(160) }, label = { Text("Meeting place (optional)") }, modifier = Modifier.fillMaxWidth(), singleLine = true)
                        Button(onClick = ::createPlan, enabled = selectedMatchId.isNotBlank() && busyId == null, modifier = Modifier.fillMaxWidth()) {
                            Text(if (busyId == "create") "Saving…" else "Save Date Safety Plan")
                        }
                    }
                }
            }
            if (trustedContacts.isNotEmpty()) {
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Trusted contact sharing", fontWeight = FontWeight.Bold)
                            OutlinedButton(
                                onClick = { contactMenuExpanded = true },
                                modifier = Modifier.fillMaxWidth(),
                                enabled = trustedContacts.any { it.acceptedAt != null || it.status == "accepted" }
                            ) {
                                val selected = trustedContacts.firstOrNull { it.id == selectedContactId }
                                Text(selected?.name ?: "Choose an accepted contact")
                            }
                            DropdownMenu(expanded = contactMenuExpanded, onDismissRequest = { contactMenuExpanded = false }) {
                                trustedContacts.filter { it.acceptedAt != null || it.status == "accepted" }.forEach { contact ->
                                    DropdownMenuItem(
                                        text = { Text(contact.name) },
                                        onClick = { selectedContactId = contact.id; contactMenuExpanded = false }
                                    )
                                }
                            }
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                Checkbox(checked = enableEscalation, onCheckedChange = { enableEscalation = it })
                                Text("Email this contact if I miss the date check-in.", style = MaterialTheme.typography.bodySmall)
                            }
                            Text("Only accepted trusted contacts can receive a shared plan.", style = MaterialTheme.typography.bodySmall)
                        }
                    }
                }
            }
            if (loading) item { LinearProgressIndicator(Modifier.fillMaxWidth()) }
            items(plans, key = { it.id }) { plan ->
                val matchName = matches.firstOrNull { it.id == plan.matchId }?.partner.orEmpty()
                val planCheckin = checkins.firstOrNull { it.dateSafetyPlanId == plan.id }
                val actionable = plan.status == "planned" || plan.status == "overdue"
                val scheduledLabel = runCatching {
                    java.text.DateFormat.getDateTimeInstance().format(
                        java.util.Date(java.time.Instant.parse(plan.scheduledAt).toEpochMilli())
                    )
                }.getOrDefault(plan.scheduledAt)
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("${plan.venueLabel.ifBlank { "Date plan" }}${if (matchName.isBlank()) "" else " with $matchName"}", fontWeight = FontWeight.Bold)
                        Text("Status: ${plan.status} · $scheduledLabel", fontSize = 12.sp)
                        if (planCheckin != null) {
                            Text("Arrival check-in: ${planCheckin.status}", style = MaterialTheme.typography.bodySmall)
                        }
                        if (actionable && planCheckin == null && plan.scheduledAt.isNotBlank() &&
                            runCatching { java.time.Instant.parse(plan.scheduledAt).toEpochMilli() > System.currentTimeMillis() }.getOrDefault(false)
                        ) {
                            OutlinedButton(onClick = { scheduleArrivalCheckin(plan) }, enabled = busyId == null) {
                                Text(if (busyId == plan.id) "Scheduling…" else "Schedule arrival check-in")
                            }
                        }
                        if (actionable) {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                OutlinedButton(onClick = { checkInSafe(plan, planCheckin) }, enabled = busyId == null) {
                                    Text(if (busyId == plan.id) "Updating…" else "Check In Safe")
                                }
                                OutlinedButton(onClick = { cancelPlan(plan) }, enabled = busyId == null) { Text("Cancel") }
                            }
                            if (trustedContacts.any { it.acceptedAt != null || it.status == "accepted" }) {
                                OutlinedButton(onClick = { sharePlan(plan) }, enabled = busyId == null) {
                                    Text(if (busyId == plan.id) "Sharing…" else "Share with trusted contact")
                                }
                            }
                        }
                        if (planCheckin?.status == "pending" || planCheckin?.status == "missed") {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(onClick = { checkInSafe(plan, planCheckin) }, enabled = busyId == null) { Text("I'm Safe") }
                                OutlinedButton(onClick = { reportNeedHelp(planCheckin) }, enabled = busyId == null) { Text("I Need Help") }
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
fun TrustedContactsScreen(
    initialToken: String? = null,
    onBack: () -> Unit
) {
    val vm: WellnessSafetyViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var contacts by remember { mutableStateOf<List<TrustedContactDto>>(emptyList()) }
    var name by remember { mutableStateOf("") }
    var email by remember { mutableStateOf("") }
    var phone by remember { mutableStateOf("") }
    var acceptToken by remember { mutableStateOf(initialToken.orEmpty()) }
    var notice by remember { mutableStateOf<String?>(null) }

    fun reload() {
        scope.launch { vm.getTrustedContacts().onSuccess { contacts = it } }
    }

    LaunchedEffect(Unit) { reload() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Trusted Contacts") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        LazyColumn(modifier = Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding(), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            notice?.let { n -> item { Text(n, color = MaterialTheme.colorScheme.primary) } }
            if (acceptToken.isNotBlank()) {
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Accept Trusted Contact Invite", fontWeight = FontWeight.Bold)
                            Button(onClick = {
                                scope.launch {
                                    vm.acceptTrustedContact(acceptToken).onSuccess {
                                        acceptToken = ""
                                        notice = "Invite accepted!"
                                        reload()
                                    }
                                }
                            }) { Text("Confirm & Accept") }
                        }
                    }
                }
            }
            item {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Add Trusted Contact", fontWeight = FontWeight.Bold)
                        OutlinedTextField(value = name, onValueChange = { name = it }, label = { Text("Name") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = email, onValueChange = { email = it }, label = { Text("Email (optional)") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = phone, onValueChange = { phone = it }, label = { Text("Phone (optional)") }, modifier = Modifier.fillMaxWidth())
                        Button(
                            onClick = {
                                scope.launch {
                                    vm.addTrustedContact(name.trim(), email.trim().ifBlank { null }, phone.trim().ifBlank { null }).onSuccess {
                                        name = ""; email = ""; phone = ""
                                        notice = "Trusted contact added"
                                        reload()
                                    }
                                }
                            },
                            enabled = name.isNotBlank() && (email.isNotBlank() || phone.isNotBlank()),
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("Add Contact") }
                    }
                }
            }
            items(contacts, key = { it.id }) { c ->
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(c.name, fontWeight = FontWeight.SemiBold)
                            Text("${c.phone ?: c.email.orEmpty()} · ${c.status}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        IconButton(onClick = { scope.launch { vm.deleteTrustedContact(c.id); reload() } }) {
                            Icon(Icons.Filled.Delete, null, tint = MaterialTheme.colorScheme.error)
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun GamificationScreen(
    onBack: () -> Unit,
    onOpenProfile: (String) -> Unit = {},
    onCompleteSetup: () -> Unit = {}
) {
    val vm: WellnessSafetyViewModel = hiltViewModel()
    val userViewModel: UserViewModel = hiltViewModel()
    val myProfile by userViewModel.myProfile.observeAsState()
    val isBrowseOnly = myProfile != null && myProfile?.hasCompletedOnboarding != true
    val scope = rememberCoroutineScope()
    var activeTab by remember { mutableIntStateOf(0) } // 0: Overview, 1: Quests, 2: Leaderboard, 3: Shop & Badges
    var dashboard by remember { mutableStateOf<GamificationDashboardResponse?>(null) }
    var challenges by remember { mutableStateOf<List<ChallengeDto>>(emptyList()) }
    var achievements by remember { mutableStateOf<List<AchievementDto>>(emptyList()) }
    var shopItems by remember { mutableStateOf<List<ShopItemDto>>(emptyList()) }
    var pendingPurchase by remember { mutableStateOf<String?>(null) }
    var purchaseError by remember { mutableStateOf<Pair<String, String>?>(null) }
    var catalogLoadFailed by remember { mutableStateOf(false) }
    var rewardsCatalog by remember { mutableStateOf<List<RewardDto>>(emptyList()) }
    var badgesCatalog by remember { mutableStateOf<List<BadgeDto>>(emptyList()) }
    var leaderboardPeriod by remember { mutableStateOf("weekly") }
    var leaderboardEntries by remember { mutableStateOf<List<LeaderboardEntryDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var notice by remember { mutableStateOf<String?>(null) }
    var isError by remember { mutableStateOf(false) }
    var claimPopup by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(notice, isError) {
        val message = notice
        if (!isError && message?.startsWith("Claimed +") == true) {
            claimPopup = message
            notice = null
        }
    }
    claimPopup?.let { RewardClaimDialog(it) { claimPopup = null } }

    suspend fun refreshShop() {
        vm.getShop().onSuccess {
            shopItems = it.filter { item ->
                item.resolvedPriceCoins > 0 && item.category != "premium_time" && item.key != "vip_pass_7d"
            }
        }
    }

    fun loadAll(period: String = leaderboardPeriod) {
        scope.launch {
            loading = dashboard == null
            vm.getGamificationDashboard()
                .onSuccess { d ->
                    dashboard = d
                    if (d.challenges.isNotEmpty() && challenges.isEmpty()) challenges = d.challenges
                    if (d.achievements.isNotEmpty() && achievements.isEmpty()) achievements = d.achievements
                    if (d.shopItems.isNotEmpty() && shopItems.isEmpty()) {
                        shopItems = d.shopItems.filter {
                            it.resolvedPriceCoins > 0 && it.category != "premium_time" && it.key != "vip_pass_7d"
                        }
                    }
                    if (period == "all_time" && d.leaderboard != null) {
                        leaderboardEntries = d.leaderboard.entries
                    }
                }
                .onFailure { err ->
                    isError = true
                    notice = err.message ?: "Could not load rewards hub"
                }
            vm.getChallenges().onSuccess { challenges = it }
            vm.getAchievements().onSuccess { achievements = it }
            refreshShop()
            vm.getRewards()
                .onSuccess { list ->
                    rewardsCatalog = list.filter { it.type != "premium_trial" && it.type != "subscription" }
                    catalogLoadFailed = false
                }
                .onFailure { catalogLoadFailed = true }
            vm.getBadges().onSuccess { badgesCatalog = it }
            vm.getLeaderboards(period).onSuccess { res ->
                val board = res.leaderboards.firstOrNull()?.entries ?: res.entries
                leaderboardEntries = board
            }
            loading = false
        }
    }

    LaunchedEffect(Unit) {
        userViewModel.loadMyProfile()
        loadAll()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Rewards & Leaderboard") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = {
                    IconButton(onClick = { loadAll() }) { Icon(Icons.Filled.Refresh, "Refresh") }
                }
            )
        }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            SecondaryTabRow(selectedTabIndex = activeTab) {
                listOf("Overview", "Quests", "Ranks", "Catalog").forEachIndexed { idx, label ->
                    Tab(selected = activeTab == idx, onClick = { activeTab = idx }, text = { Text(label, maxLines = 1) })
                }
            }

            if (loading && dashboard == null) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    if (isBrowseOnly) {
                        item { BrowseOnlySetupBanner(onCompleteSetup = onCompleteSetup) }
                    }

                    notice?.let { msg ->
                        item { PremiumNoticeBanner(message = msg, isError = isError, onDismiss = { notice = null }) }
                    }

                    dashboard?.let { d ->
                        val lvl = d.effectiveLevel
                        val xp = d.effectiveXp
                        val nextXp = d.effectiveNextLevelXp
                        item {
                            PremiumHeroBanner(
                                title = "Level $lvl Explorer",
                                subtitle = if (d.effectiveDailyClaimed) "Today's daily streak bonus claimed. Keep stacking XP!" else "Claim your daily streak bonus for bonus coins & XP.",
                                badgeText = "Rewards Pass",
                                icon = Icons.Filled.EmojiEvents,
                                stats = listOf(
                                    HeroStat("Coins", "${d.effectiveCoins}"),
                                    HeroStat("Total XP", "${d.effectiveSpendableXp}"),
                                    HeroStat("Streak", "${d.effectiveStreak}d")
                                ),
                                actionContent = {
                                    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                        AnimatedXpBar(label = "Level XP Progress", current = xp, target = nextXp)
                                        Button(
                                            onClick = {
                                                if (isBrowseOnly) {
                                                    onCompleteSetup()
                                                    return@Button
                                                }
                                                scope.launch {
                                                    vm.claimDailyBonus().onSuccess {
                                                        isError = false
                                                        notice = "Claimed +${it.bonus} coins! (${it.streak}d streak)"
                                                        loadAll()
                                                    }.onFailure {
                                                        isError = true
                                                        notice = it.message ?: "Daily bonus already claimed today"
                                                    }
                                                }
                                            },
                                            enabled = !isBrowseOnly && !d.effectiveDailyClaimed,
                                            modifier = Modifier.fillMaxWidth(),
                                            shape = RoundedCornerShape(12.dp),
                                            colors = ButtonDefaults.buttonColors(
                                                containerColor = MeetzoGold, contentColor = MeetzoInk,
                                                disabledContainerColor = Color.White.copy(alpha = 0.16f),
                                                disabledContentColor = Color(0xFFFFE4A3)
                                            )
                                        ) {
                                            Icon(if (d.effectiveDailyClaimed) Icons.Filled.CheckCircle else Icons.Filled.LocalFireDepartment, null, modifier = Modifier.size(18.dp))
                                            Spacer(Modifier.width(6.dp))
                                            Text(if (d.effectiveDailyClaimed) "Daily Bonus Claimed" else "Claim Daily Bonus", fontWeight = FontWeight.Bold)
                                        }
                                    }
                                }
                            )
                        }
                    }

                    when (activeTab) {
                        0 -> {
                            item {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                    Text("Top Leaderboard", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                                    TextButton(onClick = { activeTab = 2 }) { Text("See All") }
                                }
                            }
                            if (leaderboardEntries.isEmpty()) {
                                item {
                                    PremiumEmptyState(
                                        icon = Icons.Filled.Leaderboard,
                                        title = "Leaderboard Updating",
                                        subtitle = "Swipe, chat, and complete quests to climb this week's rankings."
                                    )
                                }
                            } else {
                                item {
                                    MetallicLeaderboardPodium(
                                        entries = leaderboardEntries.take(3).map { e ->
                                            PodiumEntry(
                                                rank = e.rank.coerceAtLeast(1),
                                                title = e.fullName.ifBlank { "Member" },
                                                subtitle = "Level ${e.level.coerceAtLeast(1)}",
                                                metric = if (e.score > 0) "${e.score} pts" else "Lv ${e.level.coerceAtLeast(1)}",
                                                uid = e.uid,
                                                avatarUrl = e.avatarUrl
                                            )
                                        },
                                        onEntryClick = { pod -> if (pod.uid.isNotBlank()) onOpenProfile(pod.uid) }
                                    )
                                }
                            }
                            item {
                                Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                    Text("Active Quests (${challenges.size})", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                                    TextButton(onClick = { activeTab = 1 }) { Text("View All") }
                                }
                            }
                            items(challenges.take(3), key = { it.id }) { ch ->
                                QuestRowCard(ch, onClaim = {
                                    if (isBrowseOnly) {
                                        onCompleteSetup()
                                        return@QuestRowCard
                                    }
                                    scope.launch {
                                        vm.claimChallenge(ch.id)
                                            .onSuccess { isError = false; notice = "Claimed +${ch.resolvedCoinReward} coins!"; loadAll() }
                                            .onFailure { isError = true; notice = it.message ?: "Failed to claim quest" }
                                    }
                                })
                            }
                        }

                        1 -> {
                            item { Text("Daily & Weekly Quests", fontWeight = FontWeight.Bold, fontSize = 18.sp) }
                            if (challenges.isEmpty()) {
                                item {
                                    PremiumEmptyState(
                                        icon = Icons.Filled.TrackChanges,
                                        title = "No Active Quests",
                                        subtitle = "New daily challenges refresh automatically."
                                    )
                                }
                            } else {
                                items(challenges, key = { it.id }) { ch ->
                                    QuestRowCard(ch, onClaim = {
                                        if (isBrowseOnly) {
                                            onCompleteSetup()
                                            return@QuestRowCard
                                        }
                                        scope.launch {
                                            vm.claimChallenge(ch.id)
                                                .onSuccess { isError = false; notice = "Claimed +${ch.resolvedCoinReward} coins!"; loadAll() }
                                                .onFailure { isError = true; notice = it.message ?: "Failed to claim quest" }
                                        }
                                    })
                                }
                            }
                            if (achievements.isNotEmpty()) {
                                item { Text("Achievements (${achievements.count { it.resolvedEarnedAt != null }}/${achievements.size})", fontWeight = FontWeight.Bold, fontSize = 18.sp) }
                                items(achievements, key = { it.id }) { ach ->
                                    val unlocked = !ach.resolvedEarnedAt.isNullOrBlank()
                                    Surface(
                                        modifier = Modifier.fillMaxWidth(),
                                        shape = RoundedCornerShape(16.dp),
                                        color = if (unlocked) MeetzoGoldLight.copy(alpha = 0.45f) else MaterialTheme.colorScheme.surface,
                                        border = BorderStroke(1.dp, if (unlocked) MeetzoGold else MaterialTheme.colorScheme.outlineVariant)
                                    ) {
                                        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                            Icon(Icons.Filled.Star, null, tint = if (unlocked) MeetzoGoldDark else MaterialTheme.colorScheme.onSurfaceVariant)
                                            Column(Modifier.weight(1f)) {
                                                Text(ach.name, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                                if (ach.description.isNotBlank()) Text(ach.description, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                            }
                                            Text("+${ach.resolvedXpReward} XP", fontWeight = FontWeight.Bold, fontSize = 12.sp, color = MeetzoGoldDark)
                                        }
                                    }
                                }
                            }
                        }

                        2 -> {
                            item {
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    listOf("weekly" to "Weekly", "monthly" to "Monthly", "all_time" to "All Time").forEach { (key, title) ->
                                        FilterChip(
                                            selected = leaderboardPeriod == key,
                                            onClick = {
                                                leaderboardPeriod = key
                                                loadAll(key)
                                            },
                                            label = { Text(title) }
                                        )
                                    }
                                }
                            }
                            if (leaderboardEntries.isEmpty()) {
                                item {
                                    PremiumEmptyState(
                                        icon = Icons.Filled.EmojiEvents,
                                        title = "No Rankings Yet",
                                        subtitle = "Standings update as members earn XP across Meetzo."
                                    )
                                }
                            } else {
                                item {
                                    MetallicLeaderboardPodium(
                                        entries = leaderboardEntries.take(3).map { e ->
                                            PodiumEntry(
                                                rank = e.rank.coerceAtLeast(1),
                                                title = e.fullName.ifBlank { "Member" },
                                                subtitle = "Level ${e.level.coerceAtLeast(1)}",
                                                metric = if (e.score > 0) "${e.score} pts" else "Lv ${e.level.coerceAtLeast(1)}",
                                                uid = e.uid,
                                                avatarUrl = e.avatarUrl
                                            )
                                        },
                                        onEntryClick = { pod -> if (pod.uid.isNotBlank()) onOpenProfile(pod.uid) }
                                    )
                                }
                                items(leaderboardEntries.drop(3), key = { "${it.rank}_${it.uid}" }) { member ->
                                    ElevatedCard(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .let { mod -> if (member.uid.isNotBlank()) mod.clickable { onOpenProfile(member.uid) } else mod },
                                        shape = RoundedCornerShape(14.dp)
                                    ) {
                                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                                            MetallicRankBadge(member.rank, size = 30.dp)
                                            MeetzoUserAvatar(
                                                photoUrl = member.avatarUrl,
                                                name = member.fullName.ifBlank { "Meetzo Member" },
                                                size = 40.dp
                                            )
                                            Column(Modifier.weight(1f)) {
                                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                                                    Text(member.fullName.ifBlank { "Meetzo Member" }, fontWeight = FontWeight.SemiBold, fontSize = 15.sp, maxLines = 1)
                                                    if (member.verified == "verified") {
                                                        Icon(Icons.Filled.Verified, contentDescription = "Verified", tint = Color(0xFF0284C7), modifier = Modifier.size(14.dp))
                                                    }
                                                }
                                                Text("Level ${member.level.coerceAtLeast(1)} · Tap to view profile", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                            }
                                            Text(
                                                if (member.score > 0) "${member.score} pts" else "${member.totalXp} XP",
                                                fontWeight = FontWeight.Bold,
                                                color = MeetzoGoldDark
                                            )
                                            Icon(Icons.Filled.ChevronRight, null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(16.dp))
                                        }
                                    }
                                }
                            }
                        }

                        else -> {
                            item { Text("Boosts & Power-Ups Shop", fontWeight = FontWeight.Bold, fontSize = 18.sp) }
                            if (shopItems.isEmpty()) {
                                item {
                                    PremiumEmptyState(
                                        icon = Icons.Filled.ShoppingBag,
                                        title = "Shop Items Restocking",
                                        subtitle = "Check back soon for boosts and collectibles."
                                    )
                                }
                            } else {
                                items(shopItems, key = { it.id }) { item ->
                                    val cPrice = item.resolvedPriceCoins
                                    val priceLabel = "$cPrice coins"
                                    val limitReached = item.maxPerUser?.let { item.resolvedPurchasedQuantity >= it } == true
                                    ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
                                        Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                            Box(
                                                modifier = Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).background(MeetzoGoldLight),
                                                contentAlignment = Alignment.Center
                                            ) {
                                                Text(gamificationIconEmoji(item.icon, item.key, item.category), fontSize = 22.sp)
                                            }
                                            Column(Modifier.weight(1f)) {
                                                Text(item.resolvedName, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                                                if (item.description.isNotBlank()) {
                                                    Text(item.description, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                                }
                                            }
                                            Button(
                                                enabled = !isBrowseOnly && !limitReached && pendingPurchase == null && cPrice > 0,
                                                onClick = {
                                                    if (isBrowseOnly) {
                                                        onCompleteSetup()
                                                        return@Button
                                                    }
                                                    pendingPurchase = item.id
                                                    scope.launch {
                                                        try {
                                                            vm.purchaseShopItem(item.id, cPrice)
                                                                .onSuccess {
                                                                    isError = false
                                                                    notice = "Purchased ${item.resolvedName}!"
                                                                    shopItems = shopItems.map {
                                                                        if (it.id == item.id) it.copy(
                                                                            purchasedQuantity = it.resolvedPurchasedQuantity + 1,
                                                                            purchaseObj = null
                                                                        ) else it
                                                                    }
                                                                    vm.getGamificationDashboard().onSuccess { dashboard = it }
                                                                }
                                                                .onFailure { purchaseError = item.resolvedName to (it.message ?: "Purchase failed") }
                                                            refreshShop()
                                                        } finally {
                                                            pendingPurchase = null
                                                        }
                                                    }
                                                },
                                                shape = RoundedCornerShape(999.dp),
                                                contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp)
                                            ) {
                                                Text(
                                                    if (limitReached) "Limit reached" else priceLabel,
                                                    fontSize = 12.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    maxLines = 1,
                                                    softWrap = false
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                            item { Text("Rewards Catalog", fontWeight = FontWeight.Bold, fontSize = 18.sp) }
                            if (catalogLoadFailed) {
                                item {
                                    TextButton(onClick = { loadAll() }) { Text("Could not load rewards. Retry") }
                                }
                            } else if (rewardsCatalog.isEmpty()) {
                                item { Text("No rewards available.") }
                            }
                            items(rewardsCatalog, key = { "rw_${it.id}" }) { reward ->
                                val costs = listOfNotNull(
                                    "${reward.costXp} XP".takeIf { reward.costXp > 0 },
                                    "${reward.costCoins} coins".takeIf { reward.costCoins > 0 }
                                ).joinToString(" + ")
                                val soldOut = reward.remainingStock == 0
                                ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp)) {
                                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.Top) {
                                            Icon(Icons.Filled.CardGiftcard, null, tint = MeetzoGoldDark)
                                            Column(Modifier.weight(1f)) {
                                                Text(reward.resolvedName, fontWeight = FontWeight.Bold)
                                                if (reward.description.isNotBlank()) {
                                                    Text(reward.description, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                                }
                                                reward.maxPerUser?.let { Text("${reward.claimedCount} of $it claimed", fontSize = 12.sp) }
                                            }
                                        }
                                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                            Text(costs.ifBlank { "Free" }, modifier = Modifier.weight(1f), fontWeight = FontWeight.SemiBold, color = MeetzoGoldDark)
                                            Button(
                                                enabled = !isBrowseOnly && !reward.claimed && !soldOut && pendingPurchase == null,
                                                onClick = {
                                                    if (isBrowseOnly) {
                                                        onCompleteSetup()
                                                        return@Button
                                                    }
                                                    pendingPurchase = reward.id
                                                    scope.launch {
                                                        try {
                                                            vm.claimReward(reward)
                                                                .onSuccess { isError = false; notice = "Claimed ${reward.resolvedName}!" }
                                                                .onFailure { purchaseError = reward.resolvedName to (it.message ?: "Could not claim reward") }
                                                            vm.getRewards().onSuccess { rewardsCatalog = it; catalogLoadFailed = false }
                                                            vm.getGamificationDashboard().onSuccess { dashboard = it }
                                                        } finally {
                                                            pendingPurchase = null
                                                        }
                                                    }
                                                }
                                            ) {
                                                Text(when {
                                                    reward.claimed -> "Claimed"
                                                    soldOut -> "Sold out"
                                                    pendingPurchase == reward.id -> "Claiming…"
                                                    else -> "Claim reward"
                                                })
                                            }
                                        }
                                    }
                                }
                            }
                            if (badgesCatalog.isNotEmpty()) {
                                item { Text("Collectible Profile Badges (${badgesCatalog.size})", fontWeight = FontWeight.Bold, fontSize = 18.sp) }
                                items(badgesCatalog, key = { "bdg_${it.id}" }) { b ->
                                    ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
                                        Row(Modifier.padding(12.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                            Text(gamificationIconEmoji(b.icon, b.id, b.rarity), fontSize = 22.sp)
                                            Column(Modifier.weight(1f)) {
                                                Text(b.name, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                                Text("${b.rarity.uppercase()} · ${b.description}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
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
    purchaseError?.let { (title, message) ->
        AlertDialog(
            onDismissRequest = { purchaseError = null },
            title = { Text(title) },
            text = { Text(message) },
            confirmButton = { TextButton(onClick = { purchaseError = null }) { Text("Close") } }
        )
    }
}

private fun gamificationIconEmoji(
    icon: String,
    key: String = "",
    category: String = "",
    fallback: String = "✨"
): String {
    val raw = icon.trim()
    if (raw.isNotEmpty() && raw.any { !it.isLetterOrDigit() && it != '_' && it != '-' && it != ' ' }) {
        return raw
    }
    return when (raw.lowercase()) {
        "sparkles", "sparkle", "boost", "profile_boost" -> "✨"
        "zap", "lightning", "bolt", "flash", "super_boost" -> "⚡"
        "crown", "vip", "gold", "royalty", "king", "queen" -> "👑"
        "fire", "flame", "streak", "hot" -> "🔥"
        "star", "superlike", "super_like", "stars" -> "⭐"
        "heart", "like", "love", "hearts" -> "❤️"
        "gem", "diamond", "gems" -> "💎"
        "gift", "present", "reward", "giftcard" -> "🎁"
        "trophy", "award", "winner", "rank", "leaderboard" -> "🏆"
        "medal", "badge" -> "🏅"
        "shield", "safety", "verified", "protect" -> "🛡️"
        "rocket", "launch" -> "🚀"
        "message", "chat", "bubble" -> "💬"
        "eye", "peek", "visibility", "views" -> "👀"
        "rewind", "undo", "back", "refresh" -> "↩️"
        "coin", "coins" -> "🪙"
        else -> when {
            key.contains("boost", ignoreCase = true) || category.equals("boost", ignoreCase = true) -> "⚡"
            key.contains("gold", ignoreCase = true) || key.contains("vip", ignoreCase = true) -> "👑"
            key.contains("super", ignoreCase = true) -> "⭐"
            key.contains("gift", ignoreCase = true) -> "🎁"
            else -> fallback
        }
    }
}

@Composable
private fun QuestRowCard(ch: ChallengeDto, onClaim: () -> Unit) {
    ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(ch.displayTitle, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                    Text("+${ch.resolvedXpReward} XP · +${ch.resolvedCoinReward} coins", fontSize = 12.sp, color = MeetzoGoldDark, fontWeight = FontWeight.SemiBold)
                }
                if (ch.isClaimed) {
                    Surface(color = Color(0xFFECFDF5), shape = RoundedCornerShape(999.dp)) {
                        Text("Claimed", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Color(0xFF065F46), modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp))
                    }
                } else if (ch.isCompleted) {
                    Button(onClick = onClaim, shape = RoundedCornerShape(999.dp)) { Text("Claim", fontSize = 12.sp) }
                }
            }
            AnimatedXpBar(
                label = "Progress",
                current = ch.resolvedProgress,
                target = ch.resolvedTarget,
                progressColor = MeetzoEmerald,
                trackColor = MaterialTheme.colorScheme.surfaceVariant,
                textColor = MaterialTheme.colorScheme.onSurface
            )
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun LoyaltyScreen(onBack: () -> Unit, onCompleteSetup: () -> Unit = {}) {
    val vm: WellnessSafetyViewModel = hiltViewModel()
    val userViewModel: UserViewModel = hiltViewModel()
    val myProfile by userViewModel.myProfile.observeAsState()
    val isBrowseOnly = myProfile != null && myProfile?.hasCompletedOnboarding != true
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf<LoyaltyStatusResponse?>(null) }
    var transactions by remember { mutableStateOf<List<LoyaltyTransactionDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var claimingDailyLogin by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }
    var isError by remember { mutableStateOf(false) }

    fun loadAll() {
        scope.launch {
            loading = status == null
            vm.getLoyaltyStatus()
                .onSuccess { status = it }
                .onFailure { isError = true; notice = it.message ?: "Failed to load loyalty status" }
            vm.getLoyaltyTransactions().onSuccess { transactions = it }
            loading = false
        }
    }

    LaunchedEffect(Unit) {
        userViewModel.loadMyProfile()
        loadAll()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Loyalty & VIP Perks") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = { IconButton(onClick = { loadAll() }) { Icon(Icons.Filled.Refresh, "Refresh") } }
            )
        }
    ) { padding ->
        if (loading && status == null) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(padding),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                if (isBrowseOnly) {
                    item { BrowseOnlySetupBanner(onCompleteSetup = onCompleteSetup) }
                }

                notice?.let { msg -> item { PremiumNoticeBanner(message = msg, isError = isError, onDismiss = { notice = null }) } }

                status?.let { st ->
                    val gradient = when (st.tier.lowercase()) {
                        "diamond" -> listOf(Color(0xFF0F172A), Color(0xFF1E3A8A), Color(0xFF0E7490))
                        "platinum" -> listOf(Color(0xFF1F2937), Color(0xFF334155), Color(0xFF475569))
                        "gold" -> listOf(Color(0xFF451A03), Color(0xFF78350F), Color(0xFFB45309))
                        "silver" -> listOf(Color(0xFF1E293B), Color(0xFF475569))
                        else -> listOf(MeetzoInk, MeetzoPlum, MeetzoRoyalDark)
                    }
                    item {
                        PremiumHeroBanner(
                            title = "${st.points} Loyalty Points",
                            subtitle = "Lifetime ${st.totalLifetimePoints} pts · ${st.anniversaryStreak} day check-in streak",
                            badgeText = "${st.tier.uppercase()} VIP Tier",
                            icon = Icons.Filled.WorkspacePremium,
                            gradientColors = gradient,
                            stats = listOf(
                                HeroStat("Month", "+${st.monthlyEarnings}"),
                                HeroStat("Streak", "${st.anniversaryStreak}d"),
                                HeroStat("Next", st.nextTierName.ifBlank { "Max" })
                            ),
                            actionContent = {
                                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                    if (st.nextTierPoints > 0) {
                                        AnimatedXpBar(
                                            label = "Progress to ${st.nextTierName.ifBlank { "Next Tier" }}",
                                            current = st.points,
                                            target = st.nextTierPoints
                                        )
                                    }
                                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                                        Button(
                                            onClick = {
                                                claimingDailyLogin = true
                                                scope.launch {
                                                    try {
                                                        vm.claimLoyaltyDailyLogin().onSuccess { res ->
                                                            isError = false
                                                            status = status?.copy(anniversaryStreak = res.streak, dailyLoginClaimed = true)
                                                            notice = if (res.alreadyLoggedIn || res.resolvedReward == 0) {
                                                                "Already checked in today!"
                                                            } else {
                                                                "+${res.resolvedReward} daily points! (${res.streak}d streak)"
                                                            }
                                                            loadAll()
                                                        }.onFailure {
                                                            isError = true
                                                            notice = it.message ?: "Check-in failed"
                                                        }
                                                    } finally {
                                                        claimingDailyLogin = false
                                                    }
                                                }
                                            },
                                            enabled = !isBrowseOnly && !claimingDailyLogin && !st.dailyLoginClaimed,
                                            modifier = Modifier.weight(1f),
                                            colors = ButtonDefaults.buttonColors(containerColor = MeetzoGold, contentColor = MeetzoInk)
                                        ) { Text("Daily Check-in", fontWeight = FontWeight.Bold) }
                                        OutlinedButton(
                                            enabled = !isBrowseOnly,
                                            onClick = {
                                                scope.launch {
                                                    vm.claimAnniversaryGift()
                                                        .onSuccess { isError = false; notice = "Anniversary gift claimed!"; loadAll() }
                                                        .onFailure { isError = true; notice = it.message ?: "Not eligible for anniversary gift yet" }
                                                }
                                            },
                                            border = BorderStroke(1.dp, MeetzoGoldLight),
                                            colors = ButtonDefaults.outlinedButtonColors(contentColor = MeetzoGoldLight)
                                        ) { Text("Anniversary") }
                                    }
                                }
                            }
                        )
                    }

                    if (st.features.isNotEmpty()) {
                        item {
                            ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
                                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text("Unlocked Tier Perks", fontWeight = FontWeight.Bold, fontSize = 16.sp)
                                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                        st.features.forEach { feat ->
                                            Surface(color = MeetzoGoldLight, shape = RoundedCornerShape(999.dp)) {
                                                Text("✓ $feat", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = MeetzoGoldDark, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp))
                                            }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                item { Text("Points Ledger", fontWeight = FontWeight.Bold, fontSize = 18.sp) }
                if (transactions.isEmpty()) {
                    item {
                        PremiumEmptyState(
                            icon = Icons.Filled.History,
                            title = "No Points Activity Yet",
                            subtitle = "Check in daily and complete milestones to earn loyalty points."
                        )
                    }
                } else {
                    items(transactions, key = { it.id }) { tx ->
                        ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(14.dp)) {
                            Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                Icon(
                                    imageVector = if (tx.amount >= 0) Icons.Filled.TrendingUp else Icons.Filled.Redeem,
                                    contentDescription = null,
                                    tint = if (tx.amount >= 0) MeetzoEmerald else MaterialTheme.colorScheme.error
                                )
                                Column(Modifier.weight(1f)) {
                                    Text(tx.description.ifBlank { tx.type }, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                                    Text(tx.createdAt.take(10), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Text(
                                    if (tx.amount >= 0) "+${tx.amount}" else "${tx.amount}",
                                    fontWeight = FontWeight.ExtraBold,
                                    color = if (tx.amount >= 0) MeetzoEmerald else MaterialTheme.colorScheme.error
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}
