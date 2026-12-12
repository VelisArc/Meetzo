package online.meetzo.app.repository

import online.meetzo.app.networking.apis.*
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for Virtual Gifts catalog, inventory, sending, history & collection.
 */
@Singleton
class GiftsRepository @Inject constructor() : BaseRepository() {

    private val api: GiftsApiService = apiClient.giftsApi()

    suspend fun getCatalog(category: String? = null): Result<GiftsCatalogResponse> =
        safeApiCall("Failed to load gifts catalog") { api.getGiftsCatalog(category) }

    suspend fun getBalance(): Result<Int> =
        safeApiCall("Failed to load gift balance") { api.getGiftBalance() }.map { it.credits }

    suspend fun getInventory(): Result<GiftInventoryResponse> =
        safeApiCall("Failed to load gift inventory") { api.getGiftInventory() }

    suspend fun getRecipients(): Result<List<GiftRecipientDto>> =
        safeApiCall("Failed to load connections") { api.getRecipients() }.map { it.recipients }

    suspend fun sendGift(request: SendGiftRequest): Result<SendGiftResponse> =
        safeApiCall("Failed to send gift") { api.sendGift(request) }

    suspend fun getHistory(): Result<List<GiftTransactionDto>> =
        safeApiCall("Failed to load gift history") { api.getGiftHistory() }.map { it.transactions }

    suspend fun getCollection(): Result<CollectionProgressResponse> =
        safeApiCall("Failed to load collection") { api.getCollectionProgress() }
}
