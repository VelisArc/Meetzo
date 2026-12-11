package online.meetzo.app.model

import kotlinx.serialization.json.JsonElement

import kotlinx.serialization.Serializable

object MarketplaceModels {

/**
 * Marketplace & Creator Economy Models
 * Data classes for products, orders, creator profiles, affiliate program
 */

@Serializable
data class Product(
    val id: String,
    val creatorId: String,
    val title: String,
    val description: String,
    val type: String, // "digital" | "physical" | "service" | "subscription" | "virtual_item" | "course" | "consultation" | "experience"
    val status: String, // "draft" | "pending_review" | "active" | "paused" | "rejected" | "archived"
    val category: String,
    val tags: List<String>,
    val price: Int,
    val currency: String,
    val compareAtPrice: Int? = null,
    val images: List<String>,
    val videos: List<String>? = null,
    val thumbnailUrl: String? = null,
    val inventory: ProductInventory,
    val variants: List<ProductVariant>,
    val digitalAssets: List<DigitalAsset>,
    val seo: ProductSEO,
    val settings: ProductSettings,
    val stats: ProductStats,
    val createdAt: String,
    val updatedAt: String,
    val publishedAt: String? = null
)

@Serializable
data class ProductInventory(
    val trackQuantity: Boolean,
    val quantity: Int,
    val lowStockThreshold: Int,
    val allowBackorder: Boolean,
    val sku: String? = null,
    val barcode: String? = null,
    val weight: Int? = null,
    val dimensions: Dimensions? = null
)

@Serializable
data class Dimensions(
    val length: Double,
    val width: Double,
    val height: Double
)

@Serializable
data class ProductVariant(
    val id: String,
    val name: String,
    val options: List<VariantOption>,
    val priceAdjustment: Int
)

@Serializable
data class VariantOption(
    val value: String,
    val sku: String? = null,
    val quantity: Int,
    val priceAdjustment: Int,
    val imageUrl: String? = null
)

@Serializable
data class DigitalAsset(
    val id: String,
    val name: String,
    val type: String, // "file" | "video" | "audio" | "document" | "software" | "license_key" | "download_link"
    val url: String,
    val size: Long,
    val mimeType: String,
    val downloadLimit: Int? = null,
    val expiryDays: Int? = null,
    val isLicenseKey: Boolean,
    val licenseKeys: List<String>? = null
)

@Serializable
data class ProductSEO(
    val metaTitle: String? = null,
    val metaDescription: String? = null,
    val slug: String,
    val keywords: List<String>
)

@Serializable
data class ProductSettings(
    val isFeatured: Boolean,
    val requiresShipping: Boolean,
    val shippingProfileId: String? = null,
    val taxCategory: String,
    val ageRestricted: Boolean,
    val adultContent: Boolean,
    val purchaseLimit: Int? = null,
    val saleStartDate: String? = null,
    val saleEndDate: String? = null,
    val salePrice: Int? = null,
    val visibility: String, // "public" | "unlisted" | "private" | "followers" | "subscribers"
    val allowReviews: Boolean,
    val allowQuestions: Boolean,
    val autoFulfillDigital: Boolean
)

@Serializable
data class ProductStats(
    val views: Int,
    val purchases: Int,
    val revenue: Long,
    val conversionRate: Double,
    val averageRating: Double,
    val reviewCount: Int,
    val favoriteCount: Int,
    val shareCount: Int
)

@Serializable
data class Order(
    val id: String,
    val buyerId: String,
    val items: List<OrderItem>,
    val subtotal: Int,
    val tax: Int,
    val shipping: Int,
    val discount: Int,
    val total: Int,
    val currency: String,
    val status: String, // "pending" | "paid" | "processing" | "shipped" | "delivered" | "completed" | "cancelled" | "refunded" | "disputed"
    val paymentId: String? = null,
    val paymentMethod: String? = null,
    val shippingAddress: ShippingAddress? = null,
    val billingAddress: ShippingAddress? = null,
    val notes: String? = null,
    val metadata: Map<String, JsonElement>? = null,
    val fulfilledAt: String? = null,
    val cancelledAt: String? = null,
    val refundedAt: String? = null,
    val createdAt: String,
    val updatedAt: String
)

@Serializable
data class OrderItem(
    val id: String,
    val productId: String,
    val variantId: String? = null,
    val variantOptions: Map<String, String>? = null,
    val quantity: Int,
    val unitPrice: Int,
    val totalPrice: Int,
    val creatorId: String,
    val commissionRate: Double,
    val commissionAmount: Int,
    val fulfillmentStatus: String, // "pending" | "processing" | "fulfilled" | "cancelled"
    val digitalDelivery: DigitalDelivery? = null
)

@Serializable
data class DigitalDelivery(
    val downloadUrl: String,
    val downloadCount: Int,
    val downloadLimit: Int,
    val expiresAt: String,
    val licenseKey: String? = null
)

@Serializable
data class ShippingAddress(
    val name: String,
    val line1: String,
    val line2: String? = null,
    val city: String,
    val state: String,
    val postalCode: String,
    val country: String,
    val phone: String? = null,
    val email: String? = null
)

@Serializable
data class Transaction(
    val id: String,
    val orderId: String? = null,
    val userId: String,
    val creatorId: String? = null,
    val type: String, // "purchase" | "subscription" | "tip" | "commission" | "payout" | "refund" | "fee"
    val amount: Int,
    val currency: String,
    val status: String, // "pending" | "completed" | "failed" | "refunded"
    val description: String,
    val fee: Int,
    val netAmount: Int,
    val metadata: Map<String, JsonElement>? = null,
    val createdAt: String,
    val completedAt: String? = null
)

@Serializable
data class CreatorProfile(
    val uid: String,
    val displayName: String,
    val bio: String,
    val avatarUrl: String? = null,
    val bannerUrl: String? = null,
    val website: String? = null,
    val socialLinks: Map<String, String>,
    val categories: List<String>,
    val isVerified: Boolean,
    val verificationTier: String, // "none" | "basic" | "premium" | "partner"
    val stats: CreatorStats,
    val payoutSettings: PayoutSettings,
    val affiliateProgram: AffiliateProgram,
    val createdAt: String,
    val updatedAt: String
)

@Serializable
data class CreatorStats(
    val totalProducts: Int,
    val activeProducts: Int,
    val totalSales: Int,
    val totalRevenue: Long,
    val totalOrders: Int,
    val averageRating: Double,
    val totalFollowers: Int,
    val monthlyRevenue: Long,
    val pendingPayout: Long,
    val lifetimePayout: Long
)

@Serializable
data class PayoutSettings(
    val minimumPayout: Long,
    val payoutSchedule: String, // "daily" | "weekly" | "biweekly" | "monthly"
    val payoutDay: Int,
    val autoPayout: Boolean,
    val defaultMethod: String, // "bank_transfer" | "paypal" | "stripe" | "wise" | "crypto"
    val bankDetails: BankDetails? = null,
    val paypalEmail: String? = null,
    val stripeAccountId: String? = null,
    val wiseAccountId: String? = null,
    val cryptoAddress: String? = null
)

@Serializable
data class BankDetails(
    val accountHolderName: String,
    val accountNumber: String,
    val routingNumber: String,
    val bankName: String,
    val accountType: String, // "checking" | "savings"
    val swiftBic: String? = null,
    val iban: String? = null,
    val country: String
)

@Serializable
data class AffiliateProgram(
    val isEnabled: Boolean,
    val commissionRate: Int,
    val cookieDuration: Int,
    val minimumPayout: Long,
    val approvedAffiliates: Int,
    val totalReferrals: Int,
    val totalCommissions: Long
)

@Serializable
data class Affiliate(
    val id: String,
    val creatorId: String,
    val affiliateId: String,
    val status: String, // "pending" | "active" | "suspended" | "terminated"
    val commissionRate: Int,
    val customLinks: List<AffiliateLink>,
    val stats: AffiliateStats,
    val joinedAt: String
)

@Serializable
data class AffiliateLink(
    val id: String,
    val productId: String? = null,
    val url: String,
    val code: String,
    val clicks: Int,
    val conversions: Int,
    val revenue: Long,
    val createdAt: String
)

@Serializable
data class AffiliateStats(
    val totalClicks: Int,
    val totalConversions: Int,
    val totalRevenue: Long,
    val pendingCommissions: Long,
    val paidCommissions: Long,
    val conversionRate: Double
)

@Serializable
data class Review(
    val id: String,
    val productId: String,
    val buyerId: String,
    val orderId: String,
    val rating: Int,
    val title: String,
    val content: String,
    val images: List<String>,
    val isVerifiedPurchase: Boolean,
    val isAnonymous: Boolean,
    val helpfulCount: Int,
    val unhelpfulCount: Int,
    val creatorResponse: CreatorReviewResponse? = null,
    val createdAt: String,
    val updatedAt: String
)

@Serializable
data class CreatorReviewResponse(
    val content: String,
    val respondedAt: String
)

@Serializable
data class Coupon(
    val id: String,
    val creatorId: String,
    val code: String,
    val name: String,
    val description: String,
    val type: String, // "percentage" | "fixed" | "free_shipping"
    val value: Int,
    val currency: String,
    val minOrderAmount: Int? = null,
    val maxDiscount: Int? = null,
    val usageLimit: Int,
    val usageCount: Int,
    val perUserLimit: Int,
    val appliesTo: String, // "all" | "products" | "categories" | "collections"
    val targetIds: List<String>,
    val startsAt: String,
    val expiresAt: String? = null,
    val isActive: Boolean,
    val createdAt: String
)

@Serializable
data class Category(
    val id: String,
    val name: String,
    val slug: String,
    val description: String,
    val parentId: String? = null,
    val imageUrl: String? = null,
    val sortOrder: Int,
    val isActive: Boolean,
    val productCount: Int
)

@Serializable
data class Collection(
    val id: String,
    val creatorId: String,
    val name: String,
    val description: String,
    val productIds: List<String>,
    val isPublic: Boolean,
    val sortOrder: Int,
    val createdAt: String,
    val updatedAt: String
)

// Response DTOs
@Serializable
data class ProductsResponse(
    val products: List<Product>,
    val total: Int
)

@Serializable
data class ProductResponse(
    val product: Product
)

@Serializable
data class OrdersResponse(
    val orders: List<Order>
)

@Serializable
data class OrderResponse(
    val order: Order
)

@Serializable
data class CreatorProfileResponse(
    val profile: CreatorProfile
)

@Serializable
data class TransactionsResponse(
    val transactions: List<Transaction>
)

@Serializable
data class PayoutResponse(
    val payout: PayoutResponseData
)

@Serializable
data class PayoutResponseData(
    val id: String,
    val creatorId: String,
    val amount: Long,
    val currency: String,
    val status: String,
    val method: String,
    val accountDetails: Map<String, String>,
    val transactions: List<String>,
    val fee: Int,
    val netAmount: Long,
    val processedAt: String? = null,
    val failedReason: String? = null,
    val createdAt: String
)

@Serializable
data class AffiliateResponse(
    val affiliate: Affiliate
)

@Serializable
data class AffiliateLinkResponse(
    val link: AffiliateLink
)

@Serializable
data class CouponResponse(
    val coupon: Coupon
)

@Serializable
data class ReviewsResponse(
    val reviews: List<Review>
)

@Serializable
data class ReviewResponse(
    val review: Review
)

@Serializable
data class CategoriesResponse(
    val categories: List<Category>
)

@Serializable
data class CollectionsResponse(
    val collections: List<Collection>
)

@Serializable
data class OkResponse(
    val ok: Boolean = true
)

// Request DTOs
@Serializable
data class ProductCreateRequest(
    val title: String,
    val description: String,
    val type: String,
    val category: String,
    val tags: List<String>? = null,
    val price: Int,
    val currency: String? = null,
    val compareAtPrice: Int? = null,
    val images: List<String>,
    val videos: List<String>? = null,
    val inventory: ProductInventory? = null,
    val variants: List<ProductVariant>? = null,
    val digitalAssets: List<DigitalAsset>? = null,
    val seo: ProductSEO? = null,
    val settings: ProductSettings? = null
)

@Serializable
data class ProductUpdateRequest(
    val title: String? = null,
    val description: String? = null,
    val category: String? = null,
    val tags: List<String>? = null,
    val price: Int? = null,
    val currency: String? = null,
    val compareAtPrice: Int? = null,
    val images: List<String>? = null,
    val videos: List<String>? = null,
    val inventory: ProductInventory? = null,
    val variants: List<ProductVariant>? = null,
    val digitalAssets: List<DigitalAsset>? = null,
    val seo: ProductSEO? = null,
    val settings: ProductSettings? = null,
    val status: String? = null
)

@Serializable
data class OrderCreateRequest(
    val items: List<OrderItemRequest>,
    val shippingAddress: ShippingAddress? = null,
    val billingAddress: ShippingAddress? = null,
    val couponCode: String? = null
)

@Serializable
data class OrderItemRequest(
    val productId: String,
    val variantId: String? = null,
    val variantOptions: Map<String, String>? = null,
    val quantity: Int
)

@Serializable
data class OrderPaymentRequest(
    val paymentId: String,
    val paymentMethod: String
)

@Serializable
data class OrderCancelRequest(
    val reason: String? = null
)

@Serializable
data class CreatorProfileUpdateRequest(
    val displayName: String? = null,
    val bio: String? = null,
    val avatarUrl: String? = null,
    val bannerUrl: String? = null,
    val website: String? = null,
    val socialLinks: Map<String, String>? = null,
    val categories: List<String>? = null,
    val payoutSettings: PayoutSettings? = null
)

@Serializable
data class PayoutRequest(
    val amount: Long,
    val method: String? = null
)

@Serializable
data class AffiliateJoinRequest(
    val creatorId: String
)

@Serializable
data class AffiliateLinkCreateRequest(
    val productId: String? = null
)

@Serializable
data class CouponCreateRequest(
    val code: String,
    val name: String,
    val description: String,
    val type: String, // "percentage" | "fixed" | "free_shipping"
    val value: Int,
    val currency: String,
    val minOrderAmount: Int? = null,
    val maxDiscount: Int? = null,
    val usageLimit: Int,
    val perUserLimit: Int,
    val appliesTo: String, // "all" | "products" | "categories" | "collections"
    val targetIds: List<String>,
    val startsAt: String,
    val expiresAt: String? = null
)

@Serializable
data class CouponApplyRequest(
    val code: String
)

@Serializable
data class ReviewCreateRequest(
    val productId: String,
    val orderId: String,
    val rating: Int,
    val title: String,
    val content: String,
    val images: List<String>? = null,
    val isAnonymous: Boolean? = null
)

}
