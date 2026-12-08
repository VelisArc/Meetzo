package online.meetzo.app.viewmodel

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import javax.inject.Inject
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import online.meetzo.app.model.MarketplaceModels.Product
import online.meetzo.app.networking.apis.MarketplaceApiService

data class MarketplaceUiState(
    val products: List<Product> = emptyList(),
    val query: String = "",
    val selectedType: String? = null,
    val isLoading: Boolean = false,
    val error: String? = null,
)

@HiltViewModel
class MarketplaceViewModel @Inject constructor(
    private val api: MarketplaceApiService,
) : ViewModel() {
    private val _uiState = MutableStateFlow(MarketplaceUiState())
    val uiState = _uiState.asStateFlow()

    fun setQuery(query: String) {
        _uiState.value = _uiState.value.copy(query = query)
    }

    fun setType(type: String?) {
        _uiState.value = _uiState.value.copy(selectedType = type)
    }

    fun loadProducts() {
        val filters = _uiState.value
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoading = true, error = null)
            try {
                val response = api.listProducts(
                    status = "active",
                    type = filters.selectedType,
                    search = filters.query.trim().takeIf(String::isNotEmpty),
                    limit = 40,
                )
                if (response.isSuccessful) {
                    _uiState.value = _uiState.value.copy(
                        products = response.body()?.products.orEmpty(),
                        isLoading = false,
                    )
                } else {
                    _uiState.value = _uiState.value.copy(
                        isLoading = false,
                        error = "Marketplace is temporarily unavailable (${response.code()}).",
                    )
                }
            } catch (_: Exception) {
                _uiState.value = _uiState.value.copy(
                    isLoading = false,
                    error = "Couldn't load the marketplace. Check your connection and try again.",
                )
            }
        }
    }
}
