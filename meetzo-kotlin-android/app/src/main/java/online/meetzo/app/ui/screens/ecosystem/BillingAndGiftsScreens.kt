package online.meetzo.app.ui.screens.ecosystem

import android.content.Intent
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

    var couponCode by remember { mutableStateOf("") }
    var couponResult by remember { mutableStateOf<ValidateCouponResponse?>(null) }
    var program by remember { mutableStateOf<ReferralProgramResponse?>(null) }
    var notice by remember { mutableStateOf<String?>(null) }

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
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                Card(
                    colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.primaryContainer),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Text(
                            text = if (profile?.isPremiumActive == true) "Premium Active (${profile?.planTier})" else "Unlock Meetzo Premium",
                            fontWeight = FontWeight.Bold,
                            fontSize = 20.sp
                        )
                        Text(
                            text = "Unlimited likes, see who liked you, advanced filters, weekly Super Likes, and Priority matching.",
                            fontSize = 13.sp
                        )
                        program?.let { prog ->
                            if (prog.eligible) {
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    text = "Referral Free Trial: ${prog.qualifiedCount}/${prog.requiredInvites} friends joined (${prog.trialDays} days free)",
                                    fontWeight = FontWeight.SemiBold,
                                    fontSize = 13.sp
                                )
                                OutlinedButton(onClick = { navController.navigate("referral") }) {
                                    Text("Invite Friends for Free Trial")
                                }
                            }
                        }
                    }
                }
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
                                    .onFailure { notice = it.message ?: "Invalid coupon" }
                            }
                        },
                        enabled = couponCode.isNotBlank()
                    ) { Text("Apply") }
                }
                couponResult?.let { c ->
                    Text(
                        text = if (c.valid) "Valid: ${c.discountPercent}% off (${c.description.orEmpty()})" else c.error ?: "Invalid coupon",
                        color = if (c.valid) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.error,
                        fontSize = 13.sp,
                        modifier = Modifier.padding(top = 4.dp)
                    )
                }
            }

            item { Text("Subscription Plans", fontWeight = FontWeight.Bold, fontSize = 18.sp) }
            items(ProfileOptions.subscriptionPlans) { plan ->
                Card(modifier = Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(6.dp)) {
                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                            Text("${plan.name} · ${plan.price}${plan.period}", fontWeight = FontWeight.Bold, fontSize = 17.sp)
                            plan.badge?.let {
                                AssistChip(onClick = {}, label = { Text(it, fontSize = 11.sp) })
                            }
                        }
                        plan.features.forEach { feat -> Text("✓ $feat", fontSize = 13.sp) }
                    }
                }
            }

            item { Text("Boosts & Super Like Packs", fontWeight = FontWeight.Bold, fontSize = 18.sp) }
            items(ProfileOptions.consumablePacks) { pack ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Row(Modifier.padding(14.dp), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(pack.name, fontWeight = FontWeight.SemiBold)
                            Text(pack.features.firstOrNull().orEmpty(), fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Text(pack.price, fontWeight = FontWeight.Bold, color = MaterialTheme.colorScheme.primary)
                    }
                }
            }

            item {
                OutlinedButton(onClick = { navController.navigate("purchases") }, modifier = Modifier.fillMaxWidth()) {
                    Text("View Purchase History & Refunds")
                }
            }

            notice?.let { item { Text(it, color = MaterialTheme.colorScheme.error) } }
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
                Card(Modifier.fillMaxWidth()) {
                    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        Text("Your Invite Code", fontWeight = FontWeight.Bold, fontSize = 18.sp)
                        Text(code.ifBlank { "Generating…" }, fontSize = 24.sp, fontWeight = FontWeight.ExtraBold, color = MaterialTheme.colorScheme.primary)
                        Text("Invites: ${stats?.qualifiedInvites ?: 0} qualified · ${stats?.pendingInvites ?: 0} pending", fontSize = 13.sp)
                        if (code.isNotBlank()) {
                            Button(onClick = {
                                val share = Intent(Intent.ACTION_SEND).apply {
                                    type = "text/plain"
                                    putExtra(Intent.EXTRA_TEXT, "Join me on Meetzo! Use my invite code $code: https://meetzo.online/auth?ref=$code")
                                }
                                context.startActivity(Intent.createChooser(share, "Share Invite"))
                            }, modifier = Modifier.fillMaxWidth()) {
                                Icon(Icons.Filled.Share, null)
                                Spacer(Modifier.width(8.dp))
                                Text("Share Invite Link")
                            }
                        }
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
    val matchVm: online.meetzo.app.viewmodel.MatchViewModel = hiltViewModel()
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
                            val pUid = m.resolvePartnerUid(null)
                            FilterChip(
                                selected = recipientUid == pUid,
                                onClick = { recipientUid = pUid },
                                label = { Text(pUid.take(12)) }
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
