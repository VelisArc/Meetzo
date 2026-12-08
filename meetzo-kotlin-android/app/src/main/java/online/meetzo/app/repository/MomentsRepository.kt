package online.meetzo.app.repository

import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.RequestBody.Companion.asRequestBody
import online.meetzo.app.networking.apis.*
import java.io.File
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for Stories/Moments, Close Friends, Highlights, Video Profiles & Live Streams.
 */
@Singleton
class MomentsRepository @Inject constructor() : BaseRepository() {

    private val api: MomentsApiService = apiClient.momentsApi()

    private val _stories = MutableLiveData<List<MomentStoryDto>>(emptyList())
    val stories: LiveData<List<MomentStoryDto>> = _stories

    private val _isLoading = MutableLiveData(false)
    val isLoading: LiveData<Boolean> = _isLoading

    suspend fun loadStories(): Result<List<MomentStoryDto>> {
        _isLoading.postValue(true)
        val res = safeApiCall("Failed to load stories") { api.getStories() }
            .map { it.stories }
            .onSuccess { _stories.postValue(it) }
        _isLoading.postValue(false)
        return res
    }

    suspend fun uploadStoryMedia(
        file: File,
        mimeType: String = "image/jpeg",
        edits: Map<String, String> = emptyMap()
    ): Result<String> {
        val body = file.asRequestBody(mimeType.toMediaType())
        return safeApiCall("Failed to upload story media") { api.uploadStoryMedia(body, edits) }
            .map { it.url }
    }

    suspend fun createStory(request: CreateStoryRequest): Result<Unit> {
        val result = safeUnitCall("Failed to post story") { api.createStory(request) }
        if (result.isSuccess) loadStories()
        return result
    }

    suspend fun updateStory(storyId: String, caption: String, visibility: String): Result<Unit> {
        val result = safeUnitCall("Failed to update story") {
            api.updateStory(storyId, UpdateStoryRequest(caption = caption, visibility = visibility))
        }
        if (result.isSuccess) loadStories()
        return result
    }

    suspend fun deleteStory(storyId: String): Result<Unit> =
        safeUnitCall("Failed to delete story") { api.deleteStory(storyId) }
            .onSuccess {
                _stories.postValue(_stories.value.orEmpty().filterNot { it.id == storyId })
            }

    suspend fun viewStory(storyId: String): Result<Unit> =
        safeUnitCall("Failed to record view") { api.viewStory(storyId) }

    suspend fun getStoryViews(storyId: String): Result<List<StoryViewerDto>> =
        safeApiCall("Failed to load viewers") { api.getStoryViews(storyId) }.map { it.allViewers }

    suspend fun replyToStory(storyId: String, text: String): Result<StoryReplyResponse> =
        safeApiCall("Failed to send reply") {
            api.replyToStory(storyId, StoryReplyRequest(messageText = text))
        }

    suspend fun getStoryReplies(storyId: String): Result<List<StoryReplyDto>> =
        safeApiCall("Failed to load replies") { api.getStoryReplies(storyId) }.map { it.replies }

    suspend fun getCloseFriends(): Result<CloseFriendsResponse> =
        safeApiCall("Failed to load close friends") { api.getCloseFriends() }

    suspend fun saveCloseFriends(friendUids: List<String>): Result<CloseFriendsResponse> =
        safeApiCall("Failed to save close friends") {
            api.saveCloseFriends(SaveCloseFriendsRequest(friendUids))
        }

    suspend fun getStoryHighlights(uid: String? = null): Result<List<StoryHighlightDto>> =
        safeApiCall("Failed to load highlights") { api.getStoryHighlights(uid) }.map { it.highlights }

    suspend fun createStoryHighlight(title: String, storyIds: List<String>, coverUrl: String? = null): Result<Unit> =
        safeUnitCall("Failed to create highlight") {
            api.createStoryHighlight(CreateStoryHighlightRequest(title, storyIds, coverUrl))
        }

    suspend fun deleteStoryHighlight(highlightId: String): Result<Unit> =
        safeUnitCall("Failed to delete highlight") { api.deleteStoryHighlight(highlightId) }

    suspend fun getVideoProfiles(uid: String? = null): Result<List<VideoProfileDto>> =
        safeApiCall("Failed to load video profiles") { api.getVideoProfiles(uid) }.map { it.videos }

    suspend fun createVideoProfile(videoUrl: String, title: String = ""): Result<Unit> =
        safeUnitCall("Failed to publish video profile") {
            api.createVideoProfile(CreateVideoProfileRequest(videoUrl = videoUrl, title = title))
        }

    suspend fun deleteVideoProfile(videoId: String): Result<Unit> =
        safeUnitCall("Failed to delete video profile") { api.deleteVideoProfile(videoId) }

    suspend fun likeVideoProfile(videoId: String): Result<Unit> =
        safeUnitCall("Failed to like video profile") { api.likeVideoProfile(videoId) }

    suspend fun unlikeVideoProfile(videoId: String): Result<Unit> =
        safeUnitCall("Failed to unlike video profile") { api.unlikeVideoProfile(videoId) }

    suspend fun getLiveStreams(): Result<List<LiveStreamDto>> =
        safeApiCall("Failed to load live streams") { api.getLiveStreams() }.map { it.streams }

    suspend fun createLiveStream(title: String): Result<LiveStreamDto?> =
        safeApiCall("Failed to start live stream") { api.createLiveStream(CreateLiveStreamRequest(title)) }
            .map { it.stream }

    suspend fun joinLiveStream(streamId: String): Result<Unit> =
        safeUnitCall("Failed to join stream") { api.joinLiveStream(streamId) }

    suspend fun leaveLiveStream(streamId: String): Result<Unit> =
        safeUnitCall("Failed to leave stream") { api.leaveLiveStream(streamId) }

    suspend fun getLiveChat(streamId: String): Result<List<LiveChatMessage>> =
        safeApiCall("Failed to load live chat") { api.getLiveChat(streamId) }.map { it.messages }

    suspend fun sendLiveChat(streamId: String, message: String): Result<Unit> =
        safeUnitCall("Failed to send chat") { api.sendLiveChat(streamId, LiveChatRequest(message)) }
}
