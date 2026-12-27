package online.meetzo.app.ui

import android.Manifest
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.Alignment
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavHostController
import androidx.navigation.NavType
import androidx.navigation.compose.NavHost
import androidx.navigation.compose.composable
import androidx.navigation.compose.rememberNavController
import androidx.navigation.navArgument
import dagger.hilt.android.AndroidEntryPoint
import kotlinx.coroutines.launch
import online.meetzo.app.BuildConfig
import online.meetzo.app.auth.GoogleSignInHelper
import online.meetzo.app.networking.apis.ProfileUserData
import online.meetzo.app.networking.apis.UpdateProfileRequest
import online.meetzo.app.firebase.MeetzoFirebaseMessagingService
import online.meetzo.app.networking.ApiClient
import online.meetzo.app.repository.AuthState
import online.meetzo.app.socket.ChatSocketManager
import online.meetzo.app.ui.components.TwoStepConfirmationDialog
import online.meetzo.app.viewmodel.NotificationsViewModel
import online.meetzo.app.ui.screens.AuthScreen
import online.meetzo.app.ui.screens.MainScreen
import online.meetzo.app.ui.screens.OnboardingScreen
import online.meetzo.app.ui.screens.chat.CallScreen
import online.meetzo.app.ui.screens.chat.ChatScreen
import online.meetzo.app.ui.screens.ecosystem.AdminScreen
import online.meetzo.app.ui.screens.ecosystem.CommunityScreen
import online.meetzo.app.ui.screens.ecosystem.CoupleRankingsScreen
import online.meetzo.app.ui.screens.ecosystem.CommunityGroupsScreen
import online.meetzo.app.ui.screens.ecosystem.GroupChatsScreen
import online.meetzo.app.ui.screens.ecosystem.CoupleSpaceScreen
import online.meetzo.app.ui.screens.ecosystem.DebriefScreen
import online.meetzo.app.ui.screens.ecosystem.TimeCapsulesScreen
import online.meetzo.app.ui.screens.ecosystem.DateSafetyPlanScreen
import online.meetzo.app.ui.screens.ecosystem.EventCheckinScreen
import online.meetzo.app.ui.screens.ecosystem.EventsScreen
import online.meetzo.app.ui.screens.ecosystem.GamificationScreen
import online.meetzo.app.ui.screens.ecosystem.GiftsScreen
import online.meetzo.app.ui.screens.ecosystem.LoyaltyScreen
import online.meetzo.app.ui.screens.ecosystem.MeetupConciergeScreen
import online.meetzo.app.ui.screens.ecosystem.MentorshipScreen
import online.meetzo.app.ui.screens.ecosystem.PremiumScreen
import online.meetzo.app.ui.screens.ecosystem.PurchasesScreen
import online.meetzo.app.ui.screens.ecosystem.ReferralScreen
import online.meetzo.app.ui.screens.ecosystem.RelationshipHubScreen
import online.meetzo.app.ui.screens.ecosystem.ConnectionIntelligenceScreen
import online.meetzo.app.ui.screens.ecosystem.TravelModeScreen
import online.meetzo.app.ui.screens.ecosystem.SafetyScreen
import online.meetzo.app.ui.screens.ecosystem.SharedSafetyPlanScreen
import online.meetzo.app.ui.screens.ecosystem.TrustedContactsScreen
import online.meetzo.app.ui.screens.ecosystem.WellnessScreen
import online.meetzo.app.ui.screens.matches.MatchesScreen
import online.meetzo.app.ui.screens.features.AiCoachScreen
import online.meetzo.app.ui.screens.features.QuestionMatchScreen
import online.meetzo.app.ui.screens.features.VirtualEventsScreen
import online.meetzo.app.ui.screens.features.SocialProofScreen
import online.meetzo.app.ui.screens.features.MarketplaceScreen
import online.meetzo.app.ui.screens.profile.ProfileCoachScreen
import online.meetzo.app.ui.screens.profile.ProfileEditScreen
import online.meetzo.app.ui.screens.profile.PublicProfileScreen
import online.meetzo.app.ui.screens.profile.SavedProfilesScreen
import online.meetzo.app.ui.screens.settings.AccessibilityScreen
import online.meetzo.app.ui.screens.settings.ActivityLogScreen
import online.meetzo.app.ui.screens.settings.AppealScreen
import online.meetzo.app.ui.screens.settings.DataExportScreen
import online.meetzo.app.ui.screens.settings.IntegrationsScreen
import online.meetzo.app.ui.screens.settings.LegalScreen
import online.meetzo.app.ui.screens.settings.NotificationsScreen
import online.meetzo.app.ui.screens.settings.PrivacyControlCenterScreen
import online.meetzo.app.ui.screens.settings.RateLimitsScreen
import online.meetzo.app.ui.screens.settings.SettingsScreen
import online.meetzo.app.ui.screens.settings.SpotlightAnalyticsScreen
import online.meetzo.app.ui.screens.settings.SupportScreen
import online.meetzo.app.ui.components.ProvideFullScreenOverlayHost
import online.meetzo.app.ui.theme.MeetzoTheme
import online.meetzo.app.ui.theme.ThemeState
import online.meetzo.app.utils.AppPreferences
import online.meetzo.app.utils.DeepLinkParser
import online.meetzo.app.utils.DeepLinkTarget
import online.meetzo.app.viewmodel.AuthViewModel
import online.meetzo.app.viewmodel.ChatViewModel
import online.meetzo.app.viewmodel.UserViewModel

@AndroidEntryPoint
class MainActivity : ComponentActivity() {

    private val authViewModel: AuthViewModel by viewModels()

    /** Deep link waiting for the user to finish authenticating/onboarding. */
    private val pendingDeepLink = mutableStateOf<DeepLinkTarget?>(null)

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()

        ThemeState.update(AppPreferences(applicationContext).themeMode)
        pendingDeepLink.value = parseDeepLink(intent)

        setContent {
            MeetzoTheme(darkTheme = ThemeState.isDark(isSystemInDarkTheme())) {
                val navController = rememberNavController()
                val chatViewModel: ChatViewModel = hiltViewModel()
                val userViewModel: UserViewModel = hiltViewModel()
                val notificationsViewModel: NotificationsViewModel = hiltViewModel()
                val settingsViewModel: online.meetzo.app.viewmodel.SettingsViewModel = hiltViewModel()
                val authState by authViewModel.authState.observeAsState()
                val userData by authViewModel.userData.observeAsState()
                val incomingCall by chatViewModel.incomingCall.observeAsState()
                val coroutineScope = rememberCoroutineScope()
                var checkedProfile by remember { mutableStateOf<Pair<String, ProfileUserData>?>(null) }
                var profileCheckError by remember { mutableStateOf<String?>(null) }
                var profileCheckLoading by remember { mutableStateOf(false) }
                val profileUid = userData?.uid
                LaunchedEffect(authState, profileUid) {
                    if (authState is AuthState.Authenticated && !profileUid.isNullOrBlank()) {
                        ThemeState.selectAccessibilityAccount(applicationContext, profileUid)
                        settingsViewModel.getAccessibilityPreferences().onSuccess { prefs ->
                            if (authViewModel.userData.value?.uid == profileUid) {
                                ThemeState.updateAccessibility(
                                    highContrast = prefs.highContrast,
                                    reducedMotion = prefs.reducedMotion,
                                    textScale = prefs.fontScale
                                )
                            }
                        }
                    } else {
                        ThemeState.selectAccessibilityAccount(applicationContext, null)
                    }
                }
                val profile = checkedProfile?.takeIf { it.first == profileUid }?.second
                val deepLink = pendingDeepLink.value
                val notificationPermissionPrefs = remember {
                    this@MainActivity.getSharedPreferences("meetzo_runtime", Context.MODE_PRIVATE)
                }
                val notificationPermissionLauncher = rememberLauncherForActivityResult(
                    ActivityResultContracts.RequestPermission()
                ) { }

                suspend fun checkCurrentProfile(uid: String) {
                    checkedProfile = null
                    profileCheckError = null
                    profileCheckLoading = true
                    try {
                        val result = userViewModel.loadMyProfile()
                        if (authViewModel.userData.value?.uid != uid) return
                        val loadedProfile = result.dataOrNull
                        if (loadedProfile == null) {
                            profileCheckError = result.exceptionOrNull?.message
                                ?: "We couldn't load your profile. Please try again."
                            return
                        }

                        val gateProfile = if (loadedProfile.hasCompletedOnboarding && loadedProfile.languages.isEmpty()) {
                            coroutineScope.launch {
                                userViewModel.updateProfile(UpdateProfileRequest(languages = listOf("english")))
                            }
                            loadedProfile.copy(languages = listOf("english"))
                        } else loadedProfile
                        checkedProfile = uid to gateProfile
                    } finally {
                        profileCheckLoading = false
                    }
                }

                LaunchedEffect(authState, profileUid) {
                    if (authState is AuthState.Authenticated && !profileUid.isNullOrBlank()) {
                        checkCurrentProfile(profileUid)
                    } else {
                        checkedProfile = null
                        profileCheckError = null
                        profileCheckLoading = false
                    }
                }

                LaunchedEffect(authState, userData, profile) {
                    if (
                        Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                        authState is AuthState.Authenticated &&
                        profile != null && !needsOnboarding(profile) &&
                        !notificationPermissionPrefs.getBoolean("notification_permission_requested", false)
                    ) {
                        notificationPermissionPrefs.edit()
                            .putBoolean("notification_permission_requested", true)
                            .apply()
                        if (ContextCompat.checkSelfPermission(
                                this@MainActivity,
                                Manifest.permission.POST_NOTIFICATIONS
                            ) != PackageManager.PERMISSION_GRANTED
                        ) {
                            notificationPermissionLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                        }
                    }
                }

                // Listen for real-time WebSocket notifications & background messages
                LaunchedEffect(authState, profileUid) {
                    if (authState !is AuthState.Authenticated) return@LaunchedEffect
                    ChatSocketManager.getInstance().events.collect { event ->
                        when (event) {
                            is ChatSocketManager.ChatSocketEvent.NotificationEvent -> {
                                notificationsViewModel.loadUnreadCount()
                            }
                            is ChatSocketManager.ChatSocketEvent.NewMessage -> {
                                val msg = event.message
                                val currentRoute = navController.currentDestination?.route
                                val viewingChat = currentRoute == "chat/{matchId}" &&
                                    navController.currentBackStackEntry?.arguments?.getString("matchId") == msg.matchId
                                if (msg.senderUid != profileUid && !viewingChat) {
                                    MeetzoFirebaseMessagingService.showLocalNotification(
                                        context = this@MainActivity,
                                        title = "New message",
                                        body = msg.content.take(120).ifBlank { "Tap to view message" },
                                        matchId = msg.matchId
                                    )
                                }
                            }
                            else -> Unit
                        }
                    }
                }

                var showProfileSetupRequiredDialog by remember { mutableStateOf(false) }

                LaunchedEffect(authState) {
                    if (authState !is AuthState.Authenticated) {
                        showProfileSetupRequiredDialog = false
                        return@LaunchedEffect
                    }
                    ApiClient.profileSetupRequired.collect {
                        val route = navController.currentDestination?.route
                        if (route != "onboarding" && route != "auth" && route != "startup") {
                            showProfileSetupRequiredDialog = true
                        }
                    }
                }

                LaunchedEffect(authState, userData, checkedProfile) {
                    val currentRoute = navController.currentDestination?.route
                    when (authState) {
                        is AuthState.Authenticated -> {
                            val gateProfile = checkedProfile
                                ?.takeIf { it.first == userData?.uid }
                                ?.second ?: return@LaunchedEffect
                            val target = "main"
                            if (currentRoute == "startup" || currentRoute == "auth") {
                                navController.navigate(target) {
                                    popUpTo(currentRoute) { inclusive = true }
                                }
                            }
                        }
                        is AuthState.Unauthenticated -> {
                            if (
                                currentRoute != null && currentRoute != "auth" && currentRoute != "support" &&
                                !currentRoute.startsWith("legal/") && !currentRoute.startsWith("safety/plan/share")
                            ) {
                                navController.navigate("auth") {
                                    popUpTo(0) { inclusive = true }
                                }
                            }
                        }
                        else -> Unit
                    }
                }

                LaunchedEffect(authState, userData, checkedProfile, deepLink) {
                    val target = deepLink ?: return@LaunchedEffect
                    if (target is DeepLinkTarget.GoogleOAuthCallback) {
                        pendingDeepLink.value = null
                        val verifier = GoogleSignInHelper.consumePendingPkceVerifier(this@MainActivity)
                        when {
                            !target.error.isNullOrBlank() ->
                                authViewModel.reportError("Google sign-in did not finish (${target.error}).")
                            !target.code.isNullOrBlank() && !verifier.isNullOrBlank() ->
                                authViewModel.exchangeGoogleHandoff(target.code, verifier)
                            else ->
                                authViewModel.reportError("Google sign-in session expired. Please try again.")
                        }
                        return@LaunchedEffect
                    }
                    if (target is DeepLinkTarget.Legal) {
                        pendingDeepLink.value = null
                        navController.navigate("legal/${target.slug}")
                        return@LaunchedEffect
                    }
                    if (target is DeepLinkTarget.SafetyPlanShare) {
                        pendingDeepLink.value = null
                        openDeepLink(navController, target)
                        return@LaunchedEffect
                    }
                    val gateProfile = checkedProfile
                        ?.takeIf { it.first == userData?.uid }
                        ?.second
                    if (authState !is AuthState.Authenticated || gateProfile == null) {
                        return@LaunchedEffect
                    }
                    pendingDeepLink.value = null
                    openDeepLink(navController, target)
                }

                ProvideFullScreenOverlayHost {
                    Box(modifier = Modifier.fillMaxSize()) {
                        NavHost(navController = navController, startDestination = "startup") {
                        composable("startup") {
                            Box(
                                modifier = Modifier
                                    .fillMaxSize()
                                    .background(MaterialTheme.colorScheme.background),
                                contentAlignment = Alignment.Center
                            ) {
                                Column(
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.spacedBy(12.dp)
                                ) {
                                    androidx.compose.foundation.Image(
                                        painter = androidx.compose.ui.res.painterResource(id = online.meetzo.app.R.drawable.meetzo_logo),
                                        contentDescription = "Meetzo",
                                        modifier = Modifier.size(56.dp)
                                    )
                                    Text(
                                        text = "Meetzo",
                                        fontFamily = androidx.compose.ui.text.font.FontFamily.Serif,
                                        fontSize = 26.sp,
                                        fontWeight = FontWeight.SemiBold,
                                        color = MaterialTheme.colorScheme.onBackground
                                    )
                                    CircularProgressIndicator(modifier = Modifier.size(24.dp), strokeWidth = 2.dp)
                                }
                            }
                        }
                        composable("auth") {
                            AuthScreen(
                                onAuthSuccess = { /* Auth state routes after the server profile check. */ },
                                onOpenLegal = { slug -> navController.navigate("legal/$slug") },
                                onOpenSupport = { navController.navigate("support") }
                            )
                        }
                        composable("onboarding") {
                            OnboardingScreen(
                                onComplete = { savedProfile ->
                                    val uid = authViewModel.userData.value?.uid
                                    if (!uid.isNullOrBlank() && uid == savedProfile.uid && savedProfile.hasCompletedOnboarding) {
                                        checkedProfile = uid to savedProfile
                                        navController.navigate("main") {
                                            popUpTo("onboarding") { inclusive = true }
                                        }
                                    }
                                },
                                onDismiss = {
                                    if (!navController.popBackStack()) {
                                        navController.navigate("main") {
                                            popUpTo("onboarding") { inclusive = true }
                                        }
                                    }
                                }
                            )
                        }
                        composable("main") {
                            MainScreen(navController = navController, initialTab = 0)
                        }
                        composable(
                            route = "main/tab/{tab}",
                            arguments = listOf(navArgument("tab") {
                                type = NavType.IntType
                                defaultValue = 0
                            })
                        ) { entry ->
                            MainScreen(
                                navController = navController,
                                initialTab = entry.arguments?.getInt("tab") ?: 0
                            )
                        }
                        composable("chat/{matchId}") { entry ->
                            ChatScreen(
                                matchId = entry.arguments?.getString("matchId").orEmpty(),
                                navController = navController,
                                onBack = { navController.popBackStack() }
                            )
                        }
                        composable(
                            route = "call/{matchId}/{targetUid}/{mode}?incoming={incoming}",
                            arguments = listOf(
                                navArgument("matchId") { type = NavType.StringType },
                                navArgument("targetUid") { type = NavType.StringType },
                                navArgument("mode") { type = NavType.StringType; defaultValue = "audio" },
                                navArgument("incoming") { type = NavType.BoolType; defaultValue = false }
                            )
                        ) { entry ->
                            CallScreen(
                                matchId = entry.arguments?.getString("matchId").orEmpty(),
                                targetUid = entry.arguments?.getString("targetUid").orEmpty(),
                                callMode = entry.arguments?.getString("mode") ?: "audio",
                                isIncoming = entry.arguments?.getBoolean("incoming") ?: false,
                                onEndCall = { navController.popBackStack() }
                            )
                        }
                        composable("matches") { MatchesScreen(navController = navController) }
                        composable("saved") {
                            SavedProfilesScreen(
                                onBack = { navController.popBackStack() },
                                onOpenChat = { matchId -> navController.navigate("chat/${Uri.encode(matchId)}") }
                            )
                        }
                        composable("settings") { SettingsScreen(navController = navController, onBack = { navController.popBackStack() }) }
                        composable("profile/edit") {
                            ProfileEditScreen(
                                onBack = { navController.popBackStack() },
                                onSaved = { navController.popBackStack() }
                            )
                        }
                        composable("profile/coach") {
                            ProfileCoachScreen(navController = navController, onBack = { navController.popBackStack() })
                        }
                        composable(
                            route = "coach/{matchId}/{partnerName}",
                            arguments = listOf(
                                navArgument("matchId") { type = NavType.StringType },
                                navArgument("partnerName") { type = NavType.StringType }
                            )
                        ) { entry ->
                            AiCoachScreen(
                                navController = navController,
                                initialMatchId = entry.arguments?.getString("matchId"),
                                initialPartnerName = entry.arguments?.getString("partnerName")
                            )
                        }
                        composable("profile/view/{uid}") { entry ->
                            PublicProfileScreen(
                                uid = entry.arguments?.getString("uid").orEmpty(),
                                onBack = { navController.popBackStack() },
                                onOpenChat = { matchId -> navController.navigate("chat/${Uri.encode(matchId)}") },
                                onOpenGifts = { uid, matchId ->
                                    val match = matchId?.let { "&matchId=${Uri.encode(it)}" }.orEmpty()
                                    navController.navigate("gifts?toUid=${Uri.encode(uid)}$match")
                                }
                            )
                        }
                        composable("profile/optimizer") {
                            ProfileCoachScreen(navController = navController, onBack = { navController.popBackStack() })
                        }
                        composable("questions") {
                            QuestionMatchScreen(navController = navController)
                        }
                        // Ecosystem & Social
                        composable("premium") { PremiumScreen(navController = navController, onBack = { navController.popBackStack() }) }
                        composable("purchases") { PurchasesScreen(onBack = { navController.popBackStack() }) }
                        composable("referral") {
                            ReferralScreen(
                                onBack = { navController.popBackStack() },
                                onOpenProfile = { uid -> navController.navigate("profile/view/${Uri.encode(uid)}") },
                                onCompleteSetup = { navController.navigate("onboarding") }
                            )
                        }
                        composable(
                            route = "gifts?toUid={toUid}&matchId={matchId}",
                            arguments = listOf(
                                navArgument("toUid") { type = NavType.StringType; nullable = true; defaultValue = null },
                                navArgument("matchId") { type = NavType.StringType; nullable = true; defaultValue = null }
                            )
                        ) { entry ->
                            GiftsScreen(
                                initialToUid = entry.arguments?.getString("toUid"),
                                initialMatchId = entry.arguments?.getString("matchId"),
                                onOpenProfile = { uid -> navController.navigate("profile/view/${Uri.encode(uid)}") },
                                onOpenChat = { matchId -> navController.navigate("chat/${Uri.encode(matchId)}") },
                                onBack = { navController.popBackStack() }
                            )
                        }
                        composable("couple") { CoupleSpaceScreen(navController = navController, onBack = { navController.popBackStack() }) }
                        composable("capsules") { TimeCapsulesScreen(navController = navController, onBack = { navController.popBackStack() }) }
                        composable("group-chats") { GroupChatsScreen(navController = navController, onBack = { navController.popBackStack() }) }
                        composable(
                            route = "community-groups?groupId={groupId}",
                            arguments = listOf(navArgument("groupId") { type = NavType.StringType; nullable = true; defaultValue = null })
                        ) { entry ->
                            CommunityGroupsScreen(
                                navController = navController,
                                onBack = { navController.popBackStack() },
                                initialGroupId = entry.arguments?.getString("groupId")
                            )
                        }
                        composable("debrief") { DebriefScreen(navController = navController, onBack = { navController.popBackStack() }) }
                        composable("couple/rankings") {
                            CoupleRankingsScreen(onBack = { navController.popBackStack() },
                                onOpenProfile = { uid -> navController.navigate("profile/view/${Uri.encode(uid)}") })
                        }
                        composable("dates") { MeetupConciergeScreen(onBack = { navController.popBackStack() }) }
                        composable("events") { EventsScreen(onBack = { navController.popBackStack() }) }
                        composable(
                            route = "events/checkin?event={event}&token={token}",
                            arguments = listOf(
                                navArgument("event") { type = NavType.StringType; nullable = true; defaultValue = null },
                                navArgument("token") { type = NavType.StringType; nullable = true; defaultValue = null }
                            )
                        ) { entry ->
                            EventCheckinScreen(
                                initialEventId = entry.arguments?.getString("event"),
                                initialToken = entry.arguments?.getString("token"),
                                onBack = { navController.popBackStack() }
                            )
                        }
                        composable("community") { CommunityScreen(onBack = { navController.popBackStack() }) }
                        composable("mentorship") { MentorshipScreen(onBack = { navController.popBackStack() }) }
                        composable("wellness") { WellnessScreen(onBack = { navController.popBackStack() }) }
                        composable("relationship") { RelationshipHubScreen(onBack = { navController.popBackStack() }) }
                        composable("connection-intelligence") {
                            ConnectionIntelligenceScreen(
                                navController = navController,
                                onBack = { navController.popBackStack() }
                            )
                        }
                        composable("travel") { TravelModeScreen(onBack = { navController.popBackStack() }) }
                        composable("safety") { SafetyScreen(navController = navController, onBack = { navController.popBackStack() }) }
                        composable("safety/plan") { DateSafetyPlanScreen(onBack = { navController.popBackStack() }) }
                        composable(
                            route = "safety/plan/share?token={token}",
                            arguments = listOf(
                                navArgument("token") { type = NavType.StringType; nullable = true; defaultValue = null }
                            )
                        ) { entry ->
                            SharedSafetyPlanScreen(
                                token = entry.arguments?.getString("token").orEmpty(),
                                onBack = { navController.popBackStack() }
                            )
                        }
                        composable(
                            route = "safety/trusted-contact?token={token}",
                            arguments = listOf(
                                navArgument("token") { type = NavType.StringType; nullable = true; defaultValue = null }
                            )
                        ) { entry ->
                            TrustedContactsScreen(
                                initialToken = entry.arguments?.getString("token"),
                                onBack = { navController.popBackStack() }
                            )
                        }
                        composable("gamification") {
                            GamificationScreen(
                                onBack = { navController.popBackStack() },
                                onOpenProfile = { uid -> navController.navigate("profile/view/${Uri.encode(uid)}") },
                                onCompleteSetup = { navController.navigate("onboarding") }
                            )
                        }
                        composable("virtual-events") { VirtualEventsScreen(navController = navController) }
                        composable("social-proof") { SocialProofScreen(navController = navController) }
                        composable("marketplace") { MarketplaceScreen(navController = navController) }
                        composable("ai-coach") { AiCoachScreen(navController = navController) }
                        composable("loyalty") {
                            LoyaltyScreen(
                                onBack = { navController.popBackStack() },
                                onCompleteSetup = { navController.navigate("onboarding") }
                            )
                        }
                        composable("privacy/controls") { PrivacyControlCenterScreen(onBack = { navController.popBackStack() }) }
                        composable("settings/data-export") { DataExportScreen(onBack = { navController.popBackStack() }) }
                        composable("settings/activity-log") { ActivityLogScreen(onBack = { navController.popBackStack() }) }
                        composable("settings/rate-limits") { RateLimitsScreen(onBack = { navController.popBackStack() }) }
                        composable("settings/spotlight-analytics") { SpotlightAnalyticsScreen(onBack = { navController.popBackStack() }) }
                        composable("accessibility") { AccessibilityScreen(onBack = { navController.popBackStack() }) }
                        composable("integrations") { IntegrationsScreen(onBack = { navController.popBackStack() }) }
                        composable("support") { SupportScreen(onBack = { navController.popBackStack() }) }
                        composable("appeal") { AppealScreen(onBack = { navController.popBackStack() }) }
                        composable("notifications") {
                            NotificationsScreen(
                                onOpenTarget = { rawUrl ->
                                    val target = DeepLinkParser.fromUri(rawUrl)
                                        ?: DeepLinkParser.fromUri("https://meetzo.online/${rawUrl.trimStart('/')}")
                                    target?.let { openDeepLink(navController, it) }
                                },
                                onOpenProfile = { uid ->
                                    navController.navigate("profile/view/${Uri.encode(uid)}")
                                },
                                onBack = { navController.popBackStack() }
                            )
                        }
                        composable("legal/{doc}") { entry ->
                            LegalScreen(
                                doc = entry.arguments?.getString("doc") ?: "terms",
                                onBack = { navController.popBackStack() }
                            )
                        }
                        composable("admin") { AdminScreen(onBack = { navController.popBackStack() }) }
                    }

                    // Global incoming WebRTC call dialog
                    incomingCall?.let { callEvent ->
                        val mode = callEvent.data.optString("type", callEvent.data.optString("mode", "audio"))
                        AlertDialog(
                            onDismissRequest = {
                                chatViewModel.dismissIncomingCall()
                                ChatSocketManager.getInstance().sendWebRtcSignal(
                                    matchId = callEvent.matchId,
                                    targetUid = callEvent.fromUid,
                                    type = "call_declined"
                                )
                            },
                            title = { Text("Incoming ${mode.replaceFirstChar { it.uppercase() }} Call") },
                            text = { Text("A match is calling you on Meetzo.") },
                            confirmButton = {
                                Button(onClick = {
                                    chatViewModel.dismissIncomingCall()
                                    navController.navigate(
                                        "call/${Uri.encode(callEvent.matchId)}/${Uri.encode(callEvent.fromUid)}/$mode?incoming=true"
                                    )
                                }) { Text("Accept") }
                            },
                            dismissButton = {
                                TextButton(onClick = {
                                    chatViewModel.dismissIncomingCall()
                                    ChatSocketManager.getInstance().sendWebRtcSignal(
                                        matchId = callEvent.matchId,
                                        targetUid = callEvent.fromUid,
                                        type = "call_declined"
                                    )
                                }) { Text("Decline") }
                            }
                        )
                    }

                    if (profileCheckLoading && checkedProfile == null) {
                        Box(
                            modifier = Modifier
                                .fillMaxSize()
                                .background(MaterialTheme.colorScheme.background),
                            contentAlignment = Alignment.Center
                        ) {
                            Column(
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                androidx.compose.foundation.Image(
                                    painter = androidx.compose.ui.res.painterResource(id = online.meetzo.app.R.drawable.meetzo_logo),
                                    contentDescription = "Meetzo",
                                    modifier = Modifier.size(52.dp)
                                )
                                Text(
                                    text = "Meetzo",
                                    fontFamily = androidx.compose.ui.text.font.FontFamily.Serif,
                                    fontSize = 24.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = MaterialTheme.colorScheme.onBackground
                                )
                                CircularProgressIndicator(modifier = Modifier.size(24.dp), strokeWidth = 2.dp)
                            }
                        }
                    }

                    var showErrorSignOutConfirm by remember { mutableStateOf(false) }
                    TwoStepConfirmationDialog(
                        visible = showErrorSignOutConfirm,
                        title = "Sign out of Meetzo?",
                        stepOneMessage = "You can retry checking your profile instead of signing out.",
                        stepTwoTitle = "Confirm sign out",
                        stepTwoMessage = "This will clear your saved session on this device.",
                        finalConfirmLabel = "Sign out",
                        onDismiss = { showErrorSignOutConfirm = false },
                        onConfirmed = {
                            showErrorSignOutConfirm = false
                            authViewModel.signOut()
                        }
                    )
                    profileCheckError?.let { message ->
                        AlertDialog(
                            onDismissRequest = { },
                            title = { Text("Couldn't check your profile") },
                            text = { Text(message) },
                            confirmButton = {
                                TextButton(onClick = {
                                    val uid = profileUid
                                    if (!uid.isNullOrBlank()) {
                                        coroutineScope.launch { checkCurrentProfile(uid) }
                                    }
                                }) { Text("Retry") }
                            },
                            dismissButton = {
                                TextButton(onClick = { showErrorSignOutConfirm = true }) { Text("Sign out") }
                            }
                        )
                    }
                    if (showProfileSetupRequiredDialog) {
                        AlertDialog(
                            onDismissRequest = { showProfileSetupRequiredDialog = false },
                            title = { Text("Create Your Profile First") },
                            text = {
                                Text(
                                    "You are currently in browse-only mode. Please complete profile setup before using stories, swipes, likes, rewards, referrals, purchases, chat, or social features."
                                )
                            },
                            confirmButton = {
                                Button(onClick = {
                                    showProfileSetupRequiredDialog = false
                                    navController.navigate("onboarding")
                                }) { Text("Create Profile") }
                            },
                            dismissButton = {
                                TextButton(onClick = { showProfileSetupRequiredDialog = false }) { Text("Keep Browsing") }
                            }
                        )
                    }
                    }
                }
            }
        }
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        pendingDeepLink.value = parseDeepLink(intent)
    }

    private fun parseDeepLink(intent: Intent?): DeepLinkTarget? {
        if (intent == null) return null
        return DeepLinkParser.fromIntent(
            action = intent.action,
            matchId = intent.getStringExtra("matchId"),
            uriString = intent.dataString
        )
    }

    private fun openDeepLink(navController: NavHostController, target: DeepLinkTarget) {
        when (target) {
            is DeepLinkTarget.Chat -> {
                navController.navigate("main") { popUpTo(0) { inclusive = true } }
                navController.navigate("chat/${Uri.encode(target.matchId)}")
            }
            is DeepLinkTarget.PublicProfile -> {
                navController.navigate("main") { popUpTo(0) { inclusive = true } }
                navController.navigate("profile/view/${Uri.encode(target.uid)}")
            }
            is DeepLinkTarget.EventCheckin -> {
                navController.navigate("main") { popUpTo(0) { inclusive = true } }
                navController.navigate("events/checkin?event=${Uri.encode(target.eventId.orEmpty())}&token=${Uri.encode(target.token.orEmpty())}")
            }
            is DeepLinkTarget.SafetyPlanShare -> {
                navController.navigate("safety/plan/share?token=${Uri.encode(target.token)}")
            }
            is DeepLinkTarget.TrustedContactInvite -> {
                navController.navigate("main") { popUpTo(0) { inclusive = true } }
                navController.navigate("safety/trusted-contact?token=${Uri.encode(target.token)}")
            }
            DeepLinkTarget.SafetyPlan -> navController.navigate("safety/plan")
            DeepLinkTarget.TrustedContacts -> navController.navigate("safety/trusted-contact")
            DeepLinkTarget.Discovery -> navController.navigate("main/tab/0") { popUpTo(0) { inclusive = true } }
            DeepLinkTarget.Activity -> navController.navigate("main/tab/1") { popUpTo(0) { inclusive = true } }
            DeepLinkTarget.Moments -> navController.navigate("main/tab/2") { popUpTo(0) { inclusive = true } }
            DeepLinkTarget.Matches -> navController.navigate("matches") { popUpTo(0) { inclusive = true } }
            DeepLinkTarget.Chats -> navController.navigate("main/tab/3") { popUpTo(0) { inclusive = true } }
            DeepLinkTarget.Profile -> navController.navigate("main/tab/4") { popUpTo(0) { inclusive = true } }
            DeepLinkTarget.Saved -> navController.navigate("saved")
            DeepLinkTarget.ProfileCoach -> navController.navigate("profile/coach")
            DeepLinkTarget.Settings -> navController.navigate("settings")
            DeepLinkTarget.Gifts -> navController.navigate("gifts")
            DeepLinkTarget.Events -> navController.navigate("events")
            DeepLinkTarget.Couple -> navController.navigate("couple")
            DeepLinkTarget.CoupleRankings -> navController.navigate("couple/rankings")
            DeepLinkTarget.Relationship -> navController.navigate("relationship")
            DeepLinkTarget.ConnectionIntelligence -> navController.navigate("connection-intelligence")
            DeepLinkTarget.Travel -> navController.navigate("travel")
            DeepLinkTarget.Meetups -> navController.navigate("dates")
            DeepLinkTarget.Gamification -> navController.navigate("gamification")
            DeepLinkTarget.Loyalty -> navController.navigate("loyalty")
            DeepLinkTarget.Referral -> navController.navigate("referral")
            DeepLinkTarget.Premium -> navController.navigate("premium")
            DeepLinkTarget.Purchases -> navController.navigate("purchases")
            DeepLinkTarget.Notifications -> navController.navigate("notifications")
            DeepLinkTarget.PrivacyControls -> navController.navigate("privacy/controls")
            DeepLinkTarget.Accessibility -> navController.navigate("accessibility")
            DeepLinkTarget.DataExport -> navController.navigate("settings/data-export")
            DeepLinkTarget.SpotlightAnalytics -> navController.navigate("settings/spotlight-analytics")
            DeepLinkTarget.Support -> navController.navigate("support")
            DeepLinkTarget.Appeal -> navController.navigate("appeal")
            DeepLinkTarget.Integrations -> navController.navigate("integrations")
            DeepLinkTarget.Wellness -> navController.navigate("wellness")
            DeepLinkTarget.Safety -> navController.navigate("safety")
            DeepLinkTarget.Admin -> navController.navigate("admin")
            DeepLinkTarget.AiCoach -> navController.navigate("ai-coach")
            DeepLinkTarget.SocialProof -> navController.navigate("social-proof")
            DeepLinkTarget.VirtualEvents -> navController.navigate("virtual-events")
            DeepLinkTarget.Marketplace -> navController.navigate("marketplace")
            DeepLinkTarget.GroupChats -> navController.navigate("group-chats")
                        is DeepLinkTarget.CommunityGroups -> navController.navigate("community-groups?groupId=${Uri.encode(target.groupId.orEmpty())}")
            DeepLinkTarget.Debrief -> navController.navigate("debrief")
            DeepLinkTarget.Capsules -> navController.navigate("capsules")
            DeepLinkTarget.Community -> navController.navigate("community")
            DeepLinkTarget.Mentorship -> navController.navigate("mentorship")
            DeepLinkTarget.Questions -> navController.navigate("questions")
            DeepLinkTarget.ActivityLog -> navController.navigate("settings/activity-log")
            DeepLinkTarget.RateLimits -> navController.navigate("settings/rate-limits")
            is DeepLinkTarget.GoogleOAuthCallback -> Unit
            is DeepLinkTarget.Legal -> navController.navigate("legal/${target.slug}")
        }
    }

    private fun needsOnboarding(profile: ProfileUserData?): Boolean {
        return profile?.hasCompletedOnboarding != true
    }
}
