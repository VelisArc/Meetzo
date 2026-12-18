package online.meetzo.app.ui.screens.ecosystem

import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.AdminCheckResponse
import online.meetzo.app.networking.apis.AdminErrorMonitorResponse
import online.meetzo.app.networking.apis.AdminFeedbackItem
import online.meetzo.app.utils.QrCodeGenerator
import online.meetzo.app.viewmodel.AdminViewModel
import online.meetzo.app.viewmodel.SocialViewModel

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AdminScreen(onBack: () -> Unit) {
    val vm: AdminViewModel = hiltViewModel()
    var check by remember { mutableStateOf<AdminCheckResponse?>(null) }
    var stats by remember { mutableStateOf<Map<String, kotlinx.serialization.json.JsonElement>>(emptyMap()) }
    var flags by remember { mutableStateOf<Map<String, kotlinx.serialization.json.JsonElement>>(emptyMap()) }
    var ecoOverview by remember { mutableStateOf<Map<String, kotlinx.serialization.json.JsonElement>>(emptyMap()) }
    var governance by remember { mutableStateOf<Map<String, kotlinx.serialization.json.JsonElement>>(emptyMap()) }
    var spotlightStats by remember { mutableStateOf<Map<String, kotlinx.serialization.json.JsonElement>>(emptyMap()) }
    var errorMonitor by remember { mutableStateOf<AdminErrorMonitorResponse?>(null) }
    var adminFeedback by remember { mutableStateOf<List<AdminFeedbackItem>>(emptyList()) }
    var deleteUidInput by remember { mutableStateOf("") }
    var deleteConfirmOpen by remember { mutableStateOf(false) }
    var deleteNotice by remember { mutableStateOf<String?>(null) }
    val scope = rememberCoroutineScope()
    var loading by remember { mutableStateOf(true) }
    var adminError by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        val res = vm.checkAdmin()
        check = res.getOrNull()
        if (res.isFailure) adminError = res.exceptionOrNull()?.message
        if (check?.isAdmin == true) {
            vm.getStats().getOrNull()?.let { stats = it }
            vm.getEcosystemFlags().getOrNull()?.let { flags = it }
            vm.getEcosystemOverview().getOrNull()?.let { ecoOverview = it }
            vm.getGovernanceDashboard().getOrNull()?.let { governance = it }
            vm.getSpotlightStats().getOrNull()?.let { spotlightStats = it }
            vm.getObservabilityErrors().getOrNull()?.let { errorMonitor = it }
            vm.getAdminFeedback().getOrNull()?.let { adminFeedback = it }
        }
        loading = false
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Admin & Ecosystem Ops") },
                navigationIcon = {
                    IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") }
                }
            )
        }
    ) { padding ->
        if (loading) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
                CircularProgressIndicator()
            }
        } else if (check?.isAdmin != true) {
            Box(Modifier.fillMaxSize().padding(padding).padding(24.dp), contentAlignment = Alignment.Center) {
                Text(
                    if (check != null) "Staff admin access is required to view this console." else "Unable to verify admin access. Please check your connection and try again.",
                    color = MaterialTheme.colorScheme.onSurfaceVariant
                )
            }
        } else {
            LazyColumn(
                modifier = Modifier.fillMaxSize().padding(padding),
                contentPadding = PaddingValues(16.dp),
                verticalArrangement = Arrangement.spacedBy(12.dp)
            ) {
                item {
                    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer)) {
                        Column(Modifier.fillMaxWidth().padding(16.dp)) {
                            Text("Role: ${check?.role ?: "admin"}", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                            Text("Platform Metrics & Feature Flags", fontSize = 13.sp)
                        }
                    }
                }
                if (stats.isNotEmpty()) {
                    item {
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Platform Stats", fontWeight = FontWeight.Bold)
                                stats.entries.take(20).forEach { (k, v) ->
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        Text(k, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        Text(v.toString().trim('"'), fontSize = 13.sp, fontWeight = FontWeight.SemiBold)
                                    }
                                }
                            }
                        }
                    }
                }
                if (flags.isNotEmpty()) {
                    item {
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Ecosystem Flags", fontWeight = FontWeight.Bold)
                                flags.entries.take(20).forEach { (k, v) ->
                                    Text("$k: $v", fontSize = 12.sp)
                                }
                            }
                        }
                    }
                }
                if (ecoOverview.isNotEmpty()) {
                    item {
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Ecosystem Command Pulse", fontWeight = FontWeight.Bold)
                                ecoOverview.entries.take(12).forEach { (k, v) ->
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        Text(k, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        Text(v.toString().take(80), fontSize = 12.sp)
                                    }
                                }
                            }
                        }
                    }
                }
                if (governance.isNotEmpty()) {
                    item {
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Governance & Compliance", fontWeight = FontWeight.Bold)
                                governance.entries.take(10).forEach { (k, v) ->
                                    Text("$k: $v", fontSize = 12.sp)
                                }
                            }
                        }
                    }
                }
                if (spotlightStats.isNotEmpty()) {
                    item {
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text("Spotlight Performance", fontWeight = FontWeight.Bold)
                                spotlightStats["totals"]?.let { Text("Totals: $it", fontSize = 12.sp) }
                            }
                        }
                    }
                }
                errorMonitor?.let { mon ->
                    item {
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(
                                    "HTTP Errors (${mon.trafficSummary.days}d): ${mon.trafficSummary.totalErrors} (${mon.trafficSummary.errors4xx} 4xx · ${mon.trafficSummary.errors5xx} 5xx)",
                                    fontWeight = FontWeight.Bold
                                )
                                Text(
                                    "Runtime Captures: ${mon.summary.openIssues} open · ${mon.summary.criticalOpen} critical",
                                    fontSize = 12.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                                mon.trafficErrors.take(12).forEach { terr ->
                                    HorizontalDivider()
                                    Text("[HTTP ${terr.status}] ${terr.method} ${terr.path} (×${terr.hits})", fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                                    Text("Why: ${terr.rootCause}", fontSize = 11.sp, color = MaterialTheme.colorScheme.error)
                                }
                                if (mon.errors.isNotEmpty()) {
                                    mon.errors.take(8).forEach { err ->
                                        HorizontalDivider()
                                        Text("[${err.source.uppercase()}] ${err.errorName}${err.httpStatus?.let { " HTTP $it" } ?: ""} (×${err.occurrences})", fontWeight = FontWeight.SemiBold, fontSize = 12.sp)
                                        Text(err.message, fontSize = 12.sp)
                                        Text("Why: ${err.rootCause}", fontSize = 11.sp, color = MaterialTheme.colorScheme.error)
                                    }
                                }
                            }
                        }
                    }
                }
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Manual Account Deletion", fontWeight = FontWeight.Bold)
                            OutlinedTextField(
                                value = deleteUidInput,
                                onValueChange = { deleteUidInput = it },
                                label = { Text("Target User UID") },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                            deleteNotice?.let { Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.primary) }
                            Button(
                                onClick = { deleteConfirmOpen = true },
                                enabled = deleteUidInput.trim().isNotEmpty(),
                                colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)
                            ) {
                                Text("Delete Account Permanently")
                            }
                        }
                    }
                }
                if (adminFeedback.isNotEmpty()) {
                    item {
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text("Member Feedback (${adminFeedback.size} open)", fontWeight = FontWeight.Bold)
                                adminFeedback.take(10).forEach { fb ->
                                    HorizontalDivider()
                                    val who = fb.senderDisplay ?: fb.senderName ?: fb.fullName ?: fb.email ?: fb.uid
                                    Text(
                                        "$who · ${(fb.category ?: "general").uppercase()}${fb.rating?.let { " · ★$it/5" } ?: ""}",
                                        fontWeight = FontWeight.SemiBold,
                                        fontSize = 12.sp
                                    )
                                    if (!fb.email.isNullOrBlank()) {
                                        Text("${fb.email} · UID ${fb.uid.take(10)}", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                    Text(fb.message, fontSize = 12.sp)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    if (deleteConfirmOpen) {
        val targetUid = deleteUidInput.trim()
        AlertDialog(
            onDismissRequest = { deleteConfirmOpen = false },
            title = { Text("Permanently delete account?") },
            text = { Text("This immediately erases profile, media, matches, and messages for UID: $targetUid. Cannot be undone.") },
            confirmButton = {
                TextButton(onClick = {
                    deleteConfirmOpen = false
                    scope.launch {
                        vm.deleteAdminUser(targetUid, "permanent")
                            .onSuccess { deleteNotice = "Permanently deleted $targetUid"; deleteUidInput = "" }
                            .onFailure { deleteNotice = it.message ?: "Delete failed" }
                    }
                }) { Text("Delete Permanently", color = MaterialTheme.colorScheme.error) }
            },
            dismissButton = {
                TextButton(onClick = { deleteConfirmOpen = false }) { Text("Cancel") }
            }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun EventCheckinScreen(
    initialEventId: String?,
    initialToken: String?,
    onBack: () -> Unit
) {
    val vm: SocialViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var eventId by remember { mutableStateOf(initialEventId.orEmpty()) }
    var token by remember { mutableStateOf(initialToken.orEmpty()) }
    var status by remember { mutableStateOf<String?>(null) }
    var busy by remember { mutableStateOf(false) }

    val qrBitmap = remember(eventId, token) {
        val payload = if (token.isNotBlank()) {
            "https://meetzo.online/events/checkin?event=$eventId&token=$token"
        } else if (eventId.isNotBlank()) {
            "https://meetzo.online/events/checkin?event=$eventId"
        } else ""
        if (payload.isNotBlank()) QrCodeGenerator.generateBitmap(payload, 440) else null
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Event Check-in") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).padding(20.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp),
            horizontalAlignment = Alignment.CenterHorizontally
        ) {
            if (qrBitmap != null) {
                Card(shape = RoundedCornerShape(20.dp)) {
                    Image(
                        bitmap = qrBitmap.asImageBitmap(),
                        contentDescription = "Event check-in QR code",
                        modifier = Modifier.size(210.dp).padding(14.dp)
                    )
                }
            }
            OutlinedTextField(
                value = eventId,
                onValueChange = { eventId = it },
                label = { Text("Event ID") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            OutlinedTextField(
                value = token,
                onValueChange = { token = it },
                label = { Text("Check-in Token (optional)") },
                singleLine = true,
                modifier = Modifier.fillMaxWidth()
            )
            Button(
                onClick = {
                    scope.launch {
                        busy = true
                        val res = if (token.isNotBlank()) {
                            vm.checkinCommunityEvent(eventId.trim(), token.trim())
                        } else {
                            vm.checkinToEvent(eventId.trim(), null)
                        }
                        res.onSuccess {
                            status = if (it.alreadyCheckedIn) "Already checked in!" else "Check-in confirmed!"
                        }.onFailure {
                            status = it.message ?: "Check-in failed"
                        }
                        busy = false
                    }
                },
                enabled = !busy && eventId.isNotBlank(),
                modifier = Modifier.fillMaxWidth().height(50.dp)
            ) {
                Text(if (busy) "Checking in..." else "Confirm Check-in")
            }
            status?.let { Text(it, color = MaterialTheme.colorScheme.primary, fontWeight = FontWeight.Medium) }
        }
    }
}
