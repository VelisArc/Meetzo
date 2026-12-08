package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Gamification & Loyalty Program API endpoints matching
 * `meetzo-server/src/server/gamification.ts` & `loyaltyProgram.ts`.
 */
interface GamificationApiService {

    @GET("api/gamification/dashboard")
    @Headers("Content-Type: application/json")
    suspend fun getDashboard(): Response<GamificationDashboardResponse>

    @GET("api/gamification/achievements")
    @Headers("Content-Type: application/json")
    suspend fun getAchievements(): Response<AchievementsResponse>

    @GET("api/gamification/achievements/user")
    @Headers("Content-Type: application/json")
    suspend fun getUserAchievements(): Response<AchievementsResponse>

    @GET("api/gamification/challenges")
    @Headers("Content-Type: application/json")
    suspend fun getChallenges(): Response<ChallengesResponse>

    @POST("api/gamification/challenges/{challengeId}/claim")
    @Headers("Content-Type: application/json")
    suspend fun claimChallenge(@Path("challengeId") challengeId: String): Response<ClaimRewardResponse>

    @GET("api/gamification/streaks")
    @Headers("Content-Type: application/json")
    suspend fun getStreaks(): Response<StreaksResponse>

    @POST("api/gamification/streaks/update")
    @Headers("Content-Type: application/json")
    suspend fun updateStreak(@Body request: UpdateStreakRequest): Response<StreaksResponse>

    @GET("api/gamification/badges")
    @Headers("Content-Type: application/json")
    suspend fun getBadges(): Response<BadgesResponse>

    @PUT("api/gamification/badges/display")
    @Headers("Content-Type: application/json")
    suspend fun updateDisplayBadges(@Body request: DisplayBadgesRequest): Response<OkResponse>

    @GET("api/gamification/wallet")
    @Headers("Content-Type: application/json")
    suspend fun getWallet(): Response<WalletResponse>

    @POST("api/gamification/wallet/daily-bonus")
    @Headers("Content-Type: application/json")
    suspend fun claimDailyBonus(): Response<DailyBonusResponse>

    @GET("api/gamification/shop")
    @Headers("Content-Type: application/json")
    suspend fun getShop(): Response<ShopResponse>

    @POST("api/gamification/shop/purchase")
    @Headers("Content-Type: application/json")
    suspend fun purchaseShopItem(@Body request: ShopPurchaseRequest): Response<OkResponse>

    @GET("api/gamification/leaderboards")
    @Headers("Content-Type: application/json")
    suspend fun getLeaderboards(@Query("period") period: String = "weekly"): Response<LeaderboardsResponse>

    @GET("api/gamification/rewards")
    @Headers("Content-Type: application/json")
    suspend fun getRewards(): Response<RewardsResponse>

    @POST("api/gamification/rewards/{rewardId}/claim")
    @Headers("Content-Type: application/json")
    suspend fun claimReward(@Path("rewardId") rewardId: String): Response<ClaimRewardResponse>

    @GET("api/gamification/season")
    @Headers("Content-Type: application/json")
    suspend fun getSeason(): Response<SeasonResponse>

    // Loyalty Program
    @GET("api/loyalty/status")
    @Headers("Content-Type: application/json")
    suspend fun getLoyaltyStatus(): Response<LoyaltyStatusResponse>

    @GET("api/loyalty/transactions")
    @Headers("Content-Type: application/json")
    suspend fun getLoyaltyTransactions(): Response<LoyaltyTransactionsResponse>

    @POST("api/loyalty/daily-login")
    @Headers("Content-Type: application/json")
    suspend fun claimLoyaltyDailyLogin(): Response<LoyaltyDailyLoginResponse>

    @POST("api/loyalty/achievements")
    @Headers("Content-Type: application/json")
    suspend fun unlockLoyaltyAchievement(@Body request: LoyaltyAchievementRequest): Response<OkResponse>

    @POST("api/loyalty/anniversary-gift")
    @Headers("Content-Type: application/json")
    suspend fun claimAnniversaryGift(): Response<OkResponse>
}

@Serializable
data class GamificationDashboardResponse(
    @SerialName("level") val level: Int = 1,
    @SerialName("xp") val xp: Int = 0,
    @SerialName("nextLevelXp") val nextLevelXp: Int = 100,
    @SerialName("coins") val coins: Int = 0,
    @SerialName("gems") val gems: Int = 0,
    @SerialName("streak") val streak: Int = 0,
    @SerialName("rank") val rank: Int? = null,
    @SerialName("stats") val stats: Map<String, JsonElement> = emptyMap()
)


@Serializable
data class AchievementDto(
    @SerialName("id") val id: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("icon") val icon: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("tier") val tier: Int = 1,
    @SerialName("maxTier") val maxTier: Int = 1,
    @SerialName("xpReward") val xpReward: Int = 0,
    @SerialName("coinReward") val coinReward: Int = 0,
    @SerialName("isActive") val isActive: Boolean = true,
    @SerialName("earnedAt") val earnedAt: String? = null
)

@Serializable
data class AchievementsResponse(
    @SerialName("achievements") val achievements: List<AchievementDto> = emptyList()
)

@Serializable
data class ChallengeDto(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("type") val type: String = "daily",
    @SerialName("progress") val progress: Int = 0,
    @SerialName("target") val target: Int = 1,
    @SerialName("completed") val completed: Boolean = false,
    @SerialName("claimed") val claimed: Boolean = false,
    @SerialName("xpReward") val xpReward: Int = 0,
    @SerialName("coinReward") val coinReward: Int = 0
)

@Serializable
data class ChallengesResponse(
    @SerialName("challenges") val challenges: List<ChallengeDto> = emptyList()
)

@Serializable
data class ClaimRewardResponse(
    @SerialName("ok") val ok: Boolean = true,
    @SerialName("rewards") val rewards: Map<String, JsonElement> = emptyMap()
)

@Serializable
data class StreaksResponse(
    @SerialName("streaks") val streaks: Map<String, Int> = emptyMap(),
    @SerialName("currentStreak") val currentStreak: Int = 0,
    @SerialName("longestStreak") val longestStreak: Int = 0
)

@Serializable
data class UpdateStreakRequest(
    @SerialName("type") val type: String
)

@Serializable
data class BadgeDto(
    @SerialName("id") val id: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("icon") val icon: String = "",
    @SerialName("unlocked") val unlocked: Boolean = false,
    @SerialName("displayed") val displayed: Boolean = false
)

@Serializable
data class BadgesResponse(
    @SerialName("badges") val badges: List<BadgeDto> = emptyList()
)

@Serializable
data class DisplayBadgesRequest(
    @SerialName("badgeIds") val badgeIds: List<String>
)

@Serializable
data class WalletResponse(
    @SerialName("coins") val coins: Int = 0,
    @SerialName("gems") val gems: Int = 0,
    @SerialName("dailyBonusClaimed") val dailyBonusClaimed: Boolean = false
)

@Serializable
data class DailyBonusResponse(
    @SerialName("bonus") val bonus: Int = 0,
    @SerialName("streak") val streak: Int = 0,
    @SerialName("baseBonus") val baseBonus: Int = 0,
    @SerialName("streakBonus") val streakBonus: Int = 0
)

@Serializable
data class ShopItemDto(
    @SerialName("id") val id: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("priceCoins") val priceCoins: Int = 0,
    @SerialName("priceGems") val priceGems: Int = 0,
    @SerialName("category") val category: String = ""
)

@Serializable
data class ShopResponse(
    @SerialName("items") val items: List<ShopItemDto> = emptyList()
)

@Serializable
data class ShopPurchaseRequest(
    @SerialName("itemId") val itemId: String,
    @SerialName("quantity") val quantity: Int = 1,
    @SerialName("currency") val currency: String = "coins"
)


@Serializable
data class LeaderboardEntryDto(
    @SerialName("rank") val rank: Int = 0,
    @SerialName("uid") val uid: String = "",
    @SerialName("full_name") val fullName: String = "",
    @SerialName("score") val score: Int = 0,
    @SerialName("level") val level: Int = 0,
    @SerialName("total_xp") val totalXp: Int = 0,
    @SerialName("verified") val verified: String? = null
)

@Serializable
data class LeaderboardsResponse(
    @SerialName("leaderboards") val leaderboards: Map<String, List<LeaderboardEntryDto>> = emptyMap(),
    @SerialName("entries") val entries: List<LeaderboardEntryDto> = emptyList()
)

@Serializable
data class RewardDto(
    @SerialName("id") val id: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("claimed") val claimed: Boolean = false
)

@Serializable
data class RewardsResponse(
    @SerialName("rewards") val rewards: List<RewardDto> = emptyList()
)

@Serializable
data class SeasonResponse(
    @SerialName("id") val id: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("tier") val tier: Int = 1,
    @SerialName("xp") val xp: Int = 0,
    @SerialName("hasPass") val hasPass: Boolean = false
)

@Serializable
data class LoyaltyStatusResponse(
    @SerialName("uid") val uid: String = "",
    @SerialName("points") val points: Int = 0,
    @SerialName("tier") val tier: String = "bronze",
    @SerialName("tierProgress") val tierProgress: Int = 0,
    @SerialName("nextTierPoints") val nextTierPoints: Int = 0,
    @SerialName("totalLifetimePoints") val totalLifetimePoints: Int = 0,
    @SerialName("anniversaryStreak") val anniversaryStreak: Int = 0,
    @SerialName("monthlyEarnings") val monthlyEarnings: Int = 0,
    @SerialName("features") val features: List<String> = emptyList(),
    @SerialName("nextTierName") val nextTierName: String = ""
)

@Serializable
data class LoyaltyTransactionDto(
    @SerialName("id") val id: String = "",
    @SerialName("amount") val amount: Int = 0,
    @SerialName("type") val type: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class LoyaltyTransactionsResponse(
    @SerialName("transactions") val transactions: List<LoyaltyTransactionDto> = emptyList()
)

@Serializable
data class LoyaltyDailyLoginResponse(
    @SerialName("ok") val ok: Boolean = true,
    @SerialName("pointsAwarded") val pointsAwarded: Int = 0,
    @SerialName("streak") val streak: Int = 0
)

@Serializable
data class LoyaltyAchievementRequest(
    @SerialName("achievementId") val achievementId: String
)
