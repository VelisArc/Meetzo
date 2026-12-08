package online.meetzo.app.networking.apis

import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.GET
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query

/**
 * Question-based matching, mirroring `meetzo-server/src/server/matchQuestions.ts`.
 *
 * The server owns the bank and the scoring; the client can only send option ids
 * that came back from it.
 */
interface MatchQuestionsApiService {

    @GET("api/questions")
    suspend fun getQuestions(
        @Query("category") category: String? = null,
        @Query("status") status: String? = null,
        @Query("limit") limit: Int = 60,
        @Query("offset") offset: Int = 0
    ): Response<MatchQuestionsResponse>

    @GET("api/questions/summary")
    suspend fun getSummary(): Response<MatchQuestionSummaryResponse>

    @GET("api/questions/answers")
    suspend fun getMyAnswers(): Response<MyMatchAnswersResponse>

    @PUT("api/questions/answers")
    suspend fun saveAnswers(@Body request: SaveMatchAnswersRequest): Response<SaveMatchAnswersResponse>

    @DELETE("api/questions/answers/{questionId}")
    suspend fun deleteAnswer(@Path("questionId") questionId: String): Response<DeleteMatchAnswerResponse>

    @GET("api/questions/compatibility/{uid}")
    suspend fun getCompatibility(
        @Path("uid") uid: String,
        @Query("refresh") refresh: Int? = null
    ): Response<QuestionCompatibilityResponse>

    @GET("api/questions/matches")
    suspend fun getRankedMatches(@Query("limit") limit: Int = 10): Response<QuestionRankedMatchesResponse>

    @GET("api/questions/public/{uid}")
    suspend fun getPublicAnswers(@Path("uid") uid: String): Response<QuestionPublicAnswersResponse>
}

@Serializable
data class MatchQuestionOption(val id: String, val text: String)

@Serializable
data class MyMatchAnswer(
    val answerIds: List<String> = emptyList(),
    val importance: String = "somewhat",
    val acceptableAnswerIds: List<String> = emptyList(),
    val acceptableImportance: String = "somewhat",
    val explanation: String = "",
    val isPublic: Boolean = true,
    val answeredAt: String = "",
    val updatedAt: String = ""
)

@Serializable
data class MatchQuestion(
    val id: String,
    val key: String = "",
    val text: String,
    val category: String,
    val type: String = "single_choice",
    val options: List<MatchQuestionOption> = emptyList(),
    val suggestedAcceptableAnswerIds: List<String> = emptyList(),
    val isPremium: Boolean = false,
    val displayOrder: Int = 0,
    val myAnswer: MyMatchAnswer? = null
)

@Serializable
data class MatchQuestionsResponse(
    val questions: List<MatchQuestion> = emptyList(),
    val total: Int = 0,
    val answeredCount: Int = 0,
    val bankSize: Int = 0,
    val error: String? = null
)

@Serializable
data class MatchQuestionCategoryProgress(
    val category: String,
    val total: Int = 0,
    val answered: Int = 0
)

@Serializable
data class MatchQuestionSummaryResponse(
    val total: Int = 0,
    val answered: Int = 0,
    val publicAnswers: Int = 0,
    val completion: Int = 0,
    val categories: List<MatchQuestionCategoryProgress> = emptyList(),
    val error: String? = null
)

@Serializable
data class MyMatchAnswerEntry(
    val questionId: String,
    val questionText: String = "",
    val category: String = "",
    val options: List<MatchQuestionOption> = emptyList(),
    val answerIds: List<String> = emptyList(),
    val importance: String = "somewhat",
    val acceptableAnswerIds: List<String> = emptyList(),
    val acceptableImportance: String = "somewhat",
    val explanation: String = "",
    val isPublic: Boolean = true,
    val answeredAt: String = "",
    val updatedAt: String = ""
)

@Serializable
data class MyMatchAnswersResponse(
    val answers: List<MyMatchAnswerEntry> = emptyList(),
    val error: String? = null
)

@Serializable
data class SaveMatchAnswerInput(
    val questionId: String,
    val answerIds: List<String>,
    val importance: String = "somewhat",
    val acceptableAnswerIds: List<String> = emptyList(),
    val acceptableImportance: String = "somewhat",
    val explanation: String = "",
    val isPublic: Boolean = true
)

@Serializable
data class SaveMatchAnswersRequest(val answers: List<SaveMatchAnswerInput>)

@Serializable
data class SaveMatchAnswersResponse(
    val saved: Int = 0,
    val updatedAt: String = "",
    val error: String? = null
)

@Serializable
data class DeleteMatchAnswerResponse(val deleted: Boolean = false, val error: String? = null)

@Serializable
data class QuestionDimensionScore(
    val compared: Int = 0,
    val matchPercentage: Int = 0,
    val enemyPercentage: Int = 0
)

@Serializable
data class QuestionAlignedItem(
    val questionId: String,
    val questionText: String = "",
    val category: String = "",
    val weight: Int = 0,
    val myAnswer: List<String> = emptyList(),
    val theirAnswer: List<String> = emptyList()
)

@Serializable
data class QuestionCompatibilityResponse(
    val targetUid: String = "",
    val compared: Int = 0,
    val matchPercentage: Int = 0,
    val enemyPercentage: Int = 0,
    val dimensionScores: Map<String, QuestionDimensionScore> = emptyMap(),
    val topAligned: List<QuestionAlignedItem> = emptyList(),
    val topConflicting: List<QuestionAlignedItem> = emptyList(),
    val pending: List<String> = emptyList(),
    val answeredByMe: Int? = null,
    val answeredByThem: Int? = null,
    val computedAt: String = "",
    val expiresAt: String = "",
    val cached: Boolean = false,
    val error: String? = null
)

@Serializable
data class QuestionRankedMatch(
    val uid: String,
    val name: String = "Meetzo member",
    val photo: String? = null,
    val matchPercentage: Int = 0,
    val enemyPercentage: Int = 0,
    val compared: Int = 0,
    val computedAt: String = "",
    val cached: Boolean = false
)

@Serializable
data class QuestionRankedMatchesResponse(
    val matches: List<QuestionRankedMatch> = emptyList(),
    val error: String? = null
)

@Serializable
data class QuestionPublicAnswer(
    val questionId: String,
    val questionText: String = "",
    val category: String = "",
    val answerTexts: List<String> = emptyList(),
    val importance: String = "",
    val updatedAt: String = ""
)

@Serializable
data class QuestionPublicAnswersResponse(
    val uid: String = "",
    val answers: List<QuestionPublicAnswer> = emptyList(),
    val error: String? = null
)
