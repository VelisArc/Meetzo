@file:OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)

package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNames
import retrofit2.Response
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Admin check, overview, ecosystem & safety endpoints matching `meetzo-server`.
 */
interface AdminApiService {

    @GET("api/admin/check")
    @Headers("Content-Type: application/json")
    suspend fun checkAdmin(): Response<AdminCheckResponse>

    @GET("api/admin/stats")
    @Headers("Content-Type: application/json")
    suspend fun getStats(): Response<Map<String, JsonElement>>

    @GET("api/admin/overview")
    @Headers("Content-Type: application/json")
    suspend fun getOverview(): Response<Map<String, JsonElement>>

    @GET("api/admin/feedback")
    @Headers("Content-Type: application/json")
    suspend fun getAdminFeedback(
        @Query("status") status: String = "open",
        @Query("limit") limit: Int = 30
    ): Response<List<AdminFeedbackItem>>

    @GET("api/observability/errors")
    @Headers("Content-Type: application/json")
    suspend fun getObservabilityErrors(
        @Query("status") status: String = "open",
        @Query("days") days: Int = 7,
        @Query("limit") limit: Int = 30
    ): Response<AdminErrorMonitorResponse>

    @DELETE("api/admin/user/{uid}")
    @Headers("Content-Type: application/json")
    suspend fun deleteAdminUser(
        @Path("uid") uid: String,
        @Query("mode") mode: String = "permanent"
    ): Response<OkResponse>

    @GET("api/admin/ecosystem/overview")
    @Headers("Content-Type: application/json")
    suspend fun getEcosystemOverview(): Response<Map<String, JsonElement>>

    @GET("api/admin/ecosystem/flags")
    @Headers("Content-Type: application/json")
    suspend fun getEcosystemFlags(): Response<Map<String, JsonElement>>

    @GET("api/admin/ecosystem/trust")
    @Headers("Content-Type: application/json")
    suspend fun getEcosystemTrust(): Response<Map<String, JsonElement>>

    @GET("api/safety/dashboard")
    @Headers("Content-Type: application/json")
    suspend fun getSafetyDashboard(): Response<Map<String, JsonElement>>

    @GET("api/admin/governance/dashboard")
    @Headers("Content-Type: application/json")
    suspend fun getGovernanceDashboard(): Response<Map<String, JsonElement>>

    @GET("api/admin/spotlight/stats")
    @Headers("Content-Type: application/json")
    suspend fun getSpotlightStats(): Response<Map<String, JsonElement>>
}

@Serializable
data class AdminCheckResponse(
    @JsonNames("admin") @SerialName("isAdmin") val isAdmin: Boolean = false,
    @SerialName("role") val role: String? = null
)

@Serializable
data class AdminFeedbackItem(
    @SerialName("id") val id: String = "",
    @SerialName("uid") val uid: String = "",
    @SerialName("full_name") val fullName: String? = null,
    @SerialName("sender_name") val senderName: String? = null,
    @SerialName("sender_display") val senderDisplay: String? = null,
    @SerialName("email") val email: String? = null,
    @SerialName("category") val category: String? = "general",
    @SerialName("rating") val rating: Int? = null,
    @SerialName("platform") val platform: String? = null,
    @SerialName("app_version") val appVersion: String? = null,
    @SerialName("subject") val subject: String = "",
    @SerialName("message") val message: String = "",
    @SerialName("status") val status: String = "open",
    @SerialName("created_at") val createdAt: String = ""
)

@Serializable
data class AdminErrorSummary(
    @SerialName("totalIssues") val totalIssues: Int = 0,
    @SerialName("openIssues") val openIssues: Int = 0,
    @SerialName("criticalOpen") val criticalOpen: Int = 0,
    @SerialName("totalOccurrences") val totalOccurrences: Int = 0,
    @SerialName("affectedUsers") val affectedUsers: Int = 0
)

@Serializable
data class AdminErrorEventItem(
    @SerialName("id") val id: String = "",
    @SerialName("level") val level: String = "error",
    @SerialName("source") val source: String = "server",
    @SerialName("error_name") val errorName: String = "Error",
    @SerialName("message") val message: String = "",
    @SerialName("root_cause") val rootCause: String = "",
    @SerialName("http_method") val httpMethod: String? = null,
    @SerialName("http_path") val httpPath: String? = null,
    @SerialName("http_status") val httpStatus: Int? = null,
    @SerialName("occurrences") val occurrences: Int = 1,
    @SerialName("last_seen_at") val lastSeenAt: String = "",
    @SerialName("status") val status: String = "open"
)

@Serializable
data class AdminTrafficErrorSummary(
    @SerialName("days") val days: Int = 7,
    @SerialName("totalErrors") val totalErrors: Int = 0,
    @SerialName("errors4xx") val errors4xx: Int = 0,
    @SerialName("errors5xx") val errors5xx: Int = 0,
    @SerialName("uniqueEndpoints") val uniqueEndpoints: Int = 0
)

@Serializable
data class AdminTrafficErrorItem(
    @SerialName("method") val method: String = "GET",
    @SerialName("path") val path: String = "",
    @SerialName("status") val status: Int = 500,
    @SerialName("hits") val hits: Int = 0,
    @SerialName("avgMs") val avgMs: Double = 0.0,
    @SerialName("lastSeenAt") val lastSeenAt: String = "",
    @SerialName("rootCause") val rootCause: String = ""
)

@Serializable
data class AdminErrorMonitorResponse(
    @SerialName("errors") val errors: List<AdminErrorEventItem> = emptyList(),
    @SerialName("summary") val summary: AdminErrorSummary = AdminErrorSummary(),
    @SerialName("trafficSummary") val trafficSummary: AdminTrafficErrorSummary = AdminTrafficErrorSummary(),
    @SerialName("trafficErrors") val trafficErrors: List<AdminTrafficErrorItem> = emptyList()
)
