@file:OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)

package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNames
import retrofit2.Response
import retrofit2.http.GET
import retrofit2.http.Headers

/**
 * Admin check & stats endpoints matching `meetzo-server/src/server/api.ts`.
 */
interface AdminApiService {

    @GET("api/admin/check")
    @Headers("Content-Type: application/json")
    suspend fun checkAdmin(): Response<AdminCheckResponse>

    @GET("api/admin/stats")
    @Headers("Content-Type: application/json")
    suspend fun getStats(): Response<Map<String, JsonElement>>

    @GET("api/admin/ecosystem/flags")
    @Headers("Content-Type: application/json")
    suspend fun getEcosystemFlags(): Response<Map<String, JsonElement>>
}

@Serializable
data class AdminCheckResponse(
    @JsonNames("admin") @SerialName("isAdmin") val isAdmin: Boolean = false,
    @SerialName("role") val role: String? = null
)
