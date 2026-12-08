package online.meetzo.app.viewmodel

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.LiveData
import dagger.hilt.android.lifecycle.HiltViewModel
import online.meetzo.app.networking.apis.*
import online.meetzo.app.repository.MomentsRepository
import online.meetzo.app.repository.Result
import java.io.File
import javax.inject.Inject

/**
 * ViewModel for Stories / Moments, Close Friends, Highlights, Video Profiles & Live Streams.
 */
@HiltViewModel
class MomentsViewModel @Inject constructor(
    application: Application,
    private val repository: MomentsRepository
) : AndroidViewModel(application) {

    val stories: LiveData<List<MomentStoryDto>> = repository.stories
    val isLoading: LiveData<Boolean> = repository.isLoading

    suspend fun loadStories(): Result<List<MomentStoryDto>> = repository.loadStories()
    suspend fun uploadStoryMedia(
        file: File,
        mimeType: String = "image/jpeg",
        edits: Map<String, String> = emptyMap()
    ): Result<String> = repository.uploadStoryMedia(file, mimeType, edits)
    suspend fun createStory(request: CreateStoryRequest): Result<Unit> = repository.createStory(request)
    suspend fun updateStory(storyId: String, caption: String, visibility: String): Result<Unit> =
        repository.updateStory(storyId, caption, visibility)
    suspend fun deleteStory(storyId: String): Result<Unit> = repository.deleteStory(storyId)
    suspend fun viewStory(storyId: String): Result<Unit> = repository.viewStory(storyId)
    suspend fun getStoryViews(storyId: String): Result<List<StoryViewerDto>> = repository.getStoryViews(storyId)
    suspend fun replyToStory(storyId: String, text: String): Result<StoryReplyResponse> =
        repository.replyToStory(storyId, text)
    suspend fun getStoryReplies(storyId: String): Result<List<StoryReplyDto>> = repository.getStoryReplies(storyId)
    suspend fun getCloseFriends(): Result<CloseFriendsResponse> = repository.getCloseFriends()
    suspend fun saveCloseFriends(friendUids: List<String>): Result<CloseFriendsResponse> =
        repository.saveCloseFriends(friendUids)
    suspend fun getHighlights(uid: String? = null): Result<List<StoryHighlightDto>> =
        repository.getStoryHighlights(uid)
    suspend fun createStoryHighlight(title: String, storyIds: List<String>, coverUrl: String? = null): Result<Unit> =
        repository.createStoryHighlight(title, storyIds, coverUrl)
    suspend fun deleteStoryHighlight(highlightId: String): Result<Unit> =
        repository.deleteStoryHighlight(highlightId)
    suspend fun getVideoProfiles(uid: String? = null): Result<List<VideoProfileDto>> =
        repository.getVideoProfiles(uid)
    suspend fun createVideoProfile(videoUrl: String, title: String = ""): Result<Unit> =
        repository.createVideoProfile(videoUrl, title)
    suspend fun deleteVideoProfile(videoId: String): Result<Unit> =
        repository.deleteVideoProfile(videoId)
    suspend fun likeVideoProfile(videoId: String): Result<Unit> = repository.likeVideoProfile(videoId)
    suspend fun unlikeVideoProfile(videoId: String): Result<Unit> = repository.unlikeVideoProfile(videoId)
    suspend fun getLiveStreams(): Result<List<LiveStreamDto>> = repository.getLiveStreams()
    suspend fun createLiveStream(title: String): Result<LiveStreamDto?> = repository.createLiveStream(title)
    suspend fun joinLiveStream(streamId: String): Result<Unit> = repository.joinLiveStream(streamId)
    suspend fun getLiveChat(streamId: String): Result<List<LiveChatMessage>> = repository.getLiveChat(streamId)
    suspend fun sendLiveChat(streamId: String, message: String): Result<Unit> = repository.sendLiveChat(streamId, message)
}
