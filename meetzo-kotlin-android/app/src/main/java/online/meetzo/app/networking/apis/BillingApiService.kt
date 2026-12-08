package online.meetzo.app.networking.apis

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import retrofit2.Response
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.Headers
import retrofit2.http.POST

/**
 * Billing, Orders, Coupons, History & Refund API endpoints matching
 * `meetzo-server/src/server/billing.ts` & `api.ts`.
 */
interface BillingApiService {

    @GET("api/billing/providers")
    @Headers("Content-Type: application/json")
    suspend fun getBillingProviders(): Response<BillingProvidersResponse>

    @POST("api/billing/create-order")
    @Headers("Content-Type: application/json")
    suspend fun createOrder(@Body request: CreateOrderRequest): Response<CreateOrderResponse>

    @POST("api/billing/verify-payment")
    @Headers("Content-Type: application/json")
    suspend fun verifyPayment(@Body request: VerifyPaymentRequest): Response<VerifyPaymentResponse>

    @POST("api/billing/validate-coupon")
    @Headers("Content-Type: application/json")
    suspend fun validateCoupon(@Body request: ValidateCouponRequest): Response<ValidateCouponResponse>

    @GET("api/billing/history")
    @Headers("Content-Type: application/json")
    suspend fun getPurchaseHistory(): Response<PurchaseHistoryResponse>

    @POST("api/billing/refund-request")
    @Headers("Content-Type: application/json")
    suspend fun requestRefund(@Body request: RefundRequestBody): Response<RefundRequestResponse>

    @POST("api/billing/refund-request/cancel")
    @Headers("Content-Type: application/json")
    suspend fun cancelRefundRequest(@Body request: CancelRefundBody): Response<OkResponse>
}

@Serializable
data class CreateOrderRequest(
    @SerialName("planId") val planId: String,
    @SerialName("uid") val uid: String? = null,
    @SerialName("couponCode") val couponCode: String? = null
)

@Serializable
data class CreateOrderResponse(
    @SerialName("orderId") val orderId: String = "",
    @SerialName("amount") val amount: Int = 0,
    @SerialName("currency") val currency: String = "INR",
    @SerialName("discountPercent") val discountPercent: Int = 0,
    @SerialName("couponCode") val couponCode: String? = null
)

@Serializable
data class VerifyPaymentRequest(
    @SerialName("razorpay_order_id") val razorpayOrderId: String,
    @SerialName("razorpay_payment_id") val razorpayPaymentId: String,
    @SerialName("razorpay_signature") val razorpaySignature: String,
    @SerialName("uid") val uid: String? = null,
    @SerialName("planId") val planId: String
)

@Serializable
data class VerifyPaymentResponse(
    @SerialName("success") val success: Boolean = false,
    @SerialName("alreadyFulfilled") val alreadyFulfilled: Boolean = false
)

@Serializable
data class ValidateCouponRequest(
    @SerialName("code") val code: String,
    @SerialName("planId") val planId: String? = null
)

@Serializable
data class ValidateCouponResponse(
    @SerialName("valid") val valid: Boolean = false,
    @SerialName("code") val code: String? = null,
    @SerialName("discountPercent") val discountPercent: Int? = null,
    @SerialName("description") val description: String? = null,
    @SerialName("baseAmountPaise") val baseAmountPaise: Int? = null,
    @SerialName("discountedAmountPaise") val discountedAmountPaise: Int? = null,
    @SerialName("error") val error: String? = null
)

@Serializable
data class RefundRequestInfo(
    @SerialName("id") val id: String = "",
    @SerialName("status") val status: String = "",
    @SerialName("reason") val reason: String = "",
    @SerialName("createdAt") val createdAt: String = ""
)

@Serializable
data class PurchaseHistoryItem(
    @SerialName("id") val id: String = "",
    @SerialName("planId") val planId: String = "",
    @SerialName("amount") val amount: Int = 0,
    @SerialName("currency") val currency: String = "INR",
    @SerialName("status") val status: String = "",
    @SerialName("provider") val provider: String = "",
    @SerialName("createdAt") val createdAt: String = "",
    @SerialName("refundRequest") val refundRequest: RefundRequestInfo? = null
)

@Serializable
data class PurchaseHistoryResponse(
    @SerialName("purchases") val purchases: List<PurchaseHistoryItem> = emptyList()
)

@Serializable
data class RefundRequestBody(
    @SerialName("paymentId") val paymentId: String,
    @SerialName("reason") val reason: String
)

@Serializable
data class RefundRequestResponse(
    @SerialName("ok") val ok: Boolean = false,
    @SerialName("request") val request: RefundRequestInfo? = null
)

@Serializable
data class CancelRefundBody(
    @SerialName("id") val id: String
)
