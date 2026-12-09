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
import kotlinx.coroutines.delay
import online.meetzo.app.model.MarketplaceModels.Product
import online.meetzo.app.ui.components.PremiumEmptyState
import online.meetzo.app.ui.components.PremiumHeroBanner
import online.meetzo.app.ui.components.PremiumNoticeBanner
import online.meetzo.app.ui.theme.MeetzoGoldDark
import online.meetzo.app.ui.theme.MeetzoGoldLight
import online.meetzo.app.viewmodel.MarketplaceViewModel
import java.util.Locale

private val marketplaceTypes = listOf("All", "digital", "service", "experience", "virtual_item")

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun MarketplaceScreen(
    navController: NavController,
    viewModel: MarketplaceViewModel = hiltViewModel(),
) {
    val state by viewModel.uiState.collectAsState()
    var selectedProduct by remember { mutableStateOf<Product?>(null) }

    LaunchedEffect(Unit) {
        viewModel.loadProducts()
    }
    LaunchedEffect(state.query, state.selectedType) {
        delay(300)
        viewModel.loadProducts()
    }

    Scaffold(
        topBar = {
            TopAppBar(
                title = { Text("Meetzo Marketplace") },
                navigationIcon = {
                    IconButton(onClick = { navController.popBackStack() }) {
                        Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "Back")
                    }
                },
            )
        },
    ) { padding ->
        LazyColumn(
            modifier = Modifier.fillMaxSize().padding(padding),
            contentPadding = PaddingValues(16.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            item {
                PremiumHeroBanner(
                    title = "Creator Marketplace",
                    subtitle = "Curated digital gifts, coaching experiences, and collectibles.",
                    badgeText = "Marketplace",
                    icon = Icons.Filled.Storefront
                )
            }
            item {
                OutlinedTextField(
                    value = state.query,
                    onValueChange = viewModel::setQuery,
                    modifier = Modifier.fillMaxWidth(),
                    label = { Text("Search products and experiences") },
                    leadingIcon = { Icon(Icons.Filled.Search, contentDescription = null) },
                    singleLine = true,
                )
            }
            item {
                Row(
                    modifier = Modifier.fillMaxWidth().horizontalScroll(rememberScrollState()),
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    marketplaceTypes.forEach { type ->
                        val selected = if (type == "All") state.selectedType == null else state.selectedType == type
                        FilterChip(
                            selected = selected,
                            onClick = { viewModel.setType(if (type == "All") null else type) },
                            label = { Text(type.replace('_', ' ').replaceFirstChar(Char::uppercase)) },
                        )
                    }
                }
            }

            when {
                state.isLoading && state.products.isEmpty() -> item {
                    Box(Modifier.fillMaxWidth().padding(32.dp), contentAlignment = Alignment.Center) {
                        CircularProgressIndicator()
                    }
                }
                state.error != null && state.products.isEmpty() -> item {
                    PremiumNoticeBanner(message = state.error ?: "Couldn't load products.", isError = true)
                    Spacer(Modifier.height(8.dp))
                    Button(onClick = viewModel::loadProducts) { Text("Try again") }
                }
                state.products.isEmpty() -> item {
                    PremiumEmptyState(
                        icon = Icons.Filled.Storefront,
                        title = "No Marketplace Items Found",
                        subtitle = "Try another search keyword or switch category filter."
                    )
                }
                else -> items(state.products, key = Product::id) { product ->
                    MarketplaceProductCard(product, onClick = { selectedProduct = product })
                }
            }
        }
    }

    selectedProduct?.let { prod ->
        AlertDialog(
            onDismissRequest = { selectedProduct = null },
            title = { Text(prod.title) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(prod.category.replace('_', ' ').replaceFirstChar(Char::uppercase), fontSize = 12.sp, fontWeight = FontWeight.Bold, color = MeetzoGoldDark)
                    Text(prod.description.ifBlank { "No description available." }, fontSize = 14.sp)
                    HorizontalDivider()
                    Text("Price: ${formatMarketplacePrice(prod.currency, prod.price)}", fontWeight = FontWeight.ExtraBold, fontSize = 16.sp)
                }
            },
            confirmButton = {
                Button(onClick = {
                    selectedProduct = null
                    navController.navigate("virtual-shop")
                }) { Text("Open Virtual Shop") }
            },
            dismissButton = {
                TextButton(onClick = { selectedProduct = null }) { Text("Close") }
            }
        )
    }
}

@Composable
private fun MarketplaceProductCard(product: Product, onClick: () -> Unit) {
    ElevatedCard(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth(),
        shape = RoundedCornerShape(18.dp),
    ) {
        Row(
            modifier = Modifier.padding(16.dp),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Box(
                modifier = Modifier
                    .size(48.dp)
                    .clip(RoundedCornerShape(14.dp))
                    .background(MeetzoGoldLight),
                contentAlignment = Alignment.Center
            ) {
                Icon(Icons.Filled.AutoAwesome, contentDescription = null, tint = MeetzoGoldDark)
            }
            Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Text(product.title, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
                Text(
                    product.description,
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 2
                )
                Text(
                    product.category.replace('_', ' ').replaceFirstChar(Char::uppercase),
                    fontSize = 11.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = MeetzoGoldDark
                )
            }
            Surface(
                shape = RoundedCornerShape(999.dp),
                border = BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant)
            ) {
                Text(
                    formatMarketplacePrice(product.currency, product.price),
                    style = MaterialTheme.typography.titleSmall,
                    fontWeight = FontWeight.ExtraBold,
                    modifier = Modifier.padding(horizontal = 10.dp, vertical = 6.dp)
                )
            }
        }
    }
}

private fun formatMarketplacePrice(currency: String, cents: Int): String {
    return if (cents <= 0) "Free" else "$currency ${String.format(Locale.US, "%.2f", cents / 100.0)}"
}
