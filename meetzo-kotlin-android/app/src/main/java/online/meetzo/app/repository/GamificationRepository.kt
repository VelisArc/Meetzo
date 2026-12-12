package online.meetzo.app.repository

import online.meetzo.app.networking.apis.*
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for Gamification (dashboard, challenges, achievements, badges, wallet, shop,
 * leaderboards, rewards) and Loyalty Program (status, transactions, daily login, anniversary).
 */
@Singleton
class GamificationRepository @Inject constructor() : BaseRepository() {

    private val api: GamificationApiService = apiClient.gamificationApi()

    suspend fun getDashboard(): Result<GamificationDashboardResponse> =
        safeApiCall("Failed to load gamification dashboard") { api.getDashboard() }

    suspend fun getChallenges(): Result<List<ChallengeDto>> =
        safeApiCall("Failed to load challenges") { api.getChallenges() }.map { it.challenges }

    suspend fun claimChallenge(challengeId: String): Result<ClaimRewardResponse> =
        safeApiCall("Failed to claim challenge") { api.claimChallenge(challengeId) }

    suspend fun getAchievements(): Result<List<AchievementDto>> =
        safeApiCall("Failed to load achievements") { api.getUserAchievements() }.map { it.achievements }

    suspend fun getBadges(): Result<List<BadgeDto>> =
        safeApiCall("Failed to load badges") { api.getBadges() }.map { it.badges }

    suspend fun updateDisplayBadges(badgeIds: List<String>): Result<Unit> =
        safeUnitCall("Failed to update badges") { api.updateDisplayBadges(DisplayBadgesRequest(badgeIds)) }

    suspend fun getWallet(): Result<WalletResponse> =
        safeApiCall("Failed to load wallet") { api.getWallet() }

    suspend fun claimDailyBonus(): Result<DailyBonusResponse> =
        safeApiCall("Failed to claim daily bonus") { api.claimDailyBonus() }

    suspend fun getShop(): Result<List<ShopItemDto>> =
        safeApiCall("Failed to load shop") { api.getShop() }.map { it.items }

    suspend fun purchaseShopItem(itemId: String, price: Int): Result<Unit> =
        safeUnitCall("Purchase failed") { api.purchaseShopItem(ShopPurchaseRequest(itemId, expectedPrice = price)) }

    suspend fun getLeaderboards(period: String = "weekly"): Result<LeaderboardsResponse> =
        safeApiCall("Failed to load leaderboards") { api.getLeaderboards(period) }

    suspend fun getRewards(): Result<List<RewardDto>> =
        safeApiCall("Failed to load rewards") { api.getRewards() }.map { it.rewards }

    suspend fun claimReward(reward: RewardDto): Result<ClaimRewardResponse> =
        safeApiCall("Failed to claim reward") { api.claimReward(reward.id, CatalogClaimRequest(reward.costXp, reward.costCoins)) }

    // Loyalty
    suspend fun getLoyaltyStatus(): Result<LoyaltyStatusResponse> =
        safeApiCall("Failed to load loyalty status") { api.getLoyaltyStatus() }

    suspend fun getLoyaltyTransactions(): Result<List<LoyaltyTransactionDto>> =
        safeApiCall("Failed to load loyalty transactions") { api.getLoyaltyTransactions() }
            .map { it.transactions }

    suspend fun claimLoyaltyDailyLogin(): Result<LoyaltyDailyLoginResponse> =
        safeApiCall("Failed to claim daily login") { api.claimLoyaltyDailyLogin() }

    suspend fun claimAnniversaryGift(): Result<Unit> =
        safeUnitCall("Failed to claim anniversary gift") { api.claimAnniversaryGift() }
}
