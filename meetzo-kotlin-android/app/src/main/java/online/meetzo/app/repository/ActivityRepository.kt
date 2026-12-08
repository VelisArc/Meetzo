package online.meetzo.app.repository

import android.util.Log
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import online.meetzo.app.MeetzoApplication
import online.meetzo.app.networking.ApiClient
import online.meetzo.app.networking.apis.ActivityApiService
import online.meetzo.app.networking.apis.ComplimentActivity
import online.meetzo.app.networking.apis.LikeActivity
import online.meetzo.app.networking.apis.ProfileViewActivity
import online.meetzo.app.networking.apis.SavedProfilesResponse
import online.meetzo.app.networking.apis.SendComplimentRequest
import online.meetzo.app.networking.apis.SendComplimentResponse
import javax.inject.Inject
import javax.inject.Singleton

@Singleton
class ActivityRepository @Inject constructor() {
    private val api = ApiClient.getInstance(MeetzoApplication.getInstance()).activityApi()

    suspend fun likes(type: String? = null): Result<List<LikeActivity>> = request("likes") { api.getLikes(type) }
    suspend fun views(): Result<List<ProfileViewActivity>> = request("profile views") { api.getProfileViews() }
    suspend fun clearViews(): Result<Unit> = request("clear profile views") { api.clearProfileViews() }.map { Unit }
    suspend fun compliments(): Result<List<ComplimentActivity>> = request("compliments") { api.getCompliments() }
    suspend fun savedProfiles(offset: Int = 0, limit: Int = 40): Result<SavedProfilesResponse> =
        request("saved profiles") { api.getSavedProfiles(offset, limit) }

    suspend fun saveProfile(uid: String): Result<Unit> = request("save profile") { api.saveProfile(online.meetzo.app.networking.apis.SaveProfileRequest(uid)) }.map { Unit }
    suspend fun removeSavedProfile(uid: String): Result<Unit> = request("remove saved profile") { api.removeSavedProfile(uid) }.map { Unit }
    suspend fun sendCompliment(uid: String, text: String): Result<SendComplimentResponse> =
        request("send compliment") { api.sendCompliment(SendComplimentRequest(uid, text)) }

    private suspend fun <T> request(label: String, call: suspend () -> retrofit2.Response<T>): Result<T> =
        withContext(Dispatchers.IO) {
            try {
                val response = call()
                if (response.isSuccessful) {
                    response.body()?.let { Result.success(it) }
                        ?: Result.failure(Exception("Empty response while loading $label"))
                } else Result.failure(Exception("Could not load $label (${response.code()})"))
            } catch (error: CancellationException) {
                throw error
            } catch (error: Exception) {
                Log.e("ActivityRepository", "Failed to $label", error)
                Result.failure(error)
            }
        }
}
