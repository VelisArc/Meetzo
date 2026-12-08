package online.meetzo.app.repository

import online.meetzo.app.networking.apis.MatchQuestionSummaryResponse
import online.meetzo.app.networking.apis.MatchQuestionsApiService
import online.meetzo.app.networking.apis.MatchQuestionsResponse
import online.meetzo.app.networking.apis.MyMatchAnswersResponse
import online.meetzo.app.networking.apis.QuestionCompatibilityResponse
import online.meetzo.app.networking.apis.QuestionPublicAnswersResponse
import online.meetzo.app.networking.apis.QuestionRankedMatchesResponse
import online.meetzo.app.networking.apis.SaveMatchAnswersRequest
import online.meetzo.app.networking.apis.SaveMatchAnswersResponse
import javax.inject.Inject
import javax.inject.Singleton

/** Question-based matching: the server-owned bank, answers and pair scores. */
@Singleton
class MatchQuestionsRepository @Inject constructor() : BaseRepository() {
    private val api: MatchQuestionsApiService = apiClient.matchQuestionsApi()

    suspend fun questions(category: String? = null, status: String? = null, limit: Int = 60): Result<MatchQuestionsResponse> =
        safeApiCall("Failed to load questions") { api.getQuestions(category, status, limit) }

    suspend fun summary(): Result<MatchQuestionSummaryResponse> =
        safeApiCall("Failed to load question progress") { api.getSummary() }

    suspend fun myAnswers(): Result<MyMatchAnswersResponse> =
        safeApiCall("Failed to load your answers") { api.getMyAnswers() }

    suspend fun save(request: SaveMatchAnswersRequest): Result<SaveMatchAnswersResponse> =
        safeApiCall("Failed to save answer") { api.saveAnswers(request) }

    suspend fun delete(questionId: String): Result<Unit> =
        safeUnitCall("Failed to remove answer") { api.deleteAnswer(questionId) }

    suspend fun compatibility(uid: String, refresh: Boolean = false): Result<QuestionCompatibilityResponse> =
        safeApiCall("Failed to load compatibility") { api.getCompatibility(uid, if (refresh) 1 else null) }

    suspend fun rankedMatches(limit: Int = 10): Result<QuestionRankedMatchesResponse> =
        safeApiCall("Failed to load matches") { api.getRankedMatches(limit) }

    suspend fun publicAnswers(uid: String): Result<QuestionPublicAnswersResponse> =
        safeApiCall("Failed to load answers") { api.getPublicAnswers(uid) }
}
