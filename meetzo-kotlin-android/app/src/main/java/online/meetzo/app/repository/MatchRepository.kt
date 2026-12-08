package online.meetzo.app.repository

import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import online.meetzo.app.networking.apis.*
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for matches, unmatching, read marking & curated icebreakers.
 */
@Singleton
class MatchRepository @Inject constructor() : BaseRepository() {

    private val matchApi: MatchApiService = apiClient.matchApi()

    private val _matches = MutableLiveData<List<MatchData>>(emptyList())
    val matches: LiveData<List<MatchData>> = _matches

    private val _isLoading = MutableLiveData(false)
    val isLoading: LiveData<Boolean> = _isLoading

    private val _errorMessage = MutableLiveData<String?>(null)
    val errorMessage: LiveData<String?> = _errorMessage

    suspend fun loadMatches(): Result<List<MatchData>> {
        _isLoading.postValue(true)
        _errorMessage.postValue(null)
        val result = safeApiCall("Failed to load matches") { matchApi.getMatches() }
            .onSuccess { list -> _matches.postValue(list) }
            .onFailure { _errorMessage.postValue(it.message) }
        _isLoading.postValue(false)
        return result
    }

    suspend fun unmatch(matchId: String): Result<Unit> =
        safeUnitCall("Failed to unmatch") { matchApi.unmatch(matchId) }
            .onSuccess {
                _matches.postValue(_matches.value.orEmpty().filter { it.id != matchId })
            }

    suspend fun markRead(matchId: String): Result<Unit> =
        safeUnitCall("Failed to mark match read") { matchApi.markMatchRead(matchId) }

    suspend fun getIcebreakers(targetUid: String? = null, limit: Int = 10): Result<IcebreakersListResponse> =
        safeApiCall("Failed to load icebreakers") { matchApi.getIcebreakers(targetUid, limit) }

    suspend fun useIcebreaker(icebreakerId: String, targetUid: String? = null): Result<Unit> =
        safeUnitCall("Failed to record icebreaker") {
            matchApi.useIcebreaker(UseIcebreakerRequest(icebreakerId, targetUid))
        }

    fun clearError() {
        _errorMessage.value = null
    }
}
