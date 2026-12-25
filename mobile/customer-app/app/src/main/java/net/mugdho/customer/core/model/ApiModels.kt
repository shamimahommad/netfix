package net.mugdho.customer.core.model

import kotlinx.serialization.ExperimentalSerializationApi
import kotlinx.serialization.KSerializer
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.descriptors.PrimitiveKind
import kotlinx.serialization.descriptors.PrimitiveSerialDescriptor
import kotlinx.serialization.descriptors.SerialDescriptor
import kotlinx.serialization.encoding.Decoder
import kotlinx.serialization.encoding.Encoder
import kotlinx.serialization.json.JsonDecoder
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonPrimitive

object FlexibleStringSerializer : KSerializer<String?> {
    override val descriptor: SerialDescriptor =
        PrimitiveSerialDescriptor("FlexibleString", PrimitiveKind.STRING)

    @OptIn(ExperimentalSerializationApi::class)
    override fun serialize(encoder: Encoder, value: String?) {
        if (value == null) encoder.encodeNull() else encoder.encodeString(value)
    }

    override fun deserialize(decoder: Decoder): String? {
        if (decoder is JsonDecoder) {
            val element = decoder.decodeJsonElement()
            if (element is JsonNull) return null
            if (element is JsonPrimitive) return element.content
            return element.toString()
        }
        return decoder.decodeString()
    }
}

@Serializable
data class ApiEnvelope<T>(
    val success: Boolean = true,
    val message: String? = null,
    val data: T? = null,
    val meta: PaginationMeta? = null,
)

@Serializable
data class PaginationMeta(
    val total: Int = 0,
    val page: Int = 1,
    val limit: Int = 20,
    val totalPages: Int = 1,
    val preset: String? = null,
)

@Serializable
data class SimpleActionResponse(
    val success: Boolean = false,
    val message: String? = null,
)

@Serializable
data class CustomerLoginRequest(
    val login: String,
    val phone: String,
    @SerialName("return_tokens") val returnTokens: Boolean = true,
)

@Serializable
data class CustomerLoginResponse(
    val authenticated: Boolean = false,
    val message: String? = null,
    @SerialName("access_token") val accessToken: String? = null,
    @SerialName("refresh_token") val refreshToken: String? = null,
    @SerialName("expires_in") val expiresIn: Long? = null,
    val company: CompanyInfo? = null,
    val user: AuthUser? = null,
    @SerialName("redirect_url") val redirectUrl: String? = null,
)

@Serializable
data class AuthUser(
    @SerialName("user_id") val userId: String? = null,
    val email: String? = null,
    @SerialName("first_name") val firstName: String? = null,
    @SerialName("tenant_id") val tenantId: String? = null,
    val company: CompanyInfo? = null,
)

@Serializable
data class RefreshRequest(
    @SerialName("refresh_token") val refreshToken: String,
    @SerialName("return_tokens") val returnTokens: Boolean = true,
)

@Serializable
data class RefreshResponse(
    val success: Boolean = false,
    val authenticated: Boolean = false,
    @SerialName("access_token") val accessToken: String? = null,
    @SerialName("refresh_token") val refreshToken: String? = null,
    @SerialName("expires_in") val expiresIn: Long? = null,
)

@Serializable
data class LogoutRequest(
    @SerialName("refresh_token") val refreshToken: String? = null,
)

@Serializable
data class CompanyInfo(
    val tenantId: String = "",
    val name: String = "Broadband ISP",
    val logoUrl: String? = null,
    val supportPhone: String? = null,
    val email: String? = null,
    val address: String? = null,
)

@Serializable
data class CustomerProfile(
    val customerId: String = "",
    val fullName: String = "",
    val customerCode: String = "",
    val phone: String? = null,
    val email: String? = null,
    val address: String? = null,
    val installationAddress: String? = null,
    val billingAddress: String? = null,
)

@Serializable
data class OnuInfo(
    val rxPower: Double? = null,
    val power: String = "—",
    val status: String = "offline",
    val laserStatus: String = "offline",
    val oltName: String? = null,
    val ponPort: String? = null,
    val onuId: String? = null,
    val onuMac: String? = null,
    val uptime: String? = null,
    val lastSync: String? = null,
)

@Serializable
data class RouterInfo(
    val routerName: String = "PPPoE Router",
    val routerIp: String? = null,
    val macAddress: String = "—",
    val deviceVendor: String = "Standard Router",
    val currentIp: String = "—",
    val protocol: String = "PPPOE",
    val uptimeSeconds: Long = 0,
    val uptimeFormatted: String = "0m",
    val lastOnlineAt: String? = null,
    val lastOfflineAt: String? = null,
    val lastDisconnectReason: String? = null,
)

@Serializable
data class MonthlyUsageInfo(
    val downloadBytes: Long = 0,
    val uploadBytes: Long = 0,
    val totalBytes: Long = 0,
    val downloadGB: Double = 0.0,
    val uploadGB: Double = 0.0,
    val totalGB: Double = 0.0,
    val monthName: String = "",
    val disconnectCount: Int = 0,
    val quotaGB: Double? = null,
    val isUnlimited: Boolean = true,
)

@Serializable
data class NetworkSnapshot(
    val onlineStatus: Boolean = false,
    val username: String = "",
    val password: String? = null,
    val uploadBytes: Long = 0,
    val downloadBytes: Long = 0,
    val currentSessionUploadBytes: Long = 0,
    val currentSessionDownloadBytes: Long = 0,
)

@Serializable
data class InvoiceItem(
    val invoiceId: String = "",
    val invoiceNumber: String = "",
    val totalAmount: Double = 0.0,
    val paidAmount: Double = 0.0,
    val balanceDue: Double = 0.0,
    val status: String = "pending",
    val invoiceDate: String? = null,
    val dueDate: String? = null,
    val remarks: String? = null,
)

@Serializable
data class CustomerDashboardData(
    val company: CompanyInfo? = null,
    val customer: CustomerProfile = CustomerProfile(),
    val packageName: String = "Broadband Plan",
    val expiryDate: String? = null,
    val billingStatus: String = "Paid",
    val balance: Double = 0.0,
    val planPrice: Double = 0.0,
    val onu: OnuInfo = OnuInfo(),
    val router: RouterInfo = RouterInfo(),
    val monthlyUsage: MonthlyUsageInfo = MonthlyUsageInfo(),
    val recentInvoices: List<InvoiceItem> = emptyList(),
    val totalInvoices: Int = 0,
    val network: NetworkSnapshot = NetworkSnapshot(),
)

@Serializable
data class LiveTrafficData(
    @SerialName("download_bps") val downloadBps: Double = 0.0,
    @SerialName("upload_bps") val uploadBps: Double = 0.0,
    @SerialName("rx_bps") val rxBps: Double = 0.0,
    @SerialName("tx_bps") val txBps: Double = 0.0,
    @SerialName("rx_mbps") val rxMbps: Double? = null,
    @SerialName("tx_mbps") val txMbps: Double? = null,
    @SerialName("download_kbps") val downloadKbps: Double? = null,
    @SerialName("upload_kbps") val uploadKbps: Double? = null,
    @SerialName("download_mbps") val downloadMbpsRaw: Double? = null,
    @SerialName("upload_mbps") val uploadMbpsRaw: Double? = null,
    @SerialName("uptime_seconds") val uptimeSeconds: Long = 0,
    @SerialName("uptime_formatted") val uptimeFormatted: String? = null,
    val uptime: String? = null,
    @SerialName("current_ip") val currentIp: String? = null,
    val ip: String? = null,
    val mac: String? = null,
    @SerialName("download_bytes") val downloadBytes: Long = 0,
    @SerialName("upload_bytes") val uploadBytes: Long = 0,
    val status: String = "offline",
    val username: String = "",
    @SerialName("router_name") val routerName: String = "PPPoE Router",
) {
    val effectiveDownloadBps: Double
        get() = when {
            downloadBps > 0 -> downloadBps
            rxBps > 0 -> rxBps
            rxMbps != null && rxMbps > 0 -> rxMbps * 1_000_000.0
            downloadMbpsRaw != null && downloadMbpsRaw > 0 -> downloadMbpsRaw * 1_000_000.0
            downloadKbps != null && downloadKbps > 0 -> downloadKbps * 1_000.0
            else -> 0.0
        }

    val effectiveUploadBps: Double
        get() = when {
            uploadBps > 0 -> uploadBps
            txBps > 0 -> txBps
            txMbps != null && txMbps > 0 -> txMbps * 1_000_000.0
            uploadMbpsRaw != null && uploadMbpsRaw > 0 -> uploadMbpsRaw * 1_000_000.0
            uploadKbps != null && uploadKbps > 0 -> uploadKbps * 1_000.0
            else -> 0.0
        }
}

@Serializable
data class DailyUsageItem(
    val date: String = "",
    val downloadBytes: Long = 0,
    val uploadBytes: Long = 0,
    val totalBytes: Long = 0,
    val downloadGb: Double = 0.0,
    val uploadGb: Double = 0.0,
    val totalGb: Double = 0.0,
    val uptimeSeconds: Long = 0,
    val uptimeFormatted: String = "0m",
    val sessionCount: Int = 0,
)

@Serializable
data class SessionLogSummary(
    val preset: String = "all",
    val startDate: String? = null,
    val endDate: String? = null,
    val totalSessions: Int = 0,
    val totalDisconnects: Int = 0,
    val totalDownloadGb: Double = 0.0,
    val totalUploadGb: Double = 0.0,
    val totalUsageGb: Double = 0.0,
    val totalUptimeFormatted: String = "0m",
    val assignedIps: List<String> = emptyList(),
    val averageSessionFormatted: String = "0m",
    val lastDisconnectedAt: String? = null,
    val currentOnline: Boolean = false,
    val dailyBreakdown: List<DailyUsageItem> = emptyList(),
)

@Serializable
data class SessionLogEntry(
    val id: String = "",
    val username: String = "",
    val connectedAt: String? = null,
    val disconnectedAt: String? = null,
    val uploadBytes: Long = 0,
    val downloadBytes: Long = 0,
    val durationSeconds: Long = 0,
    @SerialName("session_time_formatted") val durationFormatted: String = "0m",
    val terminateCause: String? = null,
    val callerMac: String? = null,
    val framedIp: String? = null,
    val status: String = "disconnected",
)

@Serializable
data class SessionLogResponse(
    val success: Boolean = true,
    val data: List<SessionLogEntry> = emptyList(),
    val summary: SessionLogSummary = SessionLogSummary(),
    val meta: PaginationMeta = PaginationMeta(),
)

@Serializable
data class PaymentHistoryItem(
    val paymentId: String = "",
    val tranId: String = "",
    val gateway: String = "bkash",
    val gatewayPaymentId: String? = null,
    val amount: Double = 0.0,
    val status: String = "Paid",
    val paidAt: String? = null,
    val invoiceId: String? = null,
    val remarks: String? = null,
)

@Serializable
data class PackageItem(
    val id: String = "",
    val packageId: String = "",
    val name: String = "",
    val packageName: String = "",
    val code: String = "",
    val price: Double = 0.0,
    val downloadSpeed: Int = 0,
    val validityDays: Int = 30,
)

@Serializable
data class PaymentMethodItem(
    val gateway: String = "",
    val label: String = "",
    val description: String = "",
    val isEnabled: Boolean = true,
    val icon: String? = null,
)

@Serializable
data class InitiatePaymentRequest(
    val amount: Double? = null,
    @SerialName("invoice_id") val invoiceId: String? = null,
    val gateway: String,
)

@Serializable
data class InitiateRenewRequest(
    val months: Int = 1,
    val gateway: String,
)

@Serializable
data class InitiatePaymentResponse(
    val success: Boolean = false,
    @SerialName("payment_url") val paymentUrl: String? = null,
    val redirectURL: String? = null,
    val paymentID: String? = null,
    @SerialName("transaction_ref") val transactionRef: String? = null,
    val amount: Double? = null,
    val message: String? = null,
)

@Serializable
data class ConfirmPaymentRequest(
    val paymentID: String,
    val status: String? = null,
)

@Serializable
data class ConfirmPaymentResponse(
    val success: Boolean = false,
    val message: String? = null,
    val trxID: String? = null,
)

@Serializable
data class CustomerTicket(
    @SerialName("ticket_id") val ticketId: String = "",
    @SerialName("ticket_number") val ticketNumber: String = "",
    val title: String = "",
    val description: String = "",
    val status: String = "open",
    val priority: String? = null,
    @Serializable(with = FlexibleStringSerializer::class)
    @SerialName("assigned_to") val assignedTo: String? = null,
    @SerialName("created_at") val createdAt: String? = null,
)

@Serializable
data class CreateTicketRequest(
    val title: String,
    val description: String,
)

@Serializable
data class UpdateProfileRequest(
    val fullName: String,
    val phone: String,
    val address: String,
    val email: String,
)

// Public Quick Pay models
@Serializable
data class PublicTenantItem(
    @SerialName("tenant_id") val tenantId: String = "",
    @SerialName("tenant_code") val tenantCode: String = "",
    @SerialName("tenant_name") val tenantName: String = "",
)

@Serializable
data class PublicLookupResult(
    val type: String = "customer",
    @SerialName("tenant_id") val tenantId: String = "",
    @SerialName("tenant_name") val tenantName: String = "",
    @SerialName("customer_id") val customerId: String? = null,
    @SerialName("user_id") val userId: String? = null,
    val name: String = "",
    val username: String? = null,
    @SerialName("previous_balance") val previousBalance: Double? = null,
    @SerialName("bill_amount") val billAmount: Double? = null,
    @SerialName("package_name") val packageName: String? = null,
    @SerialName("payable_amount") val payableAmount: Double? = null,
    @SerialName("current_expire_date") val currentExpireDate: String? = null,
    @SerialName("new_expire_date") val newExpireDate: String? = null,
)

@Serializable
data class PublicPaymentMethod(
    val gateway: String = "",
    val label: String = "",
    val description: String = "",
)

@Serializable
data class PublicTopupInitiateRequest(
    @SerialName("tenant_id") val tenantId: String,
    val type: String = "customer",
    @SerialName("customer_id") val customerId: String? = null,
    @SerialName("user_id") val userId: String? = null,
    val amount: Double,
    val gateway: String,
)

@Serializable
data class PublicTopupInitiateResponse(
    val success: Boolean = false,
    @SerialName("payment_url") val paymentUrl: String? = null,
    @SerialName("transaction_ref") val transactionRef: String? = null,
    val message: String? = null,
)

@Serializable
data class AppConfigResponse(
    val success: Boolean = true,
    @SerialName("app_key") val appKey: String = "customer_app",
    @SerialName("app_name") val appName: String = "Customer App",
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
data class CustomerNoticeItem(
    val id: Long = 0L,
    val title: String = "",
    val message: String = "",
    val noticeType: String = "info",
    val isRead: Boolean = false,
    val createdAt: String = "",
)

@Serializable
data class CustomerNotificationsResponse(
    val success: Boolean = true,
    val unreadCount: Int = 0,
    val data: List<CustomerNoticeItem> = emptyList(),
)

@Serializable
data class MarkNoticeReadRequest(
    val id: Long? = null,
)

@Serializable
data class RemoteRouterSessionData(
    val sessionUid: String = "",
    val status: String = "",
    val ispName: String? = null,
    val requestedByName: String? = null,
    val requestedByRole: String? = null,
    val pairingCode: String? = null,
    val tunnelToken: String? = null,
    val wsPath: String? = null,
    val tunnelConnected: Boolean = false,
    val routerIp: String? = null,
    val routerPort: Int = 80,
    val routerScheme: String = "http",
    val wifiSsid: String? = null,
    val bytesIn: Long = 0L,
    val bytesOut: Long = 0L,
    val requestsCount: Int = 0,
    val remainingSeconds: Int = 0,
)

@Serializable
data class RemoteRouterStatusResponse(
    val success: Boolean = true,
    val active: Boolean = false,
    val session: RemoteRouterSessionData? = null,
    val message: String? = null,
)

@Serializable
data class RemoteRouterApproveRequest(
    @SerialName("session_uid") val sessionUid: String? = null,
    @SerialName("router_ip") val routerIp: String,
    @SerialName("router_port") val routerPort: Int = 80,
    @SerialName("router_scheme") val routerScheme: String = "http",
    @SerialName("wifi_ssid") val wifiSsid: String? = null,
    @SerialName("device_name") val deviceName: String? = null,
)
