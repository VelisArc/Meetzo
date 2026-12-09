package online.meetzo.app.viewmodel

import online.meetzo.app.networking.apis.*

import dagger.hilt.android.lifecycle.HiltViewModel
import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.launch
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.put
import online.meetzo.app.networking.apis.AiCoachApiService
import online.meetzo.app.networking.apis.AiCoachApiService.*
import javax.inject.Inject

@HiltViewModel
class AiCoachViewModel @Inject constructor(
    private val apiService: AiCoachApiService
) : ViewModel() {

    private val _uiState = MutableStateFlow(UiState())
    val uiState: StateFlow<UiState> = _uiState

    data class UiState(
        val sessions: List<CoachSession> = emptyList(),
        val activeSession: CoachSession? = null,
        val messages: List<CoachMessage> = emptyList(),
        val isLoading: Boolean = false,
        val error: String? = null,
        val showWelcome: Boolean = true,
        val showSessionsDialog: Boolean = false,
        val showNewSessionDialog: Boolean = false,
        val showQuickAdviceLoading: Boolean = false,
        val loadingCategory: String? = null
    )

    data class CoachSession(
        val id: String,
        val title: String,
        val messages: List<CoachMessage>,
        val context: CoachContext,
        val createdAt: String,
        val updatedAt: String,
        val status: String
    )

    data class CoachMessage(
        val id: String,
        val role: String,
        val content: String,
        val timestamp: String,
        val metadata: CoachMetadata?
    )

    data class CoachMetadata(
        val suggestions: List<String>?,
        val actionItems: List<String>?,
        val confidence: Double?,
        val followUpQuestions: List<String>?
    )

    data class CoachContext(
        val userProfile: UserProfileSnapshot?,
        val currentMatch: MatchSnapshot?,
        val conversationHistory: List<MessageSnapshot>?,
        val preferences: CoachPreferences?
    )

    data class UserProfileSnapshot(
        val uid: String,
        val age: Int?,
        val gender: String?,
        val lookingFor: String?,
        val interests: List<String>,
        val bio: String?,
        val location: String?,
        val verified: String?
    )

    data class MatchSnapshot(
        val matchId: String,
        val targetUid: String,
        val targetName: String,
        val targetInterests: List<String>,
        val matchDuration: Long,
        val messageCount: Int,
        val lastInteraction: String
    )

    data class MessageSnapshot(
        val senderUid: String,
        val content: String,
        val timestamp: String
    )

    data class CoachPreferences(
        val coachingStyle: String,
        val focusAreas: List<String>,
        val language: String,
        val notificationEnabled: Boolean
    )

    fun loadSessions() {
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoading = true, error = null)
            try {
                val response = apiService.getSessions()
                if (response.isSuccessful) {
                    val sessions = response.body().orEmpty().map(::toUiSession)
                    _uiState.value = _uiState.value.copy(
                        sessions = sessions,
                        showWelcome = sessions.isEmpty(),
                        isLoading = false
                    )
                } else {
                    _uiState.value = _uiState.value.copy(
                        isLoading = false,
                        error = "Could not load coaching sessions (${response.code()})"
                    )
                }
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(
                    isLoading = false,
                    error = e.message ?: "Failed to load sessions"
                )
            }
        }
    }

    fun createSession(title: String, matchId: String? = null, focusAreas: List<String>? = null) {
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoading = true, error = null)
            try {
                val response = apiService.createSession(
                    AiCoachApiService.CreateSessionRequest(
                        type = if (focusAreas?.contains("profile") == true) "growth" else "conversation",
                        context = buildJsonObject {
                            put("title", title)
                            matchId?.let { put("matchId", it) }
                            focusAreas?.let { put("focusAreas", JsonArray(it.map { area -> JsonPrimitive(area) })) }
                        },
                    )
                )
                val body = if (response.isSuccessful) response.body() else null
                if (body != null) {
                    val session = toUiSession(body)
                    _uiState.value = _uiState.value.copy(
                        activeSession = session,
                        messages = session.messages,
                        sessions = listOf(session) + _uiState.value.sessions.filterNot { it.id == session.id },
                        showWelcome = false,
                        showNewSessionDialog = false,
                        isLoading = false
                    )
                } else {
                    _uiState.value = _uiState.value.copy(
                        isLoading = false,
                        error = "Could not create session"
                    )
                }
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(
                    isLoading = false,
                    error = e.message ?: "Failed to create session"
                )
            }
        }
    }

    fun loadSession(sessionId: String) {
        viewModelScope.launch {
            _uiState.value = _uiState.value.copy(isLoading = true, error = null)
            try {
                val response = apiService.getSession(sessionId)
                val body = if (response.isSuccessful) response.body() else null
                if (body != null) {
                    val session = toUiSession(body)
                    _uiState.value = _uiState.value.copy(
                        activeSession = session,
                        messages = session.messages,
                        sessions = listOf(session) + _uiState.value.sessions.filterNot { it.id == session.id },
                        showWelcome = false,
                        isLoading = false
                    )
                } else {
                    _uiState.value = _uiState.value.copy(isLoading = false, error = "Session not found")
                }
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(isLoading = false, error = e.message ?: "Failed to load session")
            }
        }
    }

    fun sendMessage(message: String) {
        val currentSession = _uiState.value.activeSession
        if (currentSession == null || currentSession.status != "active" || message.isBlank()) return

        val tempMessage = CoachMessage(
            id = java.util.UUID.randomUUID().toString(),
            role = "user",
            content = message,
            timestamp = java.time.Instant.now().toString(),
            metadata = null
        )

        _uiState.value = _uiState.value.copy(
            messages = _uiState.value.messages + tempMessage,
            isLoading = true
        )

        viewModelScope.launch {
            try {
                val response = apiService.sendMessage(currentSession.id, CoachMessageRequest(message.trim()))
                val body = if (response.isSuccessful) response.body() else null
                if (body != null) {
                    val session = toUiSession(body.session)
                    _uiState.value = _uiState.value.copy(
                        activeSession = session,
                        messages = session.messages,
                        sessions = listOf(session) + _uiState.value.sessions.filterNot { it.id == session.id },
                        isLoading = false
                    )
                } else {
                    // Remove temp message on error
                    _uiState.value = _uiState.value.copy(
                        messages = _uiState.value.messages.dropLast(1),
                        isLoading = false,
                        error = "Failed to send message"
                    )
                }
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(
                    messages = _uiState.value.messages.dropLast(1),
                    isLoading = false
                )
            }
        }
    }

    fun getQuickAdvice(category: String) {
        _uiState.value = _uiState.value.copy(
            showQuickAdviceLoading = true,
            loadingCategory = category
        )
        viewModelScope.launch {
            try {
                var session = _uiState.value.activeSession
                if (session == null) {
                    val type = when (category) {
                        "profile" -> "growth"
                        "dates" -> "planning"
                        "relationships" -> "compatibility"
                        "confidence" -> "wellness"
                        else -> "conversation"
                    }
                    val created = apiService.createSession(
                        AiCoachApiService.CreateSessionRequest(
                            type = type,
                            context = buildJsonObject { put("title", "$category coaching") },
                        )
                    )
                    if (!created.isSuccessful) throw IllegalStateException("Could not start a coaching session")
                    session = created.body()?.let(::toUiSession)
                }
                if (session == null) throw IllegalStateException("Could not load the coaching session")

                val response = apiService.sendMessage(
                    session.id,
                    CoachMessageRequest("Please give me practical, concise advice about $category."),
                )
                if (response.isSuccessful) {
                    response.body()?.let { result ->
                        val updatedSession = toUiSession(result.session)
                        _uiState.value = _uiState.value.copy(
                            activeSession = updatedSession,
                            messages = updatedSession.messages,
                            sessions = listOf(updatedSession) + _uiState.value.sessions.filterNot { it.id == updatedSession.id },
                            showWelcome = false,
                            showQuickAdviceLoading = false,
                            loadingCategory = null,
                        )
                    } ?: throw IllegalStateException("The coach returned an empty response")
                } else {
                    _uiState.value = _uiState.value.copy(
                        showQuickAdviceLoading = false,
                        loadingCategory = null
                    )
                }
            } catch (e: Exception) {
                _uiState.value = _uiState.value.copy(
                    showQuickAdviceLoading = false,
                    loadingCategory = null
                )
            }
        }
    }

    fun setSessionArchived(sessionId: String, archived: Boolean) {
        viewModelScope.launch {
            try {
                val status = if (archived) "archived" else "active"
                val response = apiService.updateSession(sessionId, UpdateSessionRequest(status))
                if (response.isSuccessful) {
                    _uiState.value = _uiState.value.copy(
                        sessions = _uiState.value.sessions.map { session ->
                            if (session.id == sessionId) session.copy(status = status) else session
                        },
                        activeSession = if (archived) _uiState.value.activeSession?.takeUnless { it.id == sessionId } else _uiState.value.activeSession,
                        messages = if (archived && _uiState.value.activeSession?.id == sessionId) emptyList() else _uiState.value.messages,
                    )
                }
            } catch (_: Exception) {
                // Keep the session state unchanged when the server did not confirm the update.
            }
        }
    }

    private fun toUiSession(session: CoachSessionDto): CoachSession {
        val title = (session.context["title"] as? JsonPrimitive)?.contentOrNull ?: session.type
        val messages = session.messages.map { message ->
            CoachMessage(
                id = message.id,
                role = if (message.role == "coach") "assistant" else message.role,
                content = message.content,
                timestamp = message.timestamp,
                metadata = null,
            )
        }
        return CoachSession(
            id = session.id,
            title = title,
            messages = messages,
            context = CoachContext(null, null, null, null),
            createdAt = session.createdAt,
            updatedAt = session.updatedAt,
            status = session.status,
        )
    }

    fun showSessionsDialog() {
        _uiState.value = _uiState.value.copy(showSessionsDialog = true)
    }

    fun hideSessionsDialog() {
        _uiState.value = _uiState.value.copy(showSessionsDialog = false)
    }

    fun showNewSessionDialog() {
        _uiState.value = _uiState.value.copy(showNewSessionDialog = true)
    }

    fun hideNewSessionDialog() {
        _uiState.value = _uiState.value.copy(showNewSessionDialog = false)
    }

    fun clearActiveSession() {
        _uiState.value = _uiState.value.copy(
            activeSession = null,
            messages = emptyList(),
            showWelcome = _uiState.value.sessions.isEmpty()
        )
    }
}
