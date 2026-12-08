package online.meetzo.app.viewmodel

import androidx.lifecycle.ViewModel
import dagger.hilt.android.lifecycle.HiltViewModel
import online.meetzo.app.networking.apis.CreateTimeCapsuleRequest
import online.meetzo.app.networking.apis.UpdateTimeCapsuleRequest
import online.meetzo.app.repository.TimeCapsulesRepository
import javax.inject.Inject

@HiltViewModel
class TimeCapsulesViewModel @Inject constructor(
    private val repo: TimeCapsulesRepository
) : ViewModel() {
    suspend fun list(box: String, status: String? = null) = repo.list(box, status)
    suspend fun stats() = repo.stats()
    suspend fun get(id: String) = repo.get(id)
    suspend fun create(request: CreateTimeCapsuleRequest) = repo.create(request)
    suspend fun update(id: String, request: UpdateTimeCapsuleRequest) = repo.update(id, request)
    suspend fun cancel(id: String) = repo.cancel(id)
    suspend fun open(id: String) = repo.open(id)
    suspend fun react(id: String, reaction: String) = repo.react(id, reaction)
    suspend fun removeMedia(id: String) = repo.removeMedia(id)
}
