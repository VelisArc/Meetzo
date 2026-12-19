package online.meetzo.app.ui.screens.profile

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyRow
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ExitToApp
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import coil.compose.AsyncImage
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.*
import online.meetzo.app.ui.components.ProfileAvatar
import online.meetzo.app.ui.components.ProfileUidRow
import online.meetzo.app.utils.AudioRecorderPlayer
import online.meetzo.app.utils.PhotoVerifier
import online.meetzo.app.utils.PhotoVerifyResult
import online.meetzo.app.utils.ProfileOptions
import online.meetzo.app.viewmodel.AuthViewModel
import online.meetzo.app.viewmodel.UserViewModel
import java.io.File

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun ProfileScreen(navController: NavController) {
    val userViewModel: UserViewModel = hiltViewModel()
    val authViewModel: AuthViewModel = hiltViewModel()
    val context = LocalContext.current
    val scope = rememberCoroutineScope()

    val myProfile by userViewModel.myProfile.observeAsState()
    val prompts by userViewModel.prompts.observeAsState(emptyList())
    val promptAnswers by userViewModel.promptAnswers.observeAsState(emptyList())
    val isLoading by userViewModel.isLoading.observeAsState(false)

    val audioHelper = remember { AudioRecorderPlayer(context) }
    var isRecordingVoice by remember { mutableStateOf(false) }
    var isPlayingVoice by remember { mutableStateOf(false) }
    var completeness by remember { mutableStateOf<CompletenessResponse?>(null) }
    var showPromptEditor by remember { mutableStateOf(false) }
    var statusMsg by remember { mutableStateOf<String?>(null) }
    var photoVerifyError by remember { mutableStateOf<String?>(null) }
    var verifyingPhoto by remember { mutableStateOf(false) }
    var replacePhotoIdx by remember { mutableStateOf<Int?>(null) }

    DisposableEffect(Unit) {
        onDispose { audioHelper.release() }
    }

    LaunchedEffect(Unit) {
        userViewModel.loadMyProfile()
        userViewModel.loadPrompts()
        userViewModel.getCompleteness().onSuccess { completeness = it }
    }

    val photoLauncher = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        val p = myProfile
        val targetIdx = replacePhotoIdx
        replacePhotoIdx = null
        if (uri == null || p == null) return@rememberLauncherForActivityResult
        scope.launch {
            photoVerifyError = null
            verifyingPhoto = true
            try {
                when (val verify = PhotoVerifier.verifyUri(context, uri)) {
                    is PhotoVerifyResult.Rejected -> {
                        photoVerifyError = verify.reason
                        return@launch
                    }
                    PhotoVerifyResult.Ok -> Unit
                }
                runCatching {
                    val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return@runCatching
                    val mime = context.contentResolver.getType(uri) ?: "image/jpeg"
                    val tmp = File(context.cacheDir, "prof_${System.currentTimeMillis()}.jpg")
                    tmp.writeBytes(bytes)
                    val up = userViewModel.uploadPhoto(tmp, mime)
                    tmp.delete()
                    val url = up.dataOrNull?.url ?: error("Upload failed")
                    val nextPhotos = if (targetIdx != null && targetIdx in p.photos.indices) {
                        p.photos.toMutableList().also { it[targetIdx] = url }
                    } else if (p.photos.size < 6) {
                        p.photos + url
                    } else {
                        p.photos
                    }
                    userViewModel.updateProfile(UpdateProfileRequest(photos = nextPhotos))
                }.onFailure {
                    photoVerifyError = it.message ?: "Photo upload failed"
                }
            } finally {
                verifyingPhoto = false
            }
        }
    }

    val verifySelfieLauncher = rememberLauncherForActivityResult(ActivityResultContracts.GetContent()) { uri: Uri? ->
        if (uri == null) return@rememberLauncherForActivityResult
        scope.launch {
            runCatching {
                val bytes = context.contentResolver.openInputStream(uri)?.use { it.readBytes() } ?: return@runCatching
                val mime = context.contentResolver.getType(uri) ?: "image/jpeg"
                val tmp = File(context.cacheDir, "verify_${System.currentTimeMillis()}.jpg")
                tmp.writeBytes(bytes)
                val up = userViewModel.uploadPhoto(tmp, mime)
                tmp.delete()
                val url = up.dataOrNull?.url ?: error("Upload failed")
                userViewModel.submitVerification(url).onSuccess {
                    statusMsg = "Verification selfie submitted!"
                    userViewModel.loadMyProfile()
                }.onFailure {
                    statusMsg = it.message ?: "Verification failed"
                }
            }
        }
    }

    val micPermLauncher = rememberLauncherForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        if (granted) {
            isRecordingVoice = audioHelper.startRecording() != null
        } else {
            statusMsg = "Microphone permission needed for voice intro"
        }
    }

    val profile = myProfile
    if (profile == null) {
        Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
            if (isLoading) CircularProgressIndicator()
            else {
                Column(horizontalAlignment = Alignment.CenterHorizontally) {
                    Text("Profile unavailable", fontWeight = FontWeight.Bold, fontSize = 20.sp)
                    Spacer(Modifier.height(10.dp))
                    Button(onClick = { scope.launch { userViewModel.loadMyProfile() } }) { Text("Refresh") }
                }
            }
        }
        return
    }

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        contentPadding = PaddingValues(16.dp),
        verticalArrangement = Arrangement.spacedBy(14.dp)
    ) {
        if (!profile.hasCompletedOnboarding) {
            item {
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)
                ) {
                    Column(
                        modifier = Modifier.fillMaxWidth().padding(20.dp),
                        verticalArrangement = Arrangement.spacedBy(12.dp)
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                            Icon(Icons.Filled.AutoAwesome, contentDescription = null, tint = MaterialTheme.colorScheme.primary)
                            Text("Profile Setup Required", fontWeight = FontWeight.Bold, fontSize = 19.sp)
                        }
                        Text(
                            "Your profile has not been created yet. You can browse every page in view-only mode, and all interactive features remain locked until you complete setup:",
                            fontSize = 13.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                        val steps = listOf(
                            "1. Add your display name, age (18+), gender, and country",
                            "2. Upload at least 1 clear real photo (checked automatically)",
                            "3. Write a short bio so your real Meetzo profile goes live"
                        )
                        steps.forEach { step ->
                            Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Icon(Icons.Filled.CheckCircle, contentDescription = null, tint = MaterialTheme.colorScheme.primary, modifier = Modifier.size(16.dp))
                                Text(step, fontSize = 13.sp, fontWeight = FontWeight.Medium)
                            }
                        }
                        Surface(
                            color = MaterialTheme.colorScheme.surfaceVariant.copy(alpha = 0.6f),
                            shape = RoundedCornerShape(14.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(12.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Icon(Icons.Filled.Lock, contentDescription = null, tint = MaterialTheme.colorScheme.onSurfaceVariant, modifier = Modifier.size(16.dp))
                                Text(
                                    "Locked until setup: swipes, likes, stories, chat messages, rewards, referrals, shop purchases, gifts, clubs, and profile tools.",
                                    fontSize = 12.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant
                                )
                            }
                        }
                        Button(
                            onClick = { navController.navigate("onboarding") },
                            modifier = Modifier.fillMaxWidth().height(48.dp),
                            shape = RoundedCornerShape(14.dp)
                        ) {
                            Text("Create My Profile", fontWeight = FontWeight.SemiBold)
                        }
                    }
                }
            }
            item {
                OutlinedButton(
                    onClick = { navController.navigate("settings") },
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                    shape = RoundedCornerShape(14.dp)
                ) {
                    Icon(Icons.Filled.Settings, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Settings & Privacy")
                }
            }
            item {
                var showSignOutConfirm by remember { mutableStateOf(false) }
                online.meetzo.app.ui.components.TwoStepConfirmationDialog(
                    visible = showSignOutConfirm,
                    title = "Sign out of Meetzo?",
                    stepOneMessage = "You will be signed out of your current session on this device.",
                    stepTwoTitle = "Confirm sign out",
                    stepTwoMessage = "Sign out now?",
                    finalConfirmLabel = "Sign Out",
                    onDismiss = { showSignOutConfirm = false },
                    onConfirmed = {
                        showSignOutConfirm = false
                        authViewModel.signOut()
                    }
                )
                OutlinedButton(
                    onClick = { showSignOutConfirm = true },
                    modifier = Modifier.fillMaxWidth().height(48.dp),
                    shape = RoundedCornerShape(14.dp),
                    colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error)
                ) {
                    Icon(Icons.AutoMirrored.Filled.ExitToApp, contentDescription = null, modifier = Modifier.size(18.dp))
                    Spacer(Modifier.width(8.dp))
                    Text("Sign out")
                }
            }
            return@LazyColumn
        }

        item {
            Card(modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(22.dp)) {
                Column(
                    modifier = Modifier.fillMaxWidth().padding(20.dp),
                    horizontalAlignment = Alignment.CenterHorizontally
                ) {
                    ProfileAvatar(
                        url = profile.primaryPhoto,
                        name = profile.fullName,
                        size = 104.dp,
                        verified = profile.isVerified
                    )
                    Spacer(Modifier.height(12.dp))
                    Text(
                        text = buildString {
                            append(profile.fullName.ifBlank { "Meetzo Member" })
                            profile.age?.let { append(", $it") }
                        },
                        fontSize = 24.sp,
                        fontWeight = FontWeight.Bold
                    )
                    val sub = buildList {
                        if (profile.city.isNotBlank()) add(profile.city)
                        if (profile.location.isNotBlank()) add(profile.location)
                    }.joinToString(" · ")
                    if (sub.isNotBlank()) {
                        Text(sub, color = MaterialTheme.colorScheme.onSurfaceVariant, fontSize = 14.sp)
                    }

                    Spacer(Modifier.height(8.dp))
                    ProfileUidRow(profile.uid)

                    completeness?.let { comp ->
                        Spacer(Modifier.height(12.dp))
                        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                            Text("Profile Strength", fontSize = 12.sp, fontWeight = FontWeight.Medium)
                            Text("${comp.percentage}%", fontSize = 12.sp, color = MaterialTheme.colorScheme.primary)
                        }
                        LinearProgressIndicator(
                            progress = { (comp.percentage / 100f).coerceIn(0f, 1f) },
                            modifier = Modifier.fillMaxWidth().padding(top = 4.dp)
                        )
                    }

                    Spacer(Modifier.height(14.dp))
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        Button(onClick = { navController.navigate("profile/edit") }) {
                            Icon(Icons.Filled.Edit, null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Edit Profile")
                        }
                        OutlinedButton(onClick = {
                            val code = profile.referralCode.orEmpty()
                            val msg = buildString {
                                append("Connect with me on Meetzo: https://meetzo.online/?profile=${profile.uid}")
                                if (code.isNotBlank()) append("\nUse invite code: $code")
                                append("\nDownload on Google Play: ${online.meetzo.app.utils.PLAY_STORE_APP_URL}")
                            }
                            val share = Intent(Intent.ACTION_SEND).apply {
                                type = "text/plain"
                                putExtra(Intent.EXTRA_TEXT, msg)
                            }
                            context.startActivity(Intent.createChooser(share, "Share Meetzo Profile"))
                        }) {
                            Icon(Icons.Filled.Share, null, modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text("Share")
                        }
                    }
                }
            }
        }

        // Photos section
        item {
            ProfileSection("Photos (${profile.photos.size}/6)") {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    LazyRow(horizontalArrangement = Arrangement.spacedBy(10.dp)) {
                        items(profile.photos.size) { index ->
                            val url = profile.photos[index]
                            val isPrimary = index == 0
                            Box(
                                modifier = Modifier
                                    .width(112.dp)
                                    .height(136.dp)
                                    .clip(RoundedCornerShape(16.dp))
                                    .background(MaterialTheme.colorScheme.surfaceVariant)
                            ) {
                                AsyncImage(
                                    model = url,
                                    contentDescription = null,
                                    contentScale = ContentScale.Crop,
                                    modifier = Modifier.fillMaxSize()
                                )
                                // Top bar: Change pill (TopStart) + Delete X badge (TopEnd)
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .align(Alignment.TopCenter)
                                        .padding(6.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically
                                ) {
                                    Surface(
                                        onClick = {
                                            replacePhotoIdx = index
                                            photoLauncher.launch("image/*")
                                        },
                                        color = androidx.compose.ui.graphics.Color.Black.copy(alpha = 0.68f),
                                        shape = RoundedCornerShape(999.dp)
                                    ) {
                                        Row(
                                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 4.dp),
                                            verticalAlignment = Alignment.CenterVertically,
                                            horizontalArrangement = Arrangement.spacedBy(3.dp)
                                        ) {
                                            Icon(
                                                Icons.Filled.Edit,
                                                contentDescription = "Change photo",
                                                tint = androidx.compose.ui.graphics.Color.White,
                                                modifier = Modifier.size(10.dp)
                                            )
                                            Text(
                                                "Change",
                                                color = androidx.compose.ui.graphics.Color.White,
                                                fontSize = 9.5.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                maxLines = 1,
                                                softWrap = false
                                            )
                                        }
                                    }
                                    if (profile.photos.size > 1) {
                                        Box(
                                            modifier = Modifier
                                                .size(24.dp)
                                                .clip(RoundedCornerShape(999.dp))
                                                .background(androidx.compose.ui.graphics.Color.Black.copy(alpha = 0.68f))
                                                .clickable {
                                                    scope.launch {
                                                        userViewModel.deletePhoto(url)
                                                        userViewModel.updateProfile(UpdateProfileRequest(photos = profile.photos - url))
                                                    }
                                                },
                                            contentAlignment = Alignment.Center
                                        ) {
                                            Icon(
                                                Icons.Filled.Close,
                                                contentDescription = "Delete photo",
                                                tint = androidx.compose.ui.graphics.Color.White,
                                                modifier = Modifier.size(13.dp)
                                            )
                                        }
                                    }
                                }
                                // Bottom badge: Main / Make Main
                                if (!isPrimary) {
                                    Surface(
                                        onClick = {
                                            scope.launch {
                                                val reordered = listOf(url) + profile.photos.filterIndexed { i, _ -> i != index }
                                                userViewModel.updateProfile(UpdateProfileRequest(photos = reordered))
                                            }
                                        },
                                        color = androidx.compose.ui.graphics.Color.Black.copy(alpha = 0.65f),
                                        shape = RoundedCornerShape(999.dp),
                                        modifier = Modifier.align(Alignment.BottomStart).padding(6.dp)
                                    ) {
                                        Text(
                                            "Make Main",
                                            color = androidx.compose.ui.graphics.Color.White,
                                            fontSize = 9.5.sp,
                                            fontWeight = FontWeight.Medium,
                                            modifier = Modifier.padding(horizontal = 7.dp, vertical = 3.dp)
                                        )
                                    }
                                } else {
                                    Surface(
                                        color = MaterialTheme.colorScheme.primary,
                                        shape = RoundedCornerShape(999.dp),
                                        modifier = Modifier.align(Alignment.BottomStart).padding(6.dp)
                                    ) {
                                        Text(
                                            "Main",
                                            color = MaterialTheme.colorScheme.onPrimary,
                                            fontSize = 9.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            modifier = Modifier.padding(horizontal = 8.dp, vertical = 3.dp)
                                        )
                                    }
                                }
                            }
                        }
                        if (profile.photos.size < 6) {
                            item {
                                OutlinedCard(
                                    onClick = {
                                        replacePhotoIdx = null
                                        photoLauncher.launch("image/*")
                                    },
                                    shape = RoundedCornerShape(16.dp),
                                    modifier = Modifier.width(112.dp).height(136.dp)
                                ) {
                                    Box(Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
                                        if (verifyingPhoto) CircularProgressIndicator(modifier = Modifier.size(22.dp), strokeWidth = 2.dp)
                                        else Column(horizontalAlignment = Alignment.CenterHorizontally, verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                            Icon(Icons.Filled.AddAPhoto, contentDescription = "Add Photo")
                                            Text("Add", fontSize = 11.sp, fontWeight = FontWeight.Medium)
                                        }
                                    }
                                }
                            }
                        }
                    }
                    photoVerifyError?.let { errMsg ->
                        Surface(
                            color = MaterialTheme.colorScheme.errorContainer,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 9.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                Icon(Icons.Filled.Warning, contentDescription = null, tint = MaterialTheme.colorScheme.onErrorContainer, modifier = Modifier.size(18.dp))
                                Text(errMsg, fontSize = 12.sp, color = MaterialTheme.colorScheme.onErrorContainer, modifier = Modifier.weight(1f))
                            }
                        }
                    }
                }
            }
        }

        // Quick Tools: Incognito, Verification, Voice Intro, AI Coach
        item {
            ProfileSection("Profile Tools") {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text("Snooze / Incognito Mode", fontWeight = FontWeight.Medium)
                            Text("Hide from discovery temporarily", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Switch(
                            checked = profile.incognito,
                            onCheckedChange = { next ->
                                scope.launch { userViewModel.updateProfile(UpdateProfileRequest(incognito = next)) }
                            }
                        )
                    }

                    HorizontalDivider()

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Photo Verification", fontWeight = FontWeight.Medium)
                            Text("Status: ${profile.verified}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        if (!profile.isVerified) {
                            OutlinedButton(onClick = { verifySelfieLauncher.launch("image/*") }) {
                                Text("Verify")
                            }
                        } else {
                            Icon(Icons.Filled.Verified, contentDescription = "Verified", tint = MaterialTheme.colorScheme.primary)
                        }
                    }

                    HorizontalDivider()

                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("Voice Introduction", fontWeight = FontWeight.Medium)
                            Text(
                                if (!profile.voiceIntroUrl.isNullOrBlank()) "Recorded" else "Record a short intro",
                                fontSize = 12.sp,
                                color = MaterialTheme.colorScheme.onSurfaceVariant
                            )
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                            if (!profile.voiceIntroUrl.isNullOrBlank()) {
                                IconButton(onClick = {
                                    if (isPlayingVoice) {
                                        audioHelper.stopPlayback()
                                        isPlayingVoice = false
                                    } else {
                                        isPlayingVoice = true
                                        audioHelper.playUrl(profile.voiceIntroUrl, { isPlayingVoice = false }, { isPlayingVoice = false })
                                    }
                                }) {
                                    Icon(if (isPlayingVoice) Icons.Filled.Stop else Icons.Filled.PlayArrow, null)
                                }
                                IconButton(onClick = { scope.launch { userViewModel.deleteVoiceIntro() } }) {
                                    Icon(Icons.Filled.Delete, null, tint = MaterialTheme.colorScheme.error)
                                }
                            }
                            FilledTonalButton(onClick = {
                                if (isRecordingVoice) {
                                    val file = audioHelper.stopRecording()
                                    isRecordingVoice = false
                                    if (file != null) {
                                        scope.launch {
                                            userViewModel.uploadVoiceIntro(file)
                                                .onSuccess { statusMsg = "Voice intro updated!" }
                                                .onFailure { statusMsg = it.message ?: "Upload failed" }
                                            file.delete()
                                        }
                                    }
                                } else {
                                    val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                                    if (granted) isRecordingVoice = audioHelper.startRecording() != null
                                    else micPermLauncher.launch(Manifest.permission.RECORD_AUDIO)
                                }
                            }) {
                                Text(if (isRecordingVoice) "Stop" else "Record")
                            }
                        }
                    }
                }
            }
        }

        // Prompts
        item {
            ProfileSection("Prompts") {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    val activeAnswers = promptAnswers.ifEmpty { profile.promptAnswers }
                    if (activeAnswers.isEmpty()) {
                        Text("Answer up to 3 prompts to spark better conversations.", fontSize = 13.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    } else {
                        activeAnswers.forEach { ans ->
                            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surfaceVariant)) {
                                Column(Modifier.fillMaxWidth().padding(12.dp)) {
                                    Text(ans.promptText, fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    Text(ans.answerText, fontSize = 14.sp, fontWeight = FontWeight.Medium)
                                }
                            }
                        }
                    }
                    OutlinedButton(onClick = { showPromptEditor = true }, modifier = Modifier.fillMaxWidth()) {
                        Text("Edit Prompt Answers")
                    }
                }
            }
        }

        if (profile.bio.isNotBlank()) {
            item {
                ProfileSection("About") { Text(profile.bio, fontSize = 15.sp) }
            }
        }

        if (profile.interests.isNotEmpty()) {
            item {
                ProfileSection("Interests") {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        profile.interests.forEach { tag ->
                            Surface(
                                shape = RoundedCornerShape(999.dp),
                                color = MaterialTheme.colorScheme.surfaceVariant
                            ) {
                                Text(tag, fontSize = 13.sp, modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp))
                            }
                        }
                    }
                }
            }
        }

        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(
                    onClick = { navController.navigate("profile/coach") },
                    modifier = Modifier.weight(1f),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 10.dp)
                ) {
                    Icon(Icons.Filled.AutoAwesome, null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("AI Coach", maxLines = 1, softWrap = false, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                }
                OutlinedButton(
                    onClick = { navController.navigate("profile/optimizer") },
                    modifier = Modifier.weight(1f),
                    contentPadding = PaddingValues(horizontal = 10.dp, vertical = 10.dp)
                ) {
                    Icon(Icons.Filled.Psychology, null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Profile Optimizer", maxLines = 1, softWrap = false, overflow = androidx.compose.ui.text.style.TextOverflow.Ellipsis)
                }
            }
        }
        
        item {
            Row(horizontalArrangement = Arrangement.spacedBy(10.dp), modifier = Modifier.fillMaxWidth()) {
                OutlinedButton(onClick = { navController.navigate("saved") }, modifier = Modifier.weight(1f)) {
                    Icon(Icons.Filled.Bookmark, null, modifier = Modifier.size(16.dp))
                    Spacer(Modifier.width(6.dp))
                    Text("Saved")
                }
            }
        }

        item {
            OutlinedButton(
                onClick = { navController.navigate("settings") },
                modifier = Modifier.fillMaxWidth().height(48.dp),
                shape = RoundedCornerShape(14.dp)
            ) {
                Icon(Icons.Filled.Settings, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text("Settings & Privacy")
            }
        }

        item {
            var showSignOutConfirm by remember { mutableStateOf(false) }
            online.meetzo.app.ui.components.TwoStepConfirmationDialog(
                visible = showSignOutConfirm,
                title = "Sign out of Meetzo?",
                stepOneMessage = "You will be signed out of your current session on this device.",
                stepTwoTitle = "Confirm sign out",
                stepTwoMessage = "Any unsaved local edits will remain uncommitted. Sign out now?",
                finalConfirmLabel = "Sign Out",
                onDismiss = { showSignOutConfirm = false },
                onConfirmed = {
                    showSignOutConfirm = false
                    authViewModel.signOut()
                }
            )
            OutlinedButton(
                onClick = { showSignOutConfirm = true },
                modifier = Modifier.fillMaxWidth().height(48.dp),
                shape = RoundedCornerShape(14.dp),
                colors = ButtonDefaults.outlinedButtonColors(contentColor = MaterialTheme.colorScheme.error)
            ) {
                Icon(Icons.AutoMirrored.Filled.ExitToApp, contentDescription = null, modifier = Modifier.size(18.dp))
                Spacer(Modifier.width(8.dp))
                Text("Sign out")
            }
        }
    }

    if (showPromptEditor) {
        val currentMap = remember(promptAnswers, profile.promptAnswers) {
            val src = promptAnswers.ifEmpty { profile.promptAnswers }
            mutableStateMapOf<String, String>().apply {
                src.forEach { put(it.promptId, it.answerText) }
            }
        }
        AlertDialog(
            onDismissRequest = { showPromptEditor = false },
            title = { Text("Edit Prompt Answers (up to 3)") },
            text = {
                LazyColumn(modifier = Modifier.heightIn(max = 360.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(prompts.take(10)) { prompt ->
                        OutlinedTextField(
                            value = currentMap[prompt.id].orEmpty(),
                            onValueChange = { currentMap[prompt.id] = it },
                            label = { Text(prompt.resolvedText, fontSize = 12.sp) },
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }
            },
            confirmButton = {
                TextButton(onClick = {
                    val inputs = currentMap.entries
                        .filter { it.value.isNotBlank() }
                        .take(3)
                        .map { PromptAnswerInput(it.key, it.value.trim()) }
                    scope.launch {
                        userViewModel.updatePromptAnswers(inputs)
                        showPromptEditor = false
                    }
                }) { Text("Save") }
            },
            dismissButton = { TextButton(onClick = { showPromptEditor = false }) { Text("Cancel") } }
        )
    }

    statusMsg?.let { msg ->
        AlertDialog(
            onDismissRequest = { statusMsg = null },
            title = { Text("Profile") },
            text = { Text(msg) },
            confirmButton = { TextButton(onClick = { statusMsg = null }) { Text("OK") } }
        )
    }
}

@Composable
private fun ProfileSection(title: String, content: @Composable () -> Unit) {
    Card(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
        elevation = CardDefaults.cardElevation(defaultElevation = 1.dp)
    ) {
        Column(modifier = Modifier.padding(16.dp)) {
            Text(title, fontSize = 17.sp, fontWeight = FontWeight.Bold)
            Spacer(Modifier.height(10.dp))
            content()
        }
    }
}
