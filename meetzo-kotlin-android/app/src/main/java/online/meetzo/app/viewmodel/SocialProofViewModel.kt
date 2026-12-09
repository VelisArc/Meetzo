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
import online.meetzo.app.networking.apis.SocialProofApiService
import online.meetzo.app.networking.apis.SocialProofApiService.*
import javax.inject.Inject

@HiltViewModel
class SocialProofViewModel @Inject constructor(
    private val apiService: SocialProofApiService
) : ViewModel() {

    private val _uiState = MutableStateFlow(UiState())
    val uiState: StateFlow<UiState> = _uiState

    data class UiState(
        val badges: BadgesData = BadgesData(emptyList(), emptyList(), emptyList()),
        val socialLinks: SocialLinksData = SocialLinksData(emptyList(), emptyList()),
        val trustScore: TrustScore? = null,
        val endorsements: List<Endorsement> = emptyList(),
        val isLoading: Boolean = false,
        val activeTab: TabType = TabType.BADGES,
        val showAddSocialLink: Boolean = false,
        val verifyingLinkId: String? = null,
        val error: String? = null,
        val notice: String? = null
    )

    enum class TabType { BADGES, LINKS, TRUST, ENDORSEMENTS }

    fun loadData() {
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoading = true, error = null)
            try {
                val badgesResponse = apiService.getVerificationStatus()
                val linksResponse = apiService.getSocialLinks()
                val trustResponse = apiService.getTrustScore()
                val endorsementsResponse = apiService.getEndorsements()

                val allLinks = linksResponse.body()?.links ?: emptyList()
                _uiState.value = _uiState.value.copy(
                    badges = badgesResponse.body()?.badges ?: BadgesData(emptyList(), emptyList(), emptyList()),
                    socialLinks = SocialLinksData(allLinks.filter { it.verified }, allLinks),
                    trustScore = trustResponse.body()?.trustScore,
                    endorsements = endorsementsResponse.body()?.endorsements ?: emptyList(),
                    isLoading = false,
                    error = if (!badgesResponse.isSuccessful && !trustResponse.isSuccessful) "Failed to load verification profile" else null
                )
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(isLoading = false, error = e.message ?: "Failed to load social proof")
            }
        }
    }

    fun clearNotice() {
        _uiState.value = _uiState.value.copy(notice = null, error = null)
    }

    fun setActiveTab(tab: TabType) {
        _uiState.value = _uiState.value.copy(activeTab = tab)
    }

    fun requestVerification(type: String) {
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(error = null, notice = null)
            try {
                val response = apiService.requestVerification(
                    VerificationRequest(type, "meetzo", emptyMap())
                )
                if (response.isSuccessful) {
                    _uiState.value = _uiState.value.copy(notice = "Verification request submitted for $type")
                    loadData()
                } else {
                    _uiState.value = _uiState.value.copy(error = "Could not request $type verification")
                }
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(error = e.message ?: "Verification request failed")
            }
        }
    }

    fun addSocialLink(platform: String, username: String, url: String?) {
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(error = null, notice = null)
            try {
                val response = apiService.addSocialLink(AddSocialLinkRequest(platform, username, url))
                if (response.isSuccessful) {
                    showAddSocialLink = false
                    _uiState.value = _uiState.value.copy(showAddSocialLink = false, notice = "Added $platform link")
                    loadData()
                } else {
                    _uiState.value = _uiState.value.copy(error = "Failed to add $platform link")
                }
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(error = e.message ?: "Failed to add link")
            }
        }
    }

    var showAddSocialLink by mutableStateOf(false)
        private set

    fun showAddSocialLink() {
        showAddSocialLink = true
        _uiState.value = _uiState.value.copy(showAddSocialLink = true)
    }

    fun hideAddSocialLink() {
        showAddSocialLink = false
        _uiState.value = _uiState.value.copy(showAddSocialLink = false)
    }

    fun verifySocialLink(linkId: String, method: String) {
        _uiState.value = _uiState.value.copy(verifyingLinkId = linkId, error = null)
        viewModelScope.launch {
            try {
                val response = apiService.verifySocialLink(linkId, VerifyLinkRequest(method, null))
                if (response.isSuccessful) {
                    _uiState.value = _uiState.value.copy(notice = "Social link verified!")
                    loadData()
                } else {
                    _uiState.value = _uiState.value.copy(error = "Link verification failed")
                }
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(error = e.message ?: "Verification failed")
            } finally {
                _uiState.value = _uiState.value.copy(verifyingLinkId = null)
            }
        }
    }

    fun removeSocialLink(linkId: String) {
        viewModelScope.launch {
            try {
                val response = apiService.removeSocialLink(linkId)
                if (response.isSuccessful) {
                    _uiState.value = _uiState.value.copy(notice = "Link removed")
                    loadData()
                } else {
                    _uiState.value = _uiState.value.copy(error = "Failed to remove link")
                }
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(error = e.message ?: "Failed to remove link")
            }
        }
    }

    fun reorderLinks(linkIds: List<String>) {
        viewModelScope.launch {
            try {
                val response = apiService.reorderSocialLinks(ReorderLinksRequest(linkIds))
                if (response.isSuccessful) {
                    loadData()
                } else {
                    _uiState.value = _uiState.value.copy(error = "Failed to reorder links")
                }
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(error = e.message ?: "Failed to reorder links")
            }
        }
    }
}
