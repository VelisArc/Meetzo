package online.meetzo.app.ui.screens

import androidx.activity.ComponentActivity
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.HelpOutline
import androidx.compose.material.icons.filled.Email
import androidx.compose.material.icons.filled.Language
import androidx.compose.material.icons.filled.Lock
import androidx.compose.material.icons.filled.Person
import androidx.compose.material.icons.filled.Visibility
import androidx.compose.material.icons.filled.VisibilityOff
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.text.input.VisualTransformation
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import kotlinx.coroutines.launch
import online.meetzo.app.R
import online.meetzo.app.auth.GoogleSignInCallback
import online.meetzo.app.auth.GoogleSignInHelper
import online.meetzo.app.repository.AuthState
import online.meetzo.app.ui.theme.MeetzoGold
import online.meetzo.app.utils.I18nManager
import online.meetzo.app.viewmodel.AuthViewModel

private fun validateMeetzoPassword(value: String): String? {
    if (value.length < 8) return "Password must be at least 8 characters."
    if (value.length > 128) return "Password must be at most 128 characters."
    if (!value.any(Char::isLetter) || !value.any(Char::isDigit)) {
        return "Password must include at least one letter and one number."
    }
    return null
}

@Composable
fun AuthScreen(
    onAuthSuccess: () -> Unit,
    onOpenLegal: (String) -> Unit = {},
    onOpenSupport: () -> Unit = {}
) {
    val viewModel: AuthViewModel = hiltViewModel()
    val authState by viewModel.authState.observeAsState()
    val publicConfig by viewModel.publicConfig.observeAsState()
    val isLoading by viewModel.isLoading.observeAsState(false)
    val errorMessage by viewModel.errorMessage.observeAsState()
    val statusMessage by viewModel.statusMessage.observeAsState()
    val twoFactorChallenge by viewModel.twoFactorChallenge.observeAsState()
    val pendingDeletionChallenge by viewModel.pendingDeletionChallenge.observeAsState()

    var isSignUp by remember { mutableStateOf(false) }
    var useOtpLogin by remember { mutableStateOf(false) }
    var email by remember { mutableStateOf("") }
    var password by remember { mutableStateOf("") }
    var name by remember { mutableStateOf("") }
    var agreedToTerms by remember { mutableStateOf(false) }
    var showPassword by remember { mutableStateOf(false) }
    var showOtpDialog by remember { mutableStateOf(false) }
    var otpCode by remember { mutableStateOf("") }
    var twoFactorCode by remember { mutableStateOf("") }
    var localError by remember { mutableStateOf<String?>(null) }

    var showResetDialog by remember { mutableStateOf(false) }
    var resetEmail by remember { mutableStateOf("") }
    var resetCode by remember { mutableStateOf("") }
    var resetNewPassword by remember { mutableStateOf("") }
    var resetStep by remember { mutableIntStateOf(1) }
    var showLocaleDialog by remember { mutableStateOf(false) }
    var offerBrowserGoogleFallback by remember { mutableStateOf(false) }

    val context = LocalContext.current
    val activity = context as? ComponentActivity
    val googleHelper = remember(activity) { activity?.let { GoogleSignInHelper(it) } }
    val scope = rememberCoroutineScope()

    LaunchedEffect(Unit) {
        viewModel.getPublicConfig()
    }

    LaunchedEffect(authState) {
        if (authState is AuthState.Authenticated) {
            showOtpDialog = false
            onAuthSuccess()
        }
    }

    val bannerError = localError ?: errorMessage
    val currentLocaleObj = I18nManager.supportedLocales.firstOrNull { it.code == I18nManager.currentLocale }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(
                Brush.verticalGradient(
                    listOf(
                        MaterialTheme.colorScheme.primaryContainer.copy(alpha = 0.45f),
                        MaterialTheme.colorScheme.background,
                        MaterialTheme.colorScheme.background
                    )
                )
            )
            .windowInsetsPadding(
                WindowInsets.statusBars
                    .union(WindowInsets.displayCutout)
                    .only(WindowInsetsSides.Top + WindowInsetsSides.Horizontal)
            )
            .windowInsetsPadding(
                WindowInsets.navigationBars
                    .union(WindowInsets.ime)
                    .only(WindowInsetsSides.Bottom + WindowInsetsSides.Horizontal)
            )
    ) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(horizontal = 18.dp, vertical = 8.dp),
            horizontalAlignment = Alignment.CenterHorizontally,
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            // 1. Compact Header Bar (Language + Support)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Surface(
                    onClick = { showLocaleDialog = true },
                    shape = RoundedCornerShape(999.dp),
                    color = MaterialTheme.colorScheme.surface,
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline)
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 5.dp),
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Icon(Icons.Filled.Language, contentDescription = null, modifier = Modifier.size(14.dp))
                        Spacer(Modifier.width(5.dp))
                        Text(currentLocaleObj?.nativeName ?: "English", fontSize = 11.sp, fontWeight = FontWeight.Medium)
                    }
                }
                TextButton(
                    onClick = onOpenSupport,
                    contentPadding = PaddingValues(horizontal = 8.dp, vertical = 2.dp)
                ) {
                    Icon(Icons.AutoMirrored.Filled.HelpOutline, contentDescription = null, modifier = Modifier.size(15.dp))
                    Spacer(Modifier.width(4.dp))
                    Text(I18nManager.t("supportCenter.title", "Support"), fontSize = 12.sp)
                }
            }

            // 2. Centered Compact Executive Brand + Card
            Column(
                modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                horizontalAlignment = Alignment.CenterHorizontally
            ) {
                // Announcement pill if active
                publicConfig?.announcement?.let { ann ->
                    if (ann.text.isNotBlank()) {
                        Surface(
                            color = MaterialTheme.colorScheme.secondaryContainer,
                            shape = RoundedCornerShape(12.dp),
                            modifier = Modifier.fillMaxWidth().padding(bottom = 8.dp)
                        ) {
                            Text(
                                text = ann.text,
                                fontSize = 11.sp,
                                color = MaterialTheme.colorScheme.onSecondaryContainer,
                                modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                                maxLines = 2,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    }
                }

                // Compact Horizontal Logo + Title
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.Center,
                    modifier = Modifier.padding(bottom = 12.dp)
                ) {
                    Image(
                        painter = painterResource(id = R.drawable.meetzo_logo),
                        contentDescription = "Meetzo",
                        contentScale = ContentScale.Fit,
                        modifier = Modifier.size(38.dp)
                    )
                    Spacer(Modifier.width(10.dp))
                    Column {
                        Text(
                            text = publicConfig?.productName?.takeIf { it.isNotBlank() } ?: "Meetzo",
                            fontSize = 27.sp,
                            fontFamily = FontFamily.Serif,
                            fontWeight = FontWeight.SemiBold,
                            color = MaterialTheme.colorScheme.onBackground,
                            lineHeight = 28.sp
                        )
                        Text(
                            text = I18nManager.t("welcome.heroEyebrow", "Real people. Honest ranking."),
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }

                // Main Luxury Auth Card
                Card(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(22.dp),
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface),
                    border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                    elevation = CardDefaults.cardElevation(defaultElevation = 3.dp)
                ) {
                    Column(
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 16.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        // Segmented Sign In / Create Account Switcher
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(12.dp))
                                .background(MaterialTheme.colorScheme.surfaceVariant)
                                .padding(3.dp)
                        ) {
                            listOf(false to "Sign In", true to "Create Account").forEach { (signUpTab, label) ->
                                val active = isSignUp == signUpTab
                                Box(
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(9.dp))
                                        .background(if (active) MaterialTheme.colorScheme.surface else Color.Transparent)
                                        .clickable {
                                            isSignUp = signUpTab
                                            localError = null
                                            offerBrowserGoogleFallback = false
                                            viewModel.clearError()
                                        }
                                        .padding(vertical = 8.dp),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Text(
                                        text = label,
                                        fontSize = 13.sp,
                                        fontWeight = if (active) FontWeight.Bold else FontWeight.Medium,
                                        color = if (active) MaterialTheme.colorScheme.onSurface else MaterialTheme.colorScheme.onSurfaceVariant
                                    )
                                }
                            }
                        }

                        if (!isSignUp) {
                            // Compact Password vs Email Code pill toggle
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.spacedBy(8.dp)
                            ) {
                                listOf(false to "Password", true to "Email Code").forEach { (otpMode, label) ->
                                    val selected = useOtpLogin == otpMode
                                    Surface(
                                        onClick = {
                                            useOtpLogin = otpMode
                                            localError = null
                                            viewModel.clearError()
                                        },
                                        shape = RoundedCornerShape(999.dp),
                                        color = if (selected) MaterialTheme.colorScheme.primary else Color.Transparent,
                                        border = BorderStroke(
                                            1.dp,
                                            if (selected) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline
                                        ),
                                        modifier = Modifier.weight(1f)
                                    ) {
                                        Box(
                                            modifier = Modifier.padding(vertical = 6.dp),
                                            contentAlignment = Alignment.Center
                                        ) {
                                            Text(
                                                text = label,
                                                fontSize = 12.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                color = if (selected) MaterialTheme.colorScheme.onPrimary else MaterialTheme.colorScheme.onSurfaceVariant
                                            )
                                        }
                                    }
                                }
                            }
                        }

                        // Inline error / status notice (zero modal popup blocking)
                        if (!bannerError.isNullOrBlank()) {
                            Surface(
                                color = MaterialTheme.colorScheme.errorContainer,
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = bannerError,
                                    color = MaterialTheme.colorScheme.onErrorContainer,
                                    fontSize = 12.sp,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                                )
                            }
                            if (bannerError?.contains("contact customer support", ignoreCase = true) == true) {
                                TextButton(onClick = {
                                    runCatching { context.startActivity(android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse("https://meetzo.online/en/support"))) }
                                }) { Text("Contact customer support") }
                            }
                        } else if (!statusMessage.isNullOrBlank()) {
                            Surface(
                                color = MaterialTheme.colorScheme.secondaryContainer,
                                shape = RoundedCornerShape(10.dp),
                                modifier = Modifier.fillMaxWidth()
                            ) {
                                Text(
                                    text = statusMessage!!,
                                    color = MaterialTheme.colorScheme.onSecondaryContainer,
                                    fontSize = 12.sp,
                                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 7.dp)
                                )
                            }
                        }

                        if (isSignUp) {
                            OutlinedTextField(
                                value = name,
                                onValueChange = { name = it },
                                label = { Text("Full name", fontSize = 13.sp) },
                                leadingIcon = { Icon(Icons.Filled.Person, contentDescription = null, modifier = Modifier.size(18.dp)) },
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }

                        OutlinedTextField(
                            value = email,
                            onValueChange = { email = it },
                            label = { Text("Email address", fontSize = 13.sp) },
                            leadingIcon = { Icon(Icons.Filled.Email, contentDescription = null, modifier = Modifier.size(18.dp)) },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )

                        if (isSignUp || !useOtpLogin) {
                            OutlinedTextField(
                                value = password,
                                onValueChange = { password = it },
                                label = { Text(if (isSignUp) "Password (8+ chars, letter & number)" else "Password", fontSize = 13.sp) },
                                leadingIcon = { Icon(Icons.Filled.Lock, contentDescription = null, modifier = Modifier.size(18.dp)) },
                                trailingIcon = {
                                    IconButton(onClick = { showPassword = !showPassword }) {
                                        Icon(
                                            if (showPassword) Icons.Filled.VisibilityOff else Icons.Filled.Visibility,
                                            contentDescription = if (showPassword) "Hide password" else "Show password",
                                            modifier = Modifier.size(18.dp)
                                        )
                                    }
                                },
                                visualTransformation = if (showPassword) VisualTransformation.None else PasswordVisualTransformation(),
                                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Password),
                                singleLine = true,
                                modifier = Modifier.fillMaxWidth()
                            )
                        }

                        if (!isSignUp && !useOtpLogin) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                horizontalArrangement = Arrangement.End
                            ) {
                                Text(
                                    text = "Forgot password?",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = MaterialTheme.colorScheme.primary,
                                    modifier = Modifier
                                        .clickable {
                                            resetEmail = email.trim()
                                            resetCode = ""
                                            resetNewPassword = ""
                                            resetStep = 1
                                            showResetDialog = true
                                        }
                                        .padding(vertical = 2.dp)
                                )
                            }
                        } else if (isSignUp) {
                            Row(
                                modifier = Modifier.fillMaxWidth(),
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Checkbox(
                                    checked = agreedToTerms,
                                    onCheckedChange = { agreedToTerms = it },
                                    modifier = Modifier.size(32.dp)
                                )
                                Spacer(Modifier.width(4.dp))
                                Text(
                                    text = "I am 18+ and accept Meetzo Terms & Privacy Policy",
                                    fontSize = 11.sp,
                                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                                    modifier = Modifier.clickable { agreedToTerms = !agreedToTerms }
                                )
                            }
                        }

                        val canSubmit = when {
                            isLoading -> false
                            !email.trim().contains("@") -> false
                            isSignUp -> name.trim().length >= 2 && password.length >= 8 && agreedToTerms
                            useOtpLogin -> true
                            else -> password.isNotBlank()
                        }

                        Button(
                            onClick = {
                                localError = null
                                viewModel.clearError()
                                if (isSignUp) {
                                    if (publicConfig?.signupOpen == false) {
                                        localError = "Signups are temporarily paused."
                                        return@Button
                                    }
                                    val pwErr = validateMeetzoPassword(password)
                                    if (pwErr != null) {
                                        localError = pwErr
                                        return@Button
                                    }
                                    scope.launch {
                                        val res = viewModel.sendEmailSignInSuspend(email.trim(), signup = true)
                                        if (res.isSuccess) {
                                            otpCode = ""
                                            showOtpDialog = true
                                        }
                                    }
                                } else if (useOtpLogin) {
                                    scope.launch {
                                        val res = viewModel.sendEmailSignInSuspend(email.trim(), signup = false)
                                        if (res.isSuccess) {
                                            otpCode = ""
                                            showOtpDialog = true
                                        }
                                    }
                                } else {
                                    viewModel.signInWithPassword(email.trim(), password)
                                }
                            },
                            enabled = canSubmit,
                            modifier = Modifier.fillMaxWidth().height(46.dp),
                            shape = RoundedCornerShape(14.dp)
                        ) {
                            if (isLoading) {
                                CircularProgressIndicator(
                                    modifier = Modifier.size(18.dp),
                                    strokeWidth = 2.dp,
                                    color = MaterialTheme.colorScheme.onPrimary
                                )
                            } else {
                                Text(
                                    text = when {
                                        isSignUp -> "Create Account"
                                        useOtpLogin -> "Send Sign-In Code"
                                        else -> "Sign In"
                                    },
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 14.sp
                                )
                            }
                        }

                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            HorizontalDivider(modifier = Modifier.weight(1f), color = MaterialTheme.colorScheme.outlineVariant)
                            Text("  or  ", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            HorizontalDivider(modifier = Modifier.weight(1f), color = MaterialTheme.colorScheme.outlineVariant)
                        }

                        OutlinedButton(
                            onClick = {
                                localError = null
                                viewModel.clearError()
                                offerBrowserGoogleFallback = false
                                googleHelper?.beginGoogleSignIn(object : GoogleSignInCallback {
                                    override fun onSignInSuccess(idToken: String) {
                                        viewModel.signInWithGoogle(idToken)
                                    }

                                    override fun onSignInCancelled() = Unit

                                    override fun onError(error: Exception) {
                                        offerBrowserGoogleFallback = true
                                        localError = error.message ?: "Google sign-in failed"
                                    }
                                })
                            },
                            enabled = !isLoading && googleHelper != null,
                            modifier = Modifier.fillMaxWidth().height(44.dp),
                            shape = RoundedCornerShape(14.dp),
                            border = BorderStroke(1.dp, MaterialTheme.colorScheme.outline),
                            colors = ButtonDefaults.outlinedButtonColors(
                                containerColor = MaterialTheme.colorScheme.surface,
                                contentColor = MaterialTheme.colorScheme.onSurface
                            )
                        ) {
                            Icon(
                                painter = painterResource(id = R.drawable.ic_google),
                                contentDescription = null,
                                tint = Color.Unspecified,
                                modifier = Modifier.size(18.dp)
                            )
                            Spacer(Modifier.width(8.dp))
                            Text("Continue with Google", fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                        }

                        Box(modifier = Modifier.fillMaxWidth(), contentAlignment = Alignment.Center) {
                            Text(
                                text = if (offerBrowserGoogleFallback) "Retry Google Sign-In via Browser →"
                                else "Trouble signing in? Try Google in Browser",
                                fontSize = 11.sp,
                                fontWeight = if (offerBrowserGoogleFallback) FontWeight.Bold else FontWeight.Medium,
                                color = if (offerBrowserGoogleFallback) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant,
                                modifier = Modifier
                                    .clickable(enabled = !isLoading) {
                                        localError = null
                                        runCatching { GoogleSignInHelper.startBrowserGoogleOAuth(context) }
                                            .onFailure { localError = it.message ?: "Could not open browser for Google sign-in" }
                                    }
                                    .padding(vertical = 2.dp)
                            )
                        }
                    }
                }
            }

            // 3. Compact Bottom Legal Links
            Row(
                horizontalArrangement = Arrangement.Center,
                verticalAlignment = Alignment.CenterVertically,
                modifier = Modifier.padding(bottom = 4.dp)
            ) {
                Text(
                    "Terms",
                    fontSize = 11.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.clickable { onOpenLegal("terms") }.padding(horizontal = 8.dp, vertical = 4.dp)
                )
                Text("·", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(
                    "Privacy Policy",
                    fontSize = 11.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.clickable { onOpenLegal("privacy") }.padding(horizontal = 8.dp, vertical = 4.dp)
                )
                Text("·", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                Text(
                    "Guidelines",
                    fontSize = 11.sp,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.clickable { onOpenLegal("guidelines") }.padding(horizontal = 8.dp, vertical = 4.dp)
                )
            }
        }
    }

    if (showOtpDialog) {
        AlertDialog(
            onDismissRequest = { showOtpDialog = false },
            title = { Text("Check your email") },
            text = {
                Column {
                    Text("Enter the 6-digit code sent to $email")
                    OutlinedTextField(
                        value = otpCode,
                        onValueChange = { otpCode = it.filter(Char::isDigit).take(6) },
                        label = { Text("Verification code") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().padding(top = 12.dp)
                    )
                    if (!errorMessage.isNullOrBlank()) {
                        Text(
                            text = errorMessage!!,
                            color = MaterialTheme.colorScheme.error,
                            fontSize = 12.sp,
                            modifier = Modifier.padding(top = 8.dp)
                        )
                    }
                    TextButton(
                        onClick = {
                            scope.launch {
                                viewModel.sendEmailSignInSuspend(email.trim(), signup = isSignUp)
                            }
                        },
                        enabled = !isLoading
                    ) { Text("Resend code", fontSize = 12.sp) }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        viewModel.verifyEmailOtp(
                            email = email.trim(),
                            code = otpCode,
                            password = if (isSignUp) password else null,
                            fullName = if (isSignUp) name.trim().ifBlank { null } else null
                        )
                    },
                    enabled = otpCode.length == 6 && !isLoading
                ) { Text("Verify") }
            },
            dismissButton = {
                TextButton(onClick = { showOtpDialog = false }) { Text("Cancel") }
            }
        )
    }

    // Two-factor step: shown whenever the server held the session for 2FA
    // (password/OTP/Google logins funnel through applyAuthResponse). Without
    // this dialog, accounts with 2FA enabled could never sign in here.
    if (twoFactorChallenge != null) {
        AlertDialog(
            onDismissRequest = {
                twoFactorCode = ""
                viewModel.clearTwoFactorChallenge()
            },
            title = { Text("Two-factor authentication") },
            text = {
                Column {
                    Text("Enter the 6-digit code from your authenticator app, or one of your recovery codes.")
                    OutlinedTextField(
                        value = twoFactorCode,
                        onValueChange = { twoFactorCode = it.filter { c -> c.isLetterOrDigit() || c == '-' }.uppercase().take(16) },
                        label = { Text("Authentication code") },
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Ascii),
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth().padding(top = 12.dp)
                    )
                    if (!errorMessage.isNullOrBlank()) {
                        Text(
                            text = errorMessage.orEmpty(),
                            color = MaterialTheme.colorScheme.error,
                            fontSize = 12.sp,
                            modifier = Modifier.padding(top = 8.dp)
                        )
                    }
                }
            },
            confirmButton = {
                TextButton(
                    onClick = { viewModel.verifyTwoFactorLogin(twoFactorCode) },
                    enabled = twoFactorCode.length >= 6 && !isLoading
                ) { Text("Verify") }
            },
            dismissButton = {
                TextButton(
                    onClick = {
                        twoFactorCode = ""
                        viewModel.clearTwoFactorChallenge()
                    }
                ) { Text("Cancel") }
            }
        )
    }

    pendingDeletionChallenge?.let { pending ->
        AlertDialog(
            onDismissRequest = { viewModel.clearPendingDeletionChallenge() },
            title = { Text(if (pending.supportToken != null) "Request account reactivation" else "Account Scheduled for Deletion") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    pending.email?.takeIf { it.isNotBlank() }?.let { mail ->
                        Text(mail, fontWeight = FontWeight.SemiBold, fontSize = 13.sp)
                    }
                    if (pending.supportToken != null) {
                        Text("The self-service window has ended. Send a request to support before the scheduled deletion date.", fontSize = 13.sp)
                        pending.deletionScheduledAt?.let { Text(it.take(10), fontSize = 12.sp) }
                    } else {
                    Text(
                        "Your profile is hidden. You can reactivate within 30 days. After that, contact support before day 180.",
                        fontSize = 13.sp
                    )
                    Text(
                        "${pending.daysRemaining} day(s) remaining for self-reactivation" +
                            (pending.deletionScheduledAt?.take(10)?.let { " ($it)." } ?: "."),
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = MaterialTheme.colorScheme.error
                    )
                    Text(
                        "Tap Activate Account to cancel your deletion request and restore profile access.",
                        fontSize = 12.sp,
                        color = MaterialTheme.colorScheme.onSurfaceVariant
                    )
                    }
                    if (!errorMessage.isNullOrBlank()) {
                        Text(
                            text = errorMessage.orEmpty(),
                            color = MaterialTheme.colorScheme.error,
                            fontSize = 12.sp
                        )
                    }
                }
            },
            confirmButton = {
                Button(
                    onClick = { if (pending.supportToken != null) viewModel.requestReactivationSupport() else viewModel.reactivateAccount() },
                    enabled = !isLoading
                ) { Text(if (pending.supportToken != null) "Send support request" else "Activate Account & Cancel Deletion") }
            },
            dismissButton = {
                TextButton(onClick = { viewModel.clearPendingDeletionChallenge() }) { Text("Cancel") }
            }
        )
    }

    if (showResetDialog) {
        AlertDialog(
            onDismissRequest = { showResetDialog = false },
            title = { Text(if (resetStep == 1) "Reset password" else "Enter reset code") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (resetStep == 1) {
                        Text("We'll email you a 6-digit code to reset your password.", fontSize = 14.sp)
                        OutlinedTextField(
                            value = resetEmail,
                            onValueChange = { resetEmail = it },
                            label = { Text("Email") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Email),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                    } else {
                        Text("Enter the code sent to $resetEmail and your new password.", fontSize = 14.sp)
                        OutlinedTextField(
                            value = resetCode,
                            onValueChange = { resetCode = it.filter(Char::isDigit).take(6) },
                            label = { Text("6-digit code") },
                            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                        OutlinedTextField(
                            value = resetNewPassword,
                            onValueChange = { resetNewPassword = it },
                            label = { Text("New password (8+ chars, letter & number)") },
                            visualTransformation = PasswordVisualTransformation(),
                            singleLine = true,
                            modifier = Modifier.fillMaxWidth()
                        )
                    }
                }
            },
            confirmButton = {
                if (resetStep == 1) {
                    TextButton(
                        onClick = {
                            scope.launch {
                                val res = viewModel.requestPasswordResetSuspend(resetEmail.trim())
                                if (res.isSuccess) resetStep = 2
                            }
                        },
                        enabled = resetEmail.contains("@") && !isLoading
                    ) { Text("Send code") }
                } else {
                    TextButton(
                        onClick = {
                            val pwErr = validateMeetzoPassword(resetNewPassword)
                            if (pwErr != null) {
                                localError = pwErr
                                showResetDialog = false
                                return@TextButton
                            }
                            scope.launch {
                                val res = viewModel.resetPassword(resetEmail.trim(), resetCode, resetNewPassword)
                                if (res.isSuccess) {
                                    showResetDialog = false
                                    localError = null
                                }
                            }
                        },
                        enabled = resetCode.length == 6 && resetNewPassword.length >= 8 && !isLoading
                    ) { Text("Reset password") }
                }
            },
            dismissButton = {
                TextButton(onClick = { showResetDialog = false }) { Text("Cancel") }
            }
        )
    }

    if (showLocaleDialog) {
        AlertDialog(
            onDismissRequest = { showLocaleDialog = false },
            title = { Text("Choose Language") },
            text = {
                LazyColumn(modifier = Modifier.height(320.dp)) {
                    items(I18nManager.supportedLocales) { loc ->
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clickable {
                                    I18nManager.setLocale(context, loc.code)
                                    showLocaleDialog = false
                                }
                                .padding(vertical = 8.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            RadioButton(
                                selected = loc.code == I18nManager.currentLocale,
                                onClick = {
                                    I18nManager.setLocale(context, loc.code)
                                    showLocaleDialog = false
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
            confirmButton = {
                TextButton(onClick = { showLocaleDialog = false }) { Text("Close") }
            }
        )
    }
}
