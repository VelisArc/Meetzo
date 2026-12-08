package online.meetzo.app.repository

import online.meetzo.app.networking.apis.DebriefApiService
import online.meetzo.app.networking.apis.DebriefEntryDto
import online.meetzo.app.networking.apis.DebriefInsightsDto
import online.meetzo.app.networking.apis.DebriefListResponse
import online.meetzo.app.networking.apis.DebriefPartnerView
import online.meetzo.app.networking.apis.DebriefPartnersResponse
import online.meetzo.app.networking.apis.DebriefPromptsResponse
import online.meetzo.app.networking.apis.DebriefSummaryDto
import online.meetzo.app.networking.apis.SaveDebriefRequest
import javax.inject.Inject
import javax.inject.Singleton

/** Date Debriefs: private post-date reflections with an opt-in mutual reveal. */
@Singleton
class DebriefRepository @Inject constructor() : BaseRepository() {
    private val api: DebriefApiService = apiClient.debriefApi()

    suspend fun list(partnerUid: String? = null, limit: Int = 50): Result<DebriefListResponse> =
        safeApiCall("Failed to load reflections") { api.list(partnerUid, limit) }

    suspend fun save(request: SaveDebriefRequest): Result<DebriefEntryDto> =
        safeApiCall("Failed to save reflection") { api.create(request) }.map { it.entry ?: DebriefEntryDto() }

    suspend fun delete(id: String): Result<Unit> =
        safeUnitCall("Failed to delete reflection") { api.delete(id) }

    suspend fun summary(): Result<DebriefSummaryDto> =
        safeApiCall("Failed to load summary") { api.summary() }

    suspend fun insights(): Result<DebriefInsightsDto> =
        safeApiCall("Failed to load insights") { api.insights() }

    suspend fun prompts(category: String? = null): Result<DebriefPromptsResponse> =
        safeApiCall("Failed to load prompts") { api.prompts(category) }

    suspend fun partners(): Result<DebriefPartnersResponse> =
        safeApiCall("Failed to load matches") { api.partners() }

    suspend fun partner(uid: String): Result<DebriefPartnerView> =
        safeApiCall("Failed to load mutual view") { api.partner(uid) }
}
