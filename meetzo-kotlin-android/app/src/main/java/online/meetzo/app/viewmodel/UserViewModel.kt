package online.meetzo.app.viewmodel

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import dagger.hilt.android.lifecycle.HiltViewModel
import online.meetzo.app.networking.apis.*
import online.meetzo.app.repository.Result
import online.meetzo.app.repository.UserRepository
import online.meetzo.app.utils.DiscoverFilterState
import java.io.File
import javax.inject.Inject

/**
 * ViewModel for User Profile, Discovery Deck, Filters, Swipes, Likes, Compliments & Saved Profiles.
 */
@HiltViewModel
class UserViewModel @Inject constructor(
    application: Application,
    private val repository: UserRepository
) : AndroidViewModel(application) {

    val myProfile: LiveData<ProfileUserData?> = repository.myProfile
    val swipeDeck: LiveData<List<ProfileUserData>> = repository.swipeDeck
    val dailyPicks: LiveData<List<ProfileUserData>> = repository.dailyPicks
    val blockedUsers: LiveData<List<BlockedUser>> = repository.blockedUsers
    val profileViews: LiveData<List<ProfileView>> = repository.profileViews
    val prompts: LiveData<List<Prompt>> = repository.prompts
    val promptAnswers: LiveData<List<ProfilePromptAnswerDto>> = repository.promptAnswers
    val savedProfiles: LiveData<List<SavedProfileEntry>> = repository.savedProfiles
    val isLoading: LiveData<Boolean> = repository.isLoading
    val errorMessage: LiveData<String?> = repository.errorMessage

    suspend fun getSavedDiscoverySearches() = repository.getSavedDiscoverySearches()
    suspend fun saveDiscoverySearch(name: String, filters: DiscoverFilterState) = repository.saveDiscoverySearch(name, filters)
    suspend fun deleteDiscoverySearch(id: String) = repository.deleteDiscoverySearch(id)

    private val _filterState = MutableLiveData(DiscoverFilterState())
    val filterState: LiveData<DiscoverFilterState> = _filterState

    fun updateFilters(filters: DiscoverFilterState, uid: String? = null) {
        val clean = filters.normalized()
        _filterState.value = clean
        if (!uid.isNullOrBlank()) {
            val prefs = online.meetzo.app.utils.AppPreferences(getApplication())
            val jsonStr = kotlinx.serialization.json.Json.encodeToString(
                kotlinx.serialization.serializer<Map<String, String>>(),
                mapOf(
                    "v" to FILTERS_SCHEMA_VERSION,
                    "distance" to clean.distance.toString(),
                    "ageMin" to clean.ageMin?.toString().orEmpty(),
                    "ageMax" to clean.ageMax?.toString().orEmpty(),
                    "gender" to clean.gender,
                    "anywhere" to clean.anywhere.toString(),
                    "locationTarget" to clean.locationTarget,
                    "country" to clean.country,
                    "countries" to clean.countries.joinToString("|"),
                    "verifiedOnly" to clean.verifiedOnly.toString(),
                    "activeRecently" to clean.activeRecently.toString(),
                    "heightMin" to clean.heightMin.toString(),
                    "heightMax" to clean.heightMax.toString(),
                    "interests" to clean.interests.joinToString("|"),
                    "preferences" to clean.preferences.joinToString("|")
                )
            )
            prefs.setDiscoveryFiltersJson(uid, jsonStr)
        }
    }

    fun restoreFilters(uid: String) {
        val raw = online.meetzo.app.utils.AppPreferences(getApplication()).getDiscoveryFiltersJson(uid) ?: return
        runCatching {
            val map = kotlinx.serialization.json.Json.decodeFromString<Map<String, String>>(raw)
            val isV2 = map["v"] == FILTERS_SCHEMA_VERSION
            _filterState.value = DiscoverFilterState(
                distance = map["distance"]?.toIntOrNull() ?: 50,
                ageMin = map["ageMin"]?.toIntOrNull()?.takeIf { it in 18..60 },
                ageMax = map["ageMax"]?.toIntOrNull()?.takeIf { it in 18..60 },
                gender = map["gender"]?.takeIf { it in setOf("everyone", "woman", "man", "non_binary") }.orEmpty(),
                anywhere = if (isV2) (map["anywhere"]?.toBooleanStrictOrNull() ?: true) else true,
                locationTarget = if (isV2) (map["locationTarget"] ?: "country") else "country",
                country = if (isV2) map["country"].orEmpty() else "",
                countries = if (isV2) map["countries"]?.split('|')?.filter { it.isNotBlank() }.orEmpty() else emptyList(),
                verifiedOnly = map["verifiedOnly"] == "true",
                activeRecently = map["activeRecently"] == "true",
                heightMin = map["heightMin"]?.toIntOrNull() ?: 140,
                heightMax = map["heightMax"]?.toIntOrNull() ?: 210,
                interests = map["interests"]?.split('|')?.filter { it.isNotBlank() }.orEmpty(),
                preferences = map["preferences"]?.split('|')?.filter { it.isNotBlank() }.orEmpty()
            ).normalized()
        }
    }

    private companion object {
        const val FILTERS_SCHEMA_VERSION = "2"
    }

    suspend fun ackReferralTrial(): Result<Unit> = repository.ackReferralTrial()

    suspend fun loadMyProfile(): Result<ProfileUserData> = repository.loadMyProfile()
    suspend fun getProfile(uid: String): Result<ProfileUserData> = repository.getProfile(uid)
    suspend fun updateProfile(request: UpdateProfileRequest): Result<ProfileUserData> = repository.updateProfile(request)
    suspend fun uploadPhoto(file: File, mimeType: String = "image/jpeg"): Result<PhotoUploadResponse> = repository.uploadPhoto(file, mimeType)
    suspend fun uploadPhotoBytes(bytes: ByteArray, mimeType: String = "image/jpeg"): Result<PhotoUploadResponse> = repository.uploadPhotoBytes(bytes, mimeType)
    suspend fun deletePhoto(urlOrKey: String): Result<Unit> = repository.deletePhoto(urlOrKey)
    suspend fun uploadVoiceIntro(file: File, mimeType: String = "audio/mp4"): Result<VoiceIntroResponse> = repository.uploadVoiceIntro(file, mimeType)
    suspend fun deleteVoiceIntro(): Result<Unit> = repository.deleteVoiceIntro()

    suspend fun loadPrompts(): Result<PromptsResponse> = repository.loadPrompts()
    suspend fun updatePromptAnswers(answers: List<PromptAnswerInput>): Result<List<ProfilePromptAnswerDto>> = repository.updatePromptAnswers(answers)
    suspend fun getVerificationStatus(): Result<VerificationStatusResponse> = repository.getVerificationStatus()
    suspend fun submitVerification(selfieUrl: String, pose: String? = null): Result<VerificationStatusResponse> = repository.submitVerification(selfieUrl, pose)
    suspend fun getCompleteness(): Result<CompletenessResponse> = repository.getCompleteness()

    suspend fun getDiscover(limit: Int = 20, filters: DiscoverFilterState = _filterState.value ?: DiscoverFilterState()): Result<List<ProfileUserData>> =
        repository.getDiscover(limit, filters)
    suspend fun loadDailyPicks(): Result<DailyPicksResponse> = repository.loadDailyPicks()
    suspend fun swipe(targetUid: String, action: String): Result<SwipeResponse> = repository.swipe(targetUid, action)
    suspend fun getRewindState(): Result<SwipeRewindStateResponse> = repository.getRewindState()
    suspend fun rewindSwipe(targetUid: String): Result<RewindResponse> = repository.rewindSwipe(targetUid)

    suspend fun getLikes(type: String? = null): Result<List<LikeItem>> = repository.getLikes(type)
    suspend fun getLikeState(targetUid: String): Result<LikeStateResponse> = repository.getLikeState(targetUid)
    suspend fun sendCompliment(targetUid: String, text: String): Result<Unit> = repository.sendCompliment(targetUid, text)
    suspend fun getCompliments(): Result<List<ComplimentItem>> = repository.getCompliments()
    suspend fun recordProfileView(targetUid: String): Result<Unit> = repository.recordProfileView(targetUid)
    suspend fun getProfileViews(): Result<List<ProfileView>> = repository.getProfileViews()
    suspend fun clearProfileViews(): Result<Unit> = repository.clearProfileViews()

    suspend fun loadSavedProfiles(offset: Int = 0, limit: Int = 40): Result<SavedProfilesResponse> = repository.loadSavedProfiles(offset, limit)
    suspend fun getSavedStatus(targetUid: String): Result<Boolean> = repository.getSavedStatus(targetUid)
    suspend fun saveProfile(targetUid: String): Result<Boolean> = repository.saveProfile(targetUid)
    suspend fun removeSavedProfile(targetUid: String): Result<Boolean> = repository.removeSavedProfile(targetUid)

    suspend fun getReferralStats(): Result<ReferralStatsResponse> = repository.getReferralStats()
    suspend fun getReferralProgram(): Result<ReferralProgramResponse> = repository.getReferralProgram()
    suspend fun applyReferral(code: String): Result<Unit> = repository.applyReferral(code)

    suspend fun reportUser(targetUid: String, reason: String, details: String? = null): Result<Unit> = repository.reportUser(targetUid, reason, details)
    suspend fun submitAppeal(reason: String, details: String? = null): Result<Unit> = repository.submitAppeal(reason, details)
    suspend fun submitFeedback(category: String, message: String, rating: Int? = null): Result<Unit> = repository.submitFeedback(category, message, rating)
    suspend fun submitCompatibilityFeedback(targetUid: String, rating: Int, reasons: List<String> = emptyList()): Result<Unit> = repository.submitCompatibilityFeedback(targetUid, rating, reasons)
    suspend fun blockUser(targetUid: String): Result<Unit> = repository.blockUser(targetUid)
    suspend fun unblockUser(targetUid: String): Result<Unit> = repository.unblockUser(targetUid)
    suspend fun loadBlockedUsers(): Result<List<BlockedUser>> = repository.loadBlockedUsers()
    suspend fun deleteAccount(): Result<Unit> = repository.deleteAccount()
    suspend fun deleteAccountWithProof(proof: String): Result<Unit> = repository.deleteAccountWithProof(proof)
    suspend fun exportAccountData(): Result<kotlinx.serialization.json.JsonElement> = repository.exportAccountData()

    fun clearError() = repository.clearError()
}
