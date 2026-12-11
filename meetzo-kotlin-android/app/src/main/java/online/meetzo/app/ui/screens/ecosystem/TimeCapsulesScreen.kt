package online.meetzo.app.ui.screens.ecosystem

import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.CreateTimeCapsuleRequest
import online.meetzo.app.networking.apis.EligibleMatchDto
import online.meetzo.app.networking.apis.TimeCapsuleDto
import online.meetzo.app.networking.apis.TimeCapsuleIdeaDto
import online.meetzo.app.networking.apis.TimeCapsuleStatsDto
import online.meetzo.app.viewmodel.SocialViewModel
import online.meetzo.app.viewmodel.TimeCapsulesViewModel
import online.meetzo.app.utils.SecureStorage
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

private val ISO_UTC = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
    timeZone = TimeZone.getTimeZone("UTC")
}
private val ISO_UTC_NO_MS = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).apply {
    timeZone = TimeZone.getTimeZone("UTC")
}
private val LOCAL_INPUT = SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.getDefault())
private val LOCAL_DISPLAY = SimpleDateFormat("d MMM yyyy, HH:mm", Locale.getDefault())

private fun parseIso(iso: String): Date? =
    runCatching { ISO_UTC.parse(iso) }.getOrNull()
        ?: runCatching { ISO_UTC_NO_MS.parse(iso.replace("+00:00", "Z")) }.getOrNull()
        ?: runCatching { java.util.Date.from(java.time.Instant.parse(iso)) }.getOrNull()

private fun isoToLocalInput(iso: String): String =
    runCatching { LOCAL_INPUT.format(parseIso(iso) ?: Date()) }.getOrDefault(LOCAL_INPUT.format(Date()))

private fun localInputToIso(value: String): String? =
    runCatching { ISO_UTC.format(LOCAL_INPUT.parse(value) ?: return null) }.getOrNull()

private fun displayDate(iso: String?): String {
    if (iso.isNullOrBlank()) return "—"
    return runCatching { LOCAL_DISPLAY.format(parseIso(iso) ?: return "—") }.getOrDefault("—")
}

private val THEMES = listOf("rose", "sunset", "ocean", "forest", "midnight", "lavender")
private fun themeColor(theme: String): androidx.compose.ui.graphics.Color = when (theme.lowercase()) {
    "rose" -> androidx.compose.ui.graphics.Color(0xFFE11D48)
    "sunset" -> androidx.compose.ui.graphics.Color(0xFFF97316)
    "ocean" -> androidx.compose.ui.graphics.Color(0xFF0284C7)
    "forest" -> androidx.compose.ui.graphics.Color(0xFF059669)
    "midnight" -> androidx.compose.ui.graphics.Color(0xFF312E81)
    else -> androidx.compose.ui.graphics.Color(0xFF7C3AED)
}
private val REACTIONS = listOf("heart" to "Love", "laugh" to "Laughed", "tears" to "Moved", "wow" to "Wow", "hug" to "Hug")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TimeCapsulesScreen(
    navController: androidx.navigation.NavController,
    onBack: () -> Unit
) {
    val vm: TimeCapsulesViewModel = hiltViewModel()
    val socialVm: SocialViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()

    var tab by remember { mutableIntStateOf(0) }
    var items by remember { mutableStateOf<List<TimeCapsuleDto>>(emptyList()) }
    var stats by remember { mutableStateOf(TimeCapsuleStatsDto()) }
    var ideas by remember { mutableStateOf<List<TimeCapsuleIdeaDto>>(emptyList()) }
    var matches by remember { mutableStateOf<List<EligibleMatchDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var notice by remember { mutableStateOf<String?>(null) }
    var selected by remember { mutableStateOf<TimeCapsuleDto?>(null) }

    var showCompose by remember { mutableStateOf(false) }
    var recipient by remember { mutableStateOf("self") }
    var title by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var unlockInput by remember {
        mutableStateOf(LOCAL_INPUT.format(Date(System.currentTimeMillis() + 24 * 60 * 60_000)))
    }
    var theme by remember { mutableStateOf("rose") }
    var saving by remember { mutableStateOf(false) }
    var acting by remember { mutableStateOf<String?>(null) }

    fun load() {
        scope.launch {
            loading = true
            vm.list(if (tab == 0) "inbox" else "sent").onSuccess { items = it.items }
                .onFailure { notice = it.message }
            vm.stats().onSuccess { stats = it.stats; ideas = it.ideas }
            socialVm.getEligibleMatches().onSuccess { matches = it }
            loading = false
        }
    }

    LaunchedEffect(tab) { load() }

    fun seal() {
        val iso = localInputToIso(unlockInput)
        if (iso == null) { notice = "Use the format yyyy-MM-dd HH:mm"; return }
        if (title.trim().length < 2 || message.isBlank()) { notice = "Add a title and a letter."; return }
        scope.launch {
            saving = true
            val matchId = recipient.removePrefix("match:").takeIf { recipient.startsWith("match:") }
            val selfUid = SecureStorage.getInstanceOrNull()?.getUserId()
            if (recipient == "self" && selfUid.isNullOrBlank()) {
                notice = "Your session is not ready yet."
                saving = false
                return@launch
            }
            vm.create(
                CreateTimeCapsuleRequest(
                    matchId = matchId,
                    recipientUid = if (recipient == "self") selfUid else null,
                    title = title.trim(),
                    message = message.trim(),
                    unlockAt = iso,
                    theme = theme
                )
            ).onSuccess {
                showCompose = false
                title = ""; message = ""; theme = "rose"
                notice = "Sealed. It will open when the moment arrives."
                load()
            }.onFailure { notice = it.message }
            saving = false
        }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Time Capsules") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = { IconButton(onClick = { showCompose = true }) { Icon(Icons.Filled.Add, "Seal capsule") } }
            )
        },
        floatingActionButton = {
            FloatingActionButton(onClick = { showCompose = true }) { Icon(Icons.Filled.Mail, "Seal capsule") }
        }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            notice?.let {
                Text(it, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(horizontal = 16.dp, vertical = 6.dp))
            }
            Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 6.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                StatChip("Sealed", stats.sealedSent, Modifier.weight(1f))
                StatChip("Waiting", stats.sealedReceived, Modifier.weight(1f))
                StatChip("Ready", stats.awaitingOpen, Modifier.weight(1f))
                StatChip("Opened", stats.openedReceived, Modifier.weight(1f))
            }
            stats.nextUnlockAt?.let {
                Text(
                    "“${stats.nextUnlockTitle ?: "A capsule"}” opens ${displayDate(it)}",
                    fontSize = 12.sp,
                    modifier = Modifier.padding(horizontal = 16.dp, vertical = 2.dp)
                )
            }
            TabRow(selectedTabIndex = tab) {
                Tab(selected = tab == 0, onClick = { tab = 0 }, text = { Text("Inbox") })
                Tab(selected = tab == 1, onClick = { tab = 1 }, text = { Text("Sent") })
            }
            if (loading) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
            } else if (items.isEmpty()) {
                Column(
                    Modifier.fillMaxSize().padding(32.dp),
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.Center
                ) {
                    Icon(Icons.Filled.Mail, null, modifier = Modifier.size(56.dp), tint = MaterialTheme.colorScheme.primary)
                    Spacer(Modifier.height(8.dp))
                    Text("No capsules yet", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                    Text("Seal a letter for a match, or for your future self.", fontSize = 13.sp)
                }
            } else {
                LazyColumn(
                    contentPadding = PaddingValues(start = 16.dp, top = 16.dp, end = 16.dp, bottom = 88.dp),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    items(items, key = { it.id }) { capsule ->
                        CapsuleCard(capsule) { selected = capsule }
                    }
                }
            }
        }
    }

    if (showCompose) {
        AlertDialog(
            onDismissRequest = { showCompose = false },
            title = { Text("Seal a capsule") },
            text = {
                Column(Modifier.heightIn(max = 480.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("It stays sealed until the unlock moment.", fontSize = 12.sp)
                    var expanded by remember { mutableStateOf(false) }
                    val recipientLabel = if (recipient == "self") "My future self"
                    else matches.firstOrNull { "match:${it.matchId}" == recipient }?.partner?.name ?: "Choose"
                    ExposedDropdownMenuBox(expanded = expanded, onExpandedChange = { expanded = it }) {
                        OutlinedTextField(
                            value = recipientLabel,
                            onValueChange = {},
                            readOnly = true,
                            label = { Text("For") },
                            trailingIcon = { ExposedDropdownMenuDefaults.TrailingIcon(expanded) },
                            modifier = Modifier.menuAnchor(MenuAnchorType.PrimaryNotEditable).fillMaxWidth()
                        )
                        ExposedDropdownMenu(expanded = expanded, onDismissRequest = { expanded = false }) {
                            DropdownMenuItem(text = { Text("My future self") }, onClick = { recipient = "self"; expanded = false })
                            matches.forEach { match ->
                                DropdownMenuItem(
                                    text = { Text(match.partner.name.ifBlank { "Match" }) },
                                    onClick = { recipient = "match:${match.matchId}"; expanded = false }
                                )
                            }
                        }
                    }
                    OutlinedTextField(
                        value = title,
                        onValueChange = { title = it.take(90) },
                        label = { Text("Title") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = message,
                        onValueChange = { message = it.take(5000) },
                        label = { Text("Letter") },
                        minLines = 3,
                        maxLines = 6,
                        modifier = Modifier.fillMaxWidth()
                    )
                    OutlinedTextField(
                        value = unlockInput,
                        onValueChange = { unlockInput = it },
                        label = { Text("Opens at (yyyy-MM-dd HH:mm)") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Text("Envelope", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                    @OptIn(ExperimentalLayoutApi::class)
                    FlowRow(
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalArrangement = Arrangement.spacedBy(6.dp)
                    ) {
                        THEMES.forEach { value ->
                            val swatch = themeColor(value)
                            FilterChip(
                                selected = theme == value,
                                onClick = { theme = value },
                                leadingIcon = {
                                    androidx.compose.foundation.Canvas(Modifier.size(10.dp)) {
                                        drawCircle(swatch)
                                    }
                                },
                                label = { Text(value.replaceFirstChar { it.uppercase() }) }
                            )
                        }
                    }
                    if (ideas.isNotEmpty()) {
                        Text("Need an idea?", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        ideas.take(2).forEach { idea ->
                            TextButton(onClick = { title = idea.category.replaceFirstChar { it.uppercase() }; message = idea.prompt }) {
                                Text(idea.prompt, maxLines = 2, overflow = TextOverflow.Ellipsis)
                            }
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = { seal() }, enabled = !saving) {
                    if (saving) CircularProgressIndicator(Modifier.size(16.dp), strokeWidth = 2.dp) else Text("Seal")
                }
            },
            dismissButton = { TextButton(onClick = { showCompose = false }) { Text("Cancel") } }
        )
    }

    selected?.let { capsule ->
        AlertDialog(
            onDismissRequest = { selected = null },
            title = {
                Column {
                    Text(capsule.title, fontWeight = FontWeight.Bold)
                    Text(
                        if (capsule.isSender) "To ${capsule.recipient.name}" else "From ${capsule.sender.name}",
                        fontSize = 12.sp
                    )
                }
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        // Informational labels, not actions — plain surfaces
                        // instead of tappable chips with empty handlers.
                        Surface(shape = RoundedCornerShape(8.dp), color = MaterialTheme.colorScheme.surfaceVariant) {
                            Text(capsule.status.replaceFirstChar { it.uppercase() }, fontSize = 12.sp, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
                        }
                        Surface(shape = RoundedCornerShape(8.dp), color = MaterialTheme.colorScheme.surfaceVariant) {
                            Text(displayDate(capsule.unlockAt), fontSize = 12.sp, modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp))
                        }
                    }
                    if (capsule.locked) {
                        Card {
                            Column(Modifier.padding(20.dp).fillMaxWidth(), horizontalAlignment = Alignment.CenterHorizontally) {
                                Icon(Icons.Filled.Lock, null)
                                Text("Still sealed", fontWeight = FontWeight.SemiBold)
                                Text("It opens ${displayDate(capsule.unlockAt)}.", fontSize = 12.sp)
                            }
                        }
                    } else {
                        Text(capsule.message.orEmpty(), fontSize = 14.sp)
                    }
                    if (capsule.status == "opened") {
                        Text("How did it feel?", fontSize = 12.sp, fontWeight = FontWeight.SemiBold)
                        @OptIn(ExperimentalLayoutApi::class)
                        FlowRow(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalArrangement = Arrangement.spacedBy(6.dp)
                        ) {
                            REACTIONS.forEach { (id, label) ->
                                FilterChip(
                                    selected = capsule.reaction == id,
                                    enabled = capsule.canReact && acting == null,
                                    onClick = {
                                        scope.launch {
                                            acting = id
                                            vm.react(capsule.id, id).onSuccess {
                                                vm.get(capsule.id).onSuccess { selected = it }
                                            }.onFailure { notice = it.message }
                                            acting = null
                                        }
                                    },
                                    label = { Text(label, fontSize = 11.sp) }
                                )
                            }
                        }
                    }
                }
            },
            confirmButton = {
                when {
                    capsule.canOpen -> TextButton(onClick = {
                        scope.launch {
                            acting = "open"
                            vm.open(capsule.id).onSuccess { selected = it; load() }.onFailure { notice = it.message }
                            acting = null
                        }
                    }, enabled = acting == null) { Text(if (acting == "open") "Opening…" else "Open") }
                    capsule.canCancel -> TextButton(onClick = {
                        scope.launch {
                            acting = "cancel"
                            vm.cancel(capsule.id).onSuccess { selected = null; load() }.onFailure { notice = it.message }
                            acting = null
                        }
                    }, enabled = acting == null) { Text("Withdraw") }
                    else -> TextButton(onClick = { selected = null }) { Text("Close") }
                }
            },
            dismissButton = { TextButton(onClick = { selected = null }) { Text("Back") } }
        )
    }
}

@Composable
private fun StatChip(label: String, value: Int, modifier: Modifier = Modifier) {
    Card(modifier) {
        Column(Modifier.padding(10.dp)) {
            Text("$value", fontWeight = FontWeight.Bold, fontSize = 18.sp)
            Text(label, fontSize = 10.sp)
        }
    }
}

@Composable
private fun CapsuleCard(capsule: TimeCapsuleDto, onClick: () -> Unit) {
    val accent = themeColor(capsule.theme)
    Card(
        onClick = onClick,
        border = androidx.compose.foundation.BorderStroke(1.dp, accent.copy(alpha = 0.25f))
    ) {
        Column(Modifier.fillMaxWidth().padding(14.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                androidx.compose.foundation.Canvas(Modifier.size(8.dp)) { drawCircle(accent) }
                Spacer(Modifier.width(6.dp))
                Icon(
                    if (capsule.locked) Icons.Filled.Lock else Icons.Filled.LockOpen,
                    null,
                    modifier = Modifier.size(16.dp),
                    tint = accent
                )
                Spacer(Modifier.width(6.dp))
                Text(
                    capsule.status.replaceFirstChar { it.uppercase() },
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    color = accent
                )
                Spacer(Modifier.weight(1f))
                Text(displayDate(capsule.unlockAt), fontSize = 10.sp)
            }
            Spacer(Modifier.height(6.dp))
            Text(capsule.title, fontWeight = FontWeight.SemiBold, maxLines = 2, overflow = TextOverflow.Ellipsis)
            Text(
                if (capsule.isSender) "To ${capsule.recipient.name}" else "From ${capsule.sender.name}",
                fontSize = 12.sp
            )
        }
    }
}
