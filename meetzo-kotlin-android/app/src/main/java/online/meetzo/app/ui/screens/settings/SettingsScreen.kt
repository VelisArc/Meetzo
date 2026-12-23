package online.meetzo.app.ui.screens.settings

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import kotlinx.coroutines.launch
import androidx.compose.foundation.clickable
import androidx.compose.foundation.lazy.items
import online.meetzo.app.BuildConfig
import online.meetzo.app.ads.AdsConsentManager
import online.meetzo.app.offline.OfflineDatabase
import online.meetzo.app.ui.components.MeetzoUserAvatar
import online.meetzo.app.ui.components.TwoStepConfirmationDialog
import online.meetzo.app.ui.theme.ThemeState
import online.meetzo.app.utils.AppPreferences
import online.meetzo.app.utils.I18nManager
import online.meetzo.app.utils.PLAY_STORE_APP_URL
import online.meetzo.app.utils.SecureStorage
import online.meetzo.app.viewmodel.AuthViewModel
import online.meetzo.app.viewmodel.SettingsViewModel
import online.meetzo.app.viewmodel.WellnessSafetyViewModel

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SettingsScreen(
    navController: NavController,
    onBack: () -> Unit
) {
    val viewModel: SettingsViewModel = hiltViewModel()
    val authViewModel: AuthViewModel = hiltViewModel()
    val wellnessSafetyViewModel: WellnessSafetyViewModel = hiltViewModel()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val myProfile by viewModel.myProfile.observeAsState()
    val authUser by authViewModel.userData.observeAsState()
    val blockedUsers by viewModel.blockedUsers.observeAsState(emptyList())
    val isLoading by viewModel.isLoading.observeAsState(false)
    val message by viewModel.message.observeAsState()
    val accountDeleted by viewModel.accountDeleted.observeAsState(false)
    val passwordStrength by viewModel.passwordStrength.observeAsState()
    val privacyOptionsRequired by AdsConsentManager.privacyOptionsRequired.collectAsState()

    val snackbarHostState = remember { SnackbarHostState() }
    var showPasswordDialog by remember { mutableStateOf(false) }
    var showDeleteDialog by remember { mutableStateOf(false) }
    var deleteStep by remember { mutableIntStateOf(1) }
    var deleteOtp by remember { mutableStateOf("") }
    var themeMode by remember { mutableStateOf(ThemeState.mode) }
    var distanceUnit by remember { mutableStateOf(AppPreferences(context).distanceUnit) }
    var showLanguageDialog by remember { mutableStateOf(false) }
    var showSignOutConfirm by remember { mutableStateOf(false) }
    var showClearCacheConfirm by remember { mutableStateOf(false) }
    var cacheSizeLabel by remember { mutableStateOf("Calculating...") }
    var datingPause by remember { mutableStateOf<online.meetzo.app.networking.apis.DatingPauseDto?>(null) }
    var datingPauseLoading by remember { mutableStateOf(true) }
    var datingPauseLoaded by remember { mutableStateOf(false) }
    var datingPauseBusy by remember { mutableStateOf(false) }
    var datingPauseNotice by remember { mutableStateOf<String?>(null) }
    var datingPauseDuration by remember { mutableIntStateOf(7) }
    var datingPauseNotifyMatches by remember { mutableStateOf(false) }
    var datingPauseExtendDays by remember { mutableIntStateOf(7) }
    var showPauseDurationMenu by remember { mutableStateOf(false) }
    var showPauseExtensionMenu by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
            val bytes = context.cacheDir?.walkTopDown()?.filter { it.isFile }?.sumOf { it.length() } ?: 0L
            val mb = bytes / (1024.0 * 1024.0)
            cacheSizeLabel = if (mb < 0.1) "< 0.1 MB" else String.format(java.util.Locale.US, "%.1f MB", mb)
        }
    }

    LaunchedEffect(Unit) { viewModel.load() }

    LaunchedEffect(Unit) {
        datingPauseLoading = true
        wellnessSafetyViewModel.getDatingPause()
            .onSuccess {
                datingPause = it
                datingPauseLoaded = true
            }
            .onFailure {
                datingPauseNotice = it.message ?: "Could not load dating break status."
            }
        datingPauseLoading = false
    }

    LaunchedEffect(message) {
        message?.let {
            snackbarHostState.showSnackbar(it)
            viewModel.clearMessage()
        }
    }

    LaunchedEffect(accountDeleted) {
        if (accountDeleted) authViewModel.signOut()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Settings") },
                navigationIcon = {
                    IconButton(onClick = onBack) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                colors = TopAppBarDefaults.topAppBarColors(containerColor = MaterialTheme.colorScheme.background)
            )
        },
        snackbarHost = { SnackbarHost(snackbarHostState) },
        containerColor = MaterialTheme.colorScheme.background
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            if (isLoading && myProfile == null) {
                item {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.Center) {
                        CircularProgressIndicator()
                    }
                }
            }

            item {
                SettingsCard(title = "Appearance & Language", icon = Icons.Filled.Palette) {
                    Text("Theme", fontSize = 15.sp, fontWeight = FontWeight.Medium)
                    Spacer(Modifier.height(8.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(
                            AppPreferences.THEME_SYSTEM to "System",
                            AppPreferences.THEME_LIGHT to "Light",
                            AppPreferences.THEME_DARK to "Dark"
                        ).forEach { (value, label) ->
                            FilterChip(
                                selected = themeMode == value,
                                onClick = {
                                    themeMode = value
                                    ThemeState.update(value)
                                    AppPreferences(context).themeMode = value
                                },
                                label = { Text(label) }
                            )
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    Text("Distance Unit", fontSize = 15.sp, fontWeight = FontWeight.Medium)
                    Spacer(Modifier.height(6.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        listOf(AppPreferences.UNIT_KM to "Kilometers (km)", AppPreferences.UNIT_MI to "Miles (mi)").forEach { (u, label) ->
                            FilterChip(
                                selected = distanceUnit == u,
                                onClick = {
                                    distanceUnit = u
                                    AppPreferences(context).distanceUnit = u
                                },
                                label = { Text(label) }
                            )
                        }
                    }
                    Spacer(Modifier.height(12.dp))
                    val curLoc = I18nManager.supportedLocales.firstOrNull { it.code == I18nManager.currentLocale }
                    OutlinedButton(
                        onClick = { showLanguageDialog = true },
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Text("Language: ${curLoc?.nativeName ?: "English"} (${I18nManager.currentLocale})")
                    }
                }
            }

            item {
                SettingsCard(title = "Account", icon = Icons.Filled.Person) {
                    Text(
                        text = authUser?.email ?: myProfile?.email ?: "Signed in",
                        fontSize = 15.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Spacer(Modifier.height(10.dp))
                    OutlinedButton(
                        onClick = { showPasswordDialog = true },
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp)
                    ) { Text("Change password") }
                }
            }

            item {
                SettingsCard(title = "Dating break", icon = Icons.Filled.DateRange) {
                    Text(
                        "Pause new discovery for a set time. Existing matches and chats stay available.",
                        style = MaterialTheme.typography.bodySmall,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Spacer(Modifier.height(10.dp))
                    when {
                        datingPauseLoading -> LinearProgressIndicator(Modifier.fillMaxWidth())
                        datingPause != null -> {
                            val activePause = datingPause!!
                            Text(
                                "Break ends ${activePause.endsAt.take(10)} · ${activePause.remainingDays} days left",
                                style = MaterialTheme.typography.bodySmall
                            )
                            val maxAddDays = (90 - activePause.durationDays).coerceIn(0, 30)
                            val extensionOptions = listOf(7, 14, 30)
                                .map { it.coerceAtMost(maxAddDays) }
                                .filter { it > 0 }
                                .distinct()
                            val selectedAddDays = extensionOptions.firstOrNull { it == datingPauseExtendDays }
                                ?: extensionOptions.firstOrNull()
                                ?: 0
                            Spacer(Modifier.height(8.dp))
                            if (extensionOptions.isEmpty()) {
                                Text("This break has reached its 90-day limit.", style = MaterialTheme.typography.labelSmall)
                            } else {
                                Box {
                                    OutlinedButton(onClick = { showPauseExtensionMenu = true }, enabled = !datingPauseBusy) {
                                        Text("Extend by $selectedAddDays days")
                                    }
                                    DropdownMenu(
                                        expanded = showPauseExtensionMenu,
                                        onDismissRequest = { showPauseExtensionMenu = false }
                                    ) {
                                        extensionOptions.forEach { days ->
                                            DropdownMenuItem(
                                                text = { Text("$days days") },
                                                onClick = {
                                                    datingPauseExtendDays = days
                                                    showPauseExtensionMenu = false
                                                }
                                            )
                                        }
                                    }
                                }
                                OutlinedButton(
                                    onClick = {
                                        scope.launch {
                                            datingPauseBusy = true
                                            datingPauseNotice = null
                                            wellnessSafetyViewModel.extendDatingPause(selectedAddDays)
                                                .onSuccess { updated ->
                                                    datingPause = updated
                                                    datingPauseNotice = if (updated == null) "Break extension was not returned." else "Dating break extended."
                                                }
                                                .onFailure { datingPauseNotice = it.message ?: "Could not extend the break." }
                                            datingPauseBusy = false
                                        }
                                    },
                                    enabled = !datingPauseBusy
                                ) { Text(if (datingPauseBusy) "Saving…" else "Extend") }
                            }
                            OutlinedButton(
                                onClick = {
                                    scope.launch {
                                        datingPauseBusy = true
                                        datingPauseNotice = null
                                        wellnessSafetyViewModel.resumeDatingPause()
                                            .onSuccess {
                                                datingPause = null
                                                datingPauseNotice = "Discovery resumed."
                                            }
                                            .onFailure { datingPauseNotice = it.message ?: "Could not resume discovery." }
                                        datingPauseBusy = false
                                    }
                                },
                                enabled = !datingPauseBusy
                            ) { Text("Resume discovery") }
                        }
                        else -> {
                            if (!datingPauseLoaded) {
                                TextButton(
                                    onClick = {
                                        scope.launch {
                                            datingPauseLoading = true
                                            datingPauseNotice = null
                                            wellnessSafetyViewModel.getDatingPause()
                                                .onSuccess {
                                                    datingPause = it
                                                    datingPauseLoaded = true
                                                }
                                                .onFailure { datingPauseNotice = it.message ?: "Could not load dating break status." }
                                            datingPauseLoading = false
                                        }
                                    },
                                    enabled = !datingPauseLoading
                                ) { Text("Retry") }
                            } else {
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Box {
                                        OutlinedButton(onClick = { showPauseDurationMenu = true }, enabled = !datingPauseBusy) {
                                            Text(if (datingPauseDuration == 1) "1 day" else "$datingPauseDuration days")
                                        }
                                        DropdownMenu(
                                            expanded = showPauseDurationMenu,
                                            onDismissRequest = { showPauseDurationMenu = false }
                                        ) {
                                            listOf(1, 3, 7, 14, 30, 60, 90).forEach { days ->
                                                DropdownMenuItem(
                                                    text = { Text(if (days == 1) "1 day" else "$days days") },
                                                    onClick = {
                                                        datingPauseDuration = days
                                                        showPauseDurationMenu = false
                                                    }
                                                )
                                            }
                                        }
                                    }
                                    Spacer(Modifier.width(8.dp))
                                    Text("Duration", style = MaterialTheme.typography.labelSmall)
                                }
                                Row(verticalAlignment = Alignment.CenterVertically) {
                                    Checkbox(
                                        checked = datingPauseNotifyMatches,
                                        onCheckedChange = { datingPauseNotifyMatches = it },
                                        enabled = !datingPauseBusy
                                    )
                                    Text("Notify matches when the break starts and ends", style = MaterialTheme.typography.labelSmall)
                                }
                                Button(
                                    onClick = {
                                        scope.launch {
                                            datingPauseBusy = true
                                            datingPauseNotice = null
                                            wellnessSafetyViewModel.startDatingPause(datingPauseDuration, datingPauseNotifyMatches)
                                                .onSuccess { started ->
                                                    datingPause = started
                                                    datingPauseNotice = if (started == null) "Break was not returned." else "Dating break started."
                                                }
                                                .onFailure { datingPauseNotice = it.message ?: "Could not start the break." }
                                            datingPauseBusy = false
                                        }
                                    },
                                    enabled = datingPauseLoaded && !datingPauseBusy
                                ) { Text(if (datingPauseBusy) "Saving…" else "Start break") }
                            }
                        }
                    }
                    datingPauseNotice?.let { Text(it, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.error) }
                }
            }

            item {
                SettingsCard(title = "Privacy, Data & Controls", icon = Icons.Filled.PrivacyTip) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        SettingsLinkButton("Privacy Control Center & Devices") { navController.navigate("privacy/controls") }
                        if (privacyOptionsRequired) {
                            SettingsLinkButton("Ads privacy options") {
                                (context as? android.app.Activity)?.let(AdsConsentManager::showPrivacyOptionsForm)
                            }
                        }
                        SettingsLinkButton("Notification Center & Preferences") { navController.navigate("notifications") }
                        SettingsLinkButton("Data Export (JSON / CSV)") { navController.navigate("settings/data-export") }
                        SettingsLinkButton("Activity Log") { navController.navigate("settings/activity-log") }
                        SettingsLinkButton("API Rate Limits") { navController.navigate("settings/rate-limits") }
                        SettingsLinkButton("Spotlight Analytics") { navController.navigate("settings/spotlight-analytics") }
                        SettingsLinkButton("Accessibility Preferences") { navController.navigate("accessibility") }
                        SettingsLinkButton("Webhooks & API Integrations") { navController.navigate("integrations") }
                    }
                }
            }

            if (blockedUsers.isNotEmpty()) {
                item {
                    SettingsCard(title = "Blocked users", icon = Icons.Filled.Block) {
                        blockedUsers.forEach { user ->
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clickable { navController.navigate("profile/view/${Uri.encode(user.uid)}") }
                                    .padding(vertical = 4.dp),
                                horizontalArrangement = Arrangement.spacedBy(10.dp),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                MeetzoUserAvatar(
                                    photoUrl = user.photo,
                                    name = user.fullName.ifBlank { user.uid },
                                    size = 36.dp
                                )
                                Text(user.fullName.ifBlank { user.uid }, fontSize = 15.sp, modifier = Modifier.weight(1f))
                                TextButton(onClick = { viewModel.unblockUser(user.uid) }) {
                                    Text("Unblock")
                                }
                            }
                        }
                    }
                }
            }

            item {
                SettingsCard(title = "Support & Legal", icon = Icons.Filled.SupportAgent) {
                    Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        SettingsLinkButton("Invite Friends & Share Meetzo App") {
                            val code = myProfile?.referralCode.orEmpty()
                            val text = if (code.isNotBlank()) {
                                "Join me on Meetzo! Use my invite code $code and download the app: $PLAY_STORE_APP_URL"
                            } else {
                                "Download Meetzo on Google Play: $PLAY_STORE_APP_URL"
                            }
                            val intent = Intent(Intent.ACTION_SEND).apply {
                                type = "text/plain"
                                putExtra(Intent.EXTRA_TEXT, text)
                            }
                            context.startActivity(Intent.createChooser(intent, "Share Meetzo App"))
                        }
                        SettingsLinkButton("Download / Rate on Google Play") {
                            runCatching {
                                context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(PLAY_STORE_APP_URL)))
                            }
                        }
                        SettingsLinkButton("Help & Support Tickets") { navController.navigate("support") }
                        SettingsLinkButton("Moderation Appeal") { navController.navigate("appeal") }
                        SettingsLinkButton("Terms of Service") { navController.navigate("legal/terms") }
                        SettingsLinkButton("Privacy Policy") { navController.navigate("legal/privacy") }
                        SettingsLinkButton("Community Guidelines") { navController.navigate("legal/guidelines") }
                    }
                }
            }

            item {
                SettingsCard(title = "Storage & Local Cache", icon = Icons.Filled.Storage) {
                    Text(
                        text = "Cached images, voice temp files, and offline sync tables currently occupy $cacheSizeLabel. Clearing cache keeps your account signed in.",
                        fontSize = 13.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    Spacer(Modifier.height(10.dp))
                    OutlinedButton(
                        onClick = { showClearCacheConfirm = true },
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp)
                    ) {
                        Icon(Icons.Filled.CleaningServices, contentDescription = null, modifier = Modifier.size(18.dp))
                        Spacer(Modifier.width(8.dp))
                        Text("Clear Cache & Offline Data")
                    }
                }
            }

            item {
                SettingsCard(title = "Danger zone", icon = Icons.Filled.Delete) {
                    OutlinedButton(
                        onClick = { showSignOutConfirm = true },
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp)
                    ) { Text("Sign out") }
                    Spacer(Modifier.height(10.dp))
                    Button(
                        onClick = {
                            deleteStep = 1
                            deleteOtp = ""
                            showDeleteDialog = true
                        },
                        modifier = Modifier.fillMaxWidth(),
                        shape = RoundedCornerShape(12.dp),
                        colors = ButtonDefaults.buttonColors(containerColor = MaterialTheme.colorScheme.error)
                    ) { Text("Delete account") }
                }
            }

            item {
                Text(
                    text = "Meetzo Android v${BuildConfig.VERSION_NAME}",
                    fontSize = 12.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.padding(horizontal = 4.dp, vertical = 4.dp)
                )
            }
        }
    }

    if (showLanguageDialog) {
        AlertDialog(
            onDismissRequest = { showLanguageDialog = false },
            title = { Text("Choose Language (20)") },
            text = {
                LazyColumn(modifier = Modifier.height(340.dp)) {
                    items(I18nManager.supportedLocales) { loc ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    I18nManager.setLocale(context, loc.code)
                                    showLanguageDialog = false
                                }
                                .padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            RadioButton(
                                selected = loc.code == I18nManager.currentLocale,
                                onClick = {
                                    I18nManager.setLocale(context, loc.code)
                                    showLanguageDialog = false
                                }
                            )
                            Spacer(Modifier.width(8.dp))
                            Column {
                                Text(loc.nativeName, fontWeight = FontWeight.Medium)
                                Text(loc.englishName, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            },
            confirmButton = { TextButton(onClick = { showLanguageDialog = false }) { Text("Close") } }
        )
    }

    if (showPasswordDialog) {
        var currentPassword by remember { mutableStateOf("") }
        var newPassword by remember { mutableStateOf("") }
        AlertDialog(
            onDismissRequest = {
                showPasswordDialog = false
                viewModel.clearPasswordStrength()
            },
            title = { Text("Change password") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    OutlinedTextField(
                        value = currentPassword,
                        onValueChange = { currentPassword = it },
                        label = { Text("Current password (if set)") },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true
                    )
                    OutlinedTextField(
                        value = newPassword,
                        onValueChange = {
                            newPassword = it
                            viewModel.assessPasswordStrength(it)
                        },
                        label = { Text("New password (8+ chars)") },
                        visualTransformation = PasswordVisualTransformation(),
                        singleLine = true
                    )
                    passwordStrength?.let { strength ->
                        val label = strength.label.replace('_', ' ').replaceFirstChar { it.uppercase() }
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("Password strength: $label (${strength.score}/100)", style = MaterialTheme.typography.labelSmall)
                            LinearProgressIndicator(
                                progress = strength.score.coerceIn(0, 100) / 100f,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }
                    }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.changePassword(currentPassword.ifBlank { null }, newPassword)
                        showPasswordDialog = false
                        viewModel.clearPasswordStrength()
                    },
                    enabled = newPassword.length >= 8
                ) { Text("Update") }
            },
            dismissButton = {
                TextButton(onClick = {
                    showPasswordDialog = false
                    viewModel.clearPasswordStrength()
                }) { Text("Cancel") }
            }
        )
    }

    TwoStepConfirmationDialog(
        visible = showSignOutConfirm,
        title = "Sign out of Meetzo?",
        stepOneMessage = "You will be signed out of this device and stop receiving account notifications until you sign back in.",
        stepTwoTitle = "Confirm sign out",
        stepTwoMessage = "Proceed to sign out of your Meetzo account on this device?",
        finalConfirmLabel = "Sign out",
        onDismiss = { showSignOutConfirm = false },
        onConfirmed = {
            showSignOutConfirm = false
            authViewModel.signOut()
        }
    )

    TwoStepConfirmationDialog(
        visible = showClearCacheConfirm,
        title = "Clear cache & local data?",
        stepOneMessage = "This removes cached images, temporary media, and offline Room sync data ($cacheSizeLabel). Your account stays signed in.",
        stepTwoTitle = "Confirm data cleanup",
        stepTwoMessage = "Cleared offline drafts and cached media cannot be recovered locally. Clean now?",
        finalConfirmLabel = "Clear Data",
        onDismiss = { showClearCacheConfirm = false },
        onConfirmed = {
            showClearCacheConfirm = false
            scope.launch {
                kotlinx.coroutines.withContext(kotlinx.coroutines.Dispatchers.IO) {
                    runCatching { context.cacheDir?.deleteRecursively(); context.cacheDir?.mkdirs() }
                    runCatching { OfflineDatabase.getInstance(context).clearAllTables() }
                    runCatching { SecureStorage.getInstanceOrNull()?.setLastSync(0L) }
                }
                cacheSizeLabel = "0.0 MB"
                snackbarHostState.showSnackbar("Cache and offline data cleared.")
            }
        }
    )

    if (showDeleteDialog) {
        AlertDialog(
            onDismissRequest = { showDeleteDialog = false },
            title = { Text("Request Account Deletion") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (deleteStep == 1) {
                        Text("Submitting this request hides your profile immediately and starts a 7-day grace period. Signing in within 7 days requires reactivating your account; otherwise all data is permanently deleted after 7 days. We'll send a verification code to your email.")
                    } else {
                        Text("Enter the 6-digit verification code sent to your email to schedule account deletion (7-day grace period).")
                        OutlinedTextField(
                            value = deleteOtp,
                            onValueChange = { deleteOtp = it.filter(Char::isDigit).take(6) },
                            label = { Text("6-digit OTP") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true
                        )
                    }
                }
            },
            confirmButton = {
                if (deleteStep == 1) {
                    TextButton(onClick = {
                        scope.launch {
                            viewModel.sendDeleteOtp().onSuccess {
                                deleteStep = 2
                            }.onFailure {
                                snackbarHostState.showSnackbar(it.message ?: "Failed to send OTP")
                            }
                        }
                    }) { Text("Send Code", color = MaterialTheme.colorScheme.error) }
                } else {
                    TextButton(
                        onClick = {
                            viewModel.confirmDeleteWithOtp(deleteOtp)
                            showDeleteDialog = false
                        },
                        enabled = deleteOtp.length == 6
                    ) { Text("Request Deletion", color = MaterialTheme.colorScheme.error) }
                }
            },
            dismissButton = { TextButton(onClick = { showDeleteDialog = false }) { Text("Cancel") } }
        )
    }
}

@Composable
private fun SettingsLinkButton(label: String, onClick: () -> Unit) {
    OutlinedButton(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(12.dp)
    ) {
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
            Text(label, fontSize = 14.sp)
            Icon(Icons.Filled.ChevronRight, contentDescription = null)
        }
    }
}

@Composable
fun SettingsCard(
    title: String,
    icon: ImageVector,
    content: @Composable ColumnScope.() -> Unit
) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Icon(icon, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(20.dp))
                Spacer(Modifier.width(8.dp))
                Text(title, fontSize = 17.sp, fontWeight = FontWeight.Bold)
            }
            Spacer(Modifier.height(12.dp))
            content()
        }
    }
}
