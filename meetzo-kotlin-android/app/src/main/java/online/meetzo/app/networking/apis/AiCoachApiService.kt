package online.meetzo.app.networking.apis

import kotlinx.serialization.Serializable
import kotlinx.serialization.json.JsonObject
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.Path

/** Retrofit contract for the session-based coach routes registered by the API. */
interface AiCoachApiService {
    @GET("api/ai/coach/sessions")
    suspend fun getSessions(): Response<List<CoachSessionDto>>

    @POST("api/ai/coach/session")
    suspend fun createSession(@Body request: CreateSessionRequest): Response<CoachSessionDto>

    @GET("api/ai/coach/session/{sessionId}")
    suspend fun getSession(@Path("sessionId") sessionId: String): Response<CoachSessionDto>

    @PATCH("api/ai/coach/session/{sessionId}")
    suspend fun updateSession(
        @Path("sessionId") sessionId: String,
        @Body request: UpdateSessionRequest,
    ): Response<UpdateSessionResponse>

    @POST("api/ai/coach/session/{sessionId}/message")
    suspend fun sendMessage(
        @Path("sessionId") sessionId: String,
        @Body request: CoachMessageRequest,
    ): Response<CoachMessageResult>

    @Serializable
    data class CoachSessionDto(
        val id: String = "",
        val uid: String = "",
        val type: String = "",
        val status: String = "active",
        val context: JsonObject = JsonObject(emptyMap()),
        val messages: List<CoachMessageDto> = emptyList(),
        val insights: List<JsonObject> = emptyList(),
        val createdAt: String = "",
        val updatedAt: String = "",
    )

    @Serializable
    data class CoachMessageDto(
        val id: String = "",
        val role: String = "",
        val content: String = "",
        val type: String = "text",
        val metadata: JsonObject? = null,
        val timestamp: String = "",
    )

    @Serializable
    data class CreateSessionRequest(
        val type: String,
        val context: JsonObject,
    )

    @Serializable
    data class CoachMessageRequest(
        val content: String,
        val type: String = "text",
    )

    @Serializable
    data class UpdateSessionRequest(val status: String)

    @Serializable
    data class UpdateSessionResponse(
        val id: String = "",
        val status: String = "",
        val updatedAt: String = "",
    )

    @Serializable
    data class CoachMessageResult(
        val session: CoachSessionDto = CoachSessionDto(),
        val response: CoachMessageDto = CoachMessageDto(),
    )
}
