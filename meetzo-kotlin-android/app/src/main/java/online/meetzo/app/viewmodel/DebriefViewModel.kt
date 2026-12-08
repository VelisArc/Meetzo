package online.meetzo.app.viewmodel

import androidx.lifecycle.ViewModel
import dagger.hilt.android.lifecycle.HiltViewModel
import online.meetzo.app.networking.apis.SaveDebriefRequest
import online.meetzo.app.repository.DebriefRepository
import javax.inject.Inject

@HiltViewModel
class DebriefViewModel @Inject constructor(
    private val repo: DebriefRepository
) : ViewModel() {
    suspend fun list(partnerUid: String? = null) = repo.list(partnerUid)
    suspend fun save(request: SaveDebriefRequest) = repo.save(request)
    suspend fun delete(id: String) = repo.delete(id)
    suspend fun summary() = repo.summary()
    suspend fun insights() = repo.insights()
    suspend fun prompts(category: String? = null) = repo.prompts(category)
    suspend fun partners() = repo.partners()
    suspend fun partner(uid: String) = repo.partner(uid)
}
