@file:OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)

package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNames
import okhttp3.MultipartBody
import okhttp3.RequestBody
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.Multipart
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Part
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * User, Profile, Discovery, Likes, Saved Profiles, Referrals & Moderation API endpoints.
 */
interface UserApiService {

    @GET("api/search/filters")
    suspend fun getSavedDiscoverySearches(): Response<SavedDiscoverySearchesDto>

    @POST("api/search/filters")
    suspend fun saveDiscoverySearch(@Body request: SaveDiscoverySearchRequest): Response<SavedDiscoverySearchDto>

    @DELETE("api/search/filters/{id}")
    suspend fun deleteDiscoverySearch(@Path("id") id: String): Response<OkResponse>

    @GET("api/profile")
    @Headers("Content-Type: application/json")
    suspend fun getProfile(@Query("uid") uid: String? = null): Response<ProfileUserData>

    @POST("api/profile")
    @Headers("Content-Type: application/json")
    suspend fun updateProfile(@Body request: UpdateProfileRequest): Response<ProfileUserData>

    @POST("api/photo")
    suspend fun uploadPhoto(@Body imageBody: RequestBody): Response<PhotoUploadResponse>

    @DELETE("api/photo")
    @Headers("Content-Type: application/json")
    suspend fun deletePhoto(@Query("key") key: String): Response<OkResponse>

    @Multipart
    @POST("api/profile/voice-intro")
    suspend fun uploadVoiceIntro(@Part file: MultipartBody.Part): Response<VoiceIntroResponse>

    @DELETE("api/profile/voice-intro")
    @Headers("Content-Type: application/json")
    suspend fun deleteVoiceIntro(): Response<OkResponse>

    @GET("api/profile/prompts")
    @Headers("Content-Type: application/json")
    suspend fun getPrompts(): Response<PromptsResponse>

    @PUT("api/profile/prompts")
    @Headers("Content-Type: application/json")
    suspend fun updatePromptAnswers(@Body request: PromptAnswersRequest): Response<PromptAnswersResponse>

    @GET("api/profile/verification")
    @Headers("Content-Type: application/json")
    suspend fun getVerificationStatus(): Response<VerificationStatusResponse>

    @POST("api/profile/verification")
    @Headers("Content-Type: application/json")
    suspend fun submitVerification(@Body request: VerificationSubmitRequest): Response<VerificationStatusResponse>

    @GET("api/enterprise/profile-completeness")
    @Headers("Content-Type: application/json")
    suspend fun getCompleteness(): Response<CompletenessResponse>

    // ==================== Discovery & Swipes ====================

    @GET("api/discover")
    @Headers("Content-Type: application/json")
    suspend fun getDiscover(
        @Query("limit") limit: Int = 20,
        @Query("gender") gender: String? = null,
        @Query("minAge") minAge: Int? = null,
        @Query("maxAge") maxAge: Int? = null,
        @Query("country") country: String? = null,
        @Query("countries") countries: String? = null,
        @Query("verifiedOnly") verifiedOnly: Boolean? = null,
        @Query("activeRecently") activeRecently: Boolean? = null,
        @Query("heightMin") heightMin: Int? = null,
        @Query("heightMax") heightMax: Int? = null,
        @Query("interests") interests: String? = null,
        @Query("education") education: String? = null,
        @Query("preferences") preferences: String? = null,
        @Query("maxDistanceKm") maxDistanceKm: Int? = null
    ): Response<List<ProfileUserData>>

    @GET("api/discover/daily-picks")
    @Headers("Content-Type: application/json")
    suspend fun getDailyPicks(): Response<DailyPicksResponse>

    @POST("api/swipe")
    @Headers("Content-Type: application/json")
    suspend fun swipe(@Body request: SwipeRequest): Response<SwipeResponse>

    @GET("api/swipe/rewind-state")
    @Headers("Content-Type: application/json")
    suspend fun getSwipeRewindState(): Response<SwipeRewindStateResponse>

    @POST("api/swipe/rewind")
    @Headers("Content-Type: application/json")
    suspend fun rewindSwipe(@Body request: RewindRequest): Response<RewindResponse>

    @GET("api/me/swipe-rewind-stats")
    @Headers("Content-Type: application/json")
    suspend fun getSwipeRewindStats(@Query("days") days: Int = 30): Response<SwipeRewindStatsResponse>

    // ==================== Likes, Compliments, Profile Views & Saved ====================

    @GET("api/likes")
    @Headers("Content-Type: application/json")
    suspend fun getLikes(@Query("type") type: String? = null): Response<List<LikeItem>>

    @GET("api/like-state")
    @Headers("Content-Type: application/json")
    suspend fun getLikeState(@Query("targetUid") targetUid: String): Response<LikeStateResponse>

    @POST("api/compliment")
    @Headers("Content-Type: application/json")
    suspend fun sendCompliment(@Body request: ComplimentRequest): Response<OkResponse>

    @GET("api/compliments")
    @Headers("Content-Type: application/json")
    suspend fun getCompliments(): Response<List<ComplimentItem>>

    @POST("api/profile-view")
    @Headers("Content-Type: application/json")
    suspend fun recordProfileView(@Body request: RecordProfileViewRequest): Response<OkResponse>

    @GET("api/profile-views")
    @Headers("Content-Type: application/json")
    suspend fun getProfileViews(): Response<List<ProfileView>>

    @DELETE("api/profile-views")
    @Headers("Content-Type: application/json")
    suspend fun clearProfileViews(): Response<OkResponse>

    @GET("api/saved-profiles")
    @Headers("Content-Type: application/json")
    suspend fun getSavedProfiles(
        @Query("offset") offset: Int = 0,
        @Query("limit") limit: Int = 40
    ): Response<SavedProfilesResponse>

    @GET("api/saved-profiles/status")
    @Headers("Content-Type: application/json")
    suspend fun getSavedProfileStatus(@Query("targetUid") targetUid: String): Response<SavedStatusResponse>

    @PUT("api/saved-profiles")
    @Headers("Content-Type: application/json")
    suspend fun saveProfile(@Body request: SaveProfileRequest): Response<SavedStatusResponse>

    @DELETE("api/saved-profiles/{targetUid}")
    @Headers("Content-Type: application/json")
    suspend fun removeSavedProfile(@Path("targetUid") targetUid: String): Response<SavedStatusResponse>

    // ==================== Referrals ====================

    @GET("api/referral/stats")
    @Headers("Content-Type: application/json")
    suspend fun getReferralStats(): Response<ReferralStatsResponse>

    @GET("api/referral/program")
    @Headers("Content-Type: application/json")
    suspend fun getReferralProgram(): Response<ReferralProgramResponse>

    @POST("api/referral/apply")
    @Headers("Content-Type: application/json")
    suspend fun applyReferral(@Body request: ApplyReferralRequest): Response<OkResponse>

    @POST("api/referral/trial/ack")
    @Headers("Content-Type: application/json")
    suspend fun ackReferralTrial(): Response<OkResponse>

    // ==================== Safety / Moderation / Account ====================

    @POST("api/report")
    @Headers("Content-Type: application/json")
    suspend fun reportUser(@Body request: ReportRequest): Response<OkResponse>

    @POST("api/appeal")
    @Headers("Content-Type: application/json")
    suspend fun submitAppeal(@Body request: AppealRequest): Response<OkResponse>

    @POST("api/feedback")
    @Headers("Content-Type: application/json")
    suspend fun submitFeedback(@Body request: FeedbackRequest): Response<OkResponse>

    @POST("api/compatibility/feedback")
    @Headers("Content-Type: application/json")
    suspend fun submitCompatibilityFeedback(@Body request: CompatibilityFeedbackRequest): Response<OkResponse>

    @POST("api/block")
    @Headers("Content-Type: application/json")
    suspend fun blockUser(@Body request: BlockRequest): Response<OkResponse>

    @DELETE("api/block")
    @Headers("Content-Type: application/json")
    suspend fun unblockUser(@Query("targetUid") targetUid: String): Response<OkResponse>

    @GET("api/blocked")
    @Headers("Content-Type: application/json")
    suspend fun getBlockedUsers(): Response<List<BlockedUser>>

    @DELETE("api/account")
    @Headers("Content-Type: application/json")
    suspend fun deleteAccount(): Response<OkResponse>

    @POST("api/account/delete")
    @Headers("Content-Type: application/json")
    suspend fun deleteAccountWithProof(@Body request: DeleteAccountProofRequest): Response<OkResponse>

    @GET("api/export")
    @Headers("Content-Type: application/json")
    suspend fun exportAccountData(): Response<JsonElement>

    // NOTE: dead POST api/events (analytics intake) and POST api/login-log
    // declarations were removed: they had zero callers, and POST api/events
    // colliding with GET api/events (event listing) made the contract
    // misleading. Re-add with a real caller if event intake is wired up.
}

// ==================== DTOs ====================

@Serializable
data class ProfilePromptAnswerDto(
    @SerialName("promptId") val promptId: String = "",
    @SerialName("promptText") val promptText: String = "",
    @SerialName("answerText") val answerText: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("displayOrder") val displayOrder: Int = 0,
    @SerialName("status") val status: String? = null,
    @SerialName("updatedAt") val updatedAt: String? = null
)

@Serializable
data class ProfileUserData(
    @SerialName("uid") val uid: String = "",
    @SerialName("email") val email: String? = null,
    @SerialName("fullName") val fullName: String = "",
    @SerialName("age") val age: Int? = null,
    @SerialName("gender") val gender: String? = null,
    @SerialName("lookingFor") val lookingFor: String? = null,
    @SerialName("ageMin") val ageMin: Int? = null,
    @SerialName("ageMax") val ageMax: Int? = null,
    @SerialName("bio") val bio: String = "",
    @SerialName("location") val location: String = "",
    @SerialName("city") val city: String = "",
    @SerialName("country") val country: String? = null,
    @SerialName("latitude") val latitude: Double? = null,
    @SerialName("longitude") val longitude: Double? = null,
    @SerialName("distanceKm") val distanceKm: Double? = null,
    @SerialName("height") val height: Int? = null,
    @SerialName("occupation") val occupation: String = "",
    @SerialName("education") val education: String = "",
    @SerialName("interests") val interests: List<String> = emptyList(),
    @SerialName("photos") val photos: List<String> = emptyList(),
    @SerialName("verified") val verified: String = "unverified",
    @SerialName("verifiedPhotoUrl") val verifiedPhotoUrl: String? = null,
    @SerialName("incognito") val incognito: Boolean = false,
    @SerialName("referralCode") val referralCode: String? = null,
    @SerialName("referredBy") val referredBy: String? = null,
    @SerialName("fcmToken") val fcmToken: String? = null,
    @SerialName("smoking") val smoking: String? = null,
    @SerialName("drinking") val drinking: String? = null,
    @SerialName("exercise") val exercise: String? = null,
    @SerialName("diet") val diet: String? = null,
    @SerialName("chronotype") val chronotype: String? = null,
    @SerialName("kids") val kids: String? = null,
    @SerialName("politics") val politics: String? = null,
    @SerialName("religion") val religion: String? = null,
    @SerialName("ethnicity") val ethnicity: String? = null,
    @SerialName("languages") val languages: List<String> = emptyList(),
    @SerialName("zodiac") val zodiac: String? = null,
    @SerialName("favorites") val favorites: List<String> = emptyList(),
    @SerialName("verifiedPhoto") val verifiedPhoto: Boolean = false,
    @SerialName("planTier") val planTier: String = "free",
    @SerialName("premiumStatus") val premiumStatus: String = "inactive",
    @SerialName("premiumExpiresAt") val premiumExpiresAt: String? = null,
    @SerialName("boostActive") val boostActive: Boolean = false,
    @SerialName("boostExpiresAt") val boostExpiresAt: String? = null,
    @SerialName("moderationStatus") val moderationStatus: String = "clear",
    @SerialName("likesRemaining") val likesRemaining: Int = 0,
    @SerialName("dailyLikesReset") val dailyLikesReset: String? = null,
    @SerialName("superLikesRemaining") val superLikesRemaining: Int? = null,
    @SerialName("superLikesReset") val superLikesReset: String? = null,
    @SerialName("complimentsRemaining") val complimentsRemaining: Int? = null,
    @SerialName("locale") val locale: String? = null,
    @SerialName("lastSeenAt") val lastSeenAt: String? = null,
    @SerialName("notificationPrefs") val notificationPrefs: Map<String, JsonElement>? = null,
    @SerialName("icebreakerQuestion") val icebreakerQuestion: String? = null,
    @SerialName("icebreakerAnswer") val icebreakerAnswer: String? = null,
    @SerialName("promptAnswers") val promptAnswers: List<ProfilePromptAnswerDto> = emptyList(),
    @SerialName("voiceIntroUrl") val voiceIntroUrl: String? = null,
    @SerialName("voiceIntroMime") val voiceIntroMime: String? = null,
    @SerialName("telegramId") val telegramId: String? = null,
    @SerialName("telegramUsername") val telegramUsername: String? = null,
    @SerialName("telegramVisible") val telegramVisible: Boolean? = null,
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("updatedAt") val updatedAt: String = ""
) {
    val isVerified: Boolean get() = verified == "verified" || verifiedPhoto
    val hasCompletedOnboarding: Boolean
        get() = fullName.isNotBlank() && !fullName.trim().equals("New User", ignoreCase = true) &&
            age != null && age >= 18 && !gender.isNullOrBlank() && location.isNotBlank() &&
            photos.any { it.isNotBlank() }

    val isPremiumActive: Boolean
        get() {
            if (planTier == "free" || premiumStatus != "active") return false
            val exp = premiumExpiresAt ?: return true
            return runCatching { java.time.Instant.parse(exp).toEpochMilli() > System.currentTimeMillis() }
                .getOrDefault(true)
        }
    val primaryPhoto: String? get() = photos.firstOrNull()
}

@Serializable
data class UpdateProfileRequest(
    @SerialName("fullName") val fullName: String? = null,
    @SerialName("age") val age: Int? = null,
    @SerialName("gender") val gender: String? = null,
    @SerialName("lookingFor") val lookingFor: String? = null,
    @SerialName("ageMin") val ageMin: Int? = null,
    @SerialName("ageMax") val ageMax: Int? = null,
    @SerialName("bio") val bio: String? = null,
    @SerialName("location") val location: String? = null,
    @SerialName("city") val city: String? = null,
    @SerialName("country") val country: String? = null,
    @SerialName("latitude") val latitude: Double? = null,
    @SerialName("longitude") val longitude: Double? = null,
    @SerialName("height") val height: Int? = null,
    @SerialName("occupation") val occupation: String? = null,
    @SerialName("education") val education: String? = null,
    @SerialName("interests") val interests: List<String>? = null,
    @SerialName("photos") val photos: List<String>? = null,
    @SerialName("incognito") val incognito: Boolean? = null,
    @SerialName("smoking") val smoking: String? = null,
    @SerialName("drinking") val drinking: String? = null,
    @SerialName("exercise") val exercise: String? = null,
    @SerialName("diet") val diet: String? = null,
    @SerialName("chronotype") val chronotype: String? = null,
    @SerialName("kids") val kids: String? = null,
    @SerialName("politics") val politics: String? = null,
    @SerialName("religion") val religion: String? = null,
    @SerialName("ethnicity") val ethnicity: String? = null,
    @SerialName("languages") val languages: List<String>? = null,
    @SerialName("zodiac") val zodiac: String? = null,
    @SerialName("favorites") val favorites: List<String>? = null,
    @SerialName("locale") val locale: String? = null,
    @SerialName("icebreakerQuestion") val icebreakerQuestion: String? = null,
    @SerialName("icebreakerAnswer") val icebreakerAnswer: String? = null,
    @SerialName("notificationPrefs") val notificationPrefs: Map<String, JsonElement>? = null
)

@Serializable
data class PhotoUploadResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("url") val url: String = "",
    @SerialName("key") val key: String = ""
)

@Serializable
data class VoiceIntroResponse(
    @SerialName("ok") val ok: Boolean = false,
    @JsonNames("url") @SerialName("voiceIntroUrl") val voiceIntroUrl: String? = null,
    @SerialName("voiceIntroMime") val voiceIntroMime: String? = null
)

@Serializable
data class PromptsResponse(
    @SerialName("prompts") val prompts: List<Prompt> = emptyList(),
    @SerialName("answers") val answers: List<ProfilePromptAnswerDto> = emptyList()
)

@Serializable
data class Prompt(
    @SerialName("id") val id: String = "",
    @SerialName("promptText") val promptText: String = "",
    @SerialName("text") val text: String = "",
    @SerialName("category") val category: String? = null,
    @SerialName("hint") val hint: String? = null,
    @SerialName("placeholder") val placeholder: String? = null,
    @SerialName("maxLength") val maxLength: Int? = null
) {
    val resolvedText: String get() = promptText.ifBlank { text }
}

@Serializable
data class PromptAnswersRequest(
    @SerialName("answers") val answers: List<PromptAnswerInput> = emptyList()
)

@Serializable
data class PromptAnswerInput(
    @SerialName("promptId") val promptId: String,
    @SerialName("answerText") val answerText: String
)

@Serializable
data class PromptAnswersResponse(
    @SerialName("answers") val answers: List<ProfilePromptAnswerDto> = emptyList()
)


@Serializable
data class VerificationSubmitRequest(
    @SerialName("selfieUrl") val selfieUrl: String,
    @SerialName("pose") val pose: String? = null,
    @SerialName("notes") val notes: String? = null
)

@Serializable
data class CompletenessResponse(
    @SerialName("percentage") val percentage: Int = 0,
    @SerialName("score") val score: Int = 0,
    @SerialName("missingFields") val missingFields: List<String> = emptyList(),
    @SerialName("suggestions") val suggestions: List<String> = emptyList()
)

@Serializable
data class DailyPicksResponse(
    @SerialName("date") val date: String = "",
    @SerialName("picks") val picks: List<ProfileUserData> = emptyList()
)

@Serializable
data class SwipeRequest(
    @SerialName("targetUid") val targetUid: String,
    @SerialName("action") val action: String // "like", "pass", "super_like"
)

@Serializable
data class SwipeResponse(
    @SerialName("matched") val matched: Boolean = false,
    @SerialName("matchId") val matchId: String? = null,
    @SerialName("spentSuperLike") val spentSuperLike: Boolean = false,
    @SerialName("likesRemaining") val likesRemaining: Int? = null,
    @SerialName("superLikesRemaining") val superLikesRemaining: Int? = null,
    @SerialName("error") val error: String? = null
)

@Serializable
data class SwipeRewindStateResponse(
    @SerialName("canRewind") val canRewind: Boolean = false,
    @SerialName("targetUid") val targetUid: String? = null,
    @SerialName("expiresAt") val expiresAt: String? = null,
    @SerialName("remaining") val remaining: Int? = null,
    @SerialName("premium") val premium: Boolean = false
)

@Serializable
data class RewindRequest(
    @SerialName("targetUid") val targetUid: String
)

@Serializable
data class RewindResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("targetUid") val targetUid: String? = null,
    @SerialName("code") val code: String? = null
)

@Serializable
data class SwipeRewindStatsResponse(
    @SerialName("totalRewinds") val totalRewinds: Int = 0,
    @SerialName("rewindsUsedThisMonth") val rewindsUsedThisMonth: Int = 0,
    @SerialName("rewindsRemaining") val rewindsRemaining: Int = 0
)

@Serializable
data class LikeItem(
    @SerialName("id") val id: JsonElement? = null,
    @SerialName("fromUid") val fromUid: String = "",
    @SerialName("toUid") val toUid: String = "",
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("isSuperLike") val isSuperLike: Boolean = false
) {
    val idString: String get() = id?.toString()?.trim('"') ?: "$fromUid-$toUid-$createdAt"
}

@Serializable
data class LikeStateResponse(
    @SerialName("iLiked") val iLiked: Boolean = false,
    @SerialName("likedMe") val likedMe: Boolean = false,
    @SerialName("superLike") val superLike: Boolean = false,
    @SerialName("matched") val matched: Boolean = false,
    @SerialName("matchId") val matchId: String? = null
)

@Serializable
data class ComplimentRequest(
    @SerialName("targetUid") val targetUid: String,
    @SerialName("text") val text: String
)

@Serializable
data class ComplimentItem(
    @SerialName("id") val id: String = "",
    @SerialName("fromUid") val fromUid: String = "",
    @SerialName("toUid") val toUid: String = "",
    @SerialName("text") val text: String = "",
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("sent") val sent: Boolean = false
)

@Serializable
data class RecordProfileViewRequest(
    @SerialName("targetUid") val targetUid: String
)

@Serializable
data class ProfileView(
    @SerialName("viewerUid") val viewerUid: String = "",
    @SerialName("viewedAt") val viewedAt: String = ""
)

@Serializable
data class SavedProfileEntry(
    @SerialName("savedAt") val savedAt: String = "",
    @SerialName("profile") val profile: ProfileUserData
)

@Serializable
data class SavedProfilesResponse(
    @SerialName("items") val items: List<SavedProfileEntry> = emptyList(),
    @SerialName("total") val total: Int = 0,
    @SerialName("nextOffset") val nextOffset: Int? = null
)

@Serializable
data class SavedStatusResponse(
    @SerialName("ok") val ok: Boolean = true,
    @SerialName("saved") val saved: Boolean = false
)

@Serializable
data class SaveProfileRequest(
    @SerialName("targetUid") val targetUid: String
)

@Serializable
data class ReferralInviteRow(
    @SerialName("id") val id: String = "",
    @SerialName("referredUid") val referredUid: String? = null,
    @SerialName("referredName") val referredName: String? = null,
    @SerialName("name") val name: String? = null,
    @SerialName("photo") val photo: String? = null,
    @SerialName("status") val status: String = "",
    @SerialName("reason") val reason: String? = null,
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("invitedAt") val invitedAt: String? = null,
    @SerialName("qualifiedAt") val qualifiedAt: String? = null
) {
    val displayName: String get() = referredName ?: name ?: referredUid ?: "Invited friend"
    val displayDate: String get() = createdAt.ifBlank { invitedAt.orEmpty() }
}

@Serializable
data class ReferralRewardDto(
    @SerialName("granted") val granted: Boolean = false,
    @SerialName("grantedAt") val grantedAt: String? = null,
    @SerialName("expiresAt") val expiresAt: String? = null,
    @SerialName("seen") val seen: Boolean = false,
    @SerialName("active") val active: Boolean = false,
    @SerialName("days") val days: Int = 7
)

@Serializable
data class ReferralStatsResponse(
    @SerialName("referralCode") val referralCode: String? = null,
    @SerialName("code") val code: String? = null,
    @SerialName("referredBy") val referredBy: String? = null,
    @SerialName("totalInvites") val totalInvites: Int = 0,
    @SerialName("qualifiedInvites") val qualifiedInvites: Int = 0,
    @SerialName("qualified") val qualified: Int = 0,
    @SerialName("pendingInvites") val pendingInvites: Int = 0,
    @SerialName("pending") val pending: Int = 0,
    @SerialName("invites") val invites: List<ReferralInviteRow> = emptyList()
) {
    val effectiveCode: String? get() = referralCode ?: code
    val effectiveQualified: Int get() = if (qualifiedInvites > 0) qualifiedInvites else qualified
    val effectivePending: Int get() = if (pendingInvites > 0) pendingInvites else pending
}

@Serializable
data class ReferralProgramResponse(
    @SerialName("enabled") val enabled: Boolean = true,
    @SerialName("eligible") val eligible: Boolean = true,
    @SerialName("code") val code: String? = null,
    @SerialName("referralCode") val referralCode: String? = null,
    @SerialName("threshold") val threshold: Int = 2,
    @SerialName("requiredInvites") val requiredInvites: Int = 2,
    @SerialName("qualified") val qualified: Int = 0,
    @SerialName("qualifiedCount") val qualifiedCount: Int = 0,
    @SerialName("pending") val pending: Int = 0,
    @SerialName("review") val review: Int = 0,
    @SerialName("remaining") val remaining: Int = 2,
    @SerialName("invites") val invites: List<ReferralInviteRow> = emptyList(),
    @SerialName("reward") val reward: ReferralRewardDto? = null,
    @SerialName("trialActive") val trialActive: Boolean = false,
    @SerialName("trialExpiresAt") val trialExpiresAt: String? = null,
    @SerialName("trialDays") val trialDays: Int = 7,
    @SerialName("needsCelebration") val needsCelebration: Boolean = false
) {
    val isEligible: Boolean get() = enabled && eligible
    val effectiveCode: String? get() = code ?: referralCode
    val effectiveRequiredInvites: Int get() = if (threshold > 0) threshold else requiredInvites
    val effectiveQualifiedCount: Int get() = maxOf(qualified, qualifiedCount)
    val isTrialActive: Boolean get() = trialActive || reward?.active == true
    val effectiveTrialExpiresAt: String? get() = trialExpiresAt ?: reward?.expiresAt
    val effectiveTrialDays: Int get() = reward?.days?.takeIf { it > 0 } ?: trialDays
    val shouldCelebrate: Boolean get() = needsCelebration || (reward?.granted == true && reward.active && !reward.seen)
}

@Serializable
data class ApplyReferralRequest(
    @SerialName("code") val code: String
)

@Serializable
data class ReportRequest(
    @SerialName("targetUid") val targetUid: String,
    @SerialName("reason") val reason: String,
    @SerialName("details") val details: String? = null
)

@Serializable
data class AppealRequest(
    @SerialName("reason") val reason: String,
    @SerialName("details") val details: String? = null
)

@Serializable
data class FeedbackRequest(
    @SerialName("category") val category: String = "general",
    @SerialName("message") val message: String,
    @SerialName("rating") val rating: Int? = null,
    @SerialName("screenshotUrl") val screenshotUrl: String? = null,
    @SerialName("comment") val comment: String = message,
    @SerialName("wouldRecommend") val wouldRecommend: Boolean = (rating ?: 5) >= 4
)

@Serializable
data class CompatibilityFeedbackRequest(
    @SerialName("targetUid") val targetUid: String,
    @SerialName("matchId") val matchId: String? = null,
    @SerialName("rating") val rating: Int,
    @SerialName("reasons") val reasons: List<String> = emptyList(),
    @SerialName("notes") val notes: String? = null,
    @SerialName("feedback") val feedback: String = if (rating >= 3) "useful" else "not_useful",
    @SerialName("reasonCode") val reasonCode: String? = reasons.firstOrNull()
)

@Serializable
data class BlockRequest(
    @SerialName("targetUid") val targetUid: String
)

@Serializable
data class BlockedUser(
    @SerialName("uid") val uid: String = "",
    @SerialName("fullName") val fullName: String = "",
    @SerialName("photo") val photo: String? = null,
    @SerialName("blockedAt") val blockedAt: String = ""
)

@Serializable
data class DeleteAccountProofRequest(
    @SerialName("proof") val proof: String
)
