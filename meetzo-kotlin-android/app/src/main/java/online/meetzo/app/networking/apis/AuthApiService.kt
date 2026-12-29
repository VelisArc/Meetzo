package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.POST

/**
 * Authentication API endpoints matching `meetzo-server/src/server/auth.ts`
 * and `meetzo-server/src/server/api.ts`.
 */
interface AuthApiService {

    @GET("api/auth/me")
    @Headers("Content-Type: application/json")
    suspend fun getCurrentUser(): Response<AuthMeResponse>

    @POST("api/auth/email/send")
    @Headers("Content-Type: application/json")
    suspend fun emailSend(@Body request: EmailRequest): Response<EmailSendResponse>

    @POST("api/auth/email/verify")
    @Headers("Content-Type: application/json")
    suspend fun verifyEmail(@Body request: EmailVerifyRequest): Response<AuthResponse>

    @POST("api/auth/password/login")
    @Headers("Content-Type: application/json")
    suspend fun passwordLogin(@Body request: PasswordLoginRequest): Response<AuthResponse>

    @POST("api/auth/2fa/login")
    @Headers("Content-Type: application/json")
    suspend fun twoFactorLogin(@Body request: TwoFactorLoginRequest): Response<AuthResponse>

    @POST("api/auth/password/reset")
    @Headers("Content-Type: application/json")
    suspend fun resetPassword(@Body request: PasswordResetRequest): Response<AuthResponse>

    @POST("api/auth/password/change")
    @Headers("Content-Type: application/json")
    suspend fun changePassword(@Body request: PasswordChangeRequest): Response<TokenResponse>

    @POST("api/auth/password/strength")
    @Headers("Content-Type: application/json")
    suspend fun assessPasswordStrength(@Body request: PasswordStrengthRequest): Response<PasswordStrengthResponse>

    @POST("api/auth/google/native")
    @Headers("Content-Type: application/json")
    suspend fun googleNativeSignIn(@Body request: GoogleSignInRequest): Response<AuthResponse>

    @POST("api/auth/google/exchange")
    @Headers("Content-Type: application/json")
    suspend fun googleExchange(@Body request: GoogleExchangeRequest): Response<AuthResponse>

    @POST("api/account/reactivate")
    @Headers("Content-Type: application/json")
    suspend fun reactivateAccount(@Body request: ReactivateAccountRequest): Response<AuthResponse>

    @POST("api/account/reactivation-support")
    suspend fun requestReactivationSupport(@Body request: ReactivationSupportRequest): Response<OkResponse>

    @POST("api/auth/signout")
    @Headers("Content-Type: application/json")
    suspend fun signOut(@retrofit2.http.Header("x-refresh-token") refreshToken: String? = null): Response<OkResponse>

    @POST("api/auth/token")
    @Headers("Content-Type: application/json")
    suspend fun refreshToken(@Body request: RefreshTokenRequest): Response<TokenResponse>

    @POST("api/otp/send")
    @Headers("Content-Type: application/json")
    suspend fun deleteOtpSend(@Body request: DeleteOtpRequest = DeleteOtpRequest()): Response<OkResponse>

    @POST("api/otp/verify")
    @Headers("Content-Type: application/json")
    suspend fun deleteOtpVerify(@Body request: DeleteOtpVerifyRequest): Response<DeleteOtpVerifyResponse>

    @GET("api/public/config")
    @Headers("Content-Type: application/json")
    suspend fun getPublicConfig(): Response<PublicConfigResponse>

    @GET("api/billing/providers")
    @Headers("Content-Type: application/json")
    suspend fun getBillingProviders(): Response<BillingProvidersResponse>
}


@Serializable
data class EmailRequest(
    @SerialName("email") val email: String,
    @SerialName("signup") val signup: Boolean? = null,
    @SerialName("reset") val reset: Boolean? = null
)

@Serializable
data class EmailSendResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("delivered") val delivered: String? = null,
    @SerialName("purpose") val purpose: String? = null
)

@Serializable
data class EmailVerifyRequest(
    @SerialName("email") val email: String,
    @SerialName("code") val code: String,
    @SerialName("password") val password: String? = null,
    @SerialName("fullName") val fullName: String? = null,
    @SerialName("name") val name: String? = null
)

@Serializable
data class PasswordLoginRequest(
    @SerialName("email") val email: String,
    @SerialName("password") val password: String
)

@Serializable
data class PasswordResetRequest(
    @SerialName("email") val email: String,
    @SerialName("code") val code: String,
    @SerialName("password") val password: String
)

@Serializable
data class PasswordChangeRequest(
    @SerialName("currentPassword") val currentPassword: String? = null,
    @SerialName("newPassword") val newPassword: String
)

@Serializable
data class PasswordStrengthRequest(
    @SerialName("password") val password: String
)

@Serializable
data class PasswordStrengthResponse(
    @SerialName("score") val score: Int,
    @SerialName("label") val label: String
)

@Serializable
data class GoogleSignInRequest(
    @SerialName("idToken") val idToken: String
)

@Serializable
data class GoogleExchangeRequest(
    @SerialName("code") val code: String,
    @SerialName("codeVerifier") val codeVerifier: String
)

@Serializable
data class RefreshTokenRequest(
    @SerialName("refreshToken") val refreshToken: String
)

@Serializable
data class DeleteOtpRequest(
    @SerialName("email") val email: String? = null
)

@Serializable
data class DeleteOtpVerifyRequest(
    @SerialName("code") val code: String,
    @SerialName("email") val email: String? = null
)

@Serializable
data class DeleteOtpVerifyResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("proof") val proof: String? = null
)

@Serializable
data class AuthMeResponse(
    @SerialName("user") val user: AuthUser? = null
)

@Serializable
data class TwoFactorLoginRequest(
    @SerialName("challenge") val challenge: String,
    @SerialName("code") val code: String
)

@Serializable
data class ReactivateAccountRequest(
    @SerialName("reactivationToken") val reactivationToken: String
)

@Serializable
data class PendingDeletionChallenge(
    val reactivationToken: String,
    val supportToken: String? = null,
    val deletionRequestedAt: String? = null,
    val deletionScheduledAt: String? = null,
    val daysRemaining: Int = 7,
    val email: String? = null
)

@Serializable
data class ReactivationSupportRequest(val supportToken: String)

@Serializable
data class AuthResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("user") val user: AuthUser? = null,
    @SerialName("accessToken") val accessToken: String? = null,
    @SerialName("refreshToken") val refreshToken: String? = null,
    @SerialName("twoFactorRequired") val twoFactorRequired: Boolean = false,
    @SerialName("challenge") val challenge: String? = null,
    @SerialName("expiresInSeconds") val expiresInSeconds: Int? = null,
    @SerialName("error") val error: String? = null
)

@Serializable
data class AuthUser(
    @SerialName("uid") val uid: String? = null,
    @SerialName("email") val email: String? = null,
    @SerialName("name") val name: String? = null,
    @SerialName("picture") val picture: String? = null,
    @SerialName("provider") val provider: String? = null,
    @SerialName("hasPassword") val hasPassword: Boolean = false,
    @SerialName("emailVerified") val emailVerified: Boolean = false,
    @SerialName("createdAt") val createdAt: String? = null
)

@Serializable
data class TokenResponse(
    @SerialName("ok") val ok: Boolean = true,
    @SerialName("accessToken") val accessToken: String? = null,
    @SerialName("refreshToken") val refreshToken: String? = null
)

@Serializable
data class PublicAnnouncement(
    @SerialName("text") val text: String = "",
    @SerialName("level") val level: String = "info",
    @SerialName("link") val link: String? = null,
    @SerialName("expiresAt") val expiresAt: String? = null
)

@Serializable
data class PublicConfigResponse(
    @SerialName("productName") val productName: String? = "Meetzo",
    @SerialName("supportEmail") val supportEmail: String? = null,
    @SerialName("accentColor") val accentColor: String? = null,
    @SerialName("logoUrl") val logoUrl: String? = null,
    @SerialName("signupOpen") val signupOpen: Boolean = true,
    @SerialName("premiumEnabled") val premiumEnabled: Boolean = true,
    @SerialName("maintenanceMode") val maintenanceMode: Boolean = false,
    @SerialName("announcement") val announcement: PublicAnnouncement? = null
)

@Serializable
data class BillingProvidersResponse(
    @SerialName("razorpay") val razorpay: Boolean = false
)
