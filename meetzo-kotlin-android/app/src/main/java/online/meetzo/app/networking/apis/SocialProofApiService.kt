package online.meetzo.app.networking.apis

import kotlinx.serialization.json.JsonElement

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.*

interface SocialProofApiService {

    @GET("api/social-proof/badges")
    suspend fun getVerificationStatus(@Query("uid") targetUid: String? = null): Response<VerificationStatusResponse>

    @POST("api/social-proof/verify")
    suspend fun requestVerification(@Body request: VerificationRequest): Response<VerificationRequestResponse>

    @GET("api/social-proof/links")
    suspend fun getSocialLinks(): Response<SocialLinksResponse>

    @POST("api/social-proof/links")
    suspend fun addSocialLink(@Body request: AddSocialLinkRequest): Response<SocialLinkResponse>

    @POST("api/social-proof/links/{linkId}/verify")
    suspend fun verifySocialLink(@Path("linkId") linkId: String, @Body request: VerifyLinkRequest): Response<VerifyLinkResponse>

    @DELETE("api/social-proof/links/{linkId}")
    suspend fun removeSocialLink(@Path("linkId") linkId: String): Response<EmptyResponse>

    @PUT("api/social-proof/links/reorder")
    suspend fun reorderSocialLinks(@Body request: ReorderLinksRequest): Response<EmptyResponse>

    @GET("api/social-proof/trust-score")
    suspend fun getTrustScore(@Query("uid") targetUid: String? = null): Response<TrustScoreResponse>

    @GET("api/social-proof/endorsements")
    suspend fun getEndorsements(@Query("uid") targetUid: String? = null): Response<EndorsementsResponse>

    @POST("api/social-proof/endorsements")
    suspend fun giveEndorsement(@Body request: GiveEndorsementRequest): Response<EndorsementResponse>

    @DELETE("api/social-proof/endorsements/{endorsementId}")
    suspend fun withdrawEndorsement(@Path("endorsementId") endorsementId: String): Response<EmptyResponse>

    @Serializable
    data class VerificationStatusResponse(
        val userId: String,
        val badges: BadgesData,
        val socialLinks: SocialLinksData,
        val trustScore: TrustScore,
        val endorsements: List<Endorsement>,
        val summary: SummaryData
    )

    @Serializable
    data class BadgesData(
        val verified: List<VerificationBadge>,
        val pending: List<VerificationBadge>,
        val all: List<VerificationBadge>
    )

    @Serializable
    data class SocialLinksData(
        val verified: List<SocialLink>,
        val all: List<SocialLink>
    )

    @Serializable
    data class SummaryData(
        val verifiedBadgeCount: Int,
        val verifiedSocialLinkCount: Int,
        val endorsementCount: Int,
        val trustTier: String,
        val trustScore: Int
    )

    @Serializable
    data class VerificationRequest(
        val type: String,
        val provider: String,
        val data: Map<String, JsonElement>
    )

    @Serializable
    data class VerificationRequestResponse(
        val requestId: String = "",
        val badgeId: String = "",
        val status: String = ""
    )

    @Serializable
    data class VerificationBadge(
        val id: String = "",
        val userId: String = "",
        val type: String = "",
        val status: String = "",
        val provider: String = "",
        val providerReference: String? = null,
        val metadata: Map<String, JsonElement> = emptyMap(),
        val verifiedAt: String? = null,
        val expiresAt: String? = null,
        val createdAt: String = "",
        val updatedAt: String = ""
    )

    @Serializable
    data class SocialLinksResponse(
        val links: List<SocialLink> = emptyList()
    )

    @Serializable
    data class SocialLinkResponse(
        val linkId: String = "",
        val platform: String = "",
        val username: String = "",
        val url: String = "",
        val verified: Boolean = false
    )

    @Serializable
    data class AddSocialLinkRequest(
        val platform: String,
        val username: String,
        val url: String? = null
    )

    @Serializable
    data class VerifyLinkRequest(
        val method: String,
        val proof: String? = null
    )

    @Serializable
    data class VerifyLinkResponse(
        val verified: Boolean = false,
        val method: String = ""
    )

    @Serializable
    data class ReorderLinksRequest(
        val linkIds: List<String>
    )

    @Serializable
    data class SocialLink(
        val id: String = "",
        val userId: String = "",
        val platform: String = "",
        val username: String = "",
        val url: String = "",
        val verified: Boolean = false,
        val verificationMethod: String? = null,
        val verifiedAt: String? = null,
        val displayOrder: Int = 0,
        val createdAt: String = ""
    )

    @Serializable
    data class TrustScoreResponse(
        val trustScore: TrustScore = TrustScore()
    )

    @Serializable
    data class TrustScore(
        val userId: String = "",
        val overallScore: Int = 0,
        val breakdown: TrustBreakdown = TrustBreakdown(),
        val tier: String = "",
        val lastCalculated: String = "",
        val details: TrustDetails = TrustDetails()
    )

    @Serializable
    data class TrustBreakdown(
        val profileCompleteness: Int = 0,
        val verificationBadges: Int = 0,
        val socialLinks: Int = 0,
        val accountAge: Int = 0,
        val activityLevel: Int = 0,
        val positiveInteractions: Int = 0,
        val reportHistory: Int = 0,
        val responseRate: Int = 0
    )

    @Serializable
    data class TrustDetails(
        val badgeCount: Int = 0,
        val verifiedBadgeCount: Int = 0,
        val socialLinkCount: Int = 0,
        val verifiedSocialLinkCount: Int = 0,
        val accountAgeDays: Int = 0,
        val recentActivityCount: Int = 0,
        val endorsementCount: Int = 0,
        val reportCount: Int = 0,
        val responseRate: Int = 0
    )

    @Serializable
    data class EndorsementsResponse(
        val endorsements: List<Endorsement> = emptyList()
    )

    @Serializable
    data class Endorsement(
        val id: String = "",
        val fromUserId: String = "",
        val toUserId: String = "",
        val type: String = "",
        val message: String? = null,
        val isPublic: Boolean = true,
        val status: String = "",
        val createdAt: String = "",
        val fromName: String? = null,
        val fromPhotos: List<String>? = null
    )

    @Serializable
    data class GiveEndorsementRequest(
        val toUserId: String,
        val type: String,
        val message: String? = null,
        val isPublic: Boolean? = null
    )

    @Serializable
    data class EndorsementResponse(
        val endorsementId: String = "",
        val type: String = "",
        val message: String? = null,
        val isPublic: Boolean = true
    )

    @Serializable
    data class EmptyResponse(
        val ok: Boolean = true
    )
}
