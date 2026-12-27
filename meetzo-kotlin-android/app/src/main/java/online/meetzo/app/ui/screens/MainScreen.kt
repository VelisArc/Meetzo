package online.meetzo.app.ui.screens

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.CameraAlt
import androidx.compose.material.icons.filled.ChatBubble
import androidx.compose.material.icons.filled.Favorite
import androidx.compose.material.icons.filled.LocalFireDepartment
import androidx.compose.material.icons.filled.Person
import androidx.compose.material3.Badge
import androidx.compose.material3.BadgedBox
import androidx.compose.material3.DrawerValue
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalNavigationDrawer
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.NavigationBarItemDefaults
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.rememberDrawerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.collectAsState
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.livedata.observeAsState
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.platform.LocalContext
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.LifecycleEventObserver
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import kotlinx.coroutines.launch
import online.meetzo.app.socket.ChatSocketManager
import online.meetzo.app.ads.AdsConsentManager
import online.meetzo.app.ads.FreeUserBannerAd
import online.meetzo.app.ui.components.AnnouncementBanner
import online.meetzo.app.ui.components.AppFeaturesDrawer
import online.meetzo.app.ui.components.BrowseOnlySetupBanner
import online.meetzo.app.ui.components.FeedbackModalDialog
import online.meetzo.app.ui.components.GlobalFilterSheet
import online.meetzo.app.ui.components.MeetzoTopBar
import online.meetzo.app.ui.components.TrialCelebrationDialog
import online.meetzo.app.ui.components.TwoStepConfirmationDialog
import online.meetzo.app.ui.screens.activity.ActivityScreen
import online.meetzo.app.ui.screens.chat.ChatListScreen
import online.meetzo.app.ui.screens.discovery.DiscoveryScreen
import online.meetzo.app.ui.screens.moments.MomentsScreen
import online.meetzo.app.ui.screens.profile.ProfileScreen
import online.meetzo.app.utils.AppPreferences
import online.meetzo.app.utils.DiscoverFilterState
import online.meetzo.app.utils.I18nManager
import online.meetzo.app.utils.SecureStorage
import online.meetzo.app.viewmodel.AuthViewModel
import online.meetzo.app.viewmodel.MatchViewModel
import online.meetzo.app.viewmodel.NotificationsViewModel
import online.meetzo.app.viewmodel.UserViewModel

private data class MainTabItem(
    val label: String,
    val icon: ImageVector
)

@Composable
fun MainScreen(navController: NavController, initialTab: Int = 0) {
    var selectedTab by rememberSaveable(initialTab) { mutableIntStateOf(initialTab.coerceIn(0, 4)) }

    val authViewModel: AuthViewModel = hiltViewModel()
    val userViewModel: UserViewModel = hiltViewModel()
    val matchViewModel: MatchViewModel = hiltViewModel()
    val notificationsViewModel: NotificationsViewModel = hiltViewModel()

    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    val snackbarHostState = remember { SnackbarHostState() }
    val drawerState = rememberDrawerState(DrawerValue.Closed)

    val authUser by authViewModel.userData.observeAsState()
    val publicConfig by authViewModel.publicConfig.observeAsState()
    val myProfile by userViewModel.myProfile.observeAsState()
    val canRequestAds by AdsConsentManager.canRequestAds.collectAsState()
    val adsSdkReady by AdsConsentManager.adsSdkReady.collectAsState()
    val filterState by userViewModel.filterState.observeAsState()
    val matches by matchViewModel.matches.observeAsState(emptyList())
    val unreadNotifs by notificationsViewModel.unreadCount.observeAsState(0)
    val claimableRewards by notificationsViewModel.claimableRewards.observeAsState(0)
    val lifecycleOwner = LocalLifecycleOwner.current

    DisposableEffect(lifecycleOwner, authUser?.uid) {
        val observer = LifecycleEventObserver { _, event ->
            if (event == Lifecycle.Event.ON_RESUME && !authUser?.uid.isNullOrBlank()) {
                scope.launch { notificationsViewModel.loadUnreadCount() }
            }
        }
        lifecycleOwner.lifecycle.addObserver(observer)
        onDispose { lifecycleOwner.lifecycle.removeObserver(observer) }
    }

    var filterSheetOpen by remember { mutableStateOf(false) }
    var feedbackOpen by remember { mutableStateOf(false) }
    var showTrialCelebration by remember { mutableStateOf(false) }
    var trialExpiresAt by remember { mutableStateOf<String?>(null) }

    LaunchedEffect(authUser?.uid) {
        val uid = authUser?.uid.orEmpty()
        if (uid.isNotBlank()) {
            userViewModel.restoreFilters(uid)
            userViewModel.loadMyProfile()
            matchViewModel.loadMatches()
            authViewModel.getPublicConfig()
            notificationsViewModel.loadUnreadCount()
            ChatSocketManager.getInstance().connect(uid) {
                SecureStorage.getInstanceOrNull()?.getAccessToken().orEmpty()
            }
        }
    }

    LaunchedEffect(authUser?.uid, myProfile?.hasCompletedOnboarding) {
        if (!authUser?.uid.isNullOrBlank() && myProfile?.hasCompletedOnboarding == true) {
            val prefs = AppPreferences(context)
            if (!prefs.trialCelebrated) {
                userViewModel.getReferralProgram().onSuccess { stats ->
                    if (stats.isTrialActive || stats.shouldCelebrate) {
                        trialExpiresAt = stats.effectiveTrialExpiresAt
                        showTrialCelebration = true
                    }
                }
            }
        }
    }

    LaunchedEffect(authUser?.uid, myProfile?.isPremiumActive) {
        if (!authUser?.uid.isNullOrBlank() && myProfile != null && myProfile?.isPremiumActive == false) {
            (context as? android.app.Activity)?.let(AdsConsentManager::requestConsent)
        }
    }

    val unreadChats = remember(matches, myProfile?.uid, authUser?.uid) {
        val uid = myProfile?.uid ?: authUser?.uid.orEmpty()
        matches.count { uid.isNotBlank() && uid in it.unreadBy }
    }
    val needsProfileSetup = myProfile != null && myProfile?.hasCompletedOnboarding != true

    val tabs = listOf(
        MainTabItem(I18nManager.t("nav.discover", "Discover"), Icons.Filled.LocalFireDepartment),
        MainTabItem(I18nManager.t("nav.activity", "Activity"), Icons.Filled.Favorite),
        MainTabItem(I18nManager.t("nav.moments", "Moments"), Icons.Filled.CameraAlt),
        MainTabItem(I18nManager.t("nav.chat", "Chat"), Icons.Filled.ChatBubble),
        MainTabItem(I18nManager.t("nav.profile", "Profile"), Icons.Filled.Person)
    )

    val coroutineScope = scope
    var showSignOutConfirm by remember { mutableStateOf(false) }

    TwoStepConfirmationDialog(
        visible = showSignOutConfirm,
        title = "Sign out of Meetzo?",
        stepOneMessage = "You will be signed out of this device until you log back in.",
        stepTwoTitle = "Confirm sign out",
        stepTwoMessage = "Your active session on this device will end. Tap Sign Out to confirm.",
        finalConfirmLabel = "Sign Out",
        onDismiss = { showSignOutConfirm = false },
        onConfirmed = {
            showSignOutConfirm = false
            ChatSocketManager.getInstance().disconnect()
            authViewModel.signOut()
        }
    )

    ModalNavigationDrawer(
        drawerState = drawerState,
        drawerContent = {
            AppFeaturesDrawer(
                profile = myProfile,
                publicConfig = publicConfig,
                currentRoute = navController.currentDestination?.route,
                unreadNotifications = unreadNotifs,
                claimableRewards = claimableRewards,
                onNavigate = { route -> navController.navigate(route) },
                onOpenFilters = { filterSheetOpen = true },
                onOpenFeedback = { feedbackOpen = true },
                onSignOut = { showSignOutConfirm = true },
                onClose = { scope.launch { drawerState.close() } }
            )
        }
    ) {
        Scaffold(
            containerColor = MaterialTheme.colorScheme.background,
            snackbarHost = { SnackbarHost(snackbarHostState) },
            topBar = {
                Column {
                    MeetzoTopBar(
                        likesRemaining = myProfile?.likesRemaining,
                        isPremium = myProfile?.isPremiumActive == true,
                        unreadNotifications = unreadNotifs,
                        claimableRewards = claimableRewards,
                        activeFilterCount = filterState?.countActive() ?: 0,
                        onLogoClick = {
                            selectedTab = 0
                            scope.launch { drawerState.close() }
                        },
                        onOpenFilters = { filterSheetOpen = true },
                        onOpenNotifications = { navController.navigate("notifications") },
                        onOpenPremium = { navController.navigate("premium") },
                        onOpenActivity = { selectedTab = 1 },
                        onOpenDrawer = { scope.launch { drawerState.open() } }
                    )
                    AnnouncementBanner(publicConfig?.announcement)
                }
            },
            bottomBar = {
                Surface(color = MaterialTheme.colorScheme.surface, tonalElevation = 0.dp, shadowElevation = 4.dp) {
                    Column {
                        if (
                            selectedTab == 0 &&
                            myProfile != null &&
                            myProfile?.isPremiumActive == false &&
                            canRequestAds &&
                            adsSdkReady
                        ) {
                            FreeUserBannerAd()
                        }
                        HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant)
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .navigationBarsPadding()
                                .height(60.dp)
                                .padding(horizontal = 4.dp),
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            tabs.forEachIndexed { index, tab ->
                                val selected = selectedTab == index
                                val contentColor = if (selected) {
                                    MaterialTheme.colorScheme.onPrimaryContainer
                                } else {
                                    MaterialTheme.colorScheme.onSurfaceVariant
                                }
                                Column(
                                    modifier = Modifier
                                        .weight(1f)
                                        .clip(RoundedCornerShape(14.dp))
                                        .clickable { selectedTab = index }
                                        .padding(vertical = 4.dp),
                                    horizontalAlignment = Alignment.CenterHorizontally,
                                    verticalArrangement = Arrangement.Center
                                ) {
                                    Box(
                                        modifier = Modifier
                                            .width(46.dp)
                                            .height(28.dp)
                                            .clip(RoundedCornerShape(999.dp))
                                            .background(if (selected) MaterialTheme.colorScheme.primaryContainer else Color.Transparent),
                                        contentAlignment = Alignment.Center
                                    ) {
                                        if (index == 3 && unreadChats > 0) {
                                            BadgedBox(badge = { Badge { Text("$unreadChats") } }) {
                                                Icon(tab.icon, contentDescription = tab.label, tint = contentColor, modifier = Modifier.size(20.dp))
                                            }
                                        } else if (index == 4 && needsProfileSetup) {
                                            BadgedBox(badge = { Badge() }) {
                                                Icon(tab.icon, contentDescription = tab.label, tint = contentColor, modifier = Modifier.size(20.dp))
                                            }
                                        } else {
                                            Icon(tab.icon, contentDescription = tab.label, tint = contentColor, modifier = Modifier.size(20.dp))
                                        }
                                    }
                                    Spacer(Modifier.height(2.dp))
                                    Text(
                                        text = tab.label,
                                        fontSize = 10.sp,
                                        fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Normal,
                                        color = contentColor,
                                        maxLines = 1,
                                        softWrap = false,
                                        overflow = TextOverflow.Ellipsis
                                    )
                                }
                            }
                        }
                    }
                }
            }
        ) { innerPadding ->
            Column(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(innerPadding)
            ) {
                if (needsProfileSetup && selectedTab in 1..3) {
                    BrowseOnlySetupBanner(
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp),
                        onCompleteSetup = { navController.navigate("onboarding") }
                    )
                }
                Box(modifier = Modifier.weight(1f).fillMaxWidth()) {
                    when (selectedTab) {
                        0 -> DiscoveryScreen(
                            navController = navController,
                            onOpenFilters = { filterSheetOpen = true }
                        )
                        1 -> ActivityScreen(navController = navController)
                        2 -> MomentsScreen(navController = navController)
                        3 -> ChatListScreen(navController = navController)
                        else -> ProfileScreen(navController = navController)
                    }
                }
            }
        }
    }

    if (filterSheetOpen) {
        GlobalFilterSheet(
            current = filterState ?: DiscoverFilterState(),
            userCountry = myProfile?.country,
            userViewModel = userViewModel,
            onApply = { nextFilters ->
                filterSheetOpen = false
                userViewModel.updateFilters(nextFilters, myProfile?.uid ?: authUser?.uid)
                scope.launch { userViewModel.getDiscover(limit = 20, filters = nextFilters) }
                selectedTab = 0
            },
            onDismiss = { filterSheetOpen = false }
        )
    }

    FeedbackModalDialog(
        open = feedbackOpen,
        onDismiss = { feedbackOpen = false },
        onSubmit = { category, msg, rating ->
            scope.launch {
                userViewModel.submitFeedback(category, msg, rating)
                    .onSuccess { snackbarHostState.showSnackbar("Thank you for your feedback!") }
                    .onFailure { snackbarHostState.showSnackbar(it.message ?: "Failed to send feedback") }
            }
        }
    )

    TrialCelebrationDialog(
        open = showTrialCelebration,
        expiresAt = trialExpiresAt,
        onDismiss = {
            showTrialCelebration = false
            AppPreferences(context).trialCelebrated = true
            scope.launch { userViewModel.ackReferralTrial() }
        }
    )
}
