package online.meetzo.app.repository

import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.MultipartBody
import okhttp3.RequestBody.Companion.asRequestBody
import online.meetzo.app.networking.apis.*
import online.meetzo.app.utils.DiscoverFilterState
import online.meetzo.app.utils.SecureStorage
import java.io.File
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for Profile, Discovery, Swipes, Likes, Compliments, Views, Saved Profiles & Referrals.
 */
@Singleton
class UserRepository @Inject constructor() : BaseRepository() {

    private val userApi: UserApiService = apiClient.userApi()
    private val secureStorage = SecureStorage.getInstance()

    private val _myProfile = MutableLiveData<ProfileUserData?>()
    val myProfile: LiveData<ProfileUserData?> = _myProfile

    private val _swipeDeck = MutableLiveData<List<ProfileUserData>>(emptyList())
    val swipeDeck: LiveData<List<ProfileUserData>> = _swipeDeck

    private val _dailyPicks = MutableLiveData<List<ProfileUserData>>(emptyList())
    val dailyPicks: LiveData<List<ProfileUserData>> = _dailyPicks

    private val _blockedUsers = MutableLiveData<List<BlockedUser>>(emptyList())
    val blockedUsers: LiveData<List<BlockedUser>> = _blockedUsers

    private val _profileViews = MutableLiveData<List<ProfileView>>(emptyList())
    val profileViews: LiveData<List<ProfileView>> = _profileViews

    private val _prompts = MutableLiveData<List<Prompt>>(emptyList())
    val prompts: LiveData<List<Prompt>> = _prompts

    private val _promptAnswers = MutableLiveData<List<ProfilePromptAnswerDto>>(emptyList())
    val promptAnswers: LiveData<List<ProfilePromptAnswerDto>> = _promptAnswers

    private val _savedProfiles = MutableLiveData<List<SavedProfileEntry>>(emptyList())
    val savedProfiles: LiveData<List<SavedProfileEntry>> = _savedProfiles

    private val _isLoading = MutableLiveData(false)
    val isLoading: LiveData<Boolean> = _isLoading

    private val _errorMessage = MutableLiveData<String?>(null)
    val errorMessage: LiveData<String?> = _errorMessage

    suspend fun getSavedDiscoverySearches(): Result<SavedDiscoverySearchesDto> =
        safeApiCall("Failed to load saved searches") { userApi.getSavedDiscoverySearches() }

    suspend fun saveDiscoverySearch(name: String, filters: DiscoverFilterState): Result<SavedDiscoverySearchDto> =
        safeApiCall("Failed to save search") {
            userApi.saveDiscoverySearch(SaveDiscoverySearchRequest(name, online.meetzo.app.utils.SavedDiscoverySearchCodec.encode(filters)))
        }

    suspend fun deleteDiscoverySearch(id: String): Result<Unit> =
        safeUnitCall("Failed to delete search") { userApi.deleteDiscoverySearch(id) }

    suspend fun loadMyProfile(): Result<ProfileUserData> {
        _isLoading.postValue(true)
        val uid = secureStorage.getUserId()
        val result = safeApiCall("Failed to load profile") {
            userApi.getProfile(uid = uid)
        }.onSuccess { profile ->
            apiClient.isProfileSetupComplete = profile.hasCompletedOnboarding
            _myProfile.postValue(profile)
        }
        _isLoading.postValue(false)
        return result
    }

    suspend fun getProfile(uid: String): Result<ProfileUserData> =
        safeApiCall("Failed to load profile") { userApi.getProfile(uid = uid) }

    suspend fun updateProfile(request: UpdateProfileRequest): Result<ProfileUserData> =
        safeApiCall("Failed to update profile") {
            userApi.updateProfile(request)
        }.onSuccess { profile ->
            apiClient.isProfileSetupComplete = profile.hasCompletedOnboarding
            _myProfile.postValue(profile)
        }

    suspend fun uploadPhoto(file: File, mimeType: String = "image/jpeg"): Result<PhotoUploadResponse> {
        val body = file.asRequestBody(mimeType.toMediaType())
        return safeApiCall("Failed to upload photo") { userApi.uploadPhoto(body) }
    }

    suspend fun uploadPhotoBytes(bytes: ByteArray, mimeType: String = "image/jpeg"): Result<PhotoUploadResponse> {
        val body = okhttp3.RequestBody.create(mimeType.toMediaType(), bytes)
        return safeApiCall("Failed to upload photo") { userApi.uploadPhoto(body) }
    }

    suspend fun deletePhoto(photoUrlOrKey: String): Result<Unit> {
        val key = if (photoUrlOrKey.contains("/photos/")) {
            photoUrlOrKey.substringAfter("/photos/")
        } else {
            photoUrlOrKey
        }
        return safeUnitCall("Failed to delete photo") { userApi.deletePhoto(key = key) }
    }

    suspend fun uploadVoiceIntro(file: File, mimeType: String = "audio/mp4"): Result<VoiceIntroResponse> {
        val part = MultipartBody.Part.createFormData(
            "file",
            file.name,
            file.asRequestBody(mimeType.toMediaType())
        )
        val result = safeApiCall("Failed to upload voice intro") { userApi.uploadVoiceIntro(part) }
        if (result.isSuccess) loadMyProfile()
        return result
    }

    suspend fun deleteVoiceIntro(): Result<Unit> {
        val result = safeUnitCall("Failed to delete voice intro") { userApi.deleteVoiceIntro() }
        if (result.isSuccess) loadMyProfile()
        return result
    }

    suspend fun loadPrompts(): Result<PromptsResponse> =
        safeApiCall("Failed to load prompts") { userApi.getPrompts() }
            .onSuccess { resp ->
                _prompts.postValue(resp.prompts)
                _promptAnswers.postValue(resp.answers)
            }

    suspend fun updatePromptAnswers(answers: List<PromptAnswerInput>): Result<List<ProfilePromptAnswerDto>> {
        val result = safeApiCall("Failed to save prompt answers") {
            userApi.updatePromptAnswers(PromptAnswersRequest(answers = answers))
        }
            .map { it.answers }
            .onSuccess { _promptAnswers.postValue(it) }
        if (result.isSuccess) loadMyProfile()
        return result
    }

    suspend fun getVerificationStatus(): Result<VerificationStatusResponse> =
        safeApiCall("Failed to check verification") { userApi.getVerificationStatus() }

    suspend fun submitVerification(selfieUrl: String, pose: String? = null): Result<VerificationStatusResponse> =
        safeApiCall("Failed to submit verification") {
            userApi.submitVerification(VerificationSubmitRequest(selfieUrl = selfieUrl, pose = pose))
        }

    suspend fun getCompleteness(): Result<CompletenessResponse> {
        val p = _myProfile.value
        val enh = safeApiCall("enhancement") { apiClient.aiApi().getProfileEnhancement() }.getOrNull()
        if (enh != null) {
            return Result.success(
                CompletenessResponse(
                    percentage = enh.currentScore.coerceIn(0, 100),
                    score = enh.currentScore,
                    missingFields = enh.missingElements.map { it.title.ifBlank { it.field } },
                    suggestions = enh.quickWins.map { it.title }
                )
            )
        }
        val missing = buildList {
            if (p == null || p.fullName.isBlank()) add("Full name")
            if (p == null || p.age == null) add("Age")
            if (p == null || p.photos.isEmpty()) add("Photos")
            if (p == null || p.bio.isBlank()) add("Bio")
            if (p == null || p.interests.isEmpty()) add("Interests")
            if (p == null || p.promptAnswers.isEmpty()) add("Profile prompts")
            if (p == null || !p.isVerified) add("Photo verification")
        }
        val pct = (((7 - missing.size).coerceAtLeast(0)) * 100) / 7
        return Result.success(CompletenessResponse(percentage = pct, score = pct, missingFields = missing))
    }

    suspend fun getDiscover(
        limit: Int = 20,
        filters: DiscoverFilterState = DiscoverFilterState()
    ): Result<List<ProfileUserData>> {
        _isLoading.postValue(true)
        _errorMessage.postValue(null)
        val normalized = filters.normalized()
        val targetCountries = if (!normalized.anywhere && normalized.locationTarget == "country") normalized.effectiveCountries() else emptyList()
        val result = safeApiCall("Failed to load discovery deck") {
            userApi.getDiscover(
                limit = limit,
                gender = normalized.gender.takeIf { it.isNotBlank() },
                minAge = normalized.ageMin,
                maxAge = normalized.ageMax,
                country = if (targetCountries.size == 1) targetCountries.first() else null,
                countries = if (targetCountries.size > 1) targetCountries.joinToString(",") else null,
                verifiedOnly = if (normalized.verifiedOnly) true else null,
                activeRecently = if (normalized.activeRecently) true else null,
                heightMin = if (normalized.heightMin > 140) normalized.heightMin else null,
                heightMax = if (normalized.heightMax < 210) normalized.heightMax else null,
                interests = if (normalized.interests.isNotEmpty()) normalized.interests.joinToString(",") else null,
                preferences = if (normalized.preferences.isNotEmpty()) normalized.preferences.joinToString(",") else null,
                maxDistanceKm = if (!normalized.anywhere && normalized.locationTarget == "location") normalized.distance else null
            )
        }.onSuccess { users ->
            _swipeDeck.postValue(users)
        }.onFailure { err ->
            _errorMessage.postValue(err.message)
        }
        _isLoading.postValue(false)
        return result
    }

    suspend fun loadDailyPicks(): Result<DailyPicksResponse> =
        safeApiCall("Failed to load daily picks") { userApi.getDailyPicks() }
            .onSuccess { _dailyPicks.postValue(it.picks) }

    suspend fun swipe(targetUid: String, action: String): Result<SwipeResponse> {
        val normalizedAction = if (action == "superlike") "super_like" else action
        return safeApiCall("Failed to swipe") {
            userApi.swipe(SwipeRequest(targetUid = targetUid, action = normalizedAction))
        }
    }

    suspend fun getRewindState(): Result<SwipeRewindStateResponse> =
        safeApiCall("Failed to check rewind state") { userApi.getSwipeRewindState() }

    suspend fun rewindSwipe(targetUid: String): Result<RewindResponse> =
        safeApiCall("Failed to rewind swipe") { userApi.rewindSwipe(RewindRequest(targetUid = targetUid)) }

    suspend fun getLikes(type: String? = null): Result<List<LikeItem>> =
        safeApiCall("Failed to load likes") { userApi.getLikes(type = type) }

    suspend fun getLikeState(targetUid: String): Result<LikeStateResponse> =
        safeApiCall("Failed to get like state") { userApi.getLikeState(targetUid) }

    suspend fun sendCompliment(targetUid: String, text: String): Result<Unit> =
        safeUnitCall("Failed to send compliment") {
            userApi.sendCompliment(ComplimentRequest(targetUid = targetUid, text = text))
        }

    suspend fun getCompliments(): Result<List<ComplimentItem>> =
        safeApiCall("Failed to load compliments") { userApi.getCompliments() }

    suspend fun recordProfileView(targetUid: String): Result<Unit> =
        safeUnitCall("Failed to record view") {
            userApi.recordProfileView(RecordProfileViewRequest(targetUid = targetUid))
        }

    suspend fun getProfileViews(): Result<List<ProfileView>> =
        safeApiCall("Failed to load profile views") { userApi.getProfileViews() }
            .onSuccess { _profileViews.postValue(it) }

    suspend fun clearProfileViews(): Result<Unit> =
        safeUnitCall("Failed to clear profile views") { userApi.clearProfileViews() }
            .onSuccess { _profileViews.postValue(emptyList()) }

    suspend fun loadSavedProfiles(offset: Int = 0, limit: Int = 40): Result<SavedProfilesResponse> =
        safeApiCall("Failed to load saved profiles") { userApi.getSavedProfiles(offset, limit) }
            .onSuccess { _savedProfiles.postValue(it.items) }

    suspend fun getSavedStatus(targetUid: String): Result<Boolean> =
        safeApiCall("Failed to check saved status") { userApi.getSavedProfileStatus(targetUid) }
            .map { it.saved }

    suspend fun saveProfile(targetUid: String): Result<Boolean> =
        safeApiCall("Failed to save profile") { userApi.saveProfile(SaveProfileRequest(targetUid)) }
            .map { it.saved }

    suspend fun removeSavedProfile(targetUid: String): Result<Boolean> =
        safeApiCall("Failed to remove saved profile") { userApi.removeSavedProfile(targetUid) }
            .map { it.saved }

    suspend fun getReferralStats(): Result<ReferralStatsResponse> =
        safeApiCall("Failed to load referral stats") { userApi.getReferralStats() }

    suspend fun getReferralProgram(): Result<ReferralProgramResponse> =
        safeApiCall("Failed to load referral program") { userApi.getReferralProgram() }

    suspend fun applyReferral(code: String): Result<Unit> =
        safeUnitCall("Failed to apply referral code") {
            userApi.applyReferral(ApplyReferralRequest(code = code))
        }

    suspend fun ackReferralTrial(): Result<Unit> =
        safeUnitCall("Failed to acknowledge trial") { userApi.ackReferralTrial() }

    suspend fun reportUser(targetUid: String, reason: String, details: String? = null): Result<Unit> =
        safeUnitCall("Failed to report user") {
            userApi.reportUser(ReportRequest(targetUid = targetUid, reason = reason, details = details))
        }

    suspend fun submitAppeal(reason: String, details: String? = null): Result<Unit> =
        safeUnitCall("Failed to submit appeal") {
            userApi.submitAppeal(AppealRequest(reason = reason, details = details))
        }

    suspend fun submitFeedback(category: String, message: String, rating: Int? = null): Result<Unit> =
        safeUnitCall("Failed to send feedback") {
            userApi.submitFeedback(FeedbackRequest(category = category, message = message, rating = rating))
        }

    suspend fun submitCompatibilityFeedback(targetUid: String, rating: Int, reasons: List<String> = emptyList()): Result<Unit> =
        safeUnitCall("Failed to submit compatibility feedback") {
            userApi.submitCompatibilityFeedback(
                CompatibilityFeedbackRequest(targetUid = targetUid, rating = rating, reasons = reasons)
            )
        }

    suspend fun blockUser(targetUid: String): Result<Unit> =
        safeUnitCall("Failed to block user") { userApi.blockUser(BlockRequest(targetUid = targetUid)) }

    suspend fun unblockUser(targetUid: String): Result<Unit> =
        safeUnitCall("Failed to unblock user") { userApi.unblockUser(targetUid = targetUid) }
            .onSuccess {
                _blockedUsers.postValue(_blockedUsers.value.orEmpty().filter { it.uid != targetUid })
            }

    suspend fun loadBlockedUsers(): Result<List<BlockedUser>> =
        safeApiCall("Failed to load blocked users") { userApi.getBlockedUsers() }
            .onSuccess { _blockedUsers.postValue(it) }

    suspend fun deleteAccount(): Result<Unit> =
        safeUnitCall("Failed to delete account") { userApi.deleteAccount() }

    suspend fun deleteAccountWithProof(proof: String): Result<Unit> =
        safeUnitCall("Failed to delete account") {
            userApi.deleteAccountWithProof(DeleteAccountProofRequest(proof = proof))
        }

    suspend fun exportAccountData(): Result<kotlinx.serialization.json.JsonElement> =
        safeApiCall("Failed to export account data") { userApi.exportAccountData() }

    fun clearError() {
        _errorMessage.value = null
    }
}
