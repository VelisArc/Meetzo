package online.meetzo.app.networking.apis

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import retrofit2.Retrofit
import retrofit2.http.*

/**
 * Virtual Economy API Service for Android app
 * 
 * Provides endpoints for:
 * - Multi-currency system (Coins, Gems, Hearts, Stars, Tokens)
 * - Balance management and transaction history
 * - Currency transfers and conversions
 * - Virtual item shop and purchases
 * - Inventory management
 * - Gift sending and receiving
 * - Subscription tiers
 * - Reward campaigns
 */


@Serializable
data class UserCurrencyBalanceDto(
    val uid: String,
    val currencyId: String,
    val balance: Long,
    val lifetimeEarned: Long,
    val lifetimeSpent: Long,
    val lastUpdated: String,
)

// Moved from AdvancedApiApiService.kt (deleted as dead code): this DTO is
// the return type of getCurrencies() below, so it must live with its user.
@Serializable
data class VirtualCurrencyDto(
    val id: String = "",
    val name: String = "",
    val symbol: String = "",
    val balance: Long = 0L,
    val type: String = "virtual",
    val source: String = "system"
)

@Serializable
data class CurrencyTransactionDto(
    val id: String,
    val uid: String,
    val currencyId: String,
    val amount: Long,
    val type: String, // "earn" | "spend" | "transfer_in" | "transfer_out" | "gift" | "refund" | "bonus" | "purchase" | "conversion" | "reward" | "subscription" | "event" | "admin"
    val status: String, // "pending" | "completed" | "failed" | "reversed" | "cancelled"
    val referenceId: String? = null,
    val referenceType: String? = null,
    val description: String,
    val metadata: JsonObject = JsonObject(emptyMap()),
    val balanceBefore: Long,
    val balanceAfter: Long,
    val relatedUid: String? = null,
    val idempotencyKey: String? = null,
    val createdAt: String,
    val completedAt: String? = null,
    val reversedAt: String? = null,
    val reversedReason: String? = null,
)

@Serializable
data class TransferRequest(
    val toUid: String,
    val currencyId: String,
    val amount: Long,
    val description: String? = null,
    val metadata: JsonObject = JsonObject(emptyMap()),
)

@Serializable
data class ConvertRequest(
    val fromCurrencyId: String,
    val toCurrencyId: String,
    val amount: Long,
)

@Serializable
data class VirtualItemDto(
    val id: String,
    val sku: String,
    val name: String,
    val description: String,
    val category: String, // "gift" | "badge" | "theme" | "effect" | "boost" | "consumable" | "collectible" | "subscription" | "service"
    val subcategory: String? = null,
    val currencyId: String,
    val price: Long,
    val originalPrice: Long? = null,
    val saleEndsAt: String? = null,
    val inventory: Int,
    val maxPerUser: Int? = null,
    val metadata: JsonObject = JsonObject(emptyMap()),
    val requirements: List<ItemRequirementDto> = emptyList(),
    val tags: List<String> = emptyList(),
    val isActive: Boolean,
    val isLimited: Boolean,
    val limitedQuantity: Int? = null,
    val limitedSold: Int? = null,
    val displayOrder: Int,
    val iconUrl: String? = null,
    val previewUrl: String? = null,
    val createdAt: String,
    val updatedAt: String,
)

@Serializable
data class ItemRequirementDto(
    val type: String, // "level" | "currency" | "item" | "subscription" | "achievement" | "verified"
    val value: JsonElement,
    val operator: String, // ">=" | ">" | "<=" | "<" | "==" | "!="
)

@Serializable
data class PurchaseRequest(
    val itemId: String,
    val quantity: Int = 1,
    val currencyId: String? = null,
    val metadata: JsonObject = JsonObject(emptyMap()),
)

@Serializable
data class UserInventoryDto(
    val id: String,
    val uid: String,
    val itemId: String,
    val quantity: Int,
    val acquiredAt: String,
    val acquiredVia: String, // "purchase" | "gift" | "reward" | "event" | "crafting" | "admin"
    val referenceId: String? = null,
    val metadata: JsonObject = JsonObject(emptyMap()),
    val isActive: Boolean,
    val expiresAt: String? = null,
    val usedAt: String? = null,
    val item: VirtualItemDto,
)


@Serializable
data class GiftUserDto(
    val uid: String,
    val displayName: String,
    val photoUrl: String? = null,
)


@Serializable
data class OpenGiftRequest(
    val giftId: String,
)

@Serializable
data class SubscriptionTierDto(
    val id: String,
    val code: String, // "FREE", "PREMIUM", "VIP", "ELITE"
    val name: String,
    val description: String,
    val priceMonthly: Long,
    val priceYearly: Long? = null,
    val currencyAllowances: List<CurrencyAllowanceDto>,
    val features: List<String> = emptyList(),
    val limits: SubscriptionLimitsDto,
    val badgeIcon: String? = null,
    val badgeColor: String? = null,
    val displayOrder: Int,
    val isActive: Boolean,
    val createdAt: String,
    val updatedAt: String,
)

@Serializable
data class CurrencyAllowanceDto(
    val currencyId: String,
    val amount: Long,
    val period: String, // "daily" | "weekly" | "monthly" | "yearly" | "one_time"
    val rollover: Boolean,
)

@Serializable
data class SubscriptionLimitsDto(
    val dailyLikes: Int? = null,
    val dailySuperLikes: Int? = null,
    val dailyMessages: Int? = null,
    val profileBoostsPerMonth: Int? = null,
    val incognitoMode: Boolean = false,
    val advancedFilters: Boolean = false,
    val readReceipts: Boolean = false,
    val seeWhoLikedYou: Boolean = false,
    val unlimitedRewinds: Boolean = false,
    val prioritySupport: Boolean = false,
    val customProfileUrl: Boolean = false,
    val videoCalls: Boolean = false,
    val maxVideoCallDuration: Int? = null,
    val maxChatHistoryDays: Int? = null,
)

@Serializable
data class UserSubscriptionDto(
    val id: String,
    val uid: String,
    val tierId: String,
    val status: String, // "active" | "cancelled" | "expired" | "past_due" | "trial" | "grace_period"
    val billingCycle: String, // "monthly" | "yearly"
    val currentPeriodStart: String,
    val currentPeriodEnd: String,
    val cancelAtPeriodEnd: Boolean,
    val cancelledAt: String? = null,
    val trialEndsAt: String? = null,
    val paymentMethodId: String? = null,
    val externalSubscriptionId: String? = null,
    val metadata: JsonObject = JsonObject(emptyMap()),
    val createdAt: String,
    val updatedAt: String,
)

interface VirtualEconomyApiService {
    // Currencies
    @GET("api/economy/currencies")
    suspend fun getCurrencies(): List<VirtualCurrencyDto>

    @GET("api/economy/balances")
    suspend fun getBalances(): List<UserCurrencyBalanceDto>

    @GET("api/economy/balances/{currencyId}")
    suspend fun getBalance(
        @Path("currencyId") currencyId: String
    ): UserCurrencyBalanceDto?

    @GET("api/economy/transactions")
    suspend fun getTransactions(
        @Query("currencyId") currencyId: String? = null,
        @Query("type") type: String? = null,
        @Query("limit") limit: Int = 50,
        @Query("offset") offset: Int = 0
    ): List<CurrencyTransactionDto>

    // Transfers & Conversions
    @POST("api/economy/transfer")
    suspend fun transferCurrency(
        @Body request: TransferRequest
    ): JsonObject

    @POST("api/economy/convert")
    suspend fun convertCurrency(
        @Body request: ConvertRequest
    ): JsonObject

    // Shop
    @GET("api/economy/shop")
    suspend fun getShopItems(
        @Query("category") category: String? = null,
        @Query("currencyId") currencyId: String? = null,
        @Query("maxPrice") maxPrice: Long? = null,
        @Query("limit") limit: Int = 50,
        @Query("offset") offset: Int = 0
    ): List<VirtualItemDto>

    @GET("api/economy/shop/{itemId}")
    suspend fun getShopItem(
        @Path("itemId") itemId: String
    ): VirtualItemDto?

    @POST("api/economy/purchase")
    suspend fun purchaseItem(
        @Body request: PurchaseRequest
    ): JsonObject

    // Inventory
    @GET("api/economy/inventory")
    suspend fun getInventory(
        @Query("category") category: String? = null
    ): List<UserInventoryDto>

    // Gifts
    @POST("api/economy/gift")
    suspend fun sendGift(
        @Body request: SendGiftRequest
    ): JsonObject

    @GET("api/economy/gifts/received")
    suspend fun getReceivedGifts(
        @Query("status") status: String? = null,
        @Query("limit") limit: Int = 50,
        @Query("offset") offset: Int = 0
    ): List<GiftTransactionDto>

    @POST("api/economy/gifts/{giftId}/open")
    suspend fun openGift(
        @Path("giftId") giftId: String
    ): JsonObject

    // Subscriptions
    @GET("api/economy/subscriptions/tiers")
    suspend fun getSubscriptionTiers(): List<SubscriptionTierDto>

    @GET("api/economy/subscriptions/current")
    suspend fun getCurrentSubscription(): UserSubscriptionDto?
}

// Companion object for API service creation
object VirtualEconomyApiServiceFactory {
    fun create(retrofit: Retrofit): VirtualEconomyApiService {
        return retrofit.create(VirtualEconomyApiService::class.java)
    }
}
