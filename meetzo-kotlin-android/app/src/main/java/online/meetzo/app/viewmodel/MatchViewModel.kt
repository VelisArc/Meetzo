package online.meetzo.app.viewmodel

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.LiveData
import dagger.hilt.android.lifecycle.HiltViewModel
import online.meetzo.app.networking.apis.IcebreakersListResponse
import online.meetzo.app.networking.apis.MatchData
import online.meetzo.app.repository.MatchRepository
import online.meetzo.app.repository.Result
import javax.inject.Inject

/**
 * ViewModel for matches, unmatching, and icebreakers.
 */
@HiltViewModel
class MatchViewModel @Inject constructor(
    application: Application,
    private val repository: MatchRepository
) : AndroidViewModel(application) {

    val matches: LiveData<List<MatchData>> = repository.matches
    val isLoading: LiveData<Boolean> = repository.isLoading
    val errorMessage: LiveData<String?> = repository.errorMessage

    suspend fun loadMatches(): Result<List<MatchData>> = repository.loadMatches()
    suspend fun unmatch(matchId: String): Result<Unit> = repository.unmatch(matchId)
    suspend fun markRead(matchId: String): Result<Unit> = repository.markRead(matchId)
    suspend fun getIcebreakers(targetUid: String? = null, limit: Int = 10): Result<IcebreakersListResponse> =
        repository.getIcebreakers(targetUid, limit)
    suspend fun useIcebreaker(icebreakerId: String, targetUid: String? = null): Result<Unit> =
        repository.useIcebreaker(icebreakerId, targetUid)

    fun clearError() = repository.clearError()
}
