package net.mugdho.merchant.core.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class ApiEnvelope<T>(
    val success: Boolean = true,
    val data: T? = null,
    val message: String? = null,
)

@Serializable
data class SimpleResponse(
    val success: Boolean = true,
    val message: String? = null,
)

@Serializable
data class AdminLoginRequest(
    val login: String,
    val password: String,
    @SerialName("return_tokens") val returnTokens: Boolean = true,
)

@Serializable
data class LoginUserDto(
    @SerialName("user_id") val userId: String = "",
    val email: String = "",
    @SerialName("first_name") val firstName: String = "",
    @SerialName("last_name") val lastName: String = "",
    @SerialName("tenant_id") val tenantId: String? = null,
    @SerialName("user_type") val userType: String = "isp",
    @SerialName("role_code") val roleCode: String = "",
    val permissions: Map<String, Boolean> = emptyMap(),
)

@Serializable
data class AdminLoginResponse(
    val authenticated: Boolean = false,
    val message: String? = null,
    @SerialName("access_token") val accessToken: String? = null,
    @SerialName("refresh_token") val refreshToken: String? = null,
    val user: LoginUserDto? = null,
)

@Serializable
data class RefreshRequest(
    @SerialName("refresh_token") val refreshToken: String? = null,
    @SerialName("return_tokens") val returnTokens: Boolean = true,
)

@Serializable
data class RefreshResponse(
    val success: Boolean = false,
    val authenticated: Boolean = false,
    @SerialName("access_token") val accessToken: String? = null,
    @SerialName("refresh_token") val refreshToken: String? = null,
)

@Serializable
data class LogoutRequest(
    @SerialName("refresh_token") val refreshToken: String? = null,
)

@Serializable
data class AppConfigResponse(
    val success: Boolean = true,
    @SerialName("app_key") val appKey: String = "merchant_app",
    @SerialName("app_name") val appName: String = "Merchant App",
    @SerialName("lifecycle_status") val lifecycleStatus: String = "active",
    @SerialName("latest_version_name") val latestVersionName: String = "1.0.0",
    @SerialName("latest_version_code") val latestVersionCode: Int = 1,
    @SerialName("min_supported_version_code") val minSupportedVersionCode: Int = 1,
    @SerialName("force_update") val forceUpdate: Boolean = false,
    @SerialName("update_available") val updateAvailable: Boolean = false,
    @SerialName("download_url") val downloadUrl: String = "",
    @SerialName("update_title") val updateTitle: String = "Update Available",
    @SerialName("update_message") val updateMessage: String = "",
    @SerialName("maintenance_mode") val maintenanceMode: Boolean = false,
    @SerialName("maintenance_message") val maintenanceMessage: String = "",
)

@Serializable
data class MerchantDashboardData(
    val ispName: String = "Broadband ISP",
    val logoUrl: String? = null,
    val role: String = "",
    val isAdmin: Boolean = true,
    val userName: String = "",
    val walletBalance: Double = 0.0,
    val todayMatchedAmount: Double = 0.0,
    val todayMatchedCount: Int = 0,
    val monthMatchedAmount: Double = 0.0,
    val unmatchedCount: Int = 0,
    val unmatchedAmount: Double = 0.0,
)

@Serializable
data class MfsIngestRequest(
    val gateway: String,
    @SerialName("payment_channel") val paymentChannel: String,
    @SerialName("source_type") val sourceType: String,
    val amount: Double,
    @SerialName("trx_id") val trxId: String,
    @SerialName("sender_phone") val senderPhone: String = "",
    val reference: String = "",
    @SerialName("allow_phone_match") val allowPhoneMatch: Boolean = false,
)

@Serializable
data class MfsIngestResponse(
    val success: Boolean = false,
    val duplicate: Boolean = false,
    val status: String = "unmatched",
    val reason: String? = null,
    val customerName: String? = null,
    val customerCode: String? = null,
    val amount: Double = 0.0,
    val trxId: String = "",
    val message: String? = null,
)

@Serializable
data class UnmatchedEventItem(
    val eventId: Long = 0L,
    val transactionId: Long? = null,
    val gateway: String = "bkash",
    val paymentChannel: String = "merchant_payment",
    val sourceType: String = "sms",
    val senderPhone: String = "",
    val amount: Double = 0.0,
    val trxId: String = "",
    val reference: String = "",
    val reason: String = "no_reference",
    val receiverName: String = "",
    val receivedAt: String = "",
)

@Serializable
data class MatchedEventItem(
    val eventId: Long = 0L,
    val gateway: String = "bkash",
    val paymentChannel: String = "merchant_payment",
    val amount: Double = 0.0,
    val trxId: String = "",
    val senderPhone: String = "",
    val reference: String = "",
    val customerId: String? = null,
    val customerCode: String = "",
    val customerName: String = "",
    val receivedAt: String = "",
    val reconciledAt: String? = null,
)

@Serializable
data class CustomerSearchItem(
    val customerId: String = "",
    val customerCode: String = "",
    val fullName: String = "",
    val phone: String = "",
    val pppoeUsername: String = "",
    val packageName: String = "",
    val packagePrice: Double = 0.0,
    val billingStatus: String = "",
)

@Serializable
data class AssignRequest(
    @SerialName("event_id") val eventId: Long? = null,
    @SerialName("transaction_id") val transactionId: Long? = null,
    @SerialName("customer_id") val customerId: String,
    val months: Int = 1,
)

@Serializable
data class IgnoreRequest(
    @SerialName("event_id") val eventId: Long? = null,
    @SerialName("transaction_id") val transactionId: Long? = null,
)
