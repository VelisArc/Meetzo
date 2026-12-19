@file:OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)

package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonNames
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.POST
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Virtual Gifts API endpoints matching `meetzo-server/src/server/virtualGifts.ts`.
 */
interface GiftsApiService {

    @GET("api/gifts")
    @Headers("Content-Type: application/json")
    suspend fun getGifts(@Query("category") category: String? = null): Response<GiftsCatalogResponse>

    @GET("api/gifts/catalog")
    @Headers("Content-Type: application/json")
    suspend fun getGiftsCatalog(@Query("category") category: String? = null): Response<GiftsCatalogResponse>

    @GET("api/gifts/balance")
    @Headers("Content-Type: application/json")
    suspend fun getGiftBalance(): Response<GiftBalanceResponse>

    @GET("api/gifts/inventory")
    @Headers("Content-Type: application/json")
    suspend fun getGiftInventory(): Response<GiftInventoryResponse>

    @GET("api/gifts/recipients")
    suspend fun getRecipients(): Response<GiftRecipientsResponse>

    @POST("api/gifts/send")
    @Headers("Content-Type: application/json")
    suspend fun sendGift(@Body request: SendGiftRequest): Response<SendGiftResponse>

    @GET("api/gifts/history")
    @Headers("Content-Type: application/json")
    suspend fun getGiftHistory(): Response<GiftHistoryResponse>

    @GET("api/gifts/collection")
    @Headers("Content-Type: application/json")
    suspend fun getCollectionProgress(): Response<CollectionProgressResponse>

    @GET("api/gifts/receive/{transactionId}")
    @Headers("Content-Type: application/json")
    suspend fun receiveGift(@Path("transactionId") transactionId: String): Response<GiftTransactionDto>
}

@Serializable
data class GiftDto(
    @SerialName("id") val id: String = "",
    @SerialName("name") val name: String = "",
    @SerialName("description") val description: String = "",
    @JsonNames("emoji") @SerialName("icon") val icon: String = "",
    @SerialName("category") val category: String = "",
    @SerialName("rarity") val rarity: String = "common",
    @SerialName("price") val price: Int = 0,
    @SerialName("currency") val currency: String = "coins",
    @SerialName("imageUrl") val imageUrl: String = "",
    @SerialName("userOwned") val userOwned: Int = 0,
    @SerialName("isPremium") val isPremium: Boolean = false
)

@Serializable
data class GiftsCatalogResponse(
    @SerialName("gifts") val gifts: List<GiftDto> = emptyList(),
    @SerialName("credits") val credits: Int = 0,
    @SerialName("categories") val categories: List<String> = emptyList()
)

@Serializable
data class GiftBalanceResponse(
    @SerialName("credits") val credits: Int = 0
)

@Serializable
data class InventoryItemDto(
    @SerialName("giftId") val giftId: String = "",
    @SerialName("quantity") val quantity: Int = 0,
    @SerialName("value") val value: Int = 0,
    @SerialName("gift") val gift: GiftDto = GiftDto()
)

@Serializable
data class GiftInventoryResponse(
    @SerialName("uid") val uid: String = "",
    @SerialName("inventory") val inventory: List<InventoryItemDto> = emptyList(),
    @SerialName("balance") val balance: Int = 0
)

@Serializable
data class GiftRecipientDto(
    val uid: String,
    val name: String? = null,
    val matchId: String? = null,
    val photo: String? = null
)

@Serializable
data class GiftRecipientsResponse(val recipients: List<GiftRecipientDto> = emptyList())

@Serializable
data class SendGiftRequest(
    @SerialName("toUid") val toUid: String,
    @SerialName("giftId") val giftId: String,
    @SerialName("matchId") val matchId: String? = null,
    @SerialName("message") val message: String? = null,
    @SerialName("requestId") val requestId: String? = null,
    @SerialName("expectedPrice") val expectedPrice: Int? = null
)

@Serializable
data class SendGiftResponse(
    @SerialName("ok") val ok: Boolean = true,
    @SerialName("id") val id: String? = null,
    @SerialName("transactionId") val transactionId: String? = null
)

@Serializable
data class GiftTransactionDto(
    @SerialName("id") val id: String = "",
    @SerialName("fromUid") val fromUid: String = "",
    @SerialName("toUid") val toUid: String = "",
    @SerialName("partnerUid") val partnerUid: String? = null,
    @SerialName("partnerName") val partnerName: String? = null,
    @SerialName("partnerPhoto") val partnerPhoto: String? = null,
    @SerialName("partnerAge") val partnerAge: Int? = null,
    @SerialName("partnerCity") val partnerCity: String? = null,
    @SerialName("partnerLocation") val partnerLocation: String? = null,
    @SerialName("partnerVerified") val partnerVerified: Boolean = false,
    @SerialName("giftId") val giftId: String = "",
    @SerialName("giftName") val giftName: String = "",
    @SerialName("giftEmoji") val giftEmoji: String? = null,
    @SerialName("giftRarity") val giftRarity: String? = null,
    @SerialName("giftCategory") val giftCategory: String? = null,
    @SerialName("creditsSpent") val creditsSpent: Int = 0,
    @SerialName("matchId") val matchId: String? = null,
    @SerialName("message") val message: String? = null,
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("direction") val direction: String = "sent"
)

@Serializable
data class GiftHistorySummaryDto(
    @SerialName("totalTransactions") val totalTransactions: Int = 0,
    @SerialName("sentCount") val sentCount: Int = 0,
    @SerialName("receivedCount") val receivedCount: Int = 0,
    @SerialName("creditsSpent") val creditsSpent: Int = 0,
    @SerialName("creditsReceived") val creditsReceived: Int = 0
)

@Serializable
data class GiftHistoryResponse(
    @SerialName("transactions") val transactions: List<GiftTransactionDto> = emptyList(),
    @SerialName("summary") val summary: GiftHistorySummaryDto? = null
)

@Serializable
data class CollectionProgressResponse(
    @SerialName("totalGifts") val totalGifts: Int = 0,
    @SerialName("collectedTypes") val collectedTypes: Int = 0,
    @SerialName("rarityCounts") val rarityCounts: Map<String, Int> = emptyMap()
)
