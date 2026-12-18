package online.meetzo.app.networking.apis

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNames
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.intOrNull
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
    suspend fun claimReward(@Path("rewardId") rewardId: String, @Body request: CatalogClaimRequest): Response<ClaimRewardResponse>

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
data class DashboardWalletDto(
    @SerialName("coins") val coins: Int = 0,
    @SerialName("dailyBonusStreak") val dailyBonusStreak: Int = 0,
    @SerialName("dailyBonusClaimed") val dailyBonusClaimed: Boolean = false
)

@Serializable
data class LeaderboardBlockDto(
    @SerialName("name") val name: String = "",
    @SerialName("entries") val entries: List<LeaderboardEntryDto> = emptyList(),
    @SerialName("userRank") val userRank: LeaderboardEntryDto? = null
)

@Serializable
data class GamificationDashboardResponse(
    @SerialName("level") val level: Int = 1,
    @SerialName("xp") val xp: Int = 0,
    @SerialName("nextLevelXp") val nextLevelXp: Int = 1000,
    @SerialName("coins") val coins: Int = 0,
    @SerialName("streak") val streak: Int = 0,
    @SerialName("rank") val rank: Int? = null,
    @SerialName("wallet") val wallet: DashboardWalletDto? = null,
    @SerialName("streaks") val streaks: Map<String, JsonElement> = emptyMap(),
    @SerialName("challenges") val challenges: List<ChallengeDto> = emptyList(),
    @SerialName("achievements") val achievements: List<AchievementDto> = emptyList(),
    @SerialName("leaderboard") val leaderboard: LeaderboardBlockDto? = null,
    @SerialName("shopItems") val shopItems: List<ShopItemDto> = emptyList(),
    @SerialName("stats") val stats: Map<String, JsonElement> = emptyMap()
) {
    private fun streakInt(key: String, fallback: Int): Int {
        val el = streaks[key] as? JsonPrimitive ?: return fallback
        return el.intOrNull ?: fallback
    }

    val effectiveLevel: Int get() = streakInt("level", level).coerceAtLeast(1)
    val effectiveXp: Int get() = streakInt("total_xp", xp).coerceAtLeast(0)
    val effectiveNextLevelXp: Int get() = streakInt("xp_to_next_level", nextLevelXp).coerceAtLeast(100)
    val effectiveCoins: Int get() = wallet?.coins ?: coins
    val effectiveSpendableXp: Int get() = streakInt("spendable_xp", effectiveXp).coerceAtLeast(0)
    val effectiveStreak: Int get() = wallet?.dailyBonusStreak ?: streak
    val effectiveDailyClaimed: Boolean get() = wallet?.dailyBonusClaimed ?: false
}

@OptIn(ExperimentalSerializationApi::class)
@Serializable
data class AchievementDto(
    @SerialName("id") val id: String = "",
    @SerialName("key") val key: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("icon") val icon: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("tier") val tierRaw: JsonElement? = null,
    @SerialName("maxTier") val maxTier: Int = 1,
    @SerialName("xpReward") val xpReward: Int = 0,
    @SerialName("xp_reward") val xpRewardSnake: Int = 0,
    @SerialName("coinReward") val coinReward: Int = 0,
    @SerialName("coin_reward") val coinRewardSnake: Int = 0,
    @JsonNames("is_active") @SerialName("isActive") @Serializable(with = FlexibleBoolSerializer::class) val isActive: Boolean = true,
    @SerialName("earnedAt") val earnedAt: String? = null,
    @SerialName("earned_at") val earnedAtSnake: String? = null,
    @SerialName("earned") val earnedObj: JsonElement? = null
) {
    val tier: String get() = (tierRaw as? JsonPrimitive)?.content?.ifBlank { "bronze" } ?: "bronze"
    val resolvedXpReward: Int get() = if (xpReward > 0) xpReward else xpRewardSnake
    val resolvedCoinReward: Int get() = if (coinReward > 0) coinReward else coinRewardSnake
    val resolvedEarnedAt: String?
        get() = earnedAt
            ?: earnedAtSnake
            ?: ((earnedObj as? JsonObject)?.get("earnedAt") as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }
}

@Serializable
data class AchievementsResponse(
    @SerialName("achievements") val achievements: List<AchievementDto> = emptyList()
)

@Serializable
data class ChallengeDto(
    @SerialName("id") val id: String = "",
    @SerialName("key") val key: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("type") val type: String = "daily",
    @SerialName("progress") val progressElement: JsonElement? = null,
    @SerialName("criteria") val criteria: Map<String, JsonElement> = emptyMap(),
    @SerialName("target") val target: Int = 1,
    @SerialName("completed") val completed: Boolean = false,
    @SerialName("claimed") val claimed: Boolean = false,
    @SerialName("max_completions") val maxCompletions: Int = 1,
    @SerialName("xpReward") val xpReward: Int = 0,
    @SerialName("xp_reward") val xpRewardSnake: Int = 0,
    @SerialName("coinReward") val coinReward: Int = 0,
    @SerialName("coin_reward") val coinRewardSnake: Int = 0
) {
    val displayTitle: String
        get() = title.ifBlank { name }.ifBlank {
            key.replace('_', ' ').replaceFirstChar { it.uppercase() }
        }
    val resolvedTarget: Int
        get() {
            val critCount = (criteria["count"] as? JsonPrimitive)?.intOrNull
            return (critCount ?: target).coerceAtLeast(1)
        }
    val resolvedProgress: Int
        get() = when (val el = progressElement) {
            is JsonPrimitive -> el.intOrNull ?: 0
            is JsonObject -> (el["progress"] as? JsonPrimitive)?.intOrNull ?: 0
            else -> 0
        }.coerceAtLeast(0)
    private val completions: Int
        get() = when (val el = progressElement) {
            is JsonObject -> (el["completions"] as? JsonPrimitive)?.intOrNull ?: 0
            else -> if (claimed) 1 else 0
        }
    val isClaimed: Boolean get() = claimed || completions >= maxCompletions.coerceAtLeast(1)
    val isCompleted: Boolean get() = completed || resolvedProgress >= resolvedTarget
    val resolvedXpReward: Int get() = if (xpReward > 0) xpReward else xpRewardSnake
    val resolvedCoinReward: Int get() = if (coinReward > 0) coinReward else coinRewardSnake
}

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
    @SerialName("streaks") val streaksRaw: JsonElement? = null,
    @SerialName("currentStreak") val currentStreak: Int = 0,
    @SerialName("longestStreak") val longestStreak: Int = 0
) {
    val streaks: Map<String, Int>
        get() = (streaksRaw as? JsonObject)?.mapNotNull { (k, v) ->
            val intVal = (v as? JsonPrimitive)?.intOrNull
            if (intVal != null) k to intVal else null
        }?.toMap().orEmpty()
}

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
    @SerialName("rarity") val rarity: String = "common",
    @SerialName("owned") val owned: Boolean = false,
    @SerialName("unlocked") val unlocked: Boolean = false,
    @SerialName("displayed") val displayed: Boolean = false,
    @SerialName("is_displayed") val isDisplayedSnake: Int = 0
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
data class WalletPayloadDto(
    @SerialName("coins_balance") val coinsBalance: Int = 0
)

@Serializable
data class WalletResponse(
    @SerialName("coins") val coinsDirect: Int = 0,
    @SerialName("dailyBonusClaimed") val dailyBonusClaimed: Boolean = false,
    @SerialName("wallet") val wallet: WalletPayloadDto? = null
) {
    val coins: Int get() = wallet?.coinsBalance ?: coinsDirect
}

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
    @SerialName("key") val key: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("icon") val icon: String = "",
    @SerialName("priceCoins") val priceCoins: Int = 0,
    @SerialName("coinPrice") val coinPrice: Int? = null,
    @SerialName("coin_price") val coinPriceSnake: Int? = null,
    @SerialName("category") val category: String = "",
    @SerialName("maxPerUser") val maxPerUser: Int? = null,
    @SerialName("purchasedQuantity") val purchasedQuantity: Int = 0,
    @SerialName("purchase") val purchaseObj: JsonElement? = null
) {
    val resolvedName: String
        get() = name.ifBlank {
            key.replace('_', ' ').replaceFirstChar { it.uppercase() }
        }
    val resolvedPriceCoins: Int get() = coinPrice ?: coinPriceSnake ?: priceCoins
    val resolvedPurchasedQuantity: Int
        get() = ((purchaseObj as? JsonObject)?.get("quantity") as? JsonPrimitive)?.intOrNull ?: purchasedQuantity
}

@Serializable
data class ShopResponse(
    @SerialName("items") val items: List<ShopItemDto> = emptyList()
)

@Serializable
data class ShopPurchaseRequest(
    @SerialName("itemId") val itemId: String,
    @SerialName("quantity") val quantity: Int = 1,
    @SerialName("currency") val currency: String = "coins",
    @SerialName("expectedPrice") val expectedPrice: Int
)

@Serializable
data class CatalogClaimRequest(val costXp: Int, val costCoins: Int)

@Serializable
data class LeaderboardEntryDto(
    @SerialName("rank") val rank: Int = 0,
    @SerialName("uid") val uid: String = "",
    @SerialName("full_name") val fullName: String = "",
    @SerialName("avatarUrl") val avatarUrlField: String? = null,
    @SerialName("photos") val photosRaw: JsonElement? = null,
    @SerialName("score") val score: Int = 0,
    @SerialName("level") val level: Int = 0,
    @SerialName("total_xp") val totalXp: Int = 0,
    @SerialName("verified") val verified: String? = null
) {
    val avatarUrl: String?
        get() {
            if (!avatarUrlField.isNullOrBlank()) return avatarUrlField
            return when (val el = photosRaw) {
                is JsonArray -> (el.firstOrNull() as? JsonPrimitive)?.content?.takeIf { it.isNotBlank() }
                is JsonPrimitive -> {
                    val raw = el.content.trim()
                    if (raw.startsWith("[")) {
                        val match = Regex("\"([^\"]+)\"").find(raw)
                        match?.groupValues?.getOrNull(1)
                    } else raw.takeIf { it.startsWith("http") || it.startsWith("/") }
                }
                else -> null
            }
        }
}

@Serializable
data class LeaderboardsResponse(
    @SerialName("leaderboards") val leaderboards: List<LeaderboardBlockDto> = emptyList(),
    @SerialName("entries") val entries: List<LeaderboardEntryDto> = emptyList()
)

@Serializable
data class RewardDto(
    @SerialName("id") val id: String = "",
    @SerialName("type") val type: String = "",
    @SerialName("title") val title: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("description") val description: String = "",
    @SerialName("cost_xp") val costXp: Int = 0,
    @SerialName("cost_coins") val costCoins: Int = 0,
    @SerialName("claimed") val claimed: Boolean = false,
    @SerialName("claimedCount") val claimedCount: Int = 0,
    @SerialName("maxPerUser") val maxPerUser: Int? = null,
    @SerialName("remainingStock") val remainingStock: Int? = null
) {
    val resolvedName: String get() = name.ifBlank { title }
}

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
    @SerialName("tierProgress") val tierProgress: Float = 0f,
    @SerialName("nextTierPoints") val nextTierPoints: Int = 0,
    @SerialName("totalLifetimePoints") val totalLifetimePoints: Int = 0,
    @SerialName("anniversaryStreak") val anniversaryStreak: Int = 0,
    @SerialName("dailyLoginClaimed") val dailyLoginClaimed: Boolean = false,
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
    @SerialName("reward") val reward: Int = 0,
    @SerialName("streak") val streak: Int = 0,
    @SerialName("alreadyLoggedIn") val alreadyLoggedIn: Boolean = false
) {
    val resolvedReward: Int get() = if (reward > 0) reward else pointsAwarded
}

@Serializable
data class LoyaltyAchievementRequest(
    @SerialName("achievement") val achievementId: String
)
