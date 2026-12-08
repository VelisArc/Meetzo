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
        val verifyingLinkId: String? = null
    )

    enum class TabType { BADGES, LINKS, TRUST, ENDORSEMENTS }

    fun loadData() {
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoading = true)
            try {
                val badgesResponse = apiService.getVerificationStatus()
                val linksResponse = apiService.getSocialLinks()
                val trustResponse = apiService.getTrustScore()
                val endorsementsResponse = apiService.getEndorsements()

                _uiState.value = _uiState.value.copy(
                    badges = badgesResponse.body()?.badges ?: BadgesData(emptyList(), emptyList(), emptyList()),
                    socialLinks = linksResponse.body()?.links?.let { SocialLinksData(it, it) } ?: SocialLinksData(emptyList(), emptyList()),
                    trustScore = trustResponse.body()?.trustScore,
                    endorsements = endorsementsResponse.body()?.endorsements ?: emptyList(),
                    isLoading = false
                )
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(isLoading = false)
            }
        }
    }

    fun setActiveTab(tab: TabType) {
        _uiState.value = _uiState.value.copy(activeTab = tab)
    }

    fun requestVerification(type: String) {
        viewModelScope.launch {
            try {
                val response = apiService.requestVerification(
                    VerificationRequest(type, "meetzo", emptyMap())
                )
                if (response.isSuccessful) {
                    loadData()
                }
            } catch (e: Exception) {
                // Handle error
            }
        }
    }

    fun addSocialLink(platform: String, username: String, url: String?) {
        viewModelScope.launch {
            try {
                val response = apiService.addSocialLink(AddSocialLinkRequest(platform, username, url))
                if (response.isSuccessful) {
                    loadData()
                    showAddSocialLink = false
                }
            } catch (e: Exception) {
                // Handle error
            }
        }
    }

    var showAddSocialLink by mutableStateOf(false)
        private set

    fun showAddSocialLink() {
        showAddSocialLink = true
    }

    fun hideAddSocialLink() {
        showAddSocialLink = false
    }

    fun verifySocialLink(linkId: String, method: String) {
        _uiState.value = _uiState.value.copy(verifyingLinkId = linkId)
        viewModelScope.launch {
            try {
                val response = apiService.verifySocialLink(linkId, VerifyLinkRequest(method, null))
                if (response.isSuccessful) {
                    loadData()
                }
            } catch (e: Exception) {
                // Handle error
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
                    loadData()
                }
            } catch (e: Exception) {
                // Handle error
            }
        }
    }

    fun reorderLinks(linkIds: List<String>) {
        viewModelScope.launch {
            try {
                val response = apiService.reorderSocialLinks(ReorderLinksRequest(linkIds))
                if (response.isSuccessful) {
                    loadData()
                }
            } catch (e: Exception) {
                // Handle error
            }
        }
    }
}
