package online.meetzo.app.repository

import android.util.Log
import androidx.lifecycle.LiveData
import androidx.lifecycle.MutableLiveData
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import online.meetzo.app.MeetzoApplication
import online.meetzo.app.networking.ApiClient
import org.json.JSONObject
import retrofit2.Response
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Base repository class providing shared API execution and error parsing.
 */
@Singleton
open class BaseRepository @Inject constructor() {

    protected val apiClient: ApiClient = ApiClient.getInstance(MeetzoApplication.getInstance())
    protected open val scope: CoroutineScope = MeetzoApplication.getInstance().getApplicationScope()

    protected val TAG: String = this.javaClass.simpleName

    protected suspend fun <T> executeRequest(
        block: suspend () -> Result<T>
    ): Result<T> = withContext(Dispatchers.IO) {
        try {
            block()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.e(TAG, "Request failed: ${e.message}", e)
            Result.failure(e)
        }
    }

    protected suspend fun <T> safeApiCall(
        fallbackError: String = "Request failed",
        call: suspend () -> Response<T>
    ): Result<T> = withContext(Dispatchers.IO) {
        try {
            val response = call()
            val body = response.body()
            if (response.isSuccessful && body != null) {
                Result.success(body)
            } else {
                Result.failure(Exception(parseErrorMessage(response, fallbackError)))
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.e(TAG, "$fallbackError: ${e.message}", e)
            Result.failure(e)
        }
    }

    protected suspend fun safeUnitCall(
        fallbackError: String = "Request failed",
        call: suspend () -> Response<*>
    ): Result<Unit> = withContext(Dispatchers.IO) {
        try {
            val response = call()
            if (response.isSuccessful) {
                Result.success(Unit)
            } else {
                Result.failure(Exception(parseErrorMessage(response, fallbackError)))
            }
        } catch (e: CancellationException) {
            throw e
        } catch (e: Exception) {
            Log.e(TAG, "$fallbackError: ${e.message}", e)
            Result.failure(e)
        }
    }

    protected fun parseErrorMessage(response: Response<*>, fallback: String): String {
        val raw = runCatching { response.errorBody()?.string() }.getOrNull().orEmpty().trim()
        if (raw.isEmpty()) return "$fallback (${response.code()})"
        return runCatching {
            val obj = JSONObject(raw)
            obj.optString("error").takeIf { it.isNotBlank() }
                ?: obj.optString("message").takeIf { it.isNotBlank() }
                ?: raw
        }.getOrDefault(raw)
    }

    protected fun <T> executeWithLoading(
        loading: MutableLiveData<Boolean>,
        error: MutableLiveData<String?>,
        block: suspend () -> Result<T>
    ) {
        scope.launch {
            loading.postValue(true)
            error.postValue(null)
            val result = executeRequest(block)
            loading.postValue(false)
            result.onFailure { exception ->
                error.postValue(exception.message ?: "An error occurred")
            }
        }
    }

    protected fun <T> liveData(block: suspend () -> Result<T>): LiveData<Result<T>> {
        val liveData = MutableLiveData<Result<T>>()
        scope.launch {
            liveData.postValue(executeRequest(block))
        }
        return liveData
    }
}

sealed class Result<out T> {
    data class Success<out T>(val data: T) : Result<T>()
    data class Failure(val exception: Exception) : Result<Nothing>()

    companion object {
        fun <T> success(data: T): Result<T> = Success(data)
        fun <T> failure(exception: Exception): Result<T> = Failure(exception)
    }

    inline fun onSuccess(action: (T) -> Unit): Result<T> {
        if (this is Success) action(data)
        return this
    }

    inline fun onFailure(action: (Exception) -> Unit): Result<T> {
        if (this is Failure) action(exception)
        return this
    }

    inline fun <R> map(transform: (T) -> R): Result<R> {
        return when (this) {
            is Success -> Success(transform(data))
            is Failure -> Failure(exception)
        }
    }

    inline fun <R> flatMap(transform: (T) -> Result<R>): Result<R> {
        return when (this) {
            is Success -> transform(data)
            is Failure -> Failure(exception)
        }
    }

    val isSuccess: Boolean get() = this is Success
    val isFailure: Boolean get() = this is Failure
    val dataOrNull: T? get() = if (this is Success) data else null
    val exceptionOrNull: Exception? get() = if (this is Failure) exception else null

    /** Kotlin Result-compatible accessors used by existing ViewModels and screens. */
    fun getOrNull(): T? = dataOrNull

    fun getOrDefault(defaultValue: @UnsafeVariance T): T = when (this) {
        is Success -> data
        is Failure -> defaultValue
    }
}
