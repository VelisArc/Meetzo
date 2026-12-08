package online.meetzo.app.repository

import online.meetzo.app.networking.apis.CreateTimeCapsuleRequest
import online.meetzo.app.networking.apis.TimeCapsuleDto
import online.meetzo.app.networking.apis.TimeCapsuleListResponse
import online.meetzo.app.networking.apis.TimeCapsuleReactionRequest
import online.meetzo.app.networking.apis.TimeCapsuleStatsResponse
import online.meetzo.app.networking.apis.TimeCapsulesApiService
import online.meetzo.app.networking.apis.UpdateTimeCapsuleRequest
import javax.inject.Inject
import javax.inject.Singleton

/** Time Capsules: sealed letters delivered to a match or your future self. */
@Singleton
class TimeCapsulesRepository @Inject constructor() : BaseRepository() {
    private val api: TimeCapsulesApiService = apiClient.timeCapsulesApi()

    suspend fun list(box: String = "inbox", status: String? = null, limit: Int = 50): Result<TimeCapsuleListResponse> =
        safeApiCall("Failed to load capsules") { api.list(box, status, limit) }

    suspend fun create(request: CreateTimeCapsuleRequest): Result<TimeCapsuleDto> =
        safeApiCall("Failed to seal capsule") { api.create(request) }.map { it.capsule ?: TimeCapsuleDto() }

    suspend fun stats(): Result<TimeCapsuleStatsResponse> =
        safeApiCall("Failed to load capsule stats") { api.stats() }

    suspend fun get(id: String): Result<TimeCapsuleDto> =
        safeApiCall("Failed to load capsule") { api.get(id) }.map { it.capsule ?: TimeCapsuleDto() }

    suspend fun update(id: String, request: UpdateTimeCapsuleRequest): Result<TimeCapsuleDto> =
        safeApiCall("Failed to update capsule") { api.update(id, request) }.map { it.capsule ?: TimeCapsuleDto() }

    suspend fun cancel(id: String): Result<Unit> =
        safeUnitCall("Failed to withdraw capsule") { api.cancel(id) }

    suspend fun open(id: String): Result<TimeCapsuleDto> =
        safeApiCall("Failed to open capsule") { api.open(id) }.map { it.capsule ?: TimeCapsuleDto() }

    suspend fun react(id: String, reaction: String): Result<Unit> =
        safeUnitCall("Failed to react") { api.react(id, TimeCapsuleReactionRequest(reaction)) }

    suspend fun removeMedia(id: String): Result<Unit> =
        safeUnitCall("Failed to remove photo") { api.removeMedia(id) }
}
