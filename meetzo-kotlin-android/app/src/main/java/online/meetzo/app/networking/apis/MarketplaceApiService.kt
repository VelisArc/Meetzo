package online.meetzo.app.networking.apis

import retrofit2.Response
import retrofit2.http.*

/**
 * Marketplace & Creator Economy API Service
 * Provides access to products, orders, creator profiles, and monetization features
 */
interface MarketplaceApiService {

    // Products
    @POST("/api/marketplace/products")
    suspend fun createProduct(
        @Body request: ProductCreateRequest
    ): Response<ProductResponse>

    @GET("/api/marketplace/products")
    suspend fun listProducts(
        @Query("creatorId") creatorId: String? = null,
        @Query("status") status: String? = null,
        @Query("type") type: String? = null,
        @Query("category") category: String? = null,
        @Query("tag") tag: String? = null,
        @Query("search") search: String? = null,
        @Query("minPrice") minPrice: Int? = null,
        @Query("maxPrice") maxPrice: Int? = null,
        @Query("featured") featured: Boolean? = null,
        @Query("limit") limit: Int = 20,
        @Query("offset") offset: Int = 0,
        @Query("sortBy") sortBy: String? = null
    ): Response<ProductsResponse>

    @GET("/api/marketplace/products/{id}")
    suspend fun getProduct(
        @Path("id") id: String
    ): Response<ProductResponse>

    @PATCH("/api/marketplace/products/{id}")
    suspend fun updateProduct(
        @Path("id") id: String,
        @Body request: ProductUpdateRequest
    ): Response<ProductResponse>

    @POST("/api/marketplace/products/{id}/submit")
    suspend fun submitForReview(
        @Path("id") id: String
    ): Response<ProductResponse>

    // Orders
    @POST("/api/marketplace/orders")
    suspend fun createOrder(
        @Body request: OrderCreateRequest
    ): Response<OrderResponse>

    @GET("/api/marketplace/orders/{id}")
    suspend fun getOrder(
        @Path("id") id: String
    ): Response<OrderResponse>

    @POST("/api/marketplace/orders/{id}/pay")
    suspend fun payOrder(
        @Path("id") id: String,
        @Body request: OrderPaymentRequest
    ): Response<OrderResponse>

    @POST("/api/marketplace/orders/{id}/cancel")
    suspend fun cancelOrder(
        @Path("id") id: String,
        @Body request: OrderCancelRequest
    ): Response<OrderResponse>

    // Creator Profile
    @GET("/api/marketplace/creator/me")
    suspend fun getMyCreatorProfile(): Response<CreatorProfileResponse>

    @PATCH("/api/marketplace/creator/me")
    suspend fun updateCreatorProfile(
        @Body request: CreatorProfileUpdateRequest
    ): Response<CreatorProfileResponse>

    @GET("/api/marketplace/creator/me/transactions")
    suspend fun getCreatorTransactions(
        @Query("limit") limit: Int = 50
    ): Response<TransactionsResponse>

    @POST("/api/marketplace/creator/me/payout")
    suspend fun requestPayout(
        @Body request: PayoutRequest
    ): Response<PayoutResponse>

    // Affiliate
    @POST("/api/marketplace/affiliate/join")
    suspend fun joinAffiliateProgram(
        @Body request: AffiliateJoinRequest
    ): Response<AffiliateResponse>

    @POST("/api/marketplace/affiliate/links")
    suspend fun createAffiliateLink(
        @Body request: AffiliateLinkCreateRequest
    ): Response<AffiliateLinkResponse>

    // Coupons
    @POST("/api/marketplace/coupons")
    suspend fun createCoupon(
        @Body request: CouponCreateRequest
    ): Response<CouponResponse>

    @POST("/api/marketplace/coupons/apply")
    suspend fun applyCoupon(
        @Body request: CouponApplyRequest
    ): Response<OkResponse>

    // Reviews
    @POST("/api/marketplace/reviews")
    suspend fun createReview(
        @Body request: ReviewCreateRequest
    ): Response<ReviewResponse>

    @GET("/api/marketplace/products/{id}/reviews")
    suspend fun getProductReviews(
        @Path("id") id: String,
        @Query("limit") limit: Int = 20
    ): Response<ReviewsResponse>

    // Categories
    @GET("/api/marketplace/categories")
    suspend fun getCategories(
        @Query("parentId") parentId: String? = null
    ): Response<CategoriesResponse>
}

// Re-export models from MarketplaceModels.kt
typealias Product = online.meetzo.app.model.MarketplaceModels.Product
typealias ProductInventory = online.meetzo.app.model.MarketplaceModels.ProductInventory
typealias ProductVariant = online.meetzo.app.model.MarketplaceModels.ProductVariant
typealias VariantOption = online.meetzo.app.model.MarketplaceModels.VariantOption
typealias DigitalAsset = online.meetzo.app.model.MarketplaceModels.DigitalAsset
typealias ProductSEO = online.meetzo.app.model.MarketplaceModels.ProductSEO
typealias ProductSettings = online.meetzo.app.model.MarketplaceModels.ProductSettings
typealias ProductStats = online.meetzo.app.model.MarketplaceModels.ProductStats
typealias Order = online.meetzo.app.model.MarketplaceModels.Order
typealias OrderItem = online.meetzo.app.model.MarketplaceModels.OrderItem
typealias ShippingAddress = online.meetzo.app.model.MarketplaceModels.ShippingAddress
typealias DigitalDelivery = online.meetzo.app.model.MarketplaceModels.DigitalDelivery
typealias Transaction = online.meetzo.app.model.MarketplaceModels.Transaction
typealias CreatorProfile = online.meetzo.app.model.MarketplaceModels.CreatorProfile
typealias CreatorStats = online.meetzo.app.model.MarketplaceModels.CreatorStats
typealias PayoutSettings = online.meetzo.app.model.MarketplaceModels.PayoutSettings
typealias BankDetails = online.meetzo.app.model.MarketplaceModels.BankDetails
typealias AffiliateProgram = online.meetzo.app.model.MarketplaceModels.AffiliateProgram
typealias Affiliate = online.meetzo.app.model.MarketplaceModels.Affiliate
typealias AffiliateLink = online.meetzo.app.model.MarketplaceModels.AffiliateLink
typealias AffiliateStats = online.meetzo.app.model.MarketplaceModels.AffiliateStats
typealias Review = online.meetzo.app.model.MarketplaceModels.Review
typealias CreatorReviewResponse = online.meetzo.app.model.MarketplaceModels.CreatorReviewResponse
typealias Coupon = online.meetzo.app.model.MarketplaceModels.Coupon
typealias Category = online.meetzo.app.model.MarketplaceModels.Category
typealias Collection = online.meetzo.app.model.MarketplaceModels.Collection
typealias ProductsResponse = online.meetzo.app.model.MarketplaceModels.ProductsResponse
typealias ProductResponse = online.meetzo.app.model.MarketplaceModels.ProductResponse
typealias OrdersResponse = online.meetzo.app.model.MarketplaceModels.OrdersResponse
typealias OrderResponse = online.meetzo.app.model.MarketplaceModels.OrderResponse
typealias CreatorProfileResponse = online.meetzo.app.model.MarketplaceModels.CreatorProfileResponse
typealias TransactionsResponse = online.meetzo.app.model.MarketplaceModels.TransactionsResponse
typealias PayoutResponse = online.meetzo.app.model.MarketplaceModels.PayoutResponse
typealias PayoutResponseData = online.meetzo.app.model.MarketplaceModels.PayoutResponseData
typealias AffiliateResponse = online.meetzo.app.model.MarketplaceModels.AffiliateResponse
typealias AffiliateLinkResponse = online.meetzo.app.model.MarketplaceModels.AffiliateLinkResponse
typealias CouponResponse = online.meetzo.app.model.MarketplaceModels.CouponResponse
typealias ReviewsResponse = online.meetzo.app.model.MarketplaceModels.ReviewsResponse
typealias ReviewResponse = online.meetzo.app.model.MarketplaceModels.ReviewResponse
typealias CategoriesResponse = online.meetzo.app.model.MarketplaceModels.CategoriesResponse
typealias CollectionsResponse = online.meetzo.app.model.MarketplaceModels.CollectionsResponse
typealias ProductCreateRequest = online.meetzo.app.model.MarketplaceModels.ProductCreateRequest
typealias ProductUpdateRequest = online.meetzo.app.model.MarketplaceModels.ProductUpdateRequest
typealias OrderCreateRequest = online.meetzo.app.model.MarketplaceModels.OrderCreateRequest
typealias OrderItemRequest = online.meetzo.app.model.MarketplaceModels.OrderItemRequest
typealias OrderPaymentRequest = online.meetzo.app.model.MarketplaceModels.OrderPaymentRequest
typealias OrderCancelRequest = online.meetzo.app.model.MarketplaceModels.OrderCancelRequest
typealias CreatorProfileUpdateRequest = online.meetzo.app.model.MarketplaceModels.CreatorProfileUpdateRequest
typealias PayoutRequest = online.meetzo.app.model.MarketplaceModels.PayoutRequest
typealias AffiliateJoinRequest = online.meetzo.app.model.MarketplaceModels.AffiliateJoinRequest
typealias AffiliateLinkCreateRequest = online.meetzo.app.model.MarketplaceModels.AffiliateLinkCreateRequest
typealias CouponCreateRequest = online.meetzo.app.model.MarketplaceModels.CouponCreateRequest
typealias CouponApplyRequest = online.meetzo.app.model.MarketplaceModels.CouponApplyRequest
typealias ReviewCreateRequest = online.meetzo.app.model.MarketplaceModels.ReviewCreateRequest
