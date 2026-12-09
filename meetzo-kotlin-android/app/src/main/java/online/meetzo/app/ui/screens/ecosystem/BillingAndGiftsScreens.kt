package online.meetzo.app.ui.screens.ecosystem

import android.content.Intent
import android.net.Uri
import androidx.compose.foundation.BorderStroke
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
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.*
import online.meetzo.app.ui.components.HeroStat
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
    var orderingId by remember { mutableStateOf<String?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }
    var isError by remember { mutableStateOf(false) }

    LaunchedEffect(Unit) {
        userVm.loadMyProfile()
        vm.getReferralProgram().onSuccess { program = it }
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
                    subtitle = "Unlimited likes, see who liked you, advanced filters, weekly Super Likes, and Priority discovery.",
                    badgeText = if (profile?.isPremiumActive == true) "VIP Member" else "Global Membership",
                    icon = Icons.Filled.WorkspacePremium,
                    stats = listOf(
                        HeroStat("Likes Left", if (profile?.isPremiumActive == true) "∞" else "${profile?.likesRemaining ?: 10}"),
                        HeroStat("Super Likes", "${profile?.superLikesRemaining ?: 0}"),
                        HeroStat("Referral", "${program?.qualifiedCount ?: 0}/${program?.requiredInvites ?: 2}")
                    ),
                    actionContent = program?.takeIf { it.eligible }?.let { prog ->
                        {
                            OutlinedButton(
                                onClick = { navController.navigate("referral") },
                                border = BorderStroke(1.dp, MeetzoGoldLight),
                                colors = ButtonDefaults.outlinedButtonColors(contentColor = MeetzoGoldLight)
                            ) {
                                Text("Invite Friends · ${prog.trialDays}d Free Trial")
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
                val busy = orderingId == plan.id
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
                                scope.launch {
                                    orderingId = plan.id
                                    vm.createOrder(plan.id, profile?.uid, couponCode.trim().ifBlank { null })
                                        .onSuccess {
                                            isError = false
                                            notice = "Order created for ${plan.name}. Complete payment in checkout to activate."
                                            val webCheckout = Intent(Intent.ACTION_VIEW, Uri.parse("https://www.meetzo.online/premium"))
                                            runCatching { context.startActivity(webCheckout) }
                                        }
                                        .onFailure {
                                            isError = true
                                            notice = it.message ?: "Could not start checkout for ${plan.name}"
                                        }
                                    orderingId = null
                                }
                            },
                            enabled = !busy,
                            modifier = Modifier.fillMaxWidth(),
                            shape = RoundedCornerShape(12.dp)
                        ) {
                            if (busy) {
                                CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                                Spacer(Modifier.width(8.dp))
                            }
                            Text(if (busy) "Starting checkout…" else "Choose ${plan.name}")
                        }
                    }
                }
            }

            item { Text("Boosts & Super Like Packs", fontWeight = FontWeight.Bold, fontSize = 18.sp) }
            items(ProfileOptions.consumablePacks) { pack ->
                val busy = orderingId == pack.id
                Card(modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
                    Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(pack.name, fontWeight = FontWeight.SemiBold)
                            Text(pack.features.firstOrNull().orEmpty(), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Spacer(Modifier.width(10.dp))
                        FilledTonalButton(
                            onClick = {
                                scope.launch {
                                    orderingId = pack.id
                                    vm.createOrder(pack.id, profile?.uid, couponCode.trim().ifBlank { null })
                                        .onSuccess {
                                            isError = false
                                            notice = "Order created for ${pack.name} (${pack.price})."
                                            runCatching { context.startActivity(Intent(Intent.ACTION_VIEW, Uri.parse("https://www.meetzo.online/premium"))) }
                                        }
                                        .onFailure {
                                            isError = true
                                            notice = it.message ?: "Purchase unavailable right now"
                                        }
                                    orderingId = null
                                }
                            },
                            enabled = !busy
                        ) {
                            Text(if (busy) "…" else pack.price, fontWeight = FontWeight.Bold)
                        }
                    }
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
fun ReferralScreen(onBack: () -> Unit) {
    val vm: BillingGiftsViewModel = hiltViewModel()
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

    LaunchedEffect(Unit) { reload() }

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
            item {
                val code = program?.referralCode ?: stats?.referralCode.orEmpty()
                PremiumHeroBanner(
                    title = code.ifBlank { "Generating…" },
                    subtitle = "Invite friends to Meetzo via Google Play and unlock Premium rewards together.",
                    badgeText = "Your Invite Code",
                    icon = Icons.Filled.CardGiftcard,
                    stats = listOf(
                        HeroStat("Qualified", "${stats?.qualifiedInvites ?: 0}"),
                        HeroStat("Pending", "${stats?.pendingInvites ?: 0}"),
                        HeroStat("Trial", "${program?.trialDays ?: 7}d")
                    ),
                    actionContent = if (code.isNotBlank()) {
                        {
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                                Button(
                                    onClick = {
                                        val share = Intent(Intent.ACTION_SEND).apply {
                                            type = "text/plain"
                                            putExtra(
                                                Intent.EXTRA_TEXT,
                                                "Join me on Meetzo! Use my invite code $code and download the app: $PLAY_STORE_APP_URL"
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
                            }, enabled = applyCode.isNotBlank(), modifier = Modifier.fillMaxWidth()) { Text("Apply Code") }
                        }
                    }
                }
            }

            notice?.let { n -> item { Text(n, color = MaterialTheme.colorScheme.primary) } }

            items(stats?.invites.orEmpty()) { inv ->
                Card(Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(12.dp), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text(inv.referredName ?: inv.referredUid ?: "Invited friend")
                        Text(inv.status, color = MaterialTheme.colorScheme.primary)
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
    val userVm: UserViewModel = hiltViewModel()
    val matchVm: online.meetzo.app.viewmodel.MatchViewModel = hiltViewModel()
    val myProfile by userVm.myProfile.observeAsState()
    val matches by matchVm.matches.observeAsState(emptyList())
    val scope = rememberCoroutineScope()

    var tab by remember { mutableIntStateOf(0) } // 0: Catalog, 1: Inventory, 2: History
    var catalog by remember { mutableStateOf<List<GiftDto>>(emptyList()) }
    var credits by remember { mutableIntStateOf(0) }
    var inventory by remember { mutableStateOf<List<InventoryItemDto>>(emptyList()) }
    var history by remember { mutableStateOf<List<GiftTransactionDto>>(emptyList()) }
    var selectedGift by remember { mutableStateOf<GiftDto?>(null) }
    var recipientUid by remember { mutableStateOf(initialToUid.orEmpty()) }
    var giftMessage by remember { mutableStateOf("") }
    var notice by remember { mutableStateOf<String?>(null) }

    fun reload() {
        scope.launch {
            vm.getGiftsCatalog().onSuccess { catalog = it.gifts; credits = it.credits }
            vm.getGiftBalance().onSuccess { credits = it }
            vm.getGiftInventory().onSuccess { inventory = it.inventory }
            vm.getGiftHistory().onSuccess { history = it }
        }
    }

    LaunchedEffect(Unit) {
        userVm.loadMyProfile()
        matchVm.loadMatches()
        reload()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Virtual Gifts ($credits coins)") },
                navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, "Back") } }
            )
        }
    ) { padding ->
        Column(Modifier.fillMaxSize().padding(padding)) {
            TabRow(selectedTabIndex = tab) {
                listOf("Catalog", "Inventory", "History").forEachIndexed { i, title ->
                    Tab(selected = tab == i, onClick = { tab = i }, text = { Text(title) })
                }
            }
            notice?.let { Text(it, color = MaterialTheme.colorScheme.primary, modifier = Modifier.padding(12.dp)) }

            when (tab) {
                0 -> LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    items(catalog, key = { it.id }) { gift ->
                        Card(Modifier.fillMaxWidth()) {
                            Row(Modifier.padding(14.dp), verticalAlignment = Alignment.CenterVertically) {
                                Text(gift.icon.ifBlank { "🎁" }, fontSize = 28.sp)
                                Spacer(Modifier.width(12.dp))
                                Column(Modifier.weight(1f)) {
                                    Text(gift.name, fontWeight = FontWeight.Bold)
                                    Text("${gift.rarity} · ${gift.price} ${gift.currency}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                    if (gift.description.isNotBlank()) Text(gift.description, fontSize = 12.sp)
                                }
                                Button(onClick = { selectedGift = gift }) { Text("Send") }
                            }
                        }
                    }
                }
                1 -> LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (inventory.isEmpty()) item { Text("Your gift inventory is empty.") }
                    items(inventory, key = { it.giftId }) { item ->
                        Card(Modifier.fillMaxWidth()) {
                            Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                Text(item.gift.name.ifBlank { item.giftId }, fontWeight = FontWeight.SemiBold)
                                Text("x${item.quantity}", fontWeight = FontWeight.Bold)
                            }
                        }
                    }
                }
                else -> LazyColumn(contentPadding = PaddingValues(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (history.isEmpty()) item { Text("No gift transactions yet.") }
                    items(history, key = { it.id }) { tx ->
                        Card(Modifier.fillMaxWidth()) {
                            Column(Modifier.padding(14.dp)) {
                                Text(tx.giftName.ifBlank { tx.giftId }, fontWeight = FontWeight.SemiBold)
                                tx.message?.let { Text("“$it”", fontSize = 13.sp) }
                                Text(tx.createdAt, fontSize = 11.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                            }
                        }
                    }
                }
            }
        }
    }

    selectedGift?.let { gift ->
        AlertDialog(
            onDismissRequest = { selectedGift = null },
            title = { Text("Send ${gift.name}") },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    if (recipientUid.isBlank() && matches.isNotEmpty()) {
                        Text("Pick a match:", fontSize = 13.sp, fontWeight = FontWeight.Medium)
                        matches.take(4).forEach { m ->
                            val myUid = myProfile?.uid
                            val pUid = m.resolvePartnerUid(myUid)
                            val partnerLabel = m.partner.takeIf { name -> name.isNotBlank() && name != pUid } ?: pUid.take(12)
                            FilterChip(
                                selected = recipientUid == pUid,
                                onClick = { recipientUid = pUid },
                                label = { Text(partnerLabel) }
                            )
                        }
                    }
                    OutlinedTextField(value = recipientUid, onValueChange = { recipientUid = it }, label = { Text("Recipient UID") }, singleLine = true)
                    OutlinedTextField(value = giftMessage, onValueChange = { giftMessage = it }, label = { Text("Message (optional)") })
                }
            },
            confirmButton = {
                Button(
                    onClick = {
                        scope.launch {
                            vm.sendGift(recipientUid.trim(), gift.id, initialMatchId, giftMessage.trim().ifBlank { null })
                                .onSuccess {
                                    notice = "Gift sent!"
                                    selectedGift = null
                                    reload()
                                }
                                .onFailure { notice = it.message ?: "Failed to send gift" }
                        }
                    },
                    enabled = recipientUid.isNotBlank()
                ) { Text("Send (${gift.price} ${gift.currency})") }
            },
            dismissButton = { TextButton(onClick = { selectedGift = null }) { Text("Cancel") } }
        )
    }
}
