package online.meetzo.app.ui.screens.ecosystem

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.clickable
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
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
import androidx.navigation.NavController
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.*
import online.meetzo.app.ui.components.BrowseOnlySetupBanner
import online.meetzo.app.ui.components.HeroStat
import online.meetzo.app.ui.components.MeetzoUserAvatar
import online.meetzo.app.ui.components.PremiumHeroBanner
import online.meetzo.app.ui.components.PremiumNoticeBanner
import online.meetzo.app.ui.theme.*
import online.meetzo.app.utils.PLAY_STORE_APP_URL
import online.meetzo.app.utils.ProfileOptions
import online.meetzo.app.viewmodel.BillingGiftsViewModel
import online.meetzo.app.viewmodel.UserViewModel

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PremiumScreen(
    navController: NavController,
    onBack: () -> Unit
) {
    val vm: BillingGiftsViewModel = hiltViewModel()
    val userVm: UserViewModel = hiltViewModel()
    val profile by userVm.myProfile.observeAsState()
    val scope = rememberCoroutineScope()
    val context = LocalContext.current

    var couponCode by remember { mutableStateOf("") }
    var couponResult by remember { mutableStateOf<ValidateCouponResponse?>(null) }
    var program by remember { mutableStateOf<ReferralProgramResponse?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var isError by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        userVm.loadMyProfile()
        vm.getReferralProgram().onSuccess { program = it }
    }

    // Checkout handoff: the app has no Razorpay SDK, so a purchase completes
    // in the web checkout (create-order → Razorpay → verify-payment) on the
    // same Meetzo account. The previous code called createOrder (creating a
    // Razorpay order), ignored the result, and opened the generic premium
    // page — the purchase could never complete and every tap left a dangling
    // unpaid order. Plan/coupon travel in the URL fragment; the web premium
    // page pre-selects them on load.
    fun openWebCheckout(planId: String) {
        val params = buildList {
            add("plan=$planId")
            couponCode.trim().takeIf { it.isNotBlank() }?.let { add("coupon=$it") }
        }.joinToString("&")
        val url = "https://meetzo.online/en/premium#$params"
        runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url))) }
            .onFailure {
                isError = true
                notice = "No browser available to complete checkout"
            }
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Meetzo Premium") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(14.dp)
        ) {
            notice?.let { msg ->
                item {
                    PremiumNoticeBanner(message = msg, isError = isError, onDismiss = { notice = null })
                }
            }
            item {
                PremiumHeroBanner(
                    title = if (profile?.isPremiumActive == true) "Premium Active (${profile?.planTier})" else "Unlock Meetzo Premium",
                    subtitle = "Ad-free app access, discovery across countries, unlimited matches and likes, advanced filters, and weekly Super Likes.",
                    badgeText = if (profile?.isPremiumActive == true) "VIP Member" else "Global Membership",
                    icon = Icons.Filled.WorkspacePremium,
                    stats = listOf(
                        HeroStat("Likes Left", if (profile?.isPremiumActive == true) "∞" else "${profile?.likesRemaining ?: 10}"),
                        HeroStat("Super Likes", "${profile?.superLikesRemaining ?: 0}"),
                        HeroStat("Referral", "${program?.effectiveQualifiedCount ?: 0}/${program?.effectiveRequiredInvites ?: 2}")
                    ),
                    actionContent = program?.takeIf { it.isEligible }?.let { prog ->
                        {
                            OutlinedButton(
                                onClick = { navController.navigate("referral") },
                                border = BorderStroke(1.dp, MeetzoGoldLight),
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = MeetzoGoldLight)
                            ) {
                                Text("Invite Friends · ${prog.effectiveTrialDays}d Free Trial")
                            }
                        }
                    }
                )
            }

            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
                    OutlinedTextField(
                        value = couponCode,
                        onValueChange = { couponCode = it.uppercase() },
                        label = { Text("Promo / Coupon code") },
                        singleLine = true,
                        modifier = Modifier.weight(1f)
                    )
                    Button(
                        onClick = {
                            scope.launch {
                                vm.validateCoupon(couponCode.trim(), "premium_monthly").onSuccess { couponResult = it }
                                    .onFailure { isError = true; notice = it.message ?: "Invalid coupon" }
                            }
                        },
                        enabled = couponCode.isNotBlank()
                    ) { Text("Apply") }
                }
                couponResult?.let { c ->
                    Text(
                        text = if (c.valid) "Valid: ${c.discountPercent}% off (${c.description.orEmpty()})" else c.error ?: "Invalid coupon",
                        color = if (c.valid) MeetzoEmerald else MaterialTheme.colorScheme.error,
                        fontSize = 13.sp,
                        modifier = Modifier.padding(top = 4.dp)
                    )
                }
            }

            item { Text("Subscription Plans", fontWeight = FontWeight.Bold, fontSize = 18.sp) }
            items(ProfileOptions.subscriptionPlans) { plan ->
                ElevatedCard(
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(18.dp)
                ) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("${plan.name} · ${plan.price}${plan.period}", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                            plan.badge?.let {
                                Surface(color = MeetzoGoldLight, shape = RoundedCornerShape(999.dp)) {
                                    Text(it, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = MeetzoGoldDark, modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp))
                                }
                            }
                        }
                        plan.features.forEach { feat -> Text("✓ $feat", fontSize = 13.sp) }
                        Button(
                            onClick = {
                                isError = false
                                notice = "Complete secure payment on meetzo.online — ${plan.name} activates on your account right after payment."
                                openWebCheckout(plan.id)
                            },
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(12.dp)
                        ) {
                            Text("Choose ${plan.name}")
                        }
                    }
                }
            }

            item { Text("Boosts & Super Like Packs", fontWeight = FontWeight.Bold, fontSize = 18.sp) }
            items(ProfileOptions.consumablePacks) { pack ->
                Card(modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
                    Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(pack.name, fontWeight = FontWeight.SemiBold)
                            Text(pack.features.firstOrNull().orEmpty(), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Spacer(Modifier.width(10.dp))
                        FilledTonalButton(
                            onClick = {
                                isError = false
                                notice = "Complete secure payment on meetzo.online — ${pack.name} is credited to your account right after payment."
                                openWebCheckout(pack.id)
                            }
                        ) {
                            Text(pack.price, fontWeight = FontWeight.Bold)
                        }
                    }
                }
            }

            item {
                OutlinedButton(
                    onClick = {
                        isError = false
                        notice = "Refreshing your plan…"
                        scope.launch {
                            userVm.loadMyProfile()
                                .onSuccess { isError = false; notice = "Plan refreshed." }
                                .onFailure { isError = true; notice = it.message ?: "Could not refresh plan" }
                        }
                    },
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Text("I've completed payment — refresh my plan")
                }
            }

            item {
                OutlinedButton(onClick = { navController.navigate("purchases") }, modifier = Modifier.fillMaxWidth()) {
                    Text("View Purchase History & Refunds")
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun PurchasesScreen(onBack: () -> Unit) {
    val vm: BillingGiftsViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var purchases by remember { mutableStateOf<List<PurchaseHistoryItem>>(emptyList()) }
    var loading by remember { mutableStateOf(true) }
    var refundTarget by remember { mutableStateOf<PurchaseHistoryItem?>(null) }
    var refundReason by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf<String?>(null) }

    fun reload() {
        scope.launch {
            loading = true
            vm.getPurchaseHistory().onSuccess { purchases = it }
            loading = false
        }
    }

    LaunchedEffect(Unit) { reload() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Purchases & Refunds") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        if (loading) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) { CircularProgressIndicator() }
        } else if (purchases.isEmpty()) {
            Box(Modifier.fillMaxSize().padding(padding), contentAlignment = Alignment.Center) {
                Text("No purchases yet.", color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
        } else {
            LazyColumn(modifier = Modifier.fillMaxSize().padding(padding), contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                notice?.let { n -> item { Text(n, color = MaterialTheme.colorScheme.primary) } }
                items(purchases, key = { it.id }) { item ->
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                Text(item.planId, fontWeight = FontWeight.Bold)
                                Text("${item.currency} ${item.amount / 100.0}", fontWeight = FontWeight.SemiBold)
                            }
                            Text("Status: ${item.status} · ${item.provider}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            val req = item.refundRequest
                            if (req != null) {
                                Text("Refund status: ${req.status} (${req.reason})", fontSize = 12.sp, color = MaterialTheme.colorScheme.primary)
                                if (req.status == "pending") {
                                    TextButton(onClick = {
                                        scope.launch { vm.cancelRefundRequest(req.id); reload() }
                                    }) { Text("Cancel Refund Request") }
                                }
                            } else if (item.status == "paid" || item.status == "completed") {
                                OutlinedButton(onClick = { refundTarget = item; refundReason = "" }) {
                                    Text("Request Refund")
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    refundTarget?.let { p ->
        AlertDialog(
            onDismissRequest = { refundTarget = null },
            title = { Text("Request Refund") },
            text = {
                OutlinedTextField(value = refundReason, onValueChange = { refundReason = it }, label = { Text("Reason") }, modifier = Modifier.fillMaxWidth())
            },
            confirmButton = {
                TextButton(
                    onClick = {
                        scope.launch {
                            vm.requestRefund(p.id, refundReason.trim()).onSuccess {
                                refundTarget = null
                                notice = "Refund request submitted"
                                reload()
                            }.onFailure { notice = it.message ?: "Request failed" }
                        }
                    },
                    enabled = refundReason.isNotBlank()
                ) { Text("Submit") }
            },
            dismissButton = { TextButton(onClick = { refundTarget = null }) { Text("Cancel") } }
        )
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ReferralScreen(
    onBack: () -> Unit,
    onOpenProfile: (String) -> Unit = {},
    onCompleteSetup: () -> Unit = {}
) {
    val vm: BillingGiftsViewModel = hiltViewModel()
    val userViewModel: UserViewModel = hiltViewModel()
    val myProfile by userViewModel.myProfile.observeAsState()
    val isBrowseOnly = myProfile != null && myProfile?.hasCompletedOnboarding != true
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var stats by remember { mutableStateOf<ReferralStatsResponse?>(null) }
    var program by remember { mutableStateOf<ReferralProgramResponse?>(null) }
    var applyCode by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf<String?>(null) }

    fun reload() {
        scope.launch {
            vm.getReferralStats().onSuccess { stats = it }
            vm.getReferralProgram().onSuccess { program = it }
        }
    }

    LaunchedEffect(Unit) {
        userViewModel.loadMyProfile()
        reload()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Referral Program") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding).consumeWindowInsets(padding).imePadding(),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            if (isBrowseOnly) {
                item { BrowseOnlySetupBanner(onCompleteSetup = onCompleteSetup) }
            }
            item {
                val code = program?.effectiveCode ?: stats?.effectiveCode.orEmpty()
                val qualifiedCount = program?.effectiveQualifiedCount ?: stats?.effectiveQualified ?: 0
                val threshold = program?.effectiveRequiredInvites ?: 2
                val trialDays = program?.effectiveTrialDays ?: 7
                val pendingCount = maxOf(program?.pending ?: 0, stats?.effectivePending ?: 0)
                val trialActive = program?.isTrialActive == true
                PremiumHeroBanner(
                    title = code.ifBlank { if (isBrowseOnly) "Complete Setup" else "Generating…" },
                    subtitle = if (trialActive) {
                        "Your $trialDays-day Premium referral trial is active! Enjoy full access across Meetzo."
                    } else {
                        "Invite $threshold friends who are new to Meetzo. When both complete & verify their profiles, you unlock $trialDays days of Premium free."
                    },
                    badgeText = if (trialActive) "$trialDays-Day Trial Active" else "Invite $threshold -> $trialDays Days Free",
                    icon = Icons.Filled.CardGiftcard,
                    stats = listOf(
                        HeroStat("Verified", "$qualifiedCount/$threshold"),
                        HeroStat("Waiting", "$pendingCount"),
                        HeroStat("Reward", "${trialDays}d VIP")
                    ),
                    actionContent = if (code.isNotBlank()) {
                        {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                                Button(
                                    enabled = !isBrowseOnly,
                                    onClick = {
                                        val share = Intent(Intent.ACTION_SEND).apply {
                                            type = "text/plain"
                                            putExtra(
                                                Intent.EXTRA_TEXT,
                                                "Join me on Meetzo! Open the app and enter my invite code $code — it helps me unlock a $trialDays-day Premium trial: $PLAY_STORE_APP_URL"
                                            )
                                        }
                                        context.startActivity(Intent.createChooser(share, "Share Invite"))
                                    },
                                    modifier = Modifier.weight(1f),
                                    colors = ButtonDefaults.buttonColors(containerColor = MeetzoGold, contentColor = MeetzoInk)
                                ) {
                                    Icon(Icons.Filled.Share, null, modifier = Modifier.size(16.dp))
                                    Spacer(Modifier.width(6.dp))
                                    Text("Share App & Code", fontWeight = FontWeight.Bold)
                                }
                                OutlinedButton(
                                    onClick = {
                                        runCatching {
                                            context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(PLAY_STORE_APP_URL)))
                                        }
                                    },
                                    border = BorderStroke(1.dp, MeetzoGoldLight),
                                    colors = ButtonDefaults.outlinedButtonColors(contentColor = MeetzoGoldLight)
                                ) {
                                    Text("Play Store")
                                }
                            }
                        }
                    } else null
                )
            }

            item {
                val qualifiedCount = program?.effectiveQualifiedCount ?: stats?.effectiveQualified ?: 0
                val threshold = (program?.effectiveRequiredInvites ?: 2).coerceAtLeast(1)
                val trialDays = program?.effectiveTrialDays ?: 7
                val expires = program?.effectiveTrialExpiresAt?.take(10)
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("2 Friends -> $trialDays-Day Premium Trial", fontWeight = FontWeight.Bold)
                            Text("${qualifiedCount.coerceAtMost(threshold)}/$threshold verified", fontSize = 12.sp, fontWeight = FontWeight.SemiBold, color = MeetzoGoldDark)
                        }
                        LinearProgressIndicator(
                            progress = { (qualifiedCount.toFloat() / threshold.toFloat()).coerceIn(0f, 1f) },
                            modifier = Modifier.fillMaxWidth().height(8.dp)
                        )
                        Text(
                            if (program?.isTrialActive == true && !expires.isNullOrBlank()) {
                                "Reward unlocked! Premium features stay active until $expires."
                            } else {
                                "1. Share your code with 2 new friends.\n2. Both complete onboarding in the app.\n3. Get $trialDays full days of Meetzo Premium automatically (no card needed)."
                            },
                            fontSize = 12.sp,
                            color = MaterialTheme.colorScheme.onSurfaceVariant
                        )
                    }
                }
            }

            if (stats?.referredBy.isNullOrBlank()) {
                item {
                    Card(Modifier.fillMaxWidth()) {
                        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                            Text("Have a friend's referral code?", fontWeight = FontWeight.Bold)
                            OutlinedTextField(value = applyCode, onValueChange = { applyCode = it.trim() }, label = { Text("Enter referral code") }, singleLine = true, modifier = Modifier.fillMaxWidth())
                            Button(onClick = {
                                scope.launch {
                                    vm.applyReferral(applyCode).onSuccess {
                                        notice = "Referral code applied!"
                                        reload()
                                    }.onFailure { notice = it.message ?: "Failed to apply code" }
                                }
                            }, enabled = !isBrowseOnly && applyCode.isNotBlank(), modifier = Modifier.fillMaxWidth()) { Text("Apply Code") }
                        }
                    }
                }
            }

            notice?.let { n -> item { Text(n, color = MaterialTheme.colorScheme.primary) } }

            val inviteList = program?.invites.orEmpty().ifEmpty { stats?.invites.orEmpty() }
            items(inviteList) { inv ->
                val statusLabel = when (inv.status.lowercase()) {
                    "qualified" -> "Verified"
                    "pending" -> "Waiting profile"
                    "review" -> "Under review"
                    "rejected" -> "Not counted"
                    else -> inv.status
                }
                val statusColor = when (inv.status.lowercase()) {
                    "qualified" -> Color(0xFF059669)
                    "rejected" -> MaterialTheme.colorScheme.error
                    else -> MeetzoGoldDark
                }
                Card(
                    modifier = Modifier
                        .fillMaxWidth()
                        .let { mod ->
                            val uid = inv.referredUid?.takeIf { it.isNotBlank() }
                            if (uid != null) mod.clickable { onOpenProfile(uid) } else mod
                        }
                ) {
                    Row(Modifier.fillMaxWidth().padding(14.dp), horizontalArrangement = Arrangement.spacedBy(10.dp), verticalAlignment = Alignment.CenterVertically) {
                        MeetzoUserAvatar(photoUrl = inv.photo, name = inv.displayName, size = 38.dp)
                        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                            Text(inv.displayName, fontWeight = FontWeight.SemiBold)
                            if (!inv.reason.isNullOrBlank()) {
                                Text(inv.reason, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            } else if (inv.displayDate.isNotBlank()) {
                                Text("Invited ${inv.displayDate.take(10)}", fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                        Text(statusLabel, color = statusColor, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GiftsScreen(
    initialToUid: String? = null,
    initialMatchId: String? = null,
    onBack: () -> Unit
) {
    val vm: BillingGiftsViewModel = hiltViewModel()
    val scope = rememberCoroutineScope()
    var tab by remember { mutableIntStateOf(0) }
    var catalog by remember { mutableStateOf<List<GiftDto>>(emptyList()) }
    var credits by remember { mutableStateOf<Int?>(null) }
    var inventory by remember { mutableStateOf<List<InventoryItemDto>>(emptyList()) }
    var history by remember { mutableStateOf<List<GiftTransactionDto>>(emptyList()) }
    var recipients by remember { mutableStateOf<List<GiftRecipientDto>>(emptyList()) }
    var catalogError by remember { mutableStateOf<String?>(null) }
    var recipientsError by remember { mutableStateOf<String?>(null) }
    var loading by remember { mutableStateOf(true) }
    var selectedGift by remember { mutableStateOf<GiftDto?>(null) }
    var recipientUid by remember(initialToUid) { mutableStateOf(initialToUid.orEmpty()) }
    var giftMessage by remember { mutableStateOf("") }
    var recipientSearch by remember { mutableStateOf("") }
    var sendError by remember { mutableStateOf<String?>(null) }
    var sending by remember { mutableStateOf(false) }
    var sent by remember { mutableStateOf(false) }

    fun reload() {
        scope.launch {
            vm.getGiftsCatalog()
                .onSuccess { catalog = it.gifts; catalogError = null }
                .onFailure { catalogError = it.message ?: "Could not load gifts" }
            vm.getGiftBalance().onSuccess { credits = it }
            vm.getGiftInventory().onSuccess { inventory = it.inventory }
            vm.getGiftHistory().onSuccess { history = it }
            loading = false
        }
    }

    fun loadRecipients() {
        scope.launch {
            vm.getGiftRecipients()
                .onSuccess { recipients = it; recipientsError = null }
                .onFailure { recipientsError = it.message ?: "Could not load connections" }
        }
    }

    LaunchedEffect(Unit) {
        reload()
        loadRecipients()
    }

    Scaffold(topBar = {
        TopAppBar(
            title = { Text("Virtual Gifts") },
            navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } },
            actions = { IconButton(onClick = { reload(); loadRecipients() }) { Icon(Icons.Filled.Refresh, "Refresh") } }
        )
    }) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            credits?.let {
                Text("$it gift credits", fontWeight = FontWeight.SemiBold, color = MeetzoGoldDark, modifier = Modifier.padding(horizontal = 16.dp, vertical = 8.dp))
            }
            TabRow(selectedTabIndex = tab) {
                listOf("Stickers", "Inventory", "History").forEachIndexed { index, title ->
                    Tab(selected = tab == index, onClick = { tab = index }, text = { Text(title) })
                }
            }
            if (sent) PremiumNoticeBanner(message = "Gift sent", isError = false, onDismiss = { sent = false })

            LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                when (tab) {
                    0 -> {
                        if (loading) item { CircularProgressIndicator() }
                        catalogError?.let { error ->
                            item {
                                PremiumNoticeBanner(message = error, isError = true)
                                TextButton(onClick = { reload() }) { Text("Retry") }
                            }
                        }
                        if (!loading && catalogError == null && catalog.isEmpty()) item { Text("No stickers available.") }
                        items(catalog, key = { it.id }) { gift ->
                            ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(18.dp)) {
                                Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    Text(gift.icon.ifBlank { "🎁" }, fontSize = 28.sp)
                                    Column(Modifier.weight(1f)) {
                                        Text(gift.name, fontWeight = FontWeight.Bold)
                                        Text("${gift.price} credits", fontSize = 12.sp, color = MeetzoGoldDark)
                                        if (gift.description.isNotBlank()) Text(gift.description, fontSize = 12.sp)
                                    }
                                    Button(onClick = {
                                        sent = false
                                        sendError = null
                                        selectedGift = gift
                                    }) { Text("Send") }
                                }
                            }
                        }
                    }
                    1 -> {
                        if (inventory.isEmpty()) item { Text("Your gift inventory is empty.") }
                        items(inventory, key = { it.giftId }) { item ->
                            Card(Modifier.fillMaxWidth()) {
                                Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                                    Text(item.gift.name.ifBlank { item.giftId }, Modifier.weight(1f), fontWeight = FontWeight.SemiBold)
                                    Text("×${item.quantity}", fontWeight = FontWeight.Bold)
                                }
                            }
                        }
                    }
                    else -> {
                        if (history.isEmpty()) item { Text("No gift transactions yet.") }
                        items(history, key = { it.id }) { transaction ->
                            Card(Modifier.fillMaxWidth()) {
                                Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                    Text(transaction.giftName.ifBlank { transaction.giftId }, fontWeight = FontWeight.SemiBold)
                                    val direction = if (transaction.direction == "received") "Received" else "Sent"
                                    Text(listOfNotNull(direction, transaction.partnerName).joinToString(" · "), color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    transaction.message?.let { Text(it, fontSize = 13.sp) }
                                    Text(transaction.createdAt.take(10), fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    selectedGift?.let { gift ->
        val target = recipientUid.trim()
        val connection = recipients.firstOrNull { it.uid == target }
        val matchId = connection?.matchId ?: initialMatchId?.takeIf { target == initialToUid }
        val requestId = remember(gift.id, target, giftMessage.trim()) { java.util.UUID.randomUUID().toString() }
        val visible = recipients.filter { it.name.orEmpty().contains(recipientSearch.trim(), ignoreCase = true) }
        AlertDialog(
            onDismissRequest = { if (!sending) selectedGift = null },
            title = { Text("Send ${gift.name}") },
            text = {
                Column(
                    Modifier.verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp)
                ) {
                    if (recipients.isNotEmpty()) {
                        Text("Connections", fontSize = 13.sp, fontWeight = FontWeight.Medium)
                        if (recipients.size > 5) OutlinedTextField(
                            value = recipientSearch, onValueChange = { recipientSearch = it },
                            label = { Text("Find a connection") }, singleLine = true, enabled = !sending
                        )
                        LazyColumn(Modifier.fillMaxWidth().heightIn(max = 160.dp)) {
                            items(visible, key = { it.uid }) { member ->
                                FilterChip(
                                    selected = target == member.uid,
                                    onClick = { recipientUid = member.uid; sendError = null },
                                    leadingIcon = {
                                        MeetzoUserAvatar(photoUrl = member.photo, name = member.name ?: member.uid, size = 24.dp)
                                    },
                                    label = { Text(member.name?.takeIf { it.isNotBlank() } ?: member.uid) },
                                    enabled = !sending,
                                    modifier = Modifier.fillMaxWidth()
                                )
                            }
                        }
                    }
                    if (recipientsError != null) TextButton(onClick = { loadRecipients() }) { Text("Retry connections") }
                    OutlinedTextField(value = recipientUid, onValueChange = {
                        recipientUid = it.take(128)
                        sendError = null
                    }, label = { Text("Recipient UID") }, singleLine = true, enabled = !sending)
                    OutlinedTextField(value = giftMessage, onValueChange = { giftMessage = it.take(280) },
                        label = { Text("Message (optional)") }, maxLines = 2, enabled = !sending)
                    sendError?.let { Text(it, color = MaterialTheme.colorScheme.error) }
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        sending = true
                        sendError = null
                        scope.launch {
                            try {
                                vm.sendGift(SendGiftRequest(target, gift.id, matchId, giftMessage.trim().ifBlank { null }, requestId, gift.price))
                                    .onSuccess {
                                        sent = true
                                        selectedGift = null
                                        giftMessage = ""
                                        reload()
                                    }
                                    .onFailure { sendError = it.message ?: "Gift could not be sent." }
                            } finally {
                                sending = false
                            }
                        }
                    },
                    enabled = target.isNotBlank() && !sending
                ) { Text(if (sending) "Sending…" else "Send (${gift.price} credits)") }
            },
            dismissButton = { TextButton(onClick = { selectedGift = null }, enabled = !sending) { Text("Cancel") } }
        )
    }
}
