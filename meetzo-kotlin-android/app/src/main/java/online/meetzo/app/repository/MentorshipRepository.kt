package online.meetzo.app.repository

import online.meetzo.app.networking.apis.*
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for Mentorship & Experts.
 */
@Singleton
class MentorshipRepository @Inject constructor() : BaseRepository() {

    private val api: MentorshipApiService = apiClient.mentorshipApi()

    suspend fun getMentors(specialty: String? = null): Result<List<MentorDto>> =
        safeApiCall("Failed to load mentors") { api.getMentors(specialty) }.map { it.mentors }

    suspend fun getExpert(uid: String): Result<MentorDto?> =
        safeApiCall("Failed to load expert") { api.getExpert(uid) }.map { it.expert }

    suspend fun getRequests(): Result<List<MentorshipRequestDto>> =
        safeApiCall("Failed to load mentorship requests") { api.getRequests() }.map { it.requests }

    suspend fun requestMentorship(mentorUid: String, goals: List<String> = emptyList()): Result<MentorshipRequestResponse> =
        safeApiCall("Failed to request mentorship") {
            api.requestMentorship(CreateMentorshipRequest(mentorUid, goals))
        }

    suspend fun acceptMentorship(id: String): Result<Unit> =
        safeUnitCall("Failed to accept request") { api.acceptMentorship(id) }

    suspend fun completeMentorship(id: String): Result<Unit> =
        safeUnitCall("Failed to complete mentorship") { api.completeMentorship(id) }
}
