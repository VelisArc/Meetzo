package online.meetzo.app.repository

import online.meetzo.app.networking.apis.*
import javax.inject.Inject
import javax.inject.Singleton

/**
 * Repository for Billing, Coupons, Purchase History & Refund Requests.
 */
@Singleton
class BillingRepository @Inject constructor() : BaseRepository() {

    private val api: BillingApiService = apiClient.billingApi()

    suspend fun getProviders(): Result<BillingProvidersResponse> =
        safeApiCall("Failed to load billing providers") { api.getBillingProviders() }

    suspend fun validateCoupon(code: String, planId: String? = null): Result<ValidateCouponResponse> =
        safeApiCall("Failed to validate coupon") {
            api.validateCoupon(ValidateCouponRequest(code, planId))
        }

    suspend fun createOrder(planId: String, uid: String? = null, couponCode: String? = null): Result<CreateOrderResponse> =
        safeApiCall("Failed to create order") {
            api.createOrder(CreateOrderRequest(planId, uid, couponCode))
        }

    suspend fun verifyPayment(request: VerifyPaymentRequest): Result<VerifyPaymentResponse> =
        safeApiCall("Payment verification failed") { api.verifyPayment(request) }

    suspend fun getPurchaseHistory(): Result<List<PurchaseHistoryItem>> =
        safeApiCall("Failed to load purchase history") { api.getPurchaseHistory() }
            .map { it.purchases }

    suspend fun requestRefund(paymentId: String, reason: String): Result<RefundRequestResponse> =
        safeApiCall("Failed to request refund") {
            api.requestRefund(RefundRequestBody(paymentId, reason))
        }

    suspend fun cancelRefundRequest(id: String): Result<Unit> =
        safeUnitCall("Failed to cancel refund request") {
            api.cancelRefundRequest(CancelRefundBody(id))
        }
}
