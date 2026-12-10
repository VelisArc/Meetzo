package online.meetzo.app.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.PurchaseRequest
import online.meetzo.app.networking.apis.UserCurrencyBalanceDto
import online.meetzo.app.networking.apis.UserInventoryDto
import online.meetzo.app.networking.apis.VirtualCurrencyDto
import online.meetzo.app.networking.apis.VirtualEconomyApiService
import online.meetzo.app.networking.apis.VirtualItemDto

data class VirtualShopUiState(
    val items: List<VirtualItemDto> = emptyList(),
    val currencies: List<VirtualCurrencyDto> = emptyList(),
    val balances: Map<String, Long> = emptyMap(),
    val inventory: List<UserInventoryDto> = emptyList(),
    val category: String? = null,
    val showInventory: Boolean = false,
    val loading: Boolean = false,
    val purchasingId: String? = null,
    val error: String? = null,
    val message: String? = null,
)

@HiltViewModel
class VirtualShopViewModel @Inject constructor(
    private val api: VirtualEconomyApiService,
) : ViewModel() {
    private val _uiState = MutableStateFlow(VirtualShopUiState())
    val uiState = _uiState.asStateFlow()

    fun setShowInventory(show: Boolean) {
        _uiState.value = _uiState.value.copy(showInventory = show)
    }

    fun load(category: String? = _uiState.value.category) {
        _uiState.value = _uiState.value.copy(category = category, loading = true, error = null)
        viewModelScope.launch {
            try {
                val items = api.getShopItems(category = category)
                val currencies = runCatching { api.getCurrencies() }.getOrDefault(_uiState.value.currencies)
                val balancesList: List<UserCurrencyBalanceDto> = runCatching { api.getBalances() }.getOrDefault(emptyList())
                val inventoryList = runCatching { api.getInventory() }.getOrDefault(_uiState.value.inventory)
                val balMap = balancesList.associate { it.currencyId to it.balance }
                val enrichedCurrencies = currencies.map { c ->
                    c.copy(balance = balMap[c.id] ?: c.balance)
                }
                _uiState.value = _uiState.value.copy(
                    items = items,
                    currencies = enrichedCurrencies,
                    balances = balMap,
                    inventory = inventoryList,
                    loading = false
                )
            } catch (exception: Exception) {
                _uiState.value = _uiState.value.copy(
                    loading = false,
                    error = exception.message ?: "Couldn't load the shop. Try again.",
                )
            }
        }
    }

    fun purchase(item: VirtualItemDto) {
        if (_uiState.value.purchasingId != null) return
        _uiState.value = _uiState.value.copy(purchasingId = item.id, error = null, message = null)
        viewModelScope.launch {
            try {
                api.purchaseItem(PurchaseRequest(itemId = item.id, quantity = 1, currencyId = item.currencyId))
                _uiState.value = _uiState.value.copy(
                    purchasingId = null,
                    message = "${item.name} added to your inventory.",
                )
                load()
            } catch (exception: Exception) {
                _uiState.value = _uiState.value.copy(
                    purchasingId = null,
                    error = exception.message ?: "Purchase couldn't be completed.",
                )
            }
        }
    }
}
