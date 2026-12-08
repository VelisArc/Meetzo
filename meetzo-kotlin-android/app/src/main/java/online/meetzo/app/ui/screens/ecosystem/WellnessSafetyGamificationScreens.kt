package online.meetzo.app.ui.screens.ecosystem

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.*
import online.meetzo.app.ui.components.MeetzoSlider
import online.meetzo.app.utils.GeoLocationResult
import online.meetzo.app.utils.LocationHelper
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
    val scope = rememberCoroutineScope()
    var spotlight by remember { mutableStateOf<SpotlightStatusResponse?>(null) }
    var prompts by remember { mutableStateOf<List<RelationshipPromptDto>>(emptyList()) }
    var albums by remember { mutableStateOf<List<PrivateAlbumDto>>(emptyList()) }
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

    LaunchedEffect(Unit) { loadAll() }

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
                                scope.launch { vm.answerRelationshipPrompt(pr.id, ans.trim()); notice = "Saved prompt" }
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
                        if (activeShare != null) {
                            Text("Sharing active (${activeShare!!.status})")
                            OutlinedButton(onClick = {
                                scope.launch {
                                    vm.endLocationShare(activeShare!!.id).onSuccess { activeShare = null }
                                }
                            }) { Text("Stop Sharing") }
                        } else {
                            OutlinedButton(onClick = {
                                scope.launch {
                                    val geo = LocationHelper.getAccuratePosition(context) as? GeoLocationResult.Success
                                    vm.startLocationShare(120, geo?.latitude, geo?.longitude)
                                        .onSuccess { activeShare = it; notice = "Live location share started (2h)" }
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
    val scope = rememberCoroutineScope()
    var plans by remember { mutableStateOf<List<DatePlanDto>>(emptyList()) }
    var partnerName by remember { mutableStateOf("") }
    var venue by remember { mutableStateOf("") }
    var address by remember { mutableStateOf("") }
    var contactName by remember { mutableStateOf("") }
    var contactPhone by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf<String?>(null) }

    fun reload() {
        scope.launch { vm.getDatePlans().onSuccess { plans = it } }
    }

    LaunchedEffect(Unit) { reload() }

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
                        OutlinedTextField(value = partnerName, onValueChange = { partnerName = it }, label = { Text("Date partner name") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = venue, onValueChange = { venue = it }, label = { Text("Venue / place") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = address, onValueChange = { address = it }, label = { Text("Address") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = contactName, onValueChange = { contactName = it }, label = { Text("Trusted contact name") }, modifier = Modifier.fillMaxWidth())
                        OutlinedTextField(value = contactPhone, onValueChange = { contactPhone = it }, label = { Text("Trusted contact phone") }, modifier = Modifier.fillMaxWidth())
                        Button(
                            onClick = {
                                val scheduledAt = java.time.Instant.now().plusSeconds(14_400).toString()
                                scope.launch {
                                    vm.createDatePlan(
                                        CreateDatePlanRequest(
                                            partnerName = partnerName.trim(),
                                            venue = venue.trim(),
                                            address = address.trim(),
                                            scheduledAt = scheduledAt,
                                            trustedContactName = contactName.trim(),
                                            trustedContactPhone = contactPhone.trim()
                                        )
                                    ).onSuccess {
                                        partnerName = ""; venue = ""; address = ""
                                        notice = "Safety plan created!"
                                        reload()
                                    }
                                }
                            },
                            enabled = partnerName.isNotBlank() && venue.isNotBlank(),
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("Save Safety Plan") }
                    }
                }
            }
            items(plans, key = { it.id }) { plan ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("${plan.venue} with ${plan.partnerName}", fontWeight = FontWeight.Bold)
                        Text("Status: ${plan.status} · ${plan.scheduledAt}", fontSize = 12.sp)
                        @OptIn(ExperimentalLayoutApi::class)
                        FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            OutlinedButton(onClick = { scope.launch { vm.actOnDatePlan(plan.id, "checkin"); reload() } }) { Text("Check In Safe") }
                            OutlinedButton(onClick = { scope.launch { vm.actOnDatePlan(plan.id, "complete"); reload() } }) { Text("Complete") }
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

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GamificationScreen(onBack: () -> Unit) {
    val vm: WellnessSafetyViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var dashboard by remember { mutableStateOf<GamificationDashboardResponse?>(null) }
    var challenges by remember { mutableStateOf<List<ChallengeDto>>(emptyList()) }
    var achievements by remember { mutableStateOf<List<AchievementDto>>(emptyList()) }
    var shopItems by remember { mutableStateOf<List<ShopItemDto>>(emptyList()) }
    var notice by remember { mutableStateOf<String?>(null) }

    fun loadAll() {
        scope.launch {
            vm.getGamificationDashboard().onSuccess { dashboard = it }
            vm.getChallenges().onSuccess { challenges = it }
            vm.getAchievements().onSuccess { achievements = it }
            vm.getShop().onSuccess { shopItems = it }
        }
    }

    LaunchedEffect(Unit) { loadAll() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Gamification & Shop") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        LazyColumn(modifier = Modifier.fillMaxSize().padding(padding), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            notice?.let { n -> item { Text(n, color = MaterialTheme.colorScheme.primary) } }
            dashboard?.let { d ->
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Level ${d.level} · ${d.xp}/${d.nextLevelXp} XP", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                            Text("Coins: ${d.coins} · Gems: ${d.gems} · Streak: ${d.streak}d")
                            Button(onClick = {
                                scope.launch {
                                    vm.claimDailyBonus().onSuccess {
                                        notice = "Claimed +${it.bonus} coins!"
                                        loadAll()
                                    }.onFailure { notice = it.message }
                                }
                            }, modifier = Modifier.fillMaxWidth()) { Text("Claim Daily Bonus") }
                        }
                    }
                }
            }
            item { Text("Challenges", fontWeight = FontWeight.Bold, fontSize = 17.sp) }
            items(challenges, key = { it.id }) { ch ->
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(ch.title, fontWeight = FontWeight.SemiBold)
                            Text("${ch.progress}/${ch.target} · +${ch.coinReward} coins", fontSize = 12.sp)
                        }
                        if (ch.completed && !ch.claimed) {
                            Button(onClick = { scope.launch { vm.claimChallenge(ch.id); loadAll() } }) { Text("Claim") }
                        } else if (ch.claimed) {
                            Text("Claimed", color = MaterialTheme.colorScheme.primary)
                        }
                    }
                }
            }
            item { Text("Shop", fontWeight = FontWeight.Bold, fontSize = 17.sp) }
            items(shopItems, key = { it.id }) { item ->
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(item.name, fontWeight = FontWeight.SemiBold)
                            Text(item.description, fontSize = 12.sp)
                        }
                        Button(onClick = {
                            scope.launch {
                                vm.purchaseShopItem(item.id, if (item.priceCoins > 0) "coins" else "gems")
                                    .onSuccess { notice = "Purchased ${item.name}!"; loadAll() }
                                    .onFailure { notice = it.message }
                            }
                        }) { Text(if (item.priceCoins > 0) "${item.priceCoins}c" else "${item.priceGems}g") }
                    }
                }
            }
            if (achievements.isNotEmpty()) {
                item { Text("Achievements (${achievements.count { it.isActive }}/${achievements.size})", fontWeight = FontWeight.Bold, fontSize = 17.sp) }
                items(achievements.take(10), key = { it.id }) { ach ->
                    Card(Modifier.fillMaxWidth()) {
                        Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text(ach.name, fontWeight = FontWeight.Medium)
                            Text("Tier ${ach.tier}/${ach.maxTier}")
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LoyaltyScreen(onBack: () -> Unit) {
    val vm: WellnessSafetyViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var status by remember { mutableStateOf<LoyaltyStatusResponse?>(null) }
    var transactions by remember { mutableStateOf<List<LoyaltyTransactionDto>>(emptyList()) }
    var notice by remember { mutableStateOf<String?>(null) }

    fun loadAll() {
        scope.launch {
            vm.getLoyaltyStatus().onSuccess { status = it }
            vm.getLoyaltyTransactions().onSuccess { transactions = it }
        }
    }

    LaunchedEffect(Unit) { loadAll() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Loyalty & Points") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        LazyColumn(modifier = Modifier.fillMaxSize().padding(padding), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            notice?.let { n -> item { Text(n, color = MaterialTheme.colorScheme.primary) } }
            status?.let { st ->
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("${st.tier.uppercase()} Tier · ${st.points} Points", fontWeight = FontWeight.Bold, fontSize = 20.sp)
                            Text("Anniversary Streak: ${st.anniversaryStreak} · Next tier: ${st.nextTierName}")
                            @OptIn(ExperimentalLayoutApi::class)
                            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Button(onClick = {
                                    scope.launch {
                                        vm.claimLoyaltyDailyLogin().onSuccess {
                                            notice = "+${it.pointsAwarded} daily points!"
                                            loadAll()
                                        }
                                    }
                                }) { Text("Daily Check-in") }
                                OutlinedButton(onClick = {
                                    scope.launch {
                                        vm.claimAnniversaryGift().onSuccess { notice = "Anniversary gift claimed!"; loadAll() }
                                            .onFailure { notice = it.message }
                                    }
                                }) { Text("Anniversary Gift") }
                            }
                        }
                    }
                }
            }
            item { Text("Points History", fontWeight = FontWeight.Bold, fontSize = 17.sp) }
            items(transactions, key = { it.id }) { tx ->
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                        Column(Modifier.weight(1f)) {
                            Text(tx.description, fontWeight = FontWeight.Medium)
                            Text(tx.createdAt, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Text(if (tx.amount >= 0) "+${tx.amount}" else "${tx.amount}", fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                    }
                }
            }
        }
    }
}
