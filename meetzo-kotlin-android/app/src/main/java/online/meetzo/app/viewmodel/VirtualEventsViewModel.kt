package online.meetzo.app.viewmodel

import online.meetzo.app.networking.apis.*

import androidx.compose.runtime.*
import dagger.hilt.android.lifecycle.HiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.VirtualEventsApiService
import online.meetzo.app.networking.apis.VirtualEventsApiService.*
import javax.inject.Inject

@HiltViewModel
class VirtualEventsViewModel @Inject constructor(
    private val apiService: VirtualEventsApiService
) : ViewModel() {

    private val _uiState = MutableStateFlow(UiState())
    val uiState: StateFlow<UiState> = _uiState

    data class UiState(
        val events: List<VirtualEvent> = emptyList(),
        val isLoading: Boolean = false,
        val isLoadingMore: Boolean = false,
        val hasMore: Boolean = true,
        val page: Int = 0,
        val searchQuery: String = "",
        val selectedCategory: String? = null,
        val selectedEventType: String? = null,
        val selectedStatus: String = "scheduled",
        val upcomingOnly: Boolean = true,
        val showEventDetail: Boolean = false,
        val selectedEvent: VirtualEvent? = null,
        val showCreateEvent: Boolean = false,
        val showFilters: Boolean = false,
        val error: String? = null
    )

    private var loadJob: kotlinx.coroutines.Job? = null

    fun loadEvents(append: Boolean = false) {
        loadJob?.cancel()
        loadJob = viewModelScope.launch {
            if (append) {
                _uiState.value = _uiState.value.copy(isLoadingMore = true, error = null)
            } else {
                _uiState.value = _uiState.value.copy(isLoading = true, error = null)
            }
            try {
                val response = apiService.getEvents(
                    limit = 20,
                    offset = if (append) _uiState.value.page * 20 else 0,
                    status = _uiState.value.selectedStatus,
                    category = _uiState.value.selectedCategory ?: "",
                    eventType = _uiState.value.selectedEventType ?: "",
                    search = _uiState.value.searchQuery,
                    upcoming = _uiState.value.upcomingOnly
                )
                if (response.isSuccessful) {
                    val body = response.body()
                    val newEvents = body?.events ?: emptyList()
                    val hasMore = body?.hasMore ?: (newEvents.size >= 20)
                    _uiState.value = _uiState.value.copy(
                        events = if (append) _uiState.value.events + newEvents else newEvents,
                        hasMore = hasMore,
                        page = if (append) _uiState.value.page + 1 else 0,
                        isLoading = false,
                        isLoadingMore = false
                    )
                } else {
                    _uiState.value = _uiState.value.copy(
                        isLoading = false,
                        isLoadingMore = false,
                        error = "Failed to load events (${response.code()})"
                    )
                }
            } catch (e: Exception) {
                if (e is kotlinx.coroutines.CancellationException) throw e
                _uiState.value = _uiState.value.copy(
                    isLoading = false,
                    isLoadingMore = false,
                    error = e.message ?: "Failed to load events"
                )
            }
        }
    }

    fun loadMoreEvents() {
        loadEvents(append = true)
    }

    fun setSearchQuery(query: String) {
        _uiState.value = _uiState.value.copy(searchQuery = query, page = 0, events = emptyList(), hasMore = true)
        loadEvents()
    }

    fun setCategory(category: String?) {
        _uiState.value = _uiState.value.copy(selectedCategory = category, page = 0, events = emptyList(), hasMore = true)
        loadEvents()
    }

    fun setEventType(eventType: String?) {
        _uiState.value = _uiState.value.copy(selectedEventType = eventType, page = 0, events = emptyList(), hasMore = true)
        loadEvents()
    }

    fun setStatus(status: String) {
        _uiState.value = _uiState.value.copy(selectedStatus = status, page = 0, events = emptyList(), hasMore = true)
        loadEvents()
    }

    fun setUpcomingOnly(upcoming: Boolean) {
        _uiState.value = _uiState.value.copy(upcomingOnly = upcoming, page = 0, events = emptyList(), hasMore = true)
        loadEvents()
    }

    fun showEventDetail(event: VirtualEvent) {
        _uiState.value = _uiState.value.copy(
            selectedEvent = event,
            showEventDetail = true
        )
    }

    fun hideEventDetail() {
        _uiState.value = _uiState.value.copy(showEventDetail = false, selectedEvent = null)
    }

    fun registerForEvent(eventId: String, onResult: (Boolean, String?) -> Unit) {
        viewModelScope.launch {
            try {
                val response = apiService.registerForEvent(eventId)
                if (response.isSuccessful) {
                    onResult(true, response.body()?.status)
                    loadEvents()
                } else {
                    onResult(false, "Unable to register for this event")
                }
            } catch (e: Exception) {
                onResult(false, e.message)
            }
        }
    }

    fun cancelRegistration(eventId: String, onResult: (Boolean) -> Unit) {
        viewModelScope.launch {
            try {
                val response = apiService.cancelRegistration(eventId)
                if (response.isSuccessful) {
                    onResult(true)
                    loadEvents()
                } else {
                    onResult(false)
                }
            } catch (e: Exception) {
                onResult(false)
            }
        }
    }

    fun createEvent(request: CreateEventRequest, onResult: (Boolean, String?) -> Unit) {
        viewModelScope.launch {
            try {
                val response = apiService.createEvent(request)
                if (response.isSuccessful) {
                    onResult(true, null)
                    showCreateEvent = false
                    loadEvents()
                } else {
                    onResult(false, "Unable to create this event")
                }
            } catch (e: Exception) {
                onResult(false, e.message)
            }
        }
    }

    var showCreateEvent by mutableStateOf(false)
        private set

    fun showCreateEvent() {
        showCreateEvent = true
    }

    fun hideCreateEvent() {
        showCreateEvent = false
    }

    var showFilters by mutableStateOf(false)
        private set

    fun showFilters() {
        showFilters = true
    }

    fun hideFilters() {
        showFilters = false
    }
}
