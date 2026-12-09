package online.meetzo.app.viewmodel

import android.app.Application
import androidx.lifecycle.AndroidViewModel
import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import androidx.lifecycle.viewModelScope
import dagger.hilt.android.lifecycle.HiltViewModel
import kotlinx.coroutines.launch
import online.meetzo.app.networking.apis.MatchQuestion
import online.meetzo.app.networking.apis.MatchQuestionCategoryProgress
import online.meetzo.app.networking.apis.QuestionRankedMatch
import online.meetzo.app.networking.apis.SaveMatchAnswerInput
import online.meetzo.app.networking.apis.SaveMatchAnswersRequest
import online.meetzo.app.repository.MatchQuestionsRepository
import online.meetzo.app.repository.Result
import javax.inject.Inject

/**
 * ViewModel for the Question Match feature: answer the server-owned question
 * bank, track completion, and surface people ranked by answer compatibility.
 */
@HiltViewModel
class QuestionMatchViewModel @Inject constructor(
    application: Application,
    private val repository: MatchQuestionsRepository
) : AndroidViewModel(application) {

    private val _questions = MutableLiveData<List<MatchQuestion>>(emptyList())
    val questions: LiveData<List<MatchQuestion>> = _questions

    private val _categories = MutableLiveData<List<MatchQuestionCategoryProgress>>(emptyList())
    val categories: LiveData<List<MatchQuestionCategoryProgress>> = _categories

    private val _completion = MutableLiveData(0)
    val completion: LiveData<Int> = _completion

    private val _answeredCount = MutableLiveData(0)
    val answeredCount: LiveData<Int> = _answeredCount

    private val _totalCount = MutableLiveData(0)
    val totalCount: LiveData<Int> = _totalCount

    private val _rankedMatches = MutableLiveData<List<QuestionRankedMatch>>(emptyList())
    val rankedMatches: LiveData<List<QuestionRankedMatch>> = _rankedMatches

    private val _loading = MutableLiveData(false)
    val loading: LiveData<Boolean> = _loading

    private val _saving = MutableLiveData(false)
    val saving: LiveData<Boolean> = _saving

    private val _refreshingMatches = MutableLiveData(false)
    val refreshingMatches: LiveData<Boolean> = _refreshingMatches

    private val _error = MutableLiveData<String?>(null)
    val error: LiveData<String?> = _error

    private val _notice = MutableLiveData<String?>(null)
    val notice: LiveData<String?> = _notice

    /** questionId -> selected option ids for the local draft state. */
    private val _draftAnswers = MutableLiveData<Map<String, Set<String>>>(emptyMap())
    val draftAnswers: LiveData<Map<String, Set<String>>> = _draftAnswers

    /** questionId -> selected importance level ("little" | "somewhat" | "very"). */
    private val _draftImportance = MutableLiveData<Map<String, String>>(emptyMap())
    val draftImportance: LiveData<Map<String, String>> = _draftImportance

    private var activeCategory: String? = null

    fun loadAll(category: String? = null) {
        activeCategory = category
        viewModelScope.launch {
            _loading.postValue(true)
            _error.postValue(null)
            when (val summaryResult = repository.summary()) {
                is Result.Success -> {
                    _categories.postValue(summaryResult.data.categories)
                    _completion.postValue(summaryResult.data.completion)
                    _answeredCount.postValue(summaryResult.data.answered)
                    _totalCount.postValue(summaryResult.data.total)
                }
                is Result.Failure -> _error.postValue(summaryResult.exceptionOrNull?.message)
            }
            when (val questionsResult = repository.questions(category = category, limit = 100)) {
                is Result.Success -> {
                    val list = questionsResult.data.questions
                    _questions.postValue(list)
                    // Seed draft state from the user's existing answers.
                    val seeded = list.mapNotNull { q ->
                        q.myAnswer?.let { q.id to it.answerIds.toSet() }
                    }.toMap()
                    _draftAnswers.postValue(seeded)
                    val seededImportance = list.mapNotNull { q ->
                        q.myAnswer?.let { q.id to it.importance }
                    }.toMap()
                    _draftImportance.postValue(seededImportance)
                }
                is Result.Failure -> _error.postValue(
                    questionsResult.exceptionOrNull?.message ?: "Could not load questions"
                )
            }
            _loading.postValue(false)
        }
    }

    /** Toggle an option for a question. Single-choice questions replace; multi-select toggles. */
    fun toggleOption(question: MatchQuestion, optionId: String) {
        val current = _draftAnswers.value.orEmpty()
        val existing = current[question.id] ?: emptySet()
        val updated = if (question.type == "multi_select") {
            if (existing.contains(optionId)) existing - optionId else existing + optionId
        } else {
            if (existing == setOf(optionId)) emptySet() else setOf(optionId)
        }
        _draftAnswers.postValue(current + (question.id to updated))
    }

    fun toggleImportance(question: MatchQuestion, importance: String) {
        val normalized = when (importance.lowercase()) {
            "little", "somewhat", "very" -> importance.lowercase()
            else -> return
        }
        val current = _draftImportance.value.orEmpty()
        _draftImportance.postValue(current + (question.id to normalized))
    }

    fun saveAnswers() {
        val drafts = _draftAnswers.value.orEmpty()
        val importanceDrafts = _draftImportance.value.orEmpty()
        val questionsById = _questions.value.orEmpty().associateBy { it.id }
        val payload = drafts.mapNotNull { (questionId, selected) ->
            val question = questionsById[questionId] ?: return@mapNotNull null
            if (selected.isEmpty()) return@mapNotNull null
            val chosenImportance = importanceDrafts[questionId] ?: question.myAnswer?.importance ?: "somewhat"
            SaveMatchAnswerInput(
                questionId = questionId,
                answerIds = selected.toList(),
                importance = chosenImportance,
                acceptableAnswerIds = question.suggestedAcceptableAnswerIds,
                acceptableImportance = chosenImportance,
                isPublic = question.myAnswer?.isPublic ?: true
            )
        }
        if (payload.isEmpty()) {
            _notice.postValue("Answer at least one question first")
            return
        }
        viewModelScope.launch {
            _saving.postValue(true)
            when (val result = repository.save(SaveMatchAnswersRequest(payload))) {
                is Result.Success -> {
                    _notice.postValue("Saved ${result.dataOrNull?.saved ?: payload.size} answers")
                    // Refresh progress and question bank so completion reflects new state.
                    loadAll(activeCategory)
                }
                is Result.Failure -> _error.postValue(result.exceptionOrNull?.message ?: "Could not save answers")
            }
            _saving.postValue(false)
        }
    }

    fun clearAnswer(questionId: String) {
        viewModelScope.launch {
            _saving.postValue(true)
            when (val result = repository.delete(questionId)) {
                is Result.Success -> {
                    val current = _draftAnswers.value.orEmpty().toMutableMap()
                    current.remove(questionId)
                    _draftAnswers.postValue(current)
                    loadAll(activeCategory)
                }
                is Result.Failure -> _error.postValue(result.exceptionOrNull?.message ?: "Could not remove answer")
            }
            _saving.postValue(false)
        }
    }

    fun loadRankedMatches() {
        viewModelScope.launch {
            _refreshingMatches.postValue(true)
            when (val result = repository.rankedMatches(10)) {
                is Result.Success -> _rankedMatches.postValue(result.data.matches)
                is Result.Failure -> _error.postValue(result.exceptionOrNull?.message ?: "Could not load ranked matches")
            }
            _refreshingMatches.postValue(false)
        }
    }

    fun clearMessages() {
        _error.postValue(null)
        _notice.postValue(null)
    }
}
