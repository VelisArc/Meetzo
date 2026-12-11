package online.meetzo.app.ui.screens.ecosystem

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.DebriefEntryDto
import online.meetzo.app.networking.apis.DebriefPartnerDto
import online.meetzo.app.networking.apis.DebriefPartnerView
import online.meetzo.app.networking.apis.SaveDebriefRequest
import online.meetzo.app.viewmodel.DebriefViewModel
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

private val TAG_VOCABULARY = listOf(
    "great-conversation", "funny", "great-listener", "shared-values", "similar-humor",
    "low-energy", "high-energy", "nervous", "comfortable", "spark", "no-spark",
    "aligned-futures", "different-paces", "common-interests", "different-worlds",
    "punctual", "late", "present", "distracted", "kind", "pushy", "honest",
    "guarded", "romantic", "adventurous", "chill", "ambitious", "family-oriented",
    "career-focused", "needs-space", "too-intense", "second-date-yes",
)

private val DATE_PARSER = SimpleDateFormat("yyyy-MM-dd", Locale.US)
private val DATE_DISPLAY = SimpleDateFormat("d MMM yyyy", Locale.getDefault())

private fun todayIso(): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(Date())

private fun displayDate(iso: String): String =
    runCatching { DATE_DISPLAY.format(DATE_PARSER.parse(iso) ?: Date()) }.getOrDefault(iso)

private fun isValidDate(value: String): Boolean =
    runCatching { DATE_PARSER.parse(value) != null && value.matches(Regex("""\d{4}-\d{2}-\d{2}""")) }.getOrDefault(false)

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun DebriefScreen(
    navController: androidx.navigation.NavController,
    onBack: () -> Unit,
) {
    val vm: DebriefViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()

    var tab by remember { mutableIntStateOf(0) }
    var partners by remember { mutableStateOf<List<DebriefPartnerDto>>(emptyList()) }
    var entries by remember { mutableStateOf<List<DebriefEntryDto>>(emptyList()) }
    var summaryEntries by remember { mutableIntStateOf(0) }
    var streakWeeks by remember { mutableIntStateOf(0) }
    var mutualDates by remember { mutableIntStateOf(0) }
    var insights by remember { mutableStateOf<online.meetzo.app.networking.apis.DebriefInsightsDto?>(null) }
    var loading by remember { mutableStateOf(true) }
    var saving by remember { mutableStateOf(false) }
    var notice by remember { mutableStateOf<String?>(null) }
    var error by remember { mutableStateOf<String?>(null) }

    // Composer state
    var partnerUid by remember { mutableStateOf("") }
    var dateOn by remember { mutableStateOf(todayIso()) }
    var mood by remember { mutableIntStateOf(4) }
    var energy by remember { mutableIntStateOf(4) }
    var spark by remember { mutableIntStateOf(3) }
    var comfort by remember { mutableIntStateOf(5) }
    var wouldSeeAgain by remember { mutableStateOf("yes") }
    var tags by remember { mutableStateOf<Set<String>>(emptySet()) }
    var note by remember { mutableStateOf("") }
    var share by remember { mutableStateOf(false) }

    // Mutual tab state
    var mutualPartner by remember { mutableStateOf("") }
    var partnerView by remember { mutableStateOf<DebriefPartnerView?>(null) }
    var mutualLoading by remember { mutableStateOf(false) }

    fun reload() {
        scope.launch {
            loading = true
            vm.list().onSuccess { entries = it.entries }.onFailure { error = it.message }
            vm.summary().onSuccess {
                summaryEntries = it.totalEntries
                streakWeeks = it.streakWeeks
                mutualDates = it.mutualDates
            }
            vm.insights().onSuccess { insights = it }
            vm.partners().onSuccess {
                partners = it.partners
                if (partnerUid.isBlank() && it.partners.isNotEmpty()) partnerUid = it.partners.first().uid
                if (mutualPartner.isBlank() && it.partners.isNotEmpty()) mutualPartner = it.partners.first().uid
            }
            loading = false
        }
    }

    LaunchedEffect(Unit) { reload() }

    LaunchedEffect(mutualPartner) {
        if (mutualPartner.isBlank()) { partnerView = null; return@LaunchedEffect }
        mutualLoading = true
        vm.partner(mutualPartner)
            .onSuccess { partnerView = it }
            .onFailure { error = it.message }
        mutualLoading = false
    }

    fun submit() {
        if (partnerUid.isBlank()) { error = "Choose who this reflection is about."; return }
        if (!isValidDate(dateOn)) { error = "Use a valid date (YYYY-MM-DD)."; return }
        scope.launch {
            saving = true
            error = null
            vm.save(
                SaveDebriefRequest(
                    partnerUid = partnerUid,
                    dateOn = dateOn,
                    mood = mood,
                    energy = energy,
                    spark = spark,
                    comfort = comfort,
                    wouldSeeAgain = wouldSeeAgain,
                    tags = tags.toList(),
                    note = note.trim(),
                    shareWithPartner = share,
                )
            ).onSuccess {
                notice = if (comfort <= 2) "Saved. If you felt unsafe, please open Safety — you can block or report anytime."
                    else "Saved. Honest data, gently kept."
                note = ""
                tags = emptySet()
                comfort = 5
                reload()
            }.onFailure { error = it.message }
            saving = false
        }
    }

    fun toggleShare(entry: DebriefEntryDto) {
        scope.launch {
            vm.save(
                SaveDebriefRequest(
                    partnerUid = entry.partner.uid,
                    dateOn = entry.dateOn,
                    mood = entry.mood,
                    energy = entry.energy,
                    spark = entry.spark,
                    comfort = entry.comfort,
                    wouldSeeAgain = entry.wouldSeeAgain,
                    tags = entry.tags,
                    note = entry.note,
                    shareWithPartner = !entry.shareWithPartner,
                )
            ).onSuccess { reload() }.onFailure { error = it.message }
        }
    }

    fun remove(entry: DebriefEntryDto) {
        scope.launch {
            vm.delete(entry.id).onSuccess { reload() }.onFailure { error = it.message }
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Date Debriefs", fontWeight = FontWeight.Bold) },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(padding)
                .consumeWindowInsets(padding)
                .imePadding()
        ) {
            TabRow(selectedTabIndex = tab) {
                listOf("Reflect", "Insights", "Mutual").forEachIndexed { index, label ->
                    Tab(selected = tab == index, onClick = { tab = index }, text = { Text(label) })
                }
            }

            notice?.let {
                Surface(color = MaterialTheme.colorScheme.primaryContainer) {
                    Text(it, modifier = Modifier.padding(12.dp), fontSize = 13.sp, color = MaterialTheme.colorScheme.onPrimaryContainer)
                }
            }
            error?.let {
                Surface(color = MaterialTheme.colorScheme.errorContainer) {
                    Text(it, modifier = Modifier.padding(12.dp), fontSize = 13.sp, color = MaterialTheme.colorScheme.onErrorContainer)
                }
            }

            when (tab) {
                0 -> LazyColumn(
                    modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp),
                    contentPadding = PaddingValues(vertical = 16.dp),
                    verticalArrangement = Arrangement.spacedBy(14.dp),
                ) {
                    item {
                        Card(shape = RoundedCornerShape(20.dp)) {
                            Column(Modifier.padding(16.dp)) {
                                if (summaryEntries > 0 || streakWeeks > 0 || mutualDates > 0) {
                                    Row(Modifier.fillMaxWidth().padding(bottom = 12.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                        StatCard(Modifier.weight(1f), "Entries", summaryEntries.toString())
                                        StatCard(Modifier.weight(1f), "Streak", "${streakWeeks}w")
                                        StatCard(Modifier.weight(1f), "Mutual", mutualDates.toString())
                                    }
                                }
                                Text("How did it go?", style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                                Text("Private by default. Your note and comfort score never reach your match.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)

                                Spacer(Modifier.height(12.dp))
                                Text("Who was it with?", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                if (partners.isEmpty()) {
                                    Text("No matches yet — reflect once you have one.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                } else {
                                    FlowRow(
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                        verticalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        partners.forEach { partner ->
                                            val selected = partner.uid == partnerUid
                                            InputChip(
                                                selected = selected,
                                                onClick = { partnerUid = partner.uid },
                                                label = { Text(partner.name) },
                                            )
                                        }
                                    }
                                }

                                Spacer(Modifier.height(12.dp))
                                OutlinedTextField(
                                    value = dateOn,
                                    onValueChange = { dateOn = it },
                                    label = { Text("Date (YYYY-MM-DD)") },
                                    singleLine = true,
                                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                                    modifier = Modifier.fillMaxWidth(),
                                )

                                RatingRow("Mood", mood) { mood = it }
                                RatingRow("Energy", energy) { energy = it }
                                RatingRow("Spark", spark) { spark = it }
                                RatingRow("Comfort & safety", comfort) { comfort = it }

                                if (comfort <= 2) {
                                    Spacer(Modifier.height(8.dp))
                                    Card(
                                        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer),
                                        shape = RoundedCornerShape(12.dp),
                                    ) {
                                        Text(
                                            "This didn't feel safe. You matter more than politeness — the Safety Center can help, and blocking or reporting is always anonymous.",
                                            modifier = Modifier.padding(12.dp),
                                            fontSize = 12.sp,
                                            color = MaterialTheme.colorScheme.onErrorContainer,
                                        )
                                    }
                                    TextButton(onClick = { navController.navigate("safety") }) { Text("Open Safety Center") }
                                }

                                Spacer(Modifier.height(8.dp))
                                Text("Would you see them again?", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    listOf("yes" to "Yes", "maybe" to "Maybe", "no" to "No").forEach { (value, label) ->
                                        FilterChip(selected = wouldSeeAgain == value, onClick = { wouldSeeAgain = value }, label = { Text(label) })
                                    }
                                }

                                Spacer(Modifier.height(12.dp))
                                Text("What stood out?", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                                FlowChips(
                                    options = TAG_VOCABULARY,
                                    selected = tags,
                                    onToggle = { tag -> tags = if (tag in tags) tags - tag else (tags + tag).take(8).toSet() },
                                )

                                Spacer(Modifier.height(12.dp))
                                OutlinedTextField(
                                    value = note,
                                    onValueChange = { note = it.take(2000) },
                                    label = { Text("Private note") },
                                    minLines = 3,
                                    maxLines = 6,
                                    modifier = Modifier.fillMaxWidth(),
                                )

                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .padding(top = 4.dp)
                                        .toggleable(value = share, onValueChange = { share = it }, role = Role.Checkbox),
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Checkbox(checked = share, onCheckedChange = { share = it })
                                    Spacer(Modifier.width(8.dp))
                                    Text(
                                        "Share a summary with them. Only mood, energy, spark, verdict and tags are shared — and only if they also shared theirs for the same date. Never your note or comfort score.",
                                        fontSize = 12.sp,
                                    )
                                }

                                Button(onClick = { submit() }, enabled = !saving && partnerUid.isNotBlank(), modifier = Modifier.fillMaxWidth().padding(top = 12.dp)) {
                                    if (saving) CircularProgressIndicator(modifier = Modifier.size(18.dp), strokeWidth = 2.dp)
                                    else Text("Save reflection")
                                }
                            }
                        }
                    }

                    item {
                        Text("Your reflections", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleSmall)
                    }
                    if (entries.isEmpty() && !loading) {
                        item { Text("Nothing reflected yet. Your first entry takes under a minute.", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp) }
                    }
                    items(entries, key = { it.id }) { entry ->
                        EntryCard(entry = entry, onDelete = { remove(entry) }, onToggleShare = { toggleShare(entry) })
                    }
                }

                1 -> {
                    val data = insights
                    LazyColumn(
                        modifier = Modifier.fillMaxSize().padding(16.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp),
                    ) {
                        if (data == null) {
                            item {
                                if (loading) {
                                    Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
                                        CircularProgressIndicator()
                                    }
                                } else {
                                    Card(shape = RoundedCornerShape(16.dp)) {
                                        Column(Modifier.fillMaxWidth().padding(20.dp), horizontalAlignment = Alignment.CenterHorizontally) {
                                            Text("No insights yet", fontWeight = FontWeight.SemiBold)
                                            Spacer(Modifier.height(4.dp))
                                            Text(
                                                "Log your first date reflection to see mood, spark streaks, and chemistry patterns.",
                                                fontSize = 13.sp,
                                                color = MaterialTheme.colorScheme.onSurfaceVariant
                                            )
                                        }
                                    }
                                }
                            }
                        } else {
                            item {
                                Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    StatCard(Modifier.weight(1f), "Reflections", data.totals.entries.toString())
                                    StatCard(Modifier.weight(1f), "Streak (weeks)", data.streakWeeks.toString())
                                    StatCard(Modifier.weight(1f), "Low comfort", data.totals.lowComfort.toString())
                                }
                            }
                            item {
                                Card(shape = RoundedCornerShape(16.dp)) {
                                    Column(Modifier.padding(16.dp)) {
                                        Text("Averages", fontWeight = FontWeight.SemiBold)
                                        Text("Mood ${data.totals.averageMood?.let { String.format(Locale.US, "%.1f", it) } ?: "—"} / 5", fontSize = 13.sp)
                                        Text("Energy ${data.totals.averageEnergy?.let { String.format(Locale.US, "%.1f", it) } ?: "—"} / 5", fontSize = 13.sp)
                                        Text("Spark ${data.totals.averageSpark?.let { String.format(Locale.US, "%.1f", it) } ?: "—"} / 5", fontSize = 13.sp)
                                        data.recent.sparkTrend?.let { trend ->
                                            Text(if (trend >= 0) "Spark trending up (+${String.format(Locale.US, "%.1f", trend)})" else "Spark trending down (${String.format(Locale.US, "%.1f", trend)})", fontSize = 12.sp, color = MaterialTheme.colorScheme.primary)
                                        }
                                    }
                                }
                            }
                            item {
                                Card(shape = RoundedCornerShape(16.dp)) {
                                    Column(Modifier.padding(16.dp)) {
                                        Text("Would see them again", fontWeight = FontWeight.SemiBold)
                                        Text("Yes ${data.totals.wouldSeeAgain.yes} · Maybe ${data.totals.wouldSeeAgain.maybe} · No ${data.totals.wouldSeeAgain.no}", fontSize = 13.sp)
                                    }
                                }
                            }
                            if (data.tags.isNotEmpty()) {
                                item {
                                    Card(shape = RoundedCornerShape(16.dp)) {
                                        Column(Modifier.padding(16.dp)) {
                                            Text("Tags that show up for you", fontWeight = FontWeight.SemiBold)
                                            data.tags.take(8).forEach { tag ->
                                                Text("${tag.tag.replace('-', ' ')} — ${tag.count}× · avg mood ${String.format(Locale.US, "%.1f", tag.averageMood)}", fontSize = 13.sp)
                                            }
                                        }
                                    }
                                }
                            }
                            if (data.notes.isNotEmpty()) {
                                item {
                                    Card(shape = RoundedCornerShape(16.dp)) {
                                        Column(Modifier.padding(16.dp)) {
                                            Text("What your data is telling you", fontWeight = FontWeight.SemiBold)
                                            data.notes.forEach { Text("• $it", fontSize = 13.sp, modifier = Modifier.padding(top = 4.dp)) }
                                        }
                                    }
                                }
                            }
                        }
                    }
                }

                2 -> LazyColumn(
                    modifier = Modifier.fillMaxSize().padding(16.dp),
                    verticalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    item {
                        Text("Mutual view", fontWeight = FontWeight.Bold, style = MaterialTheme.typography.titleSmall)
                        Text("Both of you must share a reflection for the same date. Only mood, energy, spark, verdict and tags are ever revealed — never notes or comfort scores.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        Spacer(Modifier.height(8.dp))
                        if (partners.isEmpty()) {
                            Text("No matches yet.", fontSize = 13.sp)
                        } else {
                            @OptIn(ExperimentalLayoutApi::class)
                            FlowRow(
                                horizontalArrangement = Arrangement.spacedBy(6.dp),
                                verticalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                partners.forEach { partner ->
                                    FilterChip(
                                        selected = partner.uid == mutualPartner,
                                        onClick = { mutualPartner = partner.uid },
                                        label = { Text(partner.name, maxLines = 1, overflow = TextOverflow.Ellipsis) }
                                    )
                                }
                            }
                        }
                    }
                    if (mutualLoading) {
                        item { CircularProgressIndicator(Modifier.align(Alignment.CenterHorizontally)) }
                    } else {
                        val view = partnerView
                        if (view == null) {
                            item { Text("Pick a match to compare reflections.", color = MaterialTheme.colorScheme.onSurfaceVariant) }
                        } else {
                            item {
                                Card(shape = RoundedCornerShape(16.dp)) {
                                    Row(Modifier.padding(16.dp), verticalAlignment = Alignment.CenterVertically) {
                                        Text(
                                            text = view.summary.averageAlignment?.toString() ?: "—",
                                            fontSize = 36.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = MaterialTheme.colorScheme.primary,
                                        )
                                        Spacer(Modifier.width(16.dp))
                                        Column {
                                            Text("Average alignment", fontWeight = FontWeight.SemiBold)
                                            Text("${view.summary.sharedDates} mutual date(s) revealed", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                    }
                                }
                            }
                            if (view.alignments.isEmpty()) {
                                item {
                                    Text("Nothing revealed yet. Once you both share a reflection for the same date, it appears here automatically.", color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 13.sp)
                                }
                            }
                            items(view.alignments, key = { it.dateOn }) { alignment ->
                                Card(shape = RoundedCornerShape(16.dp)) {
                                    Column(Modifier.padding(16.dp)) {
                                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.SpaceBetween, modifier = Modifier.fillMaxWidth()) {
                                            Text(displayDate(alignment.dateOn), fontWeight = FontWeight.SemiBold)
                                            Text(
                                                alignment.verdict.replaceFirstChar { it.uppercase() },
                                                color = when (alignment.verdict) {
                                                    "aligned" -> Color(0xFF047857)
                                                    "mixed" -> Color(0xFFB45309)
                                                    else -> Color(0xFFBE123D)
                                                },
                                                fontWeight = FontWeight.Bold,
                                                fontSize = 13.sp,
                                            )
                                        }
                                        Spacer(Modifier.height(6.dp))
                                        LinearProgressIndicator(progress = { alignment.score / 100f }, modifier = Modifier.fillMaxWidth())
                                        Text("Alignment ${alignment.score}/100 · Δ mood ${alignment.moodDiff} · Δ energy ${alignment.energyDiff} · Δ spark ${alignment.sparkDiff}", fontSize = 12.sp, modifier = Modifier.padding(top = 6.dp))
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

@Composable
private fun RatingRow(label: String, value: Int, onChange: (Int) -> Unit) {
    Column(modifier = Modifier.padding(top = 10.dp)) {
        Text(label, fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
        Row(verticalAlignment = Alignment.CenterVertically) {
            (1..5).forEach { step ->
                IconButton(onClick = { onChange(step) }, modifier = Modifier.size(36.dp)) {
                    Icon(
                        imageVector = Icons.Filled.Circle,
                        contentDescription = "$label $step of 5",
                        tint = if (step <= value) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outlineVariant,
                        modifier = Modifier.size(if (step == value) 18.dp else 13.dp),
                    )
                }
            }
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
private fun FlowChips(options: List<String>, selected: Set<String>, onToggle: (String) -> Unit) {
    FlowRow(
        modifier = Modifier.fillMaxWidth().padding(top = 4.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp)
    ) {
        options.forEach { tag ->
            FilterChip(
                selected = tag in selected,
                onClick = { onToggle(tag) },
                label = { Text(tag.replace('-', ' '), fontSize = 11.sp, maxLines = 1) },
            )
        }
    }
}

@Composable
private fun StatCard(modifier: Modifier = Modifier, label: String, value: String) {
    Card(modifier = modifier, shape = RoundedCornerShape(16.dp)) {
        Column(Modifier.padding(12.dp)) {
            Text(value, fontSize = 22.sp, fontWeight = FontWeight.Bold)
            Text(label, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

@Composable
private fun EntryCard(
    entry: DebriefEntryDto,
    onDelete: () -> Unit,
    onToggleShare: () -> Unit,
) {
    var confirm by remember { mutableStateOf(false) }
    Card(shape = RoundedCornerShape(16.dp)) {
        Column(Modifier.padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Column(Modifier.weight(1f)) {
                    Text(entry.partner.name, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
                    Text(displayDate(entry.dateOn), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                IconButton(onClick = { confirm = true }) {
                    Icon(Icons.Filled.Delete, contentDescription = "Delete reflection")
                }
            }
            Spacer(Modifier.height(6.dp))
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                // Informational labels, not actions — plain surfaces instead
                // of tappable chips with empty handlers.
                @Composable
                fun LabelChip(text: String) {
                    Surface(shape = RoundedCornerShape(8.dp), color = MaterialTheme.colorScheme.surfaceVariant) {
                        Text(text, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
                    }
                }
                LabelChip("Mood ${entry.mood}")
                LabelChip("Energy ${entry.energy}")
                LabelChip("Spark ${entry.spark}")
                LabelChip(entry.wouldSeeAgain.replaceFirstChar { c -> c.uppercase() })
            }
            if (entry.note.isNotBlank()) {
                Text(entry.note, fontSize = 12.sp, maxLines = 3, overflow = TextOverflow.Ellipsis, modifier = Modifier.padding(top = 6.dp))
            }
            TextButton(onClick = onToggleShare) {
                Text(if (entry.shareWithPartner) "Shared with them — tap to unshare" else "Share a summary with them", fontSize = 11.sp)
            }
        }
    }
    if (confirm) {
        AlertDialog(
            onDismissRequest = { confirm = false },
            title = { Text("Delete this reflection?") },
            text = { Text("This cannot be undone.") },
            confirmButton = {
                TextButton(onClick = { confirm = false; onDelete() }) { Text("Delete") }
            },
            dismissButton = { TextButton(onClick = { confirm = false }) { Text("Keep") } },
        )
    }
}
