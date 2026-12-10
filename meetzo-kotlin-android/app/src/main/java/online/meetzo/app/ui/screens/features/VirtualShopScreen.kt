package online.meetzo.app.ui.screens.features

import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.background
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.hilt.navigation.compose.hiltViewModel
import androidx.navigation.NavController
import online.meetzo.app.networking.apis.VirtualCurrencyDto
import online.meetzo.app.networking.apis.VirtualItemDto
import online.meetzo.app.ui.components.*
import online.meetzo.app.ui.theme.*
import online.meetzo.app.viewmodel.VirtualShopViewModel

private val virtualShopCategories = listOf(
    "All" to null,
    "Gifts" to "gift",
    "Badges" to "badge",
    "Themes" to "theme",
    "Effects" to "effect",
    "Boosts" to "boost",
    "Collectibles" to "collectible",
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VirtualShopScreen(
    navController: NavController,
    viewModel: VirtualShopViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsState()
    var confirmItem by remember { mutableStateOf<VirtualItemDto?>(null) }

    LaunchedEffect(Unit) { viewModel.load() }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Virtual Shop") },
                navigationIcon = {
                    IconButton(onClick = { navController.popBackStack() }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
                actions = {
                    IconButton(onClick = { viewModel.load() }, enabled = !state.loading) {
                        Icon(Icons.Default.Refresh, contentDescription = "Refresh shop")
                    }
                },
            )
        },
    ) { insets ->
        LazyColumn(
            modifier = Modifier
                .fillMaxSize()
                .padding(insets),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            item {
                PremiumHeroBanner(
                    title = "Meetzo Virtual Boutique",
                    subtitle = "Unlock luxury gifts, boosts, profile themes, and limited collectibles.",
                    badgeText = "Official Store",
                    icon = Icons.Default.ShoppingBag,
                    stats = state.currencies.take(3).map { c ->
                        HeroStat(c.name.ifBlank { c.symbol }, "${c.symbol}${c.balance}")
                    }.ifEmpty { listOf(HeroStat("Items", "${state.items.size}")) }
                )
            }

            item {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    FilterChip(
                        selected = !state.showInventory,
                        onClick = { viewModel.setShowInventory(false) },
                        label = { Text("Boutique (${state.items.size})") }
                    )
                    FilterChip(
                        selected = state.showInventory,
                        onClick = { viewModel.setShowInventory(true) },
                        label = { Text("My Inventory (${state.inventory.size})") }
                    )
                }
            }

            if (!state.showInventory) {
                item {
                    Row(
                        modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        virtualShopCategories.forEach { (label, category) ->
                            FilterChip(
                                selected = state.category == category,
                                onClick = { if (state.category != category) viewModel.load(category) },
                                label = { Text(label) },
                            )
                        }
                    }
                }
            }

            state.message?.let { msg -> item { PremiumNoticeBanner(message = msg, isError = false) } }
            state.error?.let { err ->
                item {
                    PremiumNoticeBanner(message = err, isError = true)
                    Spacer(Modifier.height(6.dp))
                    OutlinedButton(onClick = { viewModel.load() }, enabled = !state.loading) { Text("Try again") }
                }
            }

            if (state.showInventory) {
                if (state.inventory.isEmpty()) {
                    item {
                        PremiumEmptyState(
                            icon = Icons.Default.Inventory2,
                            title = "Your Inventory Is Empty",
                            subtitle = "Items you purchase in the Boutique appear here for activation and gifting."
                        )
                    }
                } else {
                    items(state.inventory, key = { it.id }) { owned ->
                        ElevatedCard(Modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp)) {
                            Row(
                                modifier = Modifier.padding(14.dp),
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(12.dp)
                            ) {
                                Box(
                                    modifier = Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).background(MeetzoGoldLight),
                                    contentAlignment = Alignment.Center
                                ) {
                                    Icon(Icons.Default.Redeem, contentDescription = null, tint = MeetzoGoldDark)
                                }
                                Column(Modifier.weight(1f)) {
                                    Text(owned.item.name, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                                    Text("Qty ${owned.quantity} · ${owned.item.category.uppercase()}", fontSize = 12.sp, color = MaterialTheme.colorScheme.onSurfaceVariant)
                                }
                                Surface(
                                    color = if (owned.isActive) MaterialTheme.colorScheme.primaryContainer else MaterialTheme.colorScheme.surfaceVariant,
                                    shape = RoundedCornerShape(999.dp)
                                ) {
                                    Text(
                                        text = if (owned.isActive) "Active" else "Owned",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        modifier = Modifier.padding(horizontal = 10.dp, vertical = 4.dp)
                                    )
                                }
                            }
                        }
                    }
                }
            } else {
                when {
                    state.loading && state.items.isEmpty() -> item {
                        Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
                            CircularProgressIndicator()
                        }
                    }
                    !state.loading && state.error == null && state.items.isEmpty() -> item {
                        PremiumEmptyState(
                            icon = Icons.Default.ShoppingBag,
                            title = "No Items in This Category",
                            subtitle = "Check back soon or switch categories above."
                        )
                    }
                    else -> items(state.items, key = { it.id }) { item ->
                        ShopItemCard(
                            item = item,
                            currency = state.currencies.firstOrNull { it.id == item.currencyId },
                            purchasing = state.purchasingId == item.id,
                            onPurchase = { confirmItem = item },
                        )
                    }
                }
            }
        }
    }

    confirmItem?.let { item ->
        val currency = state.currencies.firstOrNull { it.id == item.currencyId }
        TwoStepConfirmationDialog(
            visible = true,
            title = "Purchase ${item.name}?",
            stepOneMessage = "This item costs ${formatPrice(item.price, currency)}. Continue to confirm your purchase.",
            stepTwoTitle = "Confirm Boutique Purchase",
            stepTwoMessage = "Spend ${formatPrice(item.price, currency)} to add ${item.name} to your inventory?",
            finalConfirmLabel = "Buy Now",
            isDestructive = false,
            onDismiss = { confirmItem = null },
            onConfirmed = {
                viewModel.purchase(item)
                confirmItem = null
            }
        )
    }
}

@Composable
private fun ShopItemCard(
    item: VirtualItemDto,
    currency: VirtualCurrencyDto?,
    purchasing: Boolean,
    onPurchase: () -> Unit,
) {
    val icon = when (item.category.lowercase()) {
        "gift" -> Icons.Default.CardGiftcard
        "badge" -> Icons.Default.Verified
        "theme" -> Icons.Default.Palette
        "effect" -> Icons.Default.AutoAwesome
        "boost" -> Icons.Default.Bolt
        else -> Icons.Default.ShoppingBag
    }
    Surface(
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
        color = MaterialTheme.colorScheme.surface,
        border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
    ) {
        Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(verticalAlignment = Alignment.CenterVertically) {
                Box(
                    modifier = Modifier
                        .size(44.dp)
                        .clip(RoundedCornerShape(12.dp))
                        .background(MeetzoGoldLight),
                    contentAlignment = Alignment.Center
                ) {
                    Icon(icon, contentDescription = null, tint = MeetzoGoldDark)
                }
                Spacer(Modifier.width(12.dp))
                Column(modifier = Modifier.weight(1f)) {
                    Text(item.name, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                    Text(item.category.replaceFirstChar { it.uppercase() }, fontSize = 12.sp, color = MeetzoGoldDark, fontWeight = FontWeight.SemiBold)
                }
                Surface(color = MaterialTheme.colorScheme.primaryContainer, shape = RoundedCornerShape(999.dp)) {
                    Text(
                        formatPrice(item.price, currency),
                        fontSize = 13.sp,
                        fontWeight = FontWeight.ExtraBold,
                        color = MaterialTheme.colorScheme.onPrimaryContainer,
                        modifier = Modifier.padding(horizontal = 12.dp, vertical = 6.dp)
                    )
                }
            }
            if (item.description.isNotBlank()) {
                Text(item.description, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            if (item.tags.isNotEmpty()) {
                Text(item.tags.take(4).joinToString(" · "), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
            }
            Button(
                onClick = onPurchase,
                enabled = !purchasing && item.isActive && item.inventory != 0,
                modifier = Modifier.fillMaxWidth(),
                shape = RoundedCornerShape(12.dp)
            ) {
                if (purchasing) {
                    CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                    Spacer(Modifier.width(8.dp))
                }
                Text(if (purchasing) "Purchasing…" else if (item.inventory == 0) "Sold Out" else "Buy Now")
            }
        }
    }
}

private fun formatPrice(price: Long, currency: VirtualCurrencyDto?): String {
    if (currency == null) return "$price coins"
    return "${currency.symbol}$price ${currency.name}".trim()
}
