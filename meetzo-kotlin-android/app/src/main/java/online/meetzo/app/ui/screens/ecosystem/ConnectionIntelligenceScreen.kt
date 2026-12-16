package online.meetzo.app.ui.screens.ecosystem

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.*
import online.meetzo.app.viewmodel.MatchViewModel
import online.meetzo.app.viewmodel.WellnessSafetyViewModel
import kotlin.math.roundToInt

private val VALUES_TEXT = mapOf(
    "vq_family_1" to "Close family ties and shared traditions are central to my future.",
    "vq_family_2" to "I want my partner to be deeply involved in my family and community.",
    "vq_lifestyle_1" to "Consistent daily routines matter more to me than spontaneous plans.",
    "vq_lifestyle_2" to "I recharge best with calm evenings at home rather than busy social events.",
    "vq_communication_1" to "I prefer talking through feelings immediately instead of waiting.",
    "vq_communication_2" to "Regular daily check-ins help me feel connected in a relationship.",
    "vq_ambition_1" to "Career growth and ambitious personal goals are a top priority right now.",
    "vq_ambition_2" to "I value a partner who actively pushes me toward new challenges.",
    "vq_affection_1" to "Open verbal affection and small romantic gestures mean a lot to me.",
    "vq_affection_2" to "Physical closeness is one of the primary ways I feel loved.",
    "vq_conflict_1" to "I prefer resolving disagreements calmly the same day they happen.",
    "vq_conflict_2" to "Honest feedback matters more to me than avoiding awkward conversations."
)

private val PERSONALITY_TEXT = mapOf(
    "bf_o1" to "I enjoy exploring unfamiliar ideas, art, and new perspectives.",
    "bf_o2" to "I love trying novel foods, places, or creative activities on dates.",
    "bf_o3" to "I prefer sticking strictly to familiar routines over experimenting.",
    "bf_c1" to "I follow through reliably on plans and commitments I make.",
    "bf_c2" to "I like keeping my schedule and life reasonably organized.",
    "bf_c3" to "I often leave important details until the very last minute.",
    "bf_e1" to "I gain energy from lively conversations and social gatherings.",
    "bf_e2" to "I feel comfortable starting conversations with new matches.",
    "bf_e3" to "I usually prefer quiet one-on-one time over big social energy.",
    "bf_a1" to "I naturally tune in to how other people are feeling.",
    "bf_a2" to "I strive to treat people with patience and warmth even when stressed.",
    "bf_a3" to "I tend to prioritize winning an argument over keeping harmony.",
    "bf_n1" to "I sometimes overthink ambiguous replies or silence in chat.",
    "bf_n2" to "Uncertainty in early dating can make me feel noticeably anxious.",
    "bf_n3" to "I stay calm and emotionally steady during relationship bumps."
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ConnectionIntelligenceScreen(
    navController: NavController,
    onBack: () -> Unit
) {
    val vm: WellnessSafetyViewModel = hiltViewModel()
    val matchVm: MatchViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    val clipboard = LocalClipboardManager.current

    var selectedTab by remember { mutableIntStateOf(0) } // 0 Overview, 1 Values, 2 Personality, 3 Pulse, 4 Pacing
    var loading by remember { mutableStateOf(true) }
    var busy by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }

    var summary by remember { mutableStateOf<ConnectionSummaryResponse?>(null) }
    var pulseInsights by remember { mutableStateOf<PulseInsightsResponse?>(null) }
    var valuesQuestions by remember { mutableStateOf<List<ValuesQuestionDto>>(emptyList()) }
    var valuesMe by remember { mutableStateOf<ValuesQuizMeResponse?>(null) }
    val valuesDraft = remember { mutableStateMapOf<String, Int>() }

    var personalityCatalog by remember { mutableStateOf<PersonalityCatalogResponse?>(null) }
    var personalityProfile by remember { mutableStateOf<PersonalityProfileDto?>(null) }
    var personalityInsights by remember { mutableStateOf<List<PersonalityInsightDto>>(emptyList()) }
    val personalityAnswers = remember { mutableStateMapOf<String, Int>() }
    var attachmentStyle by remember { mutableStateOf("secure") }
    var loveLanguage by remember { mutableStateOf("quality_time") }
    var conflictStyle by remember { mutableStateOf("collaborative") }

    var ghosting by remember { mutableStateOf<GhostingRadarResponse?>(null) }
    var slowDatingEnabled by remember { mutableStateOf(false) }
    var slowMaxWeek by remember { mutableIntStateOf(3) }
    var slowMinDays by remember { mutableIntStateOf(2) }
    var compatReport by remember { mutableStateOf<ConnectionCompatibilityResponse?>(null) }

    val matches by matchVm.matches.observeAsState(emptyList())

    fun loadAll() {
        scope.launch {
            loading = true
            matchVm.loadMatches()
            vm.getConnectionSummary().onSuccess { summary = it }
            vm.getPulseInsights().onSuccess { pulseInsights = it }
            vm.getValuesQuizQuestions().onSuccess { valuesQuestions = it.questions }
            vm.getMyValuesQuiz().onSuccess { me ->
                valuesMe = me
                me.answers.forEach { (k, v) -> valuesDraft[k] = v }
            }
            vm.getPersonalityCatalog().onSuccess { personalityCatalog = it }
            vm.getMyPersonality().onSuccess { p ->
                personalityProfile = p
                attachmentStyle = p.attachmentStyle
                loveLanguage = p.loveLanguagePrimary
                conflictStyle = p.conflictStyle
            }
            vm.getPersonalityInsights().onSuccess { personalityInsights = it }
            vm.getGhostingRadar().onSuccess { ghosting = it }
            vm.getSlowDating().onSuccess { slow ->
                slowDatingEnabled = slow.preferences.enabled
                slowMaxWeek = slow.preferences.maxNewConversationsPerWeek
                slowMinDays = slow.preferences.minDaysBetweenNewMatches
            }
            loading = false
        }
    }

    LaunchedEffect(Unit) { loadAll() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Connection Intelligence") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    IconButton(onClick = { loadAll() }) {
                        Icon(Icons.Filled.Refresh, contentDescription = "Refresh")
                    }
                }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
        ) {
            ScrollableTabRow(selectedTabIndex = selectedTab, edgePadding = 12.dp) {
                listOf("Overview", "Values Quiz", "Personality", "Chat Pulse", "Pacing & Match").forEachIndexed { idx, label ->
                    Tab(
                        selected = selectedTab == idx,
                        onClick = { selectedTab = idx },
                        text = { Text(label, maxLines = 1) }
                    )
                }
            }

            if (loading) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    CircularProgressIndicator()
                }
            } else {
                LazyColumn(
                    modifier = Modifier.fillMaxSize(),
                    contentPadding = PaddingValues(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    notice?.let { msg ->
                        item {
                            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)) {
                                Text(msg, modifier = Modifier.padding(12.dp), fontSize = 13.sp)
                            }
                        }
                    }

                    when (selectedTab) {
                        0 -> {
                            item {
                                Card(Modifier.fillMaxWidth()) {
                                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text("Connection Snapshot", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                                        Text("Values Archetype: ${summary?.quiz?.archetype?.replaceFirstChar { it.uppercase() } ?: "Not set"}")
                                        Text("Conversation Momentum: ${pulseInsights?.overallMomentumScore ?: 0}%")
                                        Text("Readiness Score: ${summary?.readiness?.score?.let { "$it%" } ?: "Not set"}")
                                        Text("Weekly Budget Used: ${summary?.slowDating?.status?.newConversationsThisWeek ?: 0} / $slowMaxWeek")
                                    }
                                }
                            }
                            pulseInsights?.let { insights ->
                                item {
                                    Card(Modifier.fillMaxWidth()) {
                                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Text("Weekly Insight", fontWeight = FontWeight.Bold)
                                            Text(insights.topTip, fontSize = 13.sp)
                                        }
                                    }
                                }
                            }
                        }
                        1 -> {
                            valuesMe?.takeIf { it.completed }?.let { me ->
                                item {
                                    Card(Modifier.fillMaxWidth()) {
                                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Text(
                                                "Your Values Archetype: ${me.archetype?.replaceFirstChar { it.uppercase() } ?: ""} (${me.overall}%)",
                                                fontWeight = FontWeight.Bold
                                            )
                                            me.dimensions.forEach { (dim, score) ->
                                                Text("${dim.replaceFirstChar { it.uppercase() }}: $score%", fontSize = 13.sp)
                                                LinearProgressIndicator(
                                                    progress = { (score / 100f).coerceIn(0f, 1f) },
                                                    modifier = Modifier.fillMaxWidth()
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                            items(valuesQuestions, key = { it.id }) { q ->
                                Card(Modifier.fillMaxWidth()) {
                                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                        Text(VALUES_TEXT[q.id] ?: q.id, fontWeight = FontWeight.Medium, fontSize = 14.sp)
                                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                                            (1..4).forEach { score ->
                                                FilterChip(
                                                    selected = valuesDraft[q.id] == score,
                                                    onClick = { valuesDraft[q.id] = score },
                                                    label = { Text(score.toString()) }
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                            item {
                                Button(
                                    onClick = {
                                        scope.launch {
                                            val answers = valuesQuestions.map { ValuesAnswerItem(it.id, valuesDraft[it.id] ?: 0) }
                                            if (answers.any { it.value !in 1..4 }) {
                                                notice = "Please answer all 12 questions (1–4)."
                                                return@launch
                                            }
                                            busy = true
                                            vm.submitValuesQuiz(answers)
                                                .onSuccess { notice = "Values profile saved!"; loadAll() }
                                                .onFailure { notice = it.message ?: "Failed to save values." }
                                            busy = false
                                        }
                                    },
                                    enabled = !busy && valuesQuestions.isNotEmpty(),
                                    modifier = Modifier.fillMaxWidth()
                                ) { Text("Save Values Profile") }
                            }
                        }
                        2 -> {
                            personalityProfile?.let { p ->
                                item {
                                    Card(Modifier.fillMaxWidth()) {
                                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Text("MBTI Style: ${p.mbtiType ?: "ENFJ"}", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                                            Text("Attachment: ${p.attachmentStyle} · Love Language: ${p.loveLanguagePrimary.replace('_', ' ')}", fontSize = 13.sp)
                                            listOf(
                                                "Openness" to p.openness,
                                                "Conscientiousness" to p.conscientiousness,
                                                "Extraversion" to p.extraversion,
                                                "Agreeableness" to p.agreeableness,
                                                "Sensitivity" to p.neuroticism
                                            ).forEach { (label, score) ->
                                                Text("$label: ${score.roundToInt()}/100", fontSize = 12.sp)
                                                LinearProgressIndicator(
                                                    progress = { (score.toFloat() / 100f).coerceIn(0f, 1f) },
                                                    modifier = Modifier.fillMaxWidth()
                                                )
                                            }
                                        }
                                    }
                                }
                            }
                            items(personalityInsights, key = { it.id }) { ins ->
                                Card(Modifier.fillMaxWidth()) {
                                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                        Text(ins.title, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                        Text(ins.content, fontSize = 13.sp)
                                        if (ins.isRead == 0) {
                                            TextButton(onClick = {
                                                scope.launch {
                                                    vm.markPersonalityInsightRead(ins.id)
                                                    loadAll()
                                                }
                                            }) { Text("Mark read") }
                                        }
                                    }
                                }
                            }
                            personalityCatalog?.let { cat ->
                                items(cat.questions, key = { it.id }) { q ->
                                    Card(Modifier.fillMaxWidth()) {
                                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Text(PERSONALITY_TEXT[q.id] ?: q.id, fontSize = 14.sp)
                                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceEvenly) {
                                                (1..5).forEach { score ->
                                                    FilterChip(
                                                        selected = personalityAnswers[q.id] == score,
                                                        onClick = { personalityAnswers[q.id] = score },
                                                        label = { Text(score.toString()) }
                                                    )
                                                }
                                            }
                                        }
                                    }
                                }
                                item {
                                    Button(
                                        onClick = {
                                            scope.launch {
                                                busy = true
                                                val req = if (personalityAnswers.size == cat.questions.size) {
                                                    PersonalityAssessmentRequest(
                                                        answers = personalityAnswers.toMap(),
                                                        attachmentStyle = attachmentStyle,
                                                        loveLanguagePrimary = loveLanguage,
                                                        conflictStyle = conflictStyle
                                                    )
                                                } else {
                                                    PersonalityAssessmentRequest(
                                                        extraversion = personalityProfile?.extraversion?.roundToInt() ?: 60,
                                                        agreeableness = personalityProfile?.agreeableness?.roundToInt() ?: 70,
                                                        conscientiousness = personalityProfile?.conscientiousness?.roundToInt() ?: 65,
                                                        neuroticism = personalityProfile?.neuroticism?.roundToInt() ?: 35,
                                                        openness = personalityProfile?.openness?.roundToInt() ?: 75,
                                                        attachmentStyle = attachmentStyle,
                                                        loveLanguagePrimary = loveLanguage,
                                                        conflictStyle = conflictStyle
                                                    )
                                                }
                                                vm.submitPersonality(req)
                                                    .onSuccess { notice = "Personality profile updated!"; loadAll() }
                                                    .onFailure { notice = it.message ?: "Failed to save personality." }
                                                busy = false
                                            }
                                        },
                                        enabled = !busy,
                                        modifier = Modifier.fillMaxWidth()
                                    ) { Text("Save Personality Check-In") }
                                }
                            }
                        }
                        3 -> {
                            val list = ghosting?.conversations.orEmpty()
                            if (list.isEmpty()) {
                                item {
                                    Card(Modifier.fillMaxWidth()) {
                                        Text(
                                            "All your active conversations have healthy momentum.",
                                            modifier = Modifier.padding(16.dp)
                                        )
                                    }
                                }
                            } else {
                                items(list, key = { it.matchId }) { item ->
                                    Card(Modifier.fillMaxWidth()) {
                                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                                Text("${item.daysSilent} days quiet", fontWeight = FontWeight.Bold)
                                                AssistChip(onClick = {}, label = { Text(item.risk.uppercase()) })
                                            }
                                            Text(item.suggestedOpener, fontSize = 13.sp)
                                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                                Button(onClick = {
                                                    scope.launch {
                                                        vm.nudgeGhostingMatch(item.matchId)
                                                            .onSuccess { res ->
                                                                clipboard.setText(AnnotatedString(res.message.ifBlank { item.suggestedOpener }))
                                                                notice = "Opener copied and logged!"
                                                            }
                                                            .onFailure { notice = it.message }
                                                    }
                                                }) { Text("Copy & Log Opener") }
                                                OutlinedButton(onClick = { navController.navigate("chat/${item.matchId}") }) {
                                                    Text("Open Chat")
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        4 -> {
                            item {
                                Card(Modifier.fillMaxWidth()) {
                                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                                        Text("Slow Dating Pacing", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                            Text("Enable mindful pacing")
                                            Switch(checked = slowDatingEnabled, onCheckedChange = { slowDatingEnabled = it })
                                        }
                                        Text("Max new conversations / week: $slowMaxWeek")
                                        Slider(
                                            value = slowMaxWeek.toFloat(),
                                            onValueChange = { slowMaxWeek = it.roundToInt() },
                                            valueRange = 1f..21f
                                        )
                                        Text("Min days between matches: $slowMinDays")
                                        Slider(
                                            value = slowMinDays.toFloat(),
                                            onValueChange = { slowMinDays = it.roundToInt() },
                                            valueRange = 0f..14f
                                        )
                                        Button(
                                            onClick = {
                                                scope.launch {
                                                    vm.updateSlowDating(slowDatingEnabled, slowMaxWeek, slowMinDays)
                                                        .onSuccess { notice = "Pacing preferences saved!"; loadAll() }
                                                        .onFailure { notice = it.message }
                                                }
                                            },
                                            modifier = Modifier.fillMaxWidth()
                                        ) { Text("Save Pacing") }
                                    }
                                }
                            }
                            if (matches.isNotEmpty()) {
                                item { Text("Match Chemistry Inspector", fontWeight = FontWeight.Bold, fontSize = 17.sp) }
                                items(matches.take(10), key = { it.id }) { m ->
                                    Card(Modifier.fillMaxWidth()) {
                                        Row(
                                            Modifier.fillMaxWidth().padding(12.dp),
                                            horizontalArrangement = Arrangement.SpaceBetween,
                                            verticalAlignment = Alignment.CenterVertically
                                        ) {
                                            Text(m.partner.ifBlank { m.partnerUid.ifBlank { m.id } }, fontWeight = FontWeight.SemiBold)
                                            Button(onClick = {
                                                scope.launch {
                                                    vm.getMatchCompatibility(m.id)
                                                        .onSuccess { compatReport = it }
                                                        .onFailure { notice = it.message }
                                                }
                                            }) { Text("Analyze") }
                                        }
                                    }
                                }
                            }
                            compatReport?.let { rep ->
                                item {
                                    Card(
                                        Modifier.fillMaxWidth(),
                                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.secondaryContainer)
                                    ) {
                                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                            Text("Overall Compatibility: ${rep.overall}%", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                                            Text("Shared Interests: ${rep.interestsAlignment}% · Values: ${rep.valuesAlignment?.let { "$it%" } ?: "N/A"}")
                                            rep.actionableTips.forEach { tip -> Text("• $tip", fontSize = 13.sp) }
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
