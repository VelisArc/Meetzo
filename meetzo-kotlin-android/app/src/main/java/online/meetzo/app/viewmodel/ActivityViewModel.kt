package online.meetzo.app.viewmodel

import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.async
import kotlinx.coroutines.awaitAll
import kotlinx.coroutines.coroutineScope
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.ProfileUserData
import online.meetzo.app.networking.apis.ComplimentActivity
import online.meetzo.app.networking.apis.LikeActivity
import online.meetzo.app.networking.apis.ProfileViewActivity
import online.meetzo.app.repository.ActivityRepository
import online.meetzo.app.repository.AuthRepository
import online.meetzo.app.repository.UserRepository
import javax.inject.Inject

enum class ActivityCategory(val label: String) {
    LIKES("Likes"), SUPER_LIKES("Super likes"), SENT("Sent"), VIEWS("Views"), COMPLIMENTS("Compliments")
}

data class ActivityPerson(
    val id: String,
    val uid: String,
    val name: String,
    val photo: String?,
    val description: String,
    val time: String,
    val canLikeBack: Boolean = false
)

data class ActivityScreenState(
    val category: ActivityCategory = ActivityCategory.LIKES,
    val items: List<ActivityPerson> = emptyList(),
    val counts: Map<ActivityCategory, Int> = emptyMap(),
    val loading: Boolean = false,
    val error: String? = null,
    val verifiedOnly: Boolean = false
)

private data class ActivityResults(
    val received: List<LikeActivity>,
    val sent: List<LikeActivity>,
    val views: List<ProfileViewActivity>,
    val compliments: List<ComplimentActivity>
)

@HiltViewModel
class ActivityViewModel @Inject constructor(
    private val activityRepository: ActivityRepository,
    private val authRepository: AuthRepository,
    private val userRepository: UserRepository
) : ViewModel() {
    private val _state = MutableLiveData(ActivityScreenState())
    val state: LiveData<ActivityScreenState> = _state
    private var profileByUid: Map<String, ProfileUserData> = emptyMap()

    fun setCategory(category: ActivityCategory) {
        _state.value = _state.value?.copy(category = category)
        publishRows()
    }

    fun setVerifiedOnly(enabled: Boolean) {
        _state.value = _state.value?.copy(verifiedOnly = enabled)
        publishRows()
    }

    fun load() {
        if (_state.value?.loading == true) return
        _state.value = _state.value?.copy(loading = true, error = null) ?: ActivityScreenState(loading = true)
        viewModelScope.launch {
            val uid = authRepository.loadCurrentUser()?.uid.orEmpty()
            val results = coroutineScope {
                val a = async { activityRepository.likes().getOrDefault(emptyList()) }
                val b = async { activityRepository.likes("sent").getOrDefault(emptyList()) }
                val c = async { activityRepository.views().getOrDefault(emptyList()) }
                val d = async { activityRepository.compliments().getOrDefault(emptyList()) }
                ActivityResults(a.await(), b.await(), c.await(), d.await())
            }
            val received = results.received
            val sent = results.sent
            val views = results.views
            val compliments = results.compliments

            val rows = mutableListOf<ActivityPerson>()
            received.distinctBy { it.fromUid }.forEach {
                rows += ActivityPerson(it.id, it.fromUid, it.fromUid, null, if (it.isSuperLike) "Sent you a super like" else "Liked your profile", it.createdAt, true)
            }
            sent.distinctBy { it.toUid }.forEach {
                rows += ActivityPerson(it.id, it.toUid, it.toUid, null, "You liked this profile", it.createdAt)
            }
            views.filter { it.viewerUid.isNotBlank() && it.viewerUid != uid }.distinctBy { it.viewerUid }.forEach {
                rows += ActivityPerson("view:${it.viewerUid}", it.viewerUid, it.viewerUid, null, "Viewed your profile", it.viewedAt)
            }
            compliments.distinctBy { it.id }.forEach {
                val personUid = if (it.sent) it.toUid else it.fromUid
                if (personUid.isNotBlank()) rows += ActivityPerson(it.id, personUid, personUid, null, if (it.sent) "You sent: ${it.text}" else it.text, it.createdAt, !it.sent)
            }

            val profiles = rows.map { it.uid }.distinct().take(40).map { target ->
                async { target to userRepository.getProfile(target).getOrNull() }
            }.awaitAll().mapNotNull { (target, profile) -> profile?.let { target to it } }.toMap()
            profileByUid = profiles
            val counts = mapOf(
                ActivityCategory.LIKES to received.count { !it.isSuperLike },
                ActivityCategory.SUPER_LIKES to received.count { it.isSuperLike },
                ActivityCategory.SENT to sent.size,
                ActivityCategory.VIEWS to views.count { it.viewerUid != uid },
                ActivityCategory.COMPLIMENTS to compliments.size
            )
            val uniqueRows = rows.distinctBy { "${it.id}:${it.description}" }.map { item ->
                val profile = profiles[item.uid]
                item.copy(
                    name = profile?.fullName?.takeIf(String::isNotBlank)
                        ?: item.uid.take(8),
                    photo = profile?.photos?.firstOrNull(),
                    description = item.description
                )
            }
            _state.value = _state.value?.copy(counts = counts, loading = false, error = null)
            cachedRows = uniqueRows
            publishRows()
        }
    }

    private var cachedRows: List<ActivityPerson> = emptyList()

    private fun publishRows() {
        val current = _state.value ?: return
        val matching = when (current.category) {
            ActivityCategory.LIKES -> cachedRows.filter { it.description == "Liked your profile" }
            ActivityCategory.SUPER_LIKES -> cachedRows.filter { it.description == "Sent you a super like" }
            ActivityCategory.SENT -> cachedRows.filter { it.description == "You liked this profile" }
            ActivityCategory.VIEWS -> cachedRows.filter { it.description == "Viewed your profile" }
            ActivityCategory.COMPLIMENTS -> cachedRows.filter { it.description != "Liked your profile" && it.description != "Sent you a super like" && it.description != "You liked this profile" && it.description != "Viewed your profile" }
        }
        val filtered = if (current.verifiedOnly) matching.filter { profileByUid[it.uid]?.verified == "verified" } else matching
        _state.value = current.copy(items = filtered)
    }

    fun likeBack(uid: String, onFinished: (Boolean) -> Unit = {}) {
        viewModelScope.launch {
            val success = userRepository.swipe(uid, "like").isSuccess
            onFinished(success)
            if (success) load()
        }
    }

    fun clearViews() {
        viewModelScope.launch {
            activityRepository.clearViews()
            load()
        }
    }
}
