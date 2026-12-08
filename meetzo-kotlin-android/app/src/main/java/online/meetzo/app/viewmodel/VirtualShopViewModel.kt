package online.meetzo.app.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.PurchaseRequest
import online.meetzo.app.networking.apis.VirtualCurrencyDto
import online.meetzo.app.networking.apis.VirtualEconomyApiService
import online.meetzo.app.networking.apis.VirtualItemDto

data class VirtualShopUiState(
    val items: List<VirtualItemDto> = emptyList(),
    val currencies: List<VirtualCurrencyDto> = emptyList(),
    val category: String? = null,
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

    fun load(category: String? = _uiState.value.category) {
        _uiState.value = _uiState.value.copy(category = category, loading = true, error = null)
        viewModelScope.launch {
            try {
                val items = api.getShopItems(category = category)
                val currencies = if (_uiState.value.currencies.isEmpty()) api.getCurrencies() else _uiState.value.currencies
                _uiState.value = _uiState.value.copy(items = items, currencies = currencies, loading = false)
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
                api.purchaseItem(PurchaseRequest(itemId = item.id, currencyId = item.currencyId))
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
