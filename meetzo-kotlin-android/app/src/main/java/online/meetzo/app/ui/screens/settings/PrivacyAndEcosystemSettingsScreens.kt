package online.meetzo.app.ui.screens.settings

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Intent
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.PickVisualMediaRequest
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.selection.SelectionContainer
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.foundation.Image
import coil.compose.AsyncImage
import online.meetzo.app.R
import online.meetzo.app.ui.components.ProfileAvatar
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import kotlinx.coroutines.delay
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.jsonPrimitive
import online.meetzo.app.networking.apis.*
import online.meetzo.app.utils.I18nManager
import online.meetzo.app.viewmodel.NotificationsViewModel
import online.meetzo.app.viewmodel.SettingsViewModel
import online.meetzo.app.viewmodel.UserViewModel

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PrivacyControlCenterScreen(onBack: () -> Unit) {
    val vm: SettingsViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    val center by vm.privacyCenter.observeAsState()
    val authSessions by vm.authSessions.observeAsState()
    val securityEvents by vm.securityEvents.observeAsState(emptyList())
    val securityEventsError by vm.securityEventsError.observeAsState()
    val securityEventsLoading by vm.securityEventsLoading.observeAsState(false)
    val securityEventsHasMore by vm.securityEventsHasMore.observeAsState(false)
    val securityEventsTotal by vm.securityEventsTotal.observeAsState(0)
    val devices by vm.pushDevices.observeAsState(emptyList())
    val saving by vm.isSaving.observeAsState(false)
    val loading by vm.isLoading.observeAsState(false)
    val msg by vm.message.observeAsState()
    val snackbar = remember { SnackbarHostState() }

    var discoverable by remember { mutableStateOf(true) }
    var locationVis by remember { mutableStateOf("city") }
    var retentionDays by remember { mutableIntStateOf(365) }
    var confirmOtherSessions by remember { mutableStateOf(false) }
    var confirmEverywhere by remember { mutableStateOf(false) }
    var pendingRevokeSessionId by remember { mutableStateOf<String?>(null) }
    var twoFactorStatus by remember { mutableStateOf<TwoFactorStatusDto?>(null) }
    var twoFactorSetup by remember { mutableStateOf<TwoFactorSetupDto?>(null) }
    var twoFactorCode by remember { mutableStateOf("") }
    var backupCodes by remember { mutableStateOf<List<String>>(emptyList()) }
    var twoFactorBusy by remember { mutableStateOf(false) }
    var twoFactorError by remember { mutableStateOf<String?>(null) }
    var twoFactorNotice by remember { mutableStateOf<String?>(null) }
    var dsarRequests by remember { mutableStateOf<List<DsarRequestDto>>(emptyList()) }
    var consentHistory by remember { mutableStateOf<List<ConsentHistoryItemDto>>(emptyList()) }
    var selectedDsarType by remember { mutableStateOf("access") }
    var dsarBusy by remember { mutableStateOf(false) }

    val context = LocalContext.current
    fun copySecurityText(label: String, value: String) {
        val clipboard = context.getSystemService(android.content.Context.CLIPBOARD_SERVICE) as ClipboardManager
        clipboard.setPrimaryClip(ClipData.newPlainText(label, value))
        twoFactorNotice = "$label copied"
    }

    LaunchedEffect(Unit) {
        vm.load()
        vm.getTwoFactorStatus().onSuccess { twoFactorStatus = it }.onFailure {
            twoFactorError = it.message ?: "Could not load two-factor status"
        }
        vm.getDsarRequests().onSuccess { dsarRequests = it }
        vm.getConsentHistory().onSuccess { consentHistory = it }
    }
    LaunchedEffect(center) {
        center?.preferences?.let {
            discoverable = it.isDiscoverable
            locationVis = it.locationVisibility
            retentionDays = it.chatRetentionDays
        }
    }
    LaunchedEffect(msg) {
        msg?.let { snackbar.showSnackbar(it); vm.clearMessage() }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Privacy Control Center") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        },
        snackbarHost = { SnackbarHost(snackbar) }
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            item {
                SettingsCard("Visibility & Retention", Icons.Filled.Visibility) {
                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Text("Discoverable in Feed")
                        Switch(checked = discoverable, onCheckedChange = { discoverable = it })
                    }
                    Spacer(Modifier.height(8.dp))
                    Text("Location Visibility", fontWeight = FontWeight.Medium, fontSize = 14.sp)
                    @OptIn(ExperimentalLayoutApi::class)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("hidden", "city", "approximate").forEach { mode ->
                            FilterChip(selected = locationVis == mode, onClick = { locationVis = mode }, label = { Text(mode, maxLines = 1) })
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    Text("Chat Retention: $retentionDays days", fontWeight = FontWeight.Medium, fontSize = 14.sp)
                    @OptIn(ExperimentalLayoutApi::class)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf(30, 90, 365).forEach { d ->
                            FilterChip(selected = retentionDays == d, onClick = { retentionDays = d }, label = { Text("${d}d", maxLines = 1) })
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    Button(onClick = { vm.updatePrivacyCenter(discoverable, locationVis, retentionDays) }, modifier = Modifier.fillMaxWidth()) {
                        Text("Save Privacy Preferences")
                    }
                }
            }

            item {
                val sessions = authSessions?.sessions ?: center?.sessions.orEmpty().map { s ->
                    AuthDeviceSessionDto(
                        id = s.id,
                        deviceInfo = s.deviceInfo,
                        platform = s.platform,
                        appVersion = s.appVersion,
                        startedAt = s.startedAt,
                        lastActiveAt = s.lastSeenAt,
                        expiresAt = s.expiresAt
                    )
                }
                SettingsCard("Active Sessions (${authSessions?.activeCount ?: sessions.size})", Icons.Filled.Devices) {
                    sessions.forEach { s ->
                        Row(
                            Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column(Modifier.weight(1f)) {
                                Text(s.deviceInfo.ifBlank { s.platform.ifBlank { "Unknown device" } }, fontSize = 13.sp)
                                val lastActive = s.lastActiveAt ?: s.startedAt.orEmpty()
                                val currentLabel = if (s.isCurrent) " · This device" else ""
                                Text(listOfNotNull(s.platform.takeIf(String::isNotBlank), lastActive.takeIf(String::isNotBlank)).joinToString(" · ") + currentLabel, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                            if (!s.isCurrent) {
                                TextButton(onClick = { pendingRevokeSessionId = s.id }, enabled = !saving && authSessions?.canManageOtherSessions == true) {
                                    Text("Sign out", color = MaterialTheme.colorScheme.error)
                                }
                            }
                        }
                    }
                    if (!loading && authSessions?.canManageOtherSessions != true && sessions.isNotEmpty()) {
                        Text("Sign in again to manage device sessions.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                    Spacer(Modifier.height(8.dp))
                    if (authSessions?.canManageOtherSessions == true && sessions.any { !it.isCurrent }) {
                        OutlinedButton(onClick = { confirmOtherSessions = true }, enabled = !saving, modifier = Modifier.fillMaxWidth()) {
                            Text("Sign out other devices", color = MaterialTheme.colorScheme.error)
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    OutlinedButton(onClick = { confirmEverywhere = true }, enabled = !saving, modifier = Modifier.fillMaxWidth()) {
                        Text("Sign out everywhere", color = MaterialTheme.colorScheme.error)
                    }
                }
            }

            item {
                SettingsCard("Account Security Activity (${securityEvents.size}/${securityEventsTotal})", Icons.Filled.Security) {
                    if (securityEventsError != null) {
                        Text(securityEventsError.orEmpty(), fontSize = 12.sp, color = MaterialTheme.colorScheme.error)
                    }
                    if (securityEvents.isEmpty() && !securityEventsLoading && securityEventsError == null) {
                        Text("No recent account security events are available.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    } else {
                        securityEvents.forEach { event ->
                            Column(Modifier.fillMaxWidth().padding(vertical = 5.dp)) {
                                Text(
                                    event.type.replace('_', ' ').replace('-', ' ').replaceFirstChar { it.uppercase() },
                                    fontSize = 13.sp,
                                    fontWeight = FontWeight.SemiBold
                                )
                                val details = listOfNotNull(event.device, event.country, event.ip).filter(String::isNotBlank)
                                if (details.isNotEmpty()) {
                                    Text(details.joinToString(" · "), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Text(event.at?.take(19)?.replace('T', ' ') ?: "Unknown time", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                    if (securityEventsLoading) {
                        CircularProgressIndicator(Modifier.size(20.dp), strokeWidth = 2.dp)
                    } else {
                        if (securityEventsHasMore) {
                            OutlinedButton(onClick = { vm.loadSecurityEvents(append = true) }) {
                                Text(I18nManager.t("accountActivity.loadMore"))
                            }
                        }
                        TextButton(onClick = { vm.loadSecurityEvents() }) { Text(I18nManager.t("common.refresh")) }
                    }
                }
            }

            item {
                SettingsCard("Two-factor authentication", Icons.Filled.Security) {
                    Text(
                        if (twoFactorStatus?.enabled == true) "An authenticator app protects password sign-ins."
                        else "Add an authenticator app code as a second step when signing in with a password.",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    if (twoFactorStatus?.enabled == true) {
                        Text("Enabled · ${twoFactorStatus?.backupCodesRemaining ?: 0} recovery codes remaining", fontWeight = FontWeight.Medium)
                    }
                    twoFactorError?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = 12.sp) }
                    twoFactorNotice?.let { Text(it, color = MaterialTheme.colorScheme.primary, fontSize = 12.sp) }

                    twoFactorSetup?.let { setup ->
                        Text("Add this account in an authenticator app, then enter its current 6-digit code. Setup expires in ${setup.expiresInSeconds / 60} minutes.", fontSize = 13.sp)
                        SelectionContainer { Text(setup.secret, fontWeight = FontWeight.Bold, letterSpacing = 2.sp) }
                        OutlinedButton(onClick = { copySecurityText("Authenticator secret", setup.secret) }) {
                            Text("Copy setup key")
                        }
                        OutlinedButton(onClick = { copySecurityText("Authenticator setup URL", setup.otpauthUrl) }) {
                            Text("Copy authenticator link")
                        }
                    }

                    if (twoFactorStatus?.enabled != true && twoFactorSetup == null) {
                        Button(
                            onClick = {
                                twoFactorBusy = true
                                twoFactorError = null
                                twoFactorNotice = null
                                scope.launch {
                                    vm.setupTwoFactor().onSuccess { twoFactorSetup = it }
                                        .onFailure { twoFactorError = it.message ?: "Could not start two-factor setup" }
                                    twoFactorBusy = false
                                }
                            },
                            enabled = !twoFactorBusy,
                            modifier = Modifier.fillMaxWidth()
                        ) { Text("Set up authenticator") }
                    }

                    if (twoFactorSetup != null || twoFactorStatus?.enabled == true) {
                        OutlinedTextField(
                            value = twoFactorCode,
                            onValueChange = { value ->
                                twoFactorCode = value.filter { it.isLetterOrDigit() || it == '-' }.uppercase().take(16)
                            },
                            label = { Text("Authenticator or recovery code") },
                            singleLine = true,
                            enabled = !twoFactorBusy,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }

                    if (twoFactorSetup != null) {
                        Button(
                            onClick = {
                                twoFactorBusy = true
                                twoFactorError = null
                                twoFactorNotice = null
                                scope.launch {
                                    vm.enableTwoFactor(twoFactorCode).onSuccess { result ->
                                        twoFactorStatus = (twoFactorStatus ?: TwoFactorStatusDto()).copy(enabled = true, method = "totp", backupCodesRemaining = result.backupCodes.size)
                                        twoFactorSetup = null
                                        twoFactorCode = ""
                                        backupCodes = result.backupCodes
                                    }.onFailure { twoFactorError = it.message ?: "Could not enable two-factor authentication" }
                                    twoFactorBusy = false
                                }
                            },
                            enabled = !twoFactorBusy && twoFactorCode.length == 6,
                            modifier = Modifier.fillMaxWidth()
                        ) { Text(if (twoFactorBusy) "Verifying…" else "Verify and enable") }
                    }

                    if (twoFactorStatus?.enabled == true) {
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(
                                onClick = {
                                    twoFactorBusy = true
                                    twoFactorError = null
                                    scope.launch {
                                        vm.verifyTwoFactor(twoFactorCode).onSuccess {
                                            twoFactorNotice = "Authenticator code verified"
                                            twoFactorCode = ""
                                        }.onFailure { twoFactorError = it.message ?: "Code verification failed" }
                                        twoFactorBusy = false
                                    }
                                }, enabled = !twoFactorBusy && twoFactorCode.isNotBlank(), modifier = Modifier.weight(1f)
                            ) { Text("Verify code") }
                            OutlinedButton(
                                onClick = {
                                    twoFactorBusy = true
                                    twoFactorError = null
                                    scope.launch {
                                        vm.regenerateTwoFactorBackupCodes(twoFactorCode).onSuccess { result ->
                                            backupCodes = result.backupCodes
                                            twoFactorStatus = twoFactorStatus?.copy(backupCodesRemaining = result.backupCodes.size)
                                            twoFactorCode = ""
                                        }.onFailure { twoFactorError = it.message ?: "Could not regenerate recovery codes" }
                                        twoFactorBusy = false
                                    }
                                }, enabled = !twoFactorBusy && twoFactorCode.length == 6, modifier = Modifier.weight(1f)
                            ) { Text("New recovery codes") }
                        }
                        TextButton(
                            onClick = {
                                twoFactorBusy = true
                                twoFactorError = null
                                scope.launch {
                                    vm.disableTwoFactor(twoFactorCode).onSuccess {
                                        twoFactorStatus = twoFactorStatus?.copy(enabled = false, method = null, backupCodesRemaining = 0)
                                        backupCodes = emptyList()
                                        twoFactorCode = ""
                                        twoFactorNotice = "Two-factor authentication disabled"
                                    }.onFailure { twoFactorError = it.message ?: "Could not disable two-factor authentication" }
                                    twoFactorBusy = false
                                }
                            }, enabled = !twoFactorBusy && twoFactorCode.isNotBlank()
                        ) { Text("Disable two-factor authentication", color = MaterialTheme.colorScheme.error) }
                    }

                    if (backupCodes.isNotEmpty()) {
                        Text("Save these recovery codes now. They are shown only once; each code can be used once.", color = MaterialTheme.colorScheme.error, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                        SelectionContainer { Text(backupCodes.joinToString("\n"), fontFamily = androidx.compose.ui.text.font.FontFamily.Monospace) }
                        OutlinedButton(onClick = { copySecurityText("Meetzo recovery codes", backupCodes.joinToString("\n")) }) {
                            Text("Copy recovery codes")
                        }
                    }
                }
            }

            item {
                SettingsCard("Push Devices (${devices.size})", Icons.Filled.NotificationsActive) {
                    devices.forEach { dev ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("${dev.platform} (${dev.kind})", fontSize = 13.sp)
                            TextButton(onClick = { vm.removePushDevice(dev.id) }) { Text("Remove", color = MaterialTheme.colorScheme.error) }
                        }
                    }
                    OutlinedButton(onClick = { vm.sendTestPush() }, modifier = Modifier.fillMaxWidth()) {
                        Text("Send Test Push Notification")
                    }
                }
            }

            item {
                SettingsCard("Data Subject Requests (GDPR / CCPA)", Icons.Filled.Policy) {
                    Text("Submit formal requests to access, export, correct, restrict, or erase your personal data.", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Spacer(Modifier.height(6.dp))
                    @OptIn(ExperimentalLayoutApi::class)
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        listOf("access", "portability", "rectification", "erasure", "restriction").forEach { reqType ->
                            FilterChip(
                                selected = selectedDsarType == reqType,
                                onClick = { selectedDsarType = reqType },
                                label = { Text(reqType.replaceFirstChar { it.uppercase() }) }
                            )
                        }
                    }
                    Spacer(Modifier.height(6.dp))
                    Button(
                        onClick = {
                            dsarBusy = true
                            scope.launch {
                                vm.submitDsarRequest(selectedDsarType).onSuccess {
                                    vm.getDsarRequests().onSuccess { dsarRequests = it }
                                    twoFactorNotice = "Data request submitted"
                                }.onFailure { twoFactorError = it.message ?: "Could not submit request" }
                                dsarBusy = false
                            }
                        },
                        enabled = !dsarBusy,
                        modifier = Modifier.fillMaxWidth()
                    ) { Text(if (dsarBusy) "Submitting…" else "Submit ${selectedDsarType.replaceFirstChar { it.uppercase() }} Request") }

                    if (dsarRequests.isNotEmpty()) {
                        Spacer(Modifier.height(8.dp))
                        dsarRequests.forEach { req ->
                            Row(Modifier.fillMaxWidth().padding(vertical = 4.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Column(Modifier.weight(1f)) {
                                    Text("${req.requestType.uppercase()} · ${req.status.uppercase()}", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                                    Text("Due: ${req.slaDeadline.take(10)}", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                if (req.status !in listOf("completed", "rejected", "withdrawn")) {
                                    TextButton(onClick = {
                                        scope.launch {
                                            vm.withdrawDsarRequest(req.id).onSuccess {
                                                vm.getDsarRequests().onSuccess { dsarRequests = it }
                                            }
                                        }
                                    }) { Text("Withdraw", color = MaterialTheme.colorScheme.error) }
                                }
                            }
                        }
                    }
                }
            }

            if (consentHistory.isNotEmpty()) {
                item {
                    SettingsCard("Consent History (${consentHistory.size})", Icons.Filled.History) {
                        consentHistory.take(10).forEach { entry ->
                            Column(Modifier.fillMaxWidth().padding(vertical = 3.dp)) {
                                Text("${entry.consentType}: ${entry.previousStatus ?: "unset"} → ${entry.newStatus}", fontSize = 13.sp, fontWeight = FontWeight.Medium)
                                Text(entry.createdAt.take(19), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
        }
    }

    online.meetzo.app.ui.components.TwoStepConfirmationDialog(
        visible = pendingRevokeSessionId != null,
        title = "Sign out device?",
        stepOneMessage = "The selected device will be disconnected from your Meetzo account.",
        stepTwoTitle = "Confirm device sign out",
        stepTwoMessage = "Revoke access for that device now?",
        finalConfirmLabel = "Sign out device",
        onDismiss = { pendingRevokeSessionId = null },
        onConfirmed = {
            val id = pendingRevokeSessionId
            pendingRevokeSessionId = null
            if (!id.isNullOrBlank()) vm.revokeSession(id)
        }
    )
    online.meetzo.app.ui.components.TwoStepConfirmationDialog(
        visible = confirmOtherSessions,
        title = "Sign out other devices?",
        stepOneMessage = "This device will stay signed in while all other active devices are disconnected.",
        stepTwoTitle = "Confirm signing out other devices",
        stepTwoMessage = "Every other device will require signing in again. Continue?",
        finalConfirmLabel = "Sign out other devices",
        onDismiss = { confirmOtherSessions = false },
        onConfirmed = {
            confirmOtherSessions = false
            vm.revokeOtherSessions()
        }
    )
    online.meetzo.app.ui.components.TwoStepConfirmationDialog(
        visible = confirmEverywhere,
        title = "Sign out everywhere?",
        stepOneMessage = "This will disconnect ALL devices including this one.",
        stepTwoTitle = "Final confirmation: sign out everywhere",
        stepTwoMessage = "All active sessions across all devices will terminate immediately. Sign out everywhere?",
        finalConfirmLabel = "Sign out everywhere",
        onDismiss = { confirmEverywhere = false },
        onConfirmed = {
            confirmEverywhere = false
            vm.revokeAllSessions()
        }
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DataExportScreen(onBack: () -> Unit) {
    val vm: SettingsViewModel = hiltViewModel()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var exports by remember { mutableStateOf<List<DataExportItemDto>>(emptyList()) }
    var busy by remember { mutableStateOf(false) }
    var format by remember { mutableStateOf("json") }
    var pendingId by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf<String?>(null) }
    var pendingPrivacy by androidx.compose.runtime.saveable.rememberSaveable { mutableStateOf(false) }
    var privacyRequests by remember { mutableStateOf<List<PrivacyRequestDto>>(emptyList()) }
    var withdrawId by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }

    fun saveTo(destination: Uri?) {
        val id = pendingId
        pendingId = null
        if (destination == null || id == null) return
        scope.launch {
            busy = true
            val result = if (pendingPrivacy) vm.savePrivacyExport(id, context.contentResolver, destination)
                else vm.saveDataExport(id, context.contentResolver, destination)
            result
                .onSuccess { notice = "Export saved." }
                .onFailure { notice = it.message ?: "Could not save export." }
            busy = false
        }
    }
    val saveJson = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { saveTo(it) }
    val saveCsv = rememberLauncherForActivityResult(ActivityResultContracts.CreateDocument("text/csv")) { saveTo(it) }

    LaunchedEffect(Unit) {
        vm.getDataExportManifest().onSuccess { exports = it }
        vm.getPrivacyRequests().onSuccess { privacyRequests = it }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Data Export") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding().padding(16.dp).verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("json", "csv").forEach { option ->
                    FilterChip(
                        selected = format == option,
                        onClick = { format = option },
                        label = { Text(option.uppercase()) },
                        enabled = !busy
                    )
                }
            }
            Button(
                onClick = {
                    scope.launch {
                        busy = true
                        notice = null
                        vm.requestDataExport(format).onSuccess {
                            vm.getDataExportManifest().onSuccess { exports = it }
                            notice = "Export ready to save from history."
                        }.onFailure { notice = it.message ?: "Could not request export." }
                        busy = false
                    }
                },
                enabled = !busy,
                modifier = Modifier.fillMaxWidth()
            ) {
                Text(if (busy) "Preparing export..." else "Request account export")
            }
            notice?.let { Text(it, style = MaterialTheme.typography.bodyMedium) }

            Text("Export History", fontWeight = FontWeight.Bold, fontSize = 16.sp)
            if (exports.isEmpty()) Text("No exports requested yet.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            exports.forEach { ex ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Row(Modifier.fillMaxWidth().padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text("${ex.format.uppercase()} Export", fontWeight = FontWeight.SemiBold)
                            Text("${ex.status} · ${ex.createdAt}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        TextButton(enabled = !busy && ex.status == "completed", onClick = {
                            pendingId = ex.id
                            pendingPrivacy = false
                            val filename = "meetzo-data-${ex.id}.${ex.format.lowercase()}"
                            if (ex.format.lowercase() == "csv") saveCsv.launch(filename) else saveJson.launch(filename)
                        }) { Text("Save") }
                    }
                }
            }
            Text(I18nManager.t("privacyRequests.title"), fontWeight = FontWeight.Bold, fontSize = 16.sp)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf("access", "portability").forEach { type ->
                    OutlinedButton(enabled = !busy, onClick = {
                        scope.launch {
                            busy = true
                            vm.requestPrivacyExport(type, format)
                                .onSuccess {
                                    vm.getPrivacyRequests().onSuccess { privacyRequests = it }
                                    notice = I18nManager.t("privacyRequests.submitted")
                                }.onFailure { notice = it.message ?: "Could not submit request." }
                            busy = false
                        }
                    }) { Text(I18nManager.t("privacyRequests.$type")) }
                }
            }
            TextButton(enabled = !busy, onClick = {
                scope.launch {
                    busy = true
                    vm.getPrivacyRequests().onSuccess { privacyRequests = it }
                        .onFailure { notice = it.message ?: "Could not refresh requests." }
                    busy = false
                }
            }) { Text(I18nManager.t("privacyRequests.refresh")) }
            privacyRequests.filter { it.requestType in listOf("access", "portability") }.forEach { request ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Row(Modifier.fillMaxWidth().padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(request.requestType, fontWeight = FontWeight.SemiBold)
                            Text(request.status, fontSize = 12.sp)
                        }
                        Column {
                            if (request.downloadReady == 1) {
                                TextButton(enabled = !busy, onClick = {
                                    pendingId = request.id
                                    pendingPrivacy = true
                                    val filename = "meetzo-privacy-${request.id}.${request.format}"
                                    if (request.format == "csv") saveCsv.launch(filename) else saveJson.launch(filename)
                                }) { Text(I18nManager.t("privacyRequests.save")) }
                            }
                            if (request.status !in listOf("completed", "rejected", "withdrawn")) {
                                TextButton(enabled = !busy, onClick = { withdrawId = request.id }) {
                                    Text(I18nManager.t("privacyRequests.withdraw"))
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    withdrawId?.let { id ->
        AlertDialog(
            onDismissRequest = { withdrawId = null },
            title = { Text(I18nManager.t("privacyRequests.withdraw")) },
            text = { Text(I18nManager.t("privacyRequests.confirm")) },
            confirmButton = {
                TextButton(onClick = {
                    withdrawId = null
                    scope.launch {
                        busy = true
                        vm.withdrawPrivacyRequest(id).onSuccess {
                            vm.getPrivacyRequests().onSuccess { privacyRequests = it }
                        }.onFailure { notice = it.message ?: "Could not withdraw request." }
                        busy = false
                    }
                }) { Text(I18nManager.t("privacyRequests.withdraw")) }
            },
            dismissButton = { TextButton(onClick = { withdrawId = null }) { Text(I18nManager.t("common.cancel", "Cancel")) } }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ActivityLogScreen(onBack: () -> Unit) {
    val vm: SettingsViewModel = hiltViewModel()
    var logs by remember { mutableStateOf<List<ActivityLogEntryDto>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var offset by remember { mutableIntStateOf(0) }
    var hasMore by remember { mutableStateOf(false) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var retry by remember { mutableIntStateOf(0) }
    var action by remember { mutableStateOf<String?>(null) }
    var cursor by remember { mutableStateOf<String?>(null) }
    var stats by remember { mutableStateOf<ActivityStatsDto?>(null) }
    fun activityText(key: String, fallback: String) = I18nManager.t("accountActivity.$key", fallback)
    fun actionText(key: String) = activityText(key, key.replace('_', ' ').replaceFirstChar { it.uppercase() })

    LaunchedEffect(Unit) {
        vm.getActivityStats().onSuccess { stats = it }
    }

    LaunchedEffect(offset, retry, action) {
        loading = true
        loadError = null
        vm.getActivityLog(limit = 50, offset = offset, action = action, cursor = cursor)
            .onSuccess {
                logs = if (offset == 0) it.activities else (logs + it.activities).distinctBy { entry -> entry.id }
                hasMore = it.hasMore
                cursor = it.nextCursor
            }
            .onFailure { loadError = it.message ?: "Could not load activity" }
        loading = false
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(activityText("title", "Activity log")) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        if (loading && logs.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        } else {
            LazyColumn(modifier = Modifier.fillMaxSize().padding(padding), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                item {
                    Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        stats?.let { Text("${activityText("period", "30 days")} · ${it.total}", fontWeight = FontWeight.SemiBold) }
                        Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            fun selectAction(value: String?) {
                                if (action != value) {
                                    logs = emptyList()
                                    hasMore = false
                                    cursor = null
                                    offset = 0
                                    action = value
                                }
                            }
                            FilterChip(selected = action == null, onClick = { selectAction(null) }, label = { Text(activityText("all", "All")) })
                            stats?.actionCounts?.entries?.sortedByDescending { it.value }?.forEach { (key, count) ->
                                FilterChip(selected = action == key, onClick = { selectAction(key) },
                                    label = { Text("${actionText(key)} · $count") })
                            }
                        }
                    }
                }
                if (logs.isEmpty() && loadError == null) item { Text(activityText("empty", "No activity recorded yet.")) }
                items(logs) { item ->
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(12.dp)) {
                            Text(actionText(item.action), fontWeight = FontWeight.SemiBold)
                            item.detail?.let { Text(it, fontSize = 13.sp) }
                            Text("${item.platform ?: ""} · ${item.timestamp}", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                    }
                }
                if (loadError != null) item {
                    Column {
                        Text(activityText("loadFailed", "Could not load activity"), color = MaterialTheme.colorScheme.error)
                        TextButton(onClick = { retry++ }) { Text(activityText("retry", "Try again")) }
                    }
                }
                if (hasMore && loadError == null) item {
                    if (loading) CircularProgressIndicator(Modifier.padding(12.dp))
                    else TextButton(onClick = { offset += 50 }) { Text(activityText("loadMore", "Load more")) }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RateLimitsScreen(onBack: () -> Unit) {
    val vm: SettingsViewModel = hiltViewModel()
    var data by remember { mutableStateOf<RateLimitsResponse?>(null) }
    var loading by remember { mutableStateOf(true) }
    var loadError by remember { mutableStateOf<String?>(null) }
    var refreshTick by remember { mutableIntStateOf(0) }

    LaunchedEffect(refreshTick) {
        vm.getRateLimits()
            .onSuccess { data = it; loadError = null }
            .onFailure { loadError = it.message ?: "Could not load rate limits" }
        loading = false
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Rate Limits Overview") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
            if (loading) CircularProgressIndicator(Modifier.align(Alignment.Center))
            else {
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Text("Account Rate Limit Status", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                        val limitsEl = data?.limits
                        when (limitsEl) {
                            is JsonObject -> {
                                if (limitsEl.isEmpty()) {
                                    Text("All rate limit buckets healthy.", fontSize = 13.sp)
                                } else {
                                    limitsEl.forEach { (key, value) ->
                                        val label = key.replace('_', ' ').replaceFirstChar { it.uppercase() }
                                        val detail = when (value) {
                                            is JsonObject -> {
                                                val rem = value["remaining"]?.jsonPrimitive?.content
                                                val lim = value["limit"]?.jsonPrimitive?.content
                                                if (rem != null && lim != null) "$rem / $lim remaining" else value.entries.joinToString(" · ") { "${it.key}: ${it.value}" }
                                            }
                                            else -> value.toString().trim('"')
                                        }
                                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                            Text(label, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                                            Text(detail, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                    }
                                }
                            }
                            is JsonArray -> {
                                if (limitsEl.isEmpty()) {
                                    Text("All rate limit buckets healthy.", fontSize = 13.sp)
                                } else {
                                    limitsEl.forEachIndexed { idx, entry ->
                                        val obj = entry as? JsonObject
                                        val name = obj?.get("name")?.jsonPrimitive?.content
                                            ?: obj?.get("key")?.jsonPrimitive?.content
                                            ?: "Bucket ${idx + 1}"
                                        val rem = obj?.get("remaining")?.jsonPrimitive?.content
                                        val lim = obj?.get("limit")?.jsonPrimitive?.content
                                        val status = if (rem != null && lim != null) "$rem / $lim remaining" else entry.toString()
                                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                            Text(name.replace('_', ' ').replaceFirstChar { it.uppercase() }, fontWeight = FontWeight.Medium, fontSize = 13.sp)
                                            Text(status, fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                        }
                                    }
                                }
                            }
                            else -> {
                                // data == null also happens when the load FAILED;
                                // previously that rendered "_all healthy" too.
                                if (loadError != null) {
                                    Text(loadError.orEmpty(), color = MaterialTheme.colorScheme.error, fontSize = 13.sp)
                                    OutlinedButton(
                                        onClick = { loadError = null; loading = true; refreshTick++ },
                                        modifier = Modifier.fillMaxWidth()
                                    ) { Text("Retry") }
                                } else {
                                    Text("All rate limit buckets healthy.", fontSize = 13.sp)
                                }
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
fun SpotlightAnalyticsScreen(onBack: () -> Unit) {
    val vm: SettingsViewModel = hiltViewModel()
    var data by remember { mutableStateOf<SpotlightAnalyticsResponse?>(null) }
    var loading by remember { mutableStateOf(true) }

    LaunchedEffect(Unit) {
        vm.getSpotlightAnalytics().onSuccess { data = it }
        loading = false
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Spotlight Analytics") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        Box(Modifier.fillMaxSize().padding(padding).padding(16.dp)) {
            if (loading) CircularProgressIndicator(Modifier.align(Alignment.Center))
            else {
                val sum = data?.summary
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Spotlight Performance", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        Text("Impressions: ${sum?.impressions ?: 0}")
                        Text("Likes received: ${sum?.likes ?: 0}")
                        Text("Matches: ${sum?.matches ?: 0}")
                        Text("Status: ${if (sum?.active == true) "Active" else "Inactive"}")
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AccessibilityScreen(onBack: () -> Unit) {
    val vm: SettingsViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var prefs by remember { mutableStateOf(AccessibilityPrefsDto()) }
    var presets by remember { mutableStateOf<List<AccessibilityPresetDto>>(emptyList()) }
    var msg by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        vm.getAccessibilityPreferences().onSuccess {
            prefs = it
            online.meetzo.app.ui.theme.ThemeState.updateAccessibility(
                highContrast = it.highContrast,
                reducedMotion = it.reducedMotion,
                textScale = it.fontScale
            )
        }
        vm.getAccessibilityPresets().onSuccess { presets = it }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Accessibility Center") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        Column(
            modifier = Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding().padding(16.dp).verticalScroll(rememberScrollState()),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (presets.isNotEmpty()) {
                Text("Quick Presets", fontWeight = FontWeight.Bold)
                presets.forEach { preset ->
                    OutlinedButton(onClick = {
                        scope.launch {
                            vm.applyAccessibilityPreset(preset.key).onSuccess {
                                prefs = it
                                online.meetzo.app.ui.theme.ThemeState.updateAccessibility(
                                    highContrast = it.highContrast,
                                    reducedMotion = it.reducedMotion,
                                    textScale = it.fontScale
                                )
                                msg = "Applied ${preset.name}"
                            }.onFailure { err ->
                                msg = err.message ?: "Unable to apply preset"
                            }
                        }
                    }, modifier = Modifier.fillMaxWidth()) {
                        Text(preset.name)
                    }
                }
            }
            Card(Modifier.fillMaxWidth()) {
                Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    AccessibilitySwitch("High Contrast", prefs.highContrast) { prefs = prefs.copy(highContrast = it) }
                    AccessibilitySwitch("Reduced Motion", prefs.reducedMotion) { prefs = prefs.copy(reducedMotion = it) }
                    Text("Text size: ${(prefs.fontScale * 100).toInt()}%")
                    Slider(
                        value = prefs.fontScale,
                        onValueChange = { prefs = prefs.copy(fontScale = it) },
                        valueRange = 0.75f..2.5f
                    )
                    AccessibilitySwitch("Screen Reader Hints", prefs.screenReaderHints) { prefs = prefs.copy(screenReaderHints = it) }
                    AccessibilitySwitch("Always Show Captions", prefs.captionsAlways) { prefs = prefs.copy(captionsAlways = it) }
                    Button(onClick = {
                        scope.launch {
                                    vm.updateAccessibilityPreferences(
                                        AccessibilityPrefsUpdateRequest(
                                            highContrast = prefs.highContrast,
                                            reducedMotion = prefs.reducedMotion,
                                            fontScale = prefs.fontScale,
                                            screenReaderHints = prefs.screenReaderHints,
                                            captionsAlways = prefs.captionsAlways
                                        )
                                    ).onSuccess { saved ->
                                        prefs = saved
                                        online.meetzo.app.ui.theme.ThemeState.updateAccessibility(
                                            highContrast = saved.highContrast,
                                            reducedMotion = saved.reducedMotion,
                                            textScale = saved.fontScale
                                        )
                                        msg = "Saved accessibility preferences"
                                    }.onFailure {
                                        msg = it.message ?: "Unable to save accessibility preferences"
                                    }
                        }
                    }, modifier = Modifier.fillMaxWidth()) { Text("Save Preferences") }
                }
            }
            msg?.let { Text(it, color = MaterialTheme.colorScheme.primary) }
        }
    }
}

@Composable
private fun AccessibilitySwitch(label: String, checked: Boolean, onChange: (Boolean) -> Unit) {
    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
        Text(label)
        Switch(checked = checked, onCheckedChange = onChange)
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun IntegrationsScreen(onBack: () -> Unit) {
    val vm: SettingsViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var webhooks by remember { mutableStateOf<List<WebhookDto>>(emptyList()) }
    var apiKeys by remember { mutableStateOf<List<ApiKeyDto>>(emptyList()) }
    var urlInput by remember { mutableStateOf("") }
    var keyName by remember { mutableStateOf("") }
    var keyScopes by remember { mutableStateOf(setOf("profile:read")) }
    var notice by remember { mutableStateOf<String?>(null) }
    var generatedKey by remember { mutableStateOf<String?>(null) }
    val context = LocalContext.current

    fun reload() {
        scope.launch {
            vm.getWebhooks().onSuccess { webhooks = it }
            vm.getApiKeys().onSuccess { apiKeys = it }
        }
    }

    LaunchedEffect(Unit) { reload() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Webhooks & API") },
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
                SettingsCard("Add Webhook", Icons.Filled.Webhook) {
                    OutlinedTextField(value = urlInput, onValueChange = { urlInput = it }, label = { Text("HTTPS Endpoint URL") }, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    Button(onClick = {
                        scope.launch {
                            vm.createWebhook(urlInput.trim(), listOf("match.created", "message.received"))
                                .onSuccess {
                                    urlInput = ""
                                    notice = "Webhook created"
                                    reload()
                                }
                                .onFailure { notice = it.message ?: "Could not create webhook" }
                        }
                    }, enabled = urlInput.startsWith("https://"), modifier = Modifier.fillMaxWidth()) { Text("Create Webhook") }
                }
            }
            items(webhooks, key = { it.id }) { hook ->
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(hook.url, fontWeight = FontWeight.SemiBold)
                        Text("Events: ${hook.events.joinToString(", ")}", fontSize = 12.sp)
                        Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                            OutlinedButton(onClick = {
                                scope.launch {
                                    vm.testWebhook(hook.id)
                                        .onSuccess { notice = "Test sent to ${hook.url}" }
                                        .onFailure { notice = it.message ?: "Test delivery failed" }
                                }
                            }) { Text("Test") }
                            OutlinedButton(onClick = { scope.launch { vm.deleteWebhook(hook.id); reload() } }) { Text("Delete") }
                        }
                    }
                }
            }
            item {
                SettingsCard("API Keys (${apiKeys.size})", Icons.Filled.Key) {
                    OutlinedTextField(value = keyName, onValueChange = { keyName = it }, label = { Text("Key label") }, modifier = Modifier.fillMaxWidth())
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = "profile:read" in keyScopes, onCheckedChange = { checked ->
                            keyScopes = if (checked) keyScopes + "profile:read" else keyScopes - "profile:read"
                        })
                        Text("Read my profile (profile:read)", fontSize = 13.sp)
                    }
                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Checkbox(checked = "activity:read" in keyScopes, onCheckedChange = { checked ->
                            keyScopes = if (checked) keyScopes + "activity:read" else keyScopes - "activity:read"
                        })
                        Text("Read my activity (activity:read)", fontSize = 13.sp)
                    }
                    Spacer(Modifier.height(8.dp))
                    Button(onClick = {
                        scope.launch {
                            vm.createApiKey(keyName.trim(), keyScopes.toList()).onSuccess { res ->
                                keyName = ""
                                keyScopes = setOf("profile:read")
                                generatedKey = res.rawKey
                                notice = if (res.rawKey != null) "API key created. Copy and store it now." else "API key created, but its secret was not returned. Revoke it and create another."
                                reload()
                            }
                        }
                    }, enabled = keyName.trim().length in 3..100 && keyScopes.isNotEmpty(), modifier = Modifier.fillMaxWidth()) { Text("Generate API Key") }
                    apiKeys.forEach { k ->
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("${k.name} (${k.prefix}…) · ${k.scopes.joinToString()}", fontSize = 13.sp, modifier = Modifier.weight(1f))
                            TextButton(onClick = { scope.launch { vm.deleteApiKey(k.id); reload() } }) { Text("Revoke") }
                        }
                    }
                }
            }
        }
    }

    generatedKey?.let { rawKey ->
        AlertDialog(
            onDismissRequest = { generatedKey = null },
            title = { Text("Copy your API key") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("This secret is shown once. Save it somewhere secure before closing this dialog.")
                    SelectionContainer {
                        Text(rawKey, style = MaterialTheme.typography.bodySmall)
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val clipboard = context.getSystemService(ClipboardManager::class.java)
                    clipboard?.setPrimaryClip(ClipData.newPlainText("Meetzo API key", rawKey))
                    generatedKey = null
                    notice = "API key copied. Keep it private."
                }) {
                    Icon(Icons.Filled.ContentCopy, contentDescription = null)
                    Spacer(Modifier.width(6.dp))
                    Text("Copy key")
                }
            },
            dismissButton = {
                TextButton(onClick = { generatedKey = null }) { Text("Done") }
            },
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SupportScreen(onBack: () -> Unit) {
    val vm: SettingsViewModel = hiltViewModel()
    val userVm: UserViewModel = hiltViewModel()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var tickets by remember { mutableStateOf<List<SupportTicketDto>>(emptyList()) }
    var selectedDetail by remember { mutableStateOf<SupportTicketDetailResponse?>(null) }
    var selectedCategory by remember { mutableStateOf("bug") }
    var subject by remember { mutableStateOf("") }
    var message by remember { mutableStateOf("") }
    var attachments by remember { mutableStateOf<List<String>>(emptyList()) }
    var replyText by remember { mutableStateOf("") }
    var replyAttachments by remember { mutableStateOf<List<String>>(emptyList()) }
    var uploadingTarget by remember { mutableStateOf<String?>(null) }
    var submitting by remember { mutableStateOf(false) }
    var feedbackText by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf<String?>(null) }

    fun reload() {
        scope.launch { vm.getSupportTickets().onSuccess { tickets = it } }
    }

    fun openTicket(ticketId: String) {
        scope.launch {
            vm.getSupportTicketDetail(ticketId)
                .onSuccess { selectedDetail = it }
                .onFailure { notice = it.message ?: "Unable to load ticket conversation." }
        }
    }

    fun uploadPickedUris(uris: List<Uri>, target: String) {
        if (uris.isEmpty() || uploadingTarget != null) return
        val existing = if (target == "new") attachments else replyAttachments
        val remaining = (4 - existing.size).coerceAtLeast(0)
        if (remaining == 0) {
            notice = "Maximum 4 screenshots per message."
            return
        }
        scope.launch {
            uploadingTarget = target
            val uploaded = mutableListOf<String>()
            var hadError = false
            for (uri in uris.take(remaining)) {
                val bytes = kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                    runCatching { context.contentResolver.openInputStream(uri)?.use { it.readBytes() } }.getOrNull()
                }
                if (bytes == null || bytes.isEmpty()) {
                    hadError = true
                    continue
                }
                val mime = context.contentResolver.getType(uri)?.takeIf { it.startsWith("image/") } ?: "image/jpeg"
                userVm.uploadPhotoBytes(bytes, mime).onSuccess { res ->
                    if (res.url.isNotBlank()) uploaded.add(res.url) else hadError = true
                }.onFailure { hadError = true }
            }
            if (target == "new") attachments = (attachments + uploaded).distinct().take(4)
            else replyAttachments = (replyAttachments + uploaded).distinct().take(4)
            uploadingTarget = null
            if (uploaded.isNotEmpty()) notice = "Uploaded ${uploaded.size} error screenshot(s)."
            else if (hadError) notice = "Could not upload image. Please check size/format and try again."
        }
    }

    val newImagePicker = rememberLauncherForActivityResult(
        ActivityResultContracts.PickMultipleVisualMedia(4)
    ) { uris -> uploadPickedUris(uris, "new") }

    val replyImagePicker = rememberLauncherForActivityResult(
        ActivityResultContracts.PickMultipleVisualMedia(4)
    ) { uris -> uploadPickedUris(uris, "reply") }

    LaunchedEffect(Unit) { reload() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Help & Support") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            notice?.let { n ->
                item {
                    Surface(
                        color = MaterialTheme.colorScheme.primaryContainer,
                        shape = RoundedCornerShape(12.dp),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Text(
                            text = n,
                            color = MaterialTheme.colorScheme.onPrimaryContainer,
                            fontSize = 13.sp,
                            modifier = Modifier.padding(12.dp)
                        )
                    }
                }
            }
            item {
                SettingsCard("Open Support Ticket", Icons.Filled.SupportAgent) {
                    Row(
                        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                    ) {
                        listOf("bug" to "App Bug", "account" to "Account", "billing" to "Billing", "safety" to "Safety", "other" to "Other").forEach { (key, label) ->
                            FilterChip(
                                selected = selectedCategory == key,
                                onClick = { selectedCategory = key },
                                label = { Text(label) }
                            )
                        }
                    }
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(value = subject, onValueChange = { subject = it }, label = { Text("Subject") }, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    OutlinedTextField(value = message, onValueChange = { message = it }, label = { Text("Describe your issue") }, minLines = 3, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(10.dp))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        OutlinedButton(
                            onClick = {
                                newImagePicker.launch(
                                    PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                                )
                            },
                            enabled = uploadingTarget == null && attachments.size < 4
                        ) {
                            Icon(Icons.Filled.AddPhotoAlternate, contentDescription = null, modifier = Modifier.size(18.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(if (uploadingTarget == "new") "Uploading..." else "Attach Error Image (${attachments.size}/4)")
                        }
                    }
                    if (attachments.isNotEmpty()) {
                        Spacer(Modifier.height(8.dp))
                        Row(
                            modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                            horizontalArrangement = Arrangement.spacedBy(8.dp)
                        ) {
                            attachments.forEach { url ->
                                Box(modifier = Modifier.size(72.dp)) {
                                    AsyncImage(
                                        model = url,
                                        contentDescription = "Error screenshot",
                                        contentScale = ContentScale.Crop,
                                        modifier = Modifier.fillMaxSize().clip(RoundedCornerShape(10.dp))
                                    )
                                    IconButton(
                                        onClick = { attachments = attachments.filterNot { it == url } },
                                        modifier = Modifier.align(Alignment.TopEnd).size(22.dp)
                                            .clip(RoundedCornerShape(11.dp))
                                            .background(MaterialTheme.colorScheme.surface.copy(alpha = 0.85f))
                                    ) {
                                        Icon(Icons.Filled.Close, contentDescription = "Remove image", modifier = Modifier.size(14.dp))
                                    }
                                }
                            }
                        }
                    }
                    Spacer(Modifier.height(10.dp))
                    Button(
                        onClick = {
                            if (submitting || uploadingTarget != null) return@Button
                            submitting = true
                            scope.launch {
                                vm.createSupportTicket(subject.trim(), selectedCategory, message.trim(), attachments).onSuccess {
                                    subject = ""
                                    message = ""
                                    attachments = emptyList()
                                    notice = "Ticket submitted with details!"
                                    reload()
                                }.onFailure { err ->
                                    notice = err.message ?: "Unable to submit ticket. Please try again."
                                }
                                submitting = false
                            }
                        },
                        enabled = !submitting && uploadingTarget == null && subject.isNotBlank() && message.isNotBlank(),
                        modifier = Modifier.fillMaxWidth()
                    ) { Text(if (submitting) "Submitting..." else "Submit Ticket") }
                }
            }
            if (tickets.isNotEmpty()) {
                item { Text("Your Tickets (${tickets.size})", fontWeight = FontWeight.Bold, fontSize = 16.sp) }
            }
            items(tickets, key = { it.id }) { t ->
                Card(
                    modifier = Modifier.fillMaxWidth().clickable { openTicket(t.id) },
                    shape = RoundedCornerShape(14.dp)
                ) {
                    Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(t.subject, fontWeight = FontWeight.SemiBold)
                            Text("${t.category.uppercase()} · Status: ${t.status} · ${t.createdAt.take(10)}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Icon(Icons.Filled.ChevronRight, contentDescription = "View thread")
                    }
                }
            }
            item {
                SettingsCard("Send Product Feedback", Icons.Filled.Feedback) {
                    OutlinedTextField(value = feedbackText, onValueChange = { feedbackText = it }, label = { Text("Your feedback") }, minLines = 2, modifier = Modifier.fillMaxWidth())
                    Spacer(Modifier.height(8.dp))
                    OutlinedButton(
                        onClick = {
                            scope.launch {
                                userVm.submitFeedback("general", feedbackText.trim()).onSuccess {
                                    feedbackText = ""
                                    notice = "Thanks for your feedback!"
                                }.onFailure { err ->
                                    notice = err.message ?: "Unable to send feedback. Please try again."
                                }
                            }
                        },
                        enabled = feedbackText.isNotBlank(),
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("Send Feedback") }
                }
            }
        }
    }

    selectedDetail?.let { detail ->
        val t = detail.ticket
        AlertDialog(
            onDismissRequest = { selectedDetail = null },
            title = { Text(t?.subject ?: "Support Ticket", fontWeight = FontWeight.Bold) },
            text = {
                Column(
                    modifier = Modifier.fillMaxWidth().heightIn(max = 420.dp).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(10.dp)
                ) {
                    detail.messages.forEach { msg ->
                        val isMember = msg.sender == "member"
                        Surface(
                            color = if (isMember) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Column(Modifier.padding(10.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                                Text(if (isMember) "You" else "Meetzo Support", fontWeight = FontWeight.Bold, fontSize = 11.sp)
                                Text(msg.message, fontSize = 13.sp)
                                if (msg.attachments.isNotEmpty()) {
                                    Row(
                                        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                                        horizontalArrangement = Arrangement.spacedBy(8.dp)
                                    ) {
                                        msg.attachments.forEach { imgUrl ->
                                            AsyncImage(
                                                model = imgUrl,
                                                contentDescription = "Ticket attachment",
                                                contentScale = ContentScale.Crop,
                                                modifier = Modifier.size(84.dp).clip(RoundedCornerShape(8.dp))
                                            )
                                        }
                                    }
                                }
                                Text(msg.createdAt.take(16).replace("T", " "), fontSize = 10.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                    if (t != null && t.status !in listOf("closed", "resolved")) {
                        OutlinedTextField(
                            value = replyText,
                            onValueChange = { replyText = it },
                            label = { Text("Add a reply") },
                            minLines = 2,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedButton(
                            onClick = {
                                replyImagePicker.launch(
                                    PickVisualMediaRequest(ActivityResultContracts.PickVisualMedia.ImageOnly)
                                )
                            },
                            enabled = uploadingTarget == null && replyAttachments.size < 4,
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Icon(Icons.Filled.AddPhotoAlternate, null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(if (uploadingTarget == "reply") "Uploading..." else "Attach Screenshot (${replyAttachments.size}/4)")
                        }
                        if (replyAttachments.isNotEmpty()) {
                            Row(
                                modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                replyAttachments.forEach { url ->
                                    Box(Modifier.size(56.dp)) {
                                        AsyncImage(
                                            model = url,
                                            contentDescription = "Reply image",
                                            contentScale = ContentScale.Crop,
                                            modifier = Modifier.fillMaxSize().clip(RoundedCornerShape(8.dp))
                                        )
                                        IconButton(
                                            onClick = { replyAttachments = replyAttachments.filterNot { it == url } },
                                            modifier = Modifier.align(Alignment.TopEnd).size(18.dp)
                                                .clip(RoundedCornerShape(9.dp))
                                                .background(MaterialTheme.colorScheme.surface.copy(alpha = 0.85f))
                                        ) {
                                            Icon(Icons.Filled.Close, null, modifier = Modifier.size(12.dp))
                                        }
                                    }
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                if (t != null && t.status !in listOf("closed", "resolved")) {
                    Button(
                        onClick = {
                            scope.launch {
                                vm.replySupportTicket(t.id, replyText.trim(), replyAttachments).onSuccess {
                                    replyText = ""
                                    replyAttachments = emptyList()
                                    openTicket(t.id)
                                    reload()
                                }.onFailure { notice = it.message ?: "Reply failed" }
                            }
                        },
                        enabled = replyText.isNotBlank() && uploadingTarget == null
                    ) { Text("Send Reply") }
                }
            },
            dismissButton = {
                TextButton(onClick = { selectedDetail = null }) { Text("Close") }
            }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AppealScreen(onBack: () -> Unit) {
    val userVm: UserViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var reason by remember { mutableStateOf("") }
    var details by remember { mutableStateOf("") }
    var submitted by remember { mutableStateOf(false) }
    var errorMsg by remember { mutableStateOf<String?>(null) }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Moderation Appeal") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding().padding(16.dp).verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            if (submitted) {
                Text("Your appeal has been submitted for review by the Meetzo Trust & Safety team.", color = MaterialTheme.colorScheme.primary)
            } else {
                errorMsg?.let { Text(it, color = MaterialTheme.colorScheme.error, fontSize = 13.sp) }
                OutlinedTextField(value = reason, onValueChange = { reason = it }, label = { Text("Reason for appeal") }, modifier = Modifier.fillMaxWidth())
                OutlinedTextField(value = details, onValueChange = { details = it }, label = { Text("Details / context") }, minLines = 4, modifier = Modifier.fillMaxWidth())
                Button(
                    onClick = {
                        errorMsg = null
                        scope.launch {
                            userVm.submitAppeal(reason.trim(), details.trim())
                                .onSuccess { submitted = true }
                                .onFailure { err -> errorMsg = err.message ?: "Unable to submit appeal." }
                        }
                    },
                    enabled = reason.isNotBlank(),
                    modifier = Modifier.fillMaxWidth()
                ) { Text("Submit Appeal") }
            }
        }
    }
}

private fun formatNotificationTime(iso: String): String {
    return runCatching {
        val instant = java.time.Instant.parse(iso)
        val diffSec = ((System.currentTimeMillis() - instant.toEpochMilli()) / 1000L).coerceAtLeast(0L)
        when {
            diffSec < 60 -> "Just now"
            diffSec < 3600 -> "${diffSec / 60}m ago"
            diffSec < 86400 -> "${diffSec / 3600}h ago"
            diffSec < 7 * 86400 -> "${diffSec / 86400}d ago"
            else -> java.time.format.DateTimeFormatter.ofPattern("dd MMM", java.util.Locale.getDefault())
                .withZone(java.time.ZoneId.systemDefault())
                .format(instant)
        }
    }.getOrElse { iso.take(10) }
}

private fun resolveNotificationTarget(n: NotificationDto): String {
    val raw = n.url.trim()
    if (raw.isNotBlank() && raw != "/notifications") return raw
    return when {
        n.category == "match" && !n.entityId.isNullOrBlank() -> "/chat?match=${n.entityId}"
        n.kind in setOf("like", "super_like", "compliment") -> "/activity"
        n.kind == "gift_received" -> "/gifts"
        !n.actorUid.isNullOrBlank() -> "/profile/${n.actorUid}"
        n.category == "gamification" -> "/gamification"
        n.category == "safety" -> "/safety"
        n.category == "billing" -> "/purchases"
        else -> raw
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NotificationsScreen(
    onOpenTarget: (String) -> Unit,
    onOpenProfile: (String) -> Unit = {},
    onBack: () -> Unit
) {
    val vm: NotificationsViewModel = hiltViewModel()
    val notifications by vm.notifications.observeAsState(emptyList())
    val scope = rememberCoroutineScope()
    val lifecycleOwner = LocalLifecycleOwner.current
    var unreadOnly by remember { mutableStateOf(false) }
    var officialOnly by remember { mutableStateOf(false) }
    var showPrefs by remember { mutableStateOf(false) }
    var prefs by remember { mutableStateOf<NotificationPreferencesResponse?>(null) }
    var prefsNotice by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(Unit) {
        vm.getPreferences().onSuccess { prefs = it }
    }

    LaunchedEffect(lifecycleOwner, unreadOnly) {
        lifecycleOwner.lifecycle.repeatOnLifecycle(Lifecycle.State.RESUMED) {
            val filter = if (unreadOnly) true else null
            var revision = vm.notificationRevision()
            if (!vm.load(unreadOnly = filter).isSuccess) revision = null
            while (isActive) {
                delay(60_000)
                val next = vm.notificationRevision()
                if (next == null || next != revision) {
                    if (vm.load(unreadOnly = filter).isSuccess) revision = next
                }
            }
        }
    }

    val visibleNotifications = remember(notifications, officialOnly) {
        if (officialOnly) notifications.filter { it.isOfficial } else notifications
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Notifications", fontWeight = FontWeight.Bold) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
                actions = {
                    IconButton(onClick = { showPrefs = !showPrefs }) {
                        Icon(Icons.Filled.Settings, contentDescription = "Notification preferences")
                    }
                    TextButton(onClick = { scope.launch { vm.markAllAsRead() } }) { Text("Read all") }
                    TextButton(onClick = { scope.launch { vm.deleteAll() } }) { Text("Clear") }
                }
            )
        }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            if (showPrefs) {
                val pushMatches = prefs?.push?.get("matches") ?: true
                val pushMessages = prefs?.push?.get("messages") ?: true
                val emailDigest = (prefs?.digestFrequency ?: "off") != "off"
                ElevatedCard(
                    modifier = Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp),
                    shape = RoundedCornerShape(18.dp)
                ) {
                    Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text("Alert Preferences", fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        AccessibilitySwitch("Match Push Alerts", pushMatches) { enabled ->
                            val nextPush = (prefs?.push ?: emptyMap()) + ("matches" to enabled)
                            scope.launch {
                                vm.updatePreferences(NotificationPreferencesUpdateRequest(push = nextPush))
                                    .onSuccess { prefs = it; prefsNotice = "Saved" }
                                    .onFailure { prefsNotice = it.message }
                            }
                        }
                        AccessibilitySwitch("Message Push Alerts", pushMessages) { enabled ->
                            val nextPush = (prefs?.push ?: emptyMap()) + ("messages" to enabled)
                            scope.launch {
                                vm.updatePreferences(NotificationPreferencesUpdateRequest(push = nextPush))
                                    .onSuccess { prefs = it; prefsNotice = "Saved" }
                                    .onFailure { prefsNotice = it.message }
                            }
                        }
                        AccessibilitySwitch("Daily Email Digest", emailDigest) { enabled ->
                            scope.launch {
                                vm.updatePreferences(NotificationPreferencesUpdateRequest(digestFrequency = if (enabled) "daily" else "off"))
                                    .onSuccess { prefs = it; prefsNotice = "Saved" }
                                    .onFailure { prefsNotice = it.message }
                            }
                        }
                        prefsNotice?.let { Text(it, fontSize = 12.sp, color = MaterialTheme.colorScheme.primary) }
                    }
                }
            }
            Row(Modifier.padding(horizontal = 16.dp, vertical = 8.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                FilterChip(selected = !unreadOnly && !officialOnly, onClick = { unreadOnly = false; officialOnly = false }, label = { Text("All") })
                FilterChip(selected = unreadOnly, onClick = { unreadOnly = !unreadOnly }, label = { Text("Unread") })
                FilterChip(selected = officialOnly, onClick = { officialOnly = !officialOnly }, label = { Text("Official") })
            }
            if (visibleNotifications.isEmpty()) {
                Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                    Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Icon(Icons.Filled.NotificationsNone, contentDescription = null, modifier = Modifier.size(48.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f))
                        Text("You're all caught up!", fontWeight = FontWeight.SemiBold, fontSize = 16.sp)
                        Text("Likes, matches, gifts, and updates will appear here.", fontSize = 12.5.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    }
                }
            } else {
                LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(visibleNotifications, key = { it.id }) { n ->
                        val official = n.isOfficial
                        val cardBorder = when {
                            official -> BorderStroke(1.5.dp, Color(0xFFF59E0B))
                            !n.isRead -> BorderStroke(1.dp, MaterialTheme.colorScheme.primary.copy(alpha = 0.25f))
                            else -> BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant.copy(alpha = 0.5f))
                        }
                        val containerBg = when {
                            official -> Color(0xFFFFFBEB)
                            !n.isRead -> MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.28f)
                            else -> MaterialTheme.colorScheme.surface
                        }
                        val targetUrl = resolveNotificationTarget(n)
                        val actorUid = n.actorUid?.takeIf { it.isNotBlank() }

                        Card(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(18.dp))
                                .clickable {
                                    scope.launch { vm.markAsRead(n.id) }
                                    if (targetUrl.isNotBlank() && targetUrl != "/notifications") {
                                        onOpenTarget(targetUrl)
                                    } else if (actorUid != null) {
                                        onOpenProfile(actorUid)
                                    }
                                },
                            shape = RoundedCornerShape(18.dp),
                            border = cardBorder,
                            colors = CardDefaults.cardColors(containerColor = containerBg)
                        ) {
                            Row(
                                modifier = Modifier.fillMaxWidth().padding(13.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                // Left: Official Meetzo Logo OR Clickable Actor Profile Avatar OR Category Icon
                                if (official) {
                                    Box(
                                        modifier = Modifier
                                            .size(48.dp)
                                            .clip(CircleShape)
                                            .background(Color(0xFFFEF3C7)),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Image(
                                            painter = painterResource(id = R.drawable.meetzo_logo),
                                            contentDescription = "Meetzo Official",
                                            modifier = Modifier.size(30.dp)
                                        )
                                    }
                                } else if (actorUid != null || !n.avatarUrl.isNullOrBlank()) {
                                    Box(
                                        modifier = Modifier
                                            .size(48.dp)
                                            .clip(CircleShape)
                                            .clickable(enabled = actorUid != null) {
                                                actorUid?.let { onOpenProfile(it) }
                                            }
                                    ) {
                                        ProfileAvatar(
                                            url = n.avatarUrl,
                                            name = n.actorName?.ifBlank { n.title } ?: n.title,
                                            size = 48.dp,
                                            verified = n.actorVerified
                                        )
                                    }
                                } else {
                                    Box(
                                        modifier = Modifier
                                            .size(48.dp)
                                            .clip(CircleShape)
                                            .background(MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.7f)),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        Icon(
                                            imageVector = when (n.category) {
                                                "match" -> Icons.Filled.Favorite
                                                "social" -> Icons.Filled.ThumbUp
                                                "message" -> Icons.Filled.ChatBubble
                                                "safety" -> Icons.Filled.Shield
                                                "billing" -> Icons.Filled.CreditCard
                                                "gamification" -> Icons.Filled.EmojiEvents
                                                "event", "meetup" -> Icons.Filled.Event
                                                else -> Icons.Filled.Notifications
                                            },
                                            contentDescription = null,
                                            tint = MaterialTheme.colorScheme.primary,
                                            modifier = Modifier.size(22.dp)
                                        )
                                    }
                                }

                                Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp)
                                    ) {
                                        if (official) {
                                            Surface(
                                                color = Color(0xFFFEF3C7),
                                                shape = RoundedCornerShape(999.dp),
                                                border = BorderStroke(1.dp, Color(0xFFF59E0B).copy(alpha = 0.5f))
                                            ) {
                                                Text(
                                                    "Meetzo Official",
                                                    fontSize = 9.5.sp,
                                                    fontWeight = FontWeight.Bold,
                                                    color = Color(0xFF92400E),
                                                    modifier = Modifier.padding(horizontal = 7.dp, vertical = 1.5.dp)
                                                )
                                            }
                                        }
                                        if (!n.isRead) {
                                            Box(
                                                modifier = Modifier
                                                    .size(7.dp)
                                                    .clip(CircleShape)
                                                    .background(MaterialTheme.colorScheme.primary)
                                            )
                                        }
                                        Text(
                                            formatNotificationTime(n.createdAt),
                                            fontSize = 11.sp,
                                            color = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                    Text(
                                        n.title,
                                        fontWeight = if (!n.isRead) FontWeight.Bold else FontWeight.SemiBold,
                                        fontSize = 14.5.sp,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                        color = if (official) Color(0xFF1F2937) else MaterialTheme.colorScheme.onSurface
                                    )
                                    if (n.body.isNotBlank()) {
                                        Text(
                                            n.body,
                                            fontSize = 12.5.sp,
                                            maxLines = 2,
                                            overflow = TextOverflow.Ellipsis,
                                            color = if (official) Color(0xFF374151) else MaterialTheme.colorScheme.onSurfaceVariant
                                        )
                                    }
                                }

                                Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                    IconButton(
                                        onClick = { scope.launch { vm.delete(n.id) } },
                                        modifier = Modifier.size(30.dp)
                                    ) {
                                        Icon(Icons.Filled.DeleteOutline, contentDescription = "Delete", modifier = Modifier.size(18.dp), tint = MaterialTheme.colorScheme.onSurfaceVariant)
                                    }
                                    if (targetUrl.isNotBlank() && targetUrl != "/notifications") {
                                        Icon(
                                            Icons.Filled.ChevronRight,
                                            contentDescription = "Open",
                                            modifier = Modifier.size(16.dp),
                                            tint = MaterialTheme.colorScheme.onSurfaceVariant
                                        )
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

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun LegalScreen(doc: String, onBack: () -> Unit) {
    val context = LocalContext.current
    // The summaries below are one-liners, not the policies themselves. Each
    // doc maps to its full published page on meetzo.online (same routes the
    // web app ships), opened in the current locale.
    val webPath = when (doc) {
        "terms" -> "terms"
        "privacy" -> "privacy"
        "guidelines" -> "guidelines"
        "child-safety" -> "child-safety"
        "cookies" -> "cookies"
        "refund" -> "refund"
        "data-deletion" -> "data-deletion"
        else -> "terms"
    }
    val (title, body) = when (doc) {
        "terms" -> "Terms of Service" to "Meetzo is exclusively for adults aged 18 and older. Free accounts may see in-app ads; active Premium subscriptions are ad-free and include unlimited likes and matches. Respect community members, keep interactions lawful and consensual, and never impersonate others, harass members, or solicit money."
        "privacy" -> "Privacy Policy" to "Meetzo uses Google AdMob to show ads to free accounts; its SDK may process approximate location, app interactions, diagnostics, and device or account identifiers for advertising and fraud prevention. Where required, Google UMP asks for consent and provides privacy options in Settings. Active Premium subscriptions do not receive in-app ads. You can export or permanently delete your account data anytime from Settings."
        "guidelines" -> "Community Guidelines" to "Be kind, authentic, and respectful. Harassment, hate speech, non-consensual content, underage accounts, and financial scams result in immediate permanent account removal."
        "child-safety" -> "Child Safety Standards" to "Meetzo strictly prohibits anyone under 18 years old and maintains zero tolerance for Child Sexual Abuse Material (CSAM) or Child Sexual Exploitation and Abuse (CSAE). Suspected violations are immediately reported to authorities and removed. Report any concern to safety@meetzo.online."
        "cookies" -> "Cookie & Storage Policy" to "Meetzo uses secure local storage and essential tokens strictly for authentication, theme/language preferences, and offline message reliability."
        "refund" -> "Refund Policy" to "Digital subscriptions and consumables may be eligible for refund review within the applicable statutory window. Open Purchases in Meetzo to request or track a refund, or manage Google Play subscriptions through Play Store."
        "data-deletion" -> "Account & Data Deletion" to "You can request a full JSON/CSV archive via Data Export or permanently delete your Meetzo account and associated profile, photos, matches, and messages via Settings > Danger Zone."
        else -> "Safety & Legal Information" to "For full legal policies, child safety standards, and cookie/refund policies visit https://meetzo.online."
    }
    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text(title) },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding).padding(20.dp).verticalScroll(rememberScrollState())) {
            Text(title, fontSize = 22.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(12.dp))
            Text(body, fontSize = 15.sp, lineHeight = 22.sp)
            Spacer(Modifier.height(20.dp))
            Button(
                onClick = {
                    val locale = I18nManager.currentLocale.ifBlank { "en" }
                    runCatching {
                        context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://meetzo.online/$locale/$webPath")))
                    }
                },
                modifier = Modifier.fillMaxWidth()
            ) { Text("Read the full policy on meetzo.online") }
        }
    }
}
