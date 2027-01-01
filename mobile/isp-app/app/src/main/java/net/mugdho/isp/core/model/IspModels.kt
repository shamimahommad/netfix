package net.mugdho.isp.core.model

import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable

@Serializable
data class ApiEnvelope<T>(
    val success: Boolean = true,
    val data: T? = null,
    val message: String? = null,
)

@Serializable
data class PaginatedEnvelope<T>(
    val success: Boolean = true,
    val data: List<T> = emptyList(),
    val meta: PageMeta = PageMeta(),
    val message: String? = null,
)

@Serializable
data class PageMeta(
    val total: Int = 0,
    val page: Int = 1,
    val limit: Int = 20,
    val totalPages: Int = 1,
)

@Serializable
data class SimpleResponse(
    val success: Boolean = true,
    val message: String? = null,
)

// ---------------- AUTH & USER ----------------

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
data class ChangePasswordRequest(
    @SerialName("current_password") val currentPassword: String,
    @SerialName("new_password") val newPassword: String,
)

@Serializable
data class FeatureFlagsDto(
    val resellerEnabled: Boolean = true,
    val oltEnabled: Boolean = true,
    val mikrotikEnabled: Boolean = true,
    val supportTicketsEnabled: Boolean = true,
    val hotspotEnabled: Boolean = false,
    val smsEnabled: Boolean = true,
)

@Serializable
data class MeResponse(
    @SerialName("user_id") val userId: String = "",
    @SerialName("tenant_id") val tenantId: String? = null,
    @SerialName("tenant_name") val tenantName: String = "Broadband ISP",
    @SerialName("tenant_logo") val tenantLogo: String? = null,
    @SerialName("user_type") val userType: String = "isp",
    @SerialName("role_code") val roleCode: String = "",
    val role: String = "",
    @SerialName("hierarchy_level") val hierarchyLevel: Int? = null,
    val balance: Double = 0.0,
    @SerialName("first_name") val firstName: String = "",
    @SerialName("last_name") val lastName: String = "",
    val email: String = "",
    val username: String = "",
    @SerialName("assigned_server_id") val assignedServerId: String? = null,
    @SerialName("assigned_server_name") val assignedServerName: String? = null,
    val permissions: Map<String, Boolean> = emptyMap(),
    @SerialName("feature_flags") val featureFlags: FeatureFlagsDto? = null,
) {
    val fullName: String
        get() = listOf(firstName, lastName).filter { it.isNotBlank() }.joinToString(" ").ifBlank { username.ifBlank { "Staff" } }

    fun hasPerm(code: String): Boolean {
        if (code == "can_debit_balance") return false
        if (isLevel0) {
            return !code.startsWith("hide_")
        }
        return permissions[code] == true
    }

    val isLevel0: Boolean
        get() {
            val r = roleCode.ifBlank { role }.lowercase()
            return hierarchyLevel == 0 || r in setOf("isp_admin", "admin", "tenant_admin", "manager", "saas_admin", "super_admin")
        }

    val isResellerAgent: Boolean
        get() = roleCode.ifBlank { role }.lowercase() == "agent"

    val isResellerRole: Boolean
        get() {
            val r = roleCode.ifBlank { role }.lowercase()
            return r in setOf("reseller", "sub_reseller", "dealer", "agent")
        }

    val roleLabel: String
        get() = when (roleCode.ifBlank { role }.lowercase()) {
            "isp_admin", "admin", "tenant_admin" -> "ISP Admin"
            "manager" -> "Manager"
            "bill_collector" -> "Collector"
            "technician" -> "Technician"
            "staff", "general_staff" -> "Staff"
            "reseller" -> "Reseller"
            "sub_reseller" -> "Sub-Reseller"
            "dealer" -> "Dealer"
            "agent" -> "Agent"
            "saas_admin", "super_admin" -> "Platform Admin"
            else -> "Operator"
        }
}

// ---------------- APP CONFIG ----------------

@Serializable
data class AppConfigResponse(
    val success: Boolean = true,
    @SerialName("app_key") val appKey: String = "isp_app",
    @SerialName("app_name") val appName: String = "ISP's App",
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
    @SerialName("check_interval_minutes") val checkIntervalMinutes: Int = 30,
    @SerialName("global_notice") val globalNotice: String = "",
)

@Serializable
data class HeartbeatRequest(
    @SerialName("app_key") val appKey: String = "isp_app",
    @SerialName("version_code") val versionCode: Int,
    @SerialName("version_name") val versionName: String,
    @SerialName("device_id") val deviceId: String,
    val platform: String = "android",
)

@Serializable
data class SaasNoticeItem(
    val id: String = "",
    val appKey: String = "all",
    val title: String = "Platform Announcement",
    val message: String = "",
    val severity: String = "info",
    val createdAt: String? = null,
)

@Serializable
data class SaasNoticesResponse(
    val success: Boolean = true,
    @SerialName("active_notice") val activeNotice: String = "",
    val notices: List<SaasNoticeItem> = emptyList(),
)

fun MeResponse?.perm(code: String): Boolean = this?.hasPerm(code) == true

// ---------------- DASHBOARD ----------------

@Serializable
data class DashboardStats(
    val totalCustomers: Int = 0,
    val totalActive: Int = 0,
    val todayJoin: Int = 0,
    val thisMonthJoin: Int = 0,
    val expiredCustomers: Int = 0,
    val suspendedCustomers: Int = 0,
    val leftCustomers: Int = 0,
    val dueCustomers: Int = 0,
    val totalDueAmount: Double = 0.0,
    val todayCollection: Double = 0.0,
    val thisMonthCollection: Double = 0.0,
    val lastMonthCollection: Double = 0.0,
    val onlinePaymentToday: Double = 0.0,
    val onlinePaymentThisMonth: Double = 0.0,
    val isSalesHidden: Boolean = false,
)

@Serializable
data class DashboardChartsResponse(
    val onlineUsers: Int = 0,
    val activeUsers: Int = 0,
    val ticketPending: Int = 0,
    val ticketSolved: Int = 0,
    val smsSentToday: Int = 0,
    val smsSentThisMonth: Int = 0,
)

// ---------------- CUSTOMERS ----------------

@Serializable
data class CustomerListItem(
    val customerId: String = "",
    val customerCode: String = "",
    val fullName: String = "",
    val phone: String? = null,
    val email: String? = null,
    val username: String? = null,
    val status: String = "active",
    val billingStatus: String = "Paid",
    @SerialName("online_status") val onlineStatus: Boolean = false,
    @SerialName("ip_address") val ipAddress: String? = null,
    @SerialName("mac_address") val macAddress: String? = null,
    @SerialName("uptime_seconds") val uptimeSeconds: Long = 0L,
    @SerialName("upload_bytes") val uploadBytes: Long = 0L,
    @SerialName("download_bytes") val downloadBytes: Long = 0L,
    val protocol: String = "PPPoE",
    val packageName: String = "Standard",
    val packagePrice: Double = 0.0,
    val balanceDue: Double = 0.0,
    val expiryDate: String? = null,
    @SerialName("server_name") val serverName: String? = null,
    @SerialName("area_name") val areaName: String? = null,
    @SerialName("sub_area_name") val subAreaName: String? = null,
    val ownerName: String? = null,
    val ownerRole: String? = null,
    val customerCategory: String = "prepaid",
    @SerialName("olt_name") val oltName: String? = null,
    @SerialName("pon_port") val ponPort: Int? = null,
    @SerialName("pon_id") val ponId: String? = null,
    @SerialName("rx_power") val rxPower: Double? = null,
    @SerialName("onu_status") val onuStatus: String? = null,
    @SerialName("onu_mac") val onuMac: String? = null,
)

@Serializable
data class CustomerDetailPayload(
    val customer: CustomerInfoDto = CustomerInfoDto(),
    val service: CustomerServiceDto = CustomerServiceDto(),
    val network: CustomerNetworkDto = CustomerNetworkDto(),
    val billing: CustomerBillingDto = CustomerBillingDto(),
    val onu: CustomerOnuDto = CustomerOnuDto(),
)

@Serializable
data class CustomerInfoDto(
    val customerId: String = "",
    val customerCode: String = "",
    val fullName: String = "",
    val phone: String? = null,
    val alternatePhone: String? = null,
    val email: String? = null,
    val nationalId: String? = null,
    val installationAddress: String? = null,
    val district: String? = null,
    val thana: String? = null,
    val status: String = "active",
    val billingStatus: String = "Paid",
    val area: String? = null,
    val subArea: String? = null,
    val ownerName: String? = null,
    val connectionDate: String? = null,
    val internalNotes: String? = null,
)

@Serializable
data class CustomerServiceDto(
    val packageName: String = "",
    val expiryDate: String? = null,
    val price: Double = 0.0,
    val billingCycle: String = "monthly",
    val billingType: String = "Paid",
)

@Serializable
data class CustomerNetworkDto(
    val protocolType: String = "pppoe",
    val serverId: String? = null,
    val serverName: String? = null,
    val username: String = "",
    val ipAddress: String? = null,
    val macAddress: String? = null,
    val deviceVendor: String? = null,
    val uptime: Long = 0L,
    val onlineStatus: Boolean = false,
    val lastLogoutTime: String? = null,
    val lastDisconnectReason: String? = null,
    val uploadBytes: Double = 0.0,
    val downloadBytes: Double = 0.0,
    val isSuspended: Boolean = false,
)

@Serializable
data class CustomerBillingDto(
    val balanceDue: Double = 0.0,
    val planPrice: Double = 0.0,
    val billingStatus: String = "Paid",
    val expiryDate: String? = null,
    val lastPaymentDate: String? = null,
    val connectedBy: String? = null,
)

@Serializable
data class CustomerOnuDto(
    val oltId: Int? = null,
    val olt: String? = null,
    val onuMac: String? = null,
    val routerMac: String? = null,
    val ponId: String? = null,
    val vlan: String? = null,
    val power: String? = null,
    val rxPower: Double? = null,
    val status: String? = null,
    val uptime: String? = null,
    val lastUpdate: String? = null,
)

@Serializable
data class CustomerActionResponse(
    val success: Boolean = false,
    val message: String? = null,
    val newStatus: String? = null,
    val status: String? = null,
    val reachable: Boolean? = null,
    val latencyMs: Double? = null,
)

@Serializable
data class BindMacRequest(
    val mac: String? = null,
)

@Serializable
data class UpdateCustomerRequest(
    val fullName: String? = null,
    val phone: String? = null,
    val alternatePhone: String? = null,
    val email: String? = null,
    val installationAddress: String? = null,
    val internalNotes: String? = null,
    val username: String? = null,
    val password: String? = null,
    val area: String? = null,
    val subArea: String? = null,
    @SerialName("service_area_id") val serviceAreaId: String? = null,
    val clientCategory: String? = null,
    val ownerId: Long? = null,
    val status: String? = null,
)

@Serializable
data class ChangePackageRequest(
    @SerialName("customer_id") val customerId: String,
    @SerialName("plan_id") val planId: String,
)

@Serializable
data class NextCodeResponse(
    val customerCode: String = "",
)

@Serializable
data class ReserveIdRequest(
    @SerialName("session_token") val sessionToken: String? = null,
)

@Serializable
data class ReserveIdResponse(
    val success: Boolean = true,
    @SerialName("customer_code") val customerCode: String = "",
    @SerialName("lease_token") val leaseToken: String = "",
    @SerialName("expires_in") val expiresIn: Int = 900,
)

@Serializable
data class ReleaseIdRequest(
    @SerialName("customer_code") val customerCode: String,
    @SerialName("lease_token") val leaseToken: String,
)

@Serializable
data class OnboardCustomerRequest(
    val customerCode: String? = null,
    val clientName: String,
    val mobileNo: String,
    val address: String,
    val username: String,
    val password: String,
    val packageId: String,
    val serverId: String,
    val areaId: String? = null,
    val area: String? = null,
    val subAreaId: String? = null,
    val subArea: String? = null,
    val email: String? = null,
    val clientCategory: String = "prepaid",
    val billingType: String = "prepaid",
    val latitude: Double? = null,
    val longitude: Double? = null,
)

@Serializable
data class PackageDropdownItem(
    val id: String = "",
    val name: String = "",
    val price: Double = 0.0,
    val retailPrice: Double = 0.0,
    @SerialName("download_kbps") val downloadKbps: Int = 0,
    @SerialName("upload_kbps") val uploadKbps: Int = 0,
)

@Serializable
data class PackagePlanItem(
    val id: String = "",
    val name: String = "",
    val code: String = "",
    val serverId: String = "",
    val serverName: String = "",
    val protocol: String = "pppoe",
    val price: Double = 0.0,
    @SerialName("download_speed") val downloadMbps: Int = 10,
    @SerialName("upload_speed") val uploadMbps: Int = 10,
    val status: String = "enabled",
    val validityDays: Int = 30,
    val activeSubscribers: Int = 0,
)

@Serializable
data class CreatePackageRequest(
    val name: String,
    val price: Double,
    @SerialName("download_speed") val downloadMbps: Int,
    @SerialName("upload_speed") val uploadMbps: Int,
    val serverId: String,
    val validityDays: Int = 30,
)

@Serializable
data class UpdatePackageRequest(
    val name: String,
    val price: Double,
    @SerialName("download_speed") val downloadMbps: Int,
    @SerialName("upload_speed") val uploadMbps: Int,
    val validityDays: Int = 30,
)

@Serializable
data class ServiceAreaItem(
    val id: String = "",
    val name: String = "",
    val description: String? = null,
    val totalUsers: Int = 0,
    val activeUsers: Int = 0,
    val expiredUsers: Int = 0,
    val isUnassigned: Boolean = false,
)

@Serializable
data class CreateAreaRequest(
    val name: String,
    val description: String = "",
)

@Serializable
data class SubAreaItem(
    val id: String = "",
    val name: String = "",
    val serviceAreaId: String = "",
    val areaName: String? = null,
    val totalUsers: Int = 0,
)

@Serializable
data class CreateSubAreaRequest(
    val serviceAreaId: String,
    val name: String,
)

// ---------------- BILLING & PAYMENTS ----------------

@Serializable
data class RenewCustomerRequest(
    @SerialName("customer_id") val customerId: String,
    val months: Int = 1,
    val mode: String = "PAID",
    val notes: String = "Renewed via ISP Mobile App",
)

@Serializable
data class BulkRenewRequest(
    @SerialName("customer_ids") val customerIds: List<String>,
    val months: Int = 1,
    val mode: String = "PAID",
)

@Serializable
data class BulkRenewResponse(
    val success: Boolean = false,
    val message: String? = null,
)

@Serializable
data class InvoiceItem(
    @SerialName("invoice_id") val invoiceId: String = "",
    @SerialName("invoice_number") val invoiceNumber: String = "",
    @SerialName("customer_id") val customerId: String = "",
    @SerialName("customer_code") val customerCode: String? = null,
    @SerialName("customer_name") val customerName: String? = null,
    @SerialName("customer_phone") val customerPhone: String? = null,
    val username: String? = null,
    @SerialName("package_name") val packageName: String? = null,
    val status: String = "pending",
    @SerialName("total_amount") val totalAmount: Double = 0.0,
    @SerialName("paid_amount") val paidAmount: Double = 0.0,
    @SerialName("balance_due") val balanceDue: Double = 0.0,
    @SerialName("invoice_date") val invoiceDate: String? = null,
    @SerialName("due_date") val dueDate: String? = null,
    @SerialName("created_at") val createdAt: String? = null,
    val notes: String? = null,
)

@Serializable
data class RecordPaymentRequest(
    val customerId: String,
    val amount: Double,
    val paymentMethod: String = "cash",
    val notes: String = "Collected via ISP Mobile App",
)

@Serializable
data class BillingAccountItem(
    @SerialName("customer_id") val customerId: String = "",
    @SerialName("customer_code") val customerCode: String = "",
    @SerialName("full_name") val fullName: String = "",
    val phone: String? = null,
    val username: String? = null,
    @SerialName("package_name") val packageName: String? = null,
    @SerialName("package_price") val packagePrice: Double = 0.0,
    @SerialName("balance_due") val balanceDue: Double = 0.0,
    @SerialName("expiry_date") val expiryDate: String? = null,
    val billingStatus: String = "",
)

@Serializable
data class OnlineTransactionItem(
    val id: String = "",
    val gateway: String = "",
    val payType: String = "",
    val amount: Double = 0.0,
    val status: String = "",
    val bankTxn: String? = null,
    val payeeName: String? = null,
    val payeeMobile: String? = null,
    val createdAt: String? = null,
)

@Serializable
data class OnlineTransactionsData(
    val items: List<OnlineTransactionItem> = emptyList(),
)

@Serializable
data class RechargeHistoryItem(
    val id: String = "",
    val amount: Double = 0.0,
    val type: String = "",
    val description: String = "",
    val popName: String? = null,
    val createdAt: String? = null,
)

// ---------------- NETWORK, OLT & FTTH ----------------

@Serializable
data class NetworkDeviceItem(
    val id: String = "",
    val deviceCode: String = "",
    val deviceName: String = "",
    val name: String = "",
    val deviceType: String = "router",
    val type: String = "",
    val vendor: String = "mikrotik",
    val status: String = "active",
    val connectionMode: String = "direct",
    val managementIp: String? = null,
    val pingStatus: String = "online",
    val latencyMs: Int? = null,
    val ponType: String? = null,
    val totalPonPorts: Int = 8,
    val lastSyncAt: String? = null,
) {
    val displayName: String
        get() = deviceName.ifBlank { name }.ifBlank { "Device #$id" }

    val resolvedType: String
        get() = type.ifBlank { deviceType }.ifBlank { "router" }
}

@Serializable
data class CreateNetworkDeviceRequest(
    val deviceName: String,
    val deviceType: String = "router",
    val vendor: String = "mikrotik",
    val managementIp: String,
    val managementPort: Int = 8728,
    val apiUsername: String = "",
    val apiPassword: String = "",
    val connectionMode: String = "direct",
    val ponType: String = "gpon",
    val totalPonPorts: Int = 8,
    val snmpCommunity: String = "public",
    val snmpPort: Int = 161,
)

@Serializable
data class PingDeviceData(
    val status: String = "offline",
    val latencyMs: Double? = null,
)

@Serializable
data class PingDeviceResponse(
    val success: Boolean = false,
    @SerialName("error_message") val errorMessage: String? = null,
    val data: PingDeviceData? = null,
)

@Serializable
data class ActiveSessionItem(
    val name: String = "",
    val type: String = "pppoe",
    val username: String = "",
    val ip: String = "",
    val callerId: String = "",
    val uptime: String = "",
)

@Serializable
data class OltOnuCustomerRef(
    val customerId: String = "",
    val customerCode: String = "",
    val customerName: String = "",
    val username: String = "",
)

@Serializable
data class OltOnuItem(
    val onuRecordId: String = "",
    val ponPort: Int = 1,
    val ponPortName: String? = null,
    val onuId: String = "",
    val macAddress: String = "",
    val routerMac: String? = null,
    val vlanId: Int? = null,
    val pppoe: String? = null,
    val rxPowerDbm: Double = 0.0,
    val status: String = "offline",
    val uptime: String? = null,
    val lastSyncAt: String? = null,
    val customer: OltOnuCustomerRef? = null,
)

@Serializable
data class OltOnusData(
    val total: Int = 0,
    val online: Int = 0,
    val offline: Int = 0,
    val onus: List<OltOnuItem> = emptyList(),
)

@Serializable
data class PppoeLogCustomerDto(
    @SerialName("customer_id") val customerId: String = "",
    @SerialName("customer_code") val customerCode: String = "",
    @SerialName("full_name") val fullName: String = "",
    val phone: String? = null,
    @SerialName("owner_id") val ownerId: String? = null,
    @SerialName("owner_name") val ownerName: String? = null,
    @SerialName("owner_role") val ownerRole: String? = null,
    val status: String? = null,
    @SerialName("is_expired") val isExpired: Boolean = false,
    @SerialName("expires_at") val expiresAt: String? = null,
    @SerialName("billing_status") val billingStatus: String? = null,
    @SerialName("caller_id") val callerId: String? = null,
)

@Serializable
data class PppoeLogRouterOption(
    @SerialName("network_device_id") val networkDeviceId: String = "",
    @SerialName("device_name") val deviceName: String = "",
    @SerialName("management_ip") val managementIp: String = "",
    val status: String? = null,
)

@Serializable
data class PppoeLogMetricsDto(
    val connected: Int = 0,
    val disconnected: Int = 0,
    @SerialName("auth_failed") val authFailed: Int = 0,
)

@Serializable
data class PppoeLogItem(
    val id: String = "",
    val time: String? = null,
    @SerialName("logged_at") val loggedAt: String? = null,
    val topics: String? = null,
    @SerialName("event_type") val eventType: String = "",
    val action: String? = null,
    val event: String = "",
    val remarks: String? = null,
    @SerialName("disconnect_reason") val disconnectReason: String? = null,
    @SerialName("is_expired") val isExpired: Boolean = false,
    val username: String? = null,
    val customer: PppoeLogCustomerDto? = null,
    @SerialName("package_info") val packageInfo: String? = null,
    @SerialName("pool_queue") val poolQueue: String? = null,
    @SerialName("vlan_mik") val vlanMik: String? = null,
    @SerialName("allowed_mik") val allowedMik: String? = null,
    val zone: String? = null,
    val ip: String? = null,
    @SerialName("assigned_ip") val assignedIp: String? = null,
    @SerialName("ipAddress") val ipAddress: String? = null,
    val mac: String? = null,
    @SerialName("caller_mac") val callerMac: String? = null,
    @SerialName("detected_mac") val detectedMac: String? = null,
    @SerialName("registered_mac") val registeredMac: String? = null,
    @SerialName("macAddress") val macAddress: String? = null,
    @SerialName("interface_name") val interfaceName: String? = null,
    @SerialName("session_time_seconds") val sessionTimeSeconds: Long? = null,
    @SerialName("bytes_uploaded") val bytesUploaded: Long? = null,
    @SerialName("bytes_downloaded") val bytesDownloaded: Long? = null,
    val message: String? = null,
    @SerialName("raw_message") val rawMessage: String? = null,
    @SerialName("router_id") val routerId: String? = null,
    @SerialName("router_name") val routerName: String? = null,
    @SerialName("createdAt") val createdAt: String? = null,
) {
    val resolvedTime: String
        get() = time?.takeIf { it.isNotBlank() }
            ?: loggedAt?.takeIf { it.isNotBlank() }
            ?: createdAt?.takeIf { it.isNotBlank() }
            ?: "—"

    val resolvedEvent: String
        get() = eventType.ifBlank { action ?: event }.lowercase()

    val resolvedIp: String?
        get() = ip?.takeIf { it.isNotBlank() }
            ?: assignedIp?.takeIf { it.isNotBlank() }
            ?: ipAddress?.takeIf { it.isNotBlank() }

    val resolvedMac: String?
        get() = mac?.takeIf { it.isNotBlank() }
            ?: callerMac?.takeIf { it.isNotBlank() }
            ?: detectedMac?.takeIf { it.isNotBlank() }
            ?: macAddress?.takeIf { it.isNotBlank() }

    val resolvedRouter: String?
        get() = routerName?.takeIf { it.isNotBlank() }
            ?: allowedMik?.takeIf { it.isNotBlank() }
}

@Serializable
data class PppoeLogsResponse(
    val success: Boolean = true,
    @SerialName("is_online") val isOnline: Boolean = false,
    val total: Int = 0,
    val logs: List<PppoeLogItem> = emptyList(),
    val data: List<PppoeLogItem> = emptyList(),
    val routers: List<PppoeLogRouterOption> = emptyList(),
    val metrics: PppoeLogMetricsDto = PppoeLogMetricsDto(),
    @SerialName("status_message") val statusMessage: String? = null,
) {
    val items: List<PppoeLogItem>
        get() = logs.ifEmpty { data }
}

@Serializable
data class FtthBoxItem(
    val boxId: Int = 0,
    val name: String = "",
    val code: String = "",
    val boxType: String = "splitter",
    val areaName: String? = null,
    val capacity: Int = 8,
    val usedPorts: Int = 0,
    val address: String? = null,
)

@Serializable
data class CreateFtthBoxRequest(
    val name: String,
    val code: String = "",
    val boxType: String = "splitter",
    val capacity: Int = 8,
    val address: String = "",
    val serviceAreaId: String? = null,
)

@Serializable
data class CustomerTaskLogItem(
    val logId: Int = 0,
    val actionTitle: String = "",
    val actionDetails: String = "",
    val performedByName: String = "",
    val createdAt: String? = null,
)

@Serializable
data class CustomerSessionLogItem(
    val id: String = "",
    val start: String = "—",
    val end: String = "—",
    val duration: String = "0s",
    val upload: String = "0 B",
    val download: String = "0 B",
    val total: String = "0 B",
    val ip: String = "—",
    val mac: String = "—",
    val reason: String = "",
    val isOngoing: Boolean = false,
)

@Serializable
data class CustomerSessionLogsData(
    val rows: List<CustomerSessionLogItem> = emptyList(),
)

@Serializable
data class ResellerCreateRequest(
    val name: String,
    val username: String,
    val password: String,
    val role: String = "reseller",
    val phone: String? = null,
    val serverId: String? = null,
)

@Serializable
data class ResellerLedgerItem(
    @SerialName("ledger_id") val ledgerId: Int = 0,
    val debit: Double = 0.0,
    val credit: Double = 0.0,
    @SerialName("reference_type") val referenceType: String? = null,
    val notes: String? = null,
    @SerialName("created_at") val createdAt: String? = null,
)

@Serializable
data class ResellerLedgerResponse(
    val items: List<ResellerLedgerItem> = emptyList(),
)

// ---------------- TICKETS ----------------

@Serializable
data class TicketItem(
    @SerialName("ticket_id") val ticketId: String = "",
    @SerialName("customer_id") val customerId: String = "",
    val title: String = "",
    val description: String = "",
    val status: String = "open",
    val priority: String = "medium",
    @SerialName("customer_code") val customerCode: String? = null,
    @SerialName("customer_name") val customerName: String? = null,
    @SerialName("customer_phone") val customerPhone: String? = null,
    @SerialName("installation_address") val installationAddress: String? = null,
    @SerialName("reseller_name") val resellerName: String? = null,
    @SerialName("assigned_username") val assignedUsername: String? = null,
    @SerialName("created_at") val createdAt: String? = null,
)

@Serializable
data class TicketMetrics(
    val total: Int = 0,
    val open: Int = 0,
    val inProgress: Int = 0,
    val resolved: Int = 0,
    val closed: Int = 0,
)

@Serializable
data class TicketsResponse(
    val success: Boolean = true,
    val tickets: List<TicketItem> = emptyList(),
    val metrics: TicketMetrics = TicketMetrics(),
)

@Serializable
data class UpdateTicketStatusRequest(
    val status: String,
)

@Serializable
data class CreateTicketRequest(
    @SerialName("customer_id") val customerId: String,
    val title: String,
    val description: String,
    val priority: String = "medium",
)

// ---------------- RESELLERS ----------------

@Serializable
data class ResellerItem(
    val userId: String = "",
    val name: String = "",
    val username: String = "",
    val email: String = "",
    val role: String = "reseller",
    val balance: Double = 0.0,
    @SerialName("credit_limit") val creditLimit: Double = 0.0,
    val phone: String? = null,
    val status: String = "active",
)

@Serializable
data class ResellerTopupRequest(
    val userId: String,
    val amount: Double,
    val notes: String = "Wallet Top-up via ISP App",
)

// ---------------- SMS ----------------

@Serializable
data class SmsBalanceResponse(
    val balance: Double = 0.0,
    val provider: String = "",
)

@Serializable
data class SmsSendRequest(
    val recipient: String,
    val message: String,
    val smsType: String = "general",
)

@Serializable
data class SmsLogItem(
    val smsLogId: String = "",
    val toNumber: String = "",
    val message: String = "",
    val status: String = "",
    val createdAt: String? = null,
)

@Serializable
data class SmsLogResponse(
    val data: List<SmsLogItem> = emptyList(),
    val total: Int = 0,
)

// ---------------- OUTAGE & CUSTOMER ALERTS ----------------

@Serializable
data class OutageAreaOption(val id: String = "", val name: String = "")

@Serializable
data class OutageSubAreaOption(val id: String = "", val areaId: String = "", val name: String = "")

@Serializable
data class OutageResellerOption(
    val id: String = "",
    val name: String = "",
    val username: String = "",
    val role: String = "",
)

@Serializable
data class OutageDeviceOption(val id: String = "", val name: String = "", val deviceType: String = "", val status: String = "")

@Serializable
data class OutagePreviewCustomer(
    val customerId: String = "",
    val customerCode: String = "",
    val fullName: String = "",
    val username: String = "",
    val phone: String = "",
    val areaName: String = "",
    val subAreaName: String = "",
)

@Serializable
data class OutagePreviewData(
    val totalCustomers: Int = 0,
    val validPhoneCount: Int = 0,
    val customers: List<OutagePreviewCustomer> = emptyList(),
)

@Serializable
data class OutageBroadcastItem(
    val id: Int = 0,
    val title: String = "",
    val message: String = "",
    val severity: String = "maintenance",
    val targetScope: String = "all",
    val targetLabel: String = "",
    val isActive: Boolean = true,
    val recipientsCount: Int = 0,
    val senderName: String = "",
    val createdAt: String = "",
)

@Serializable
data class OutageOverviewData(
    val areas: List<OutageAreaOption> = emptyList(),
    val subAreas: List<OutageSubAreaOption> = emptyList(),
    val devices: List<OutageDeviceOption> = emptyList(),
    val resellers: List<OutageResellerOption> = emptyList(),
    val broadcasts: List<OutageBroadcastItem> = emptyList(),
)

@Serializable
data class CreateOutageRequest(
    val title: String,
    val message: String,
    val severity: String = "outage",
    val targetScope: String = "filtered",
    val targetAreaId: String? = null,
    val targetSubAreaId: String? = null,
    val targetDeviceId: String? = null,
    val targetResellerId: String? = null,
    val excludedCustomerIds: List<String> = emptyList(),
    val sendSms: Boolean = false,
    val sendWhatsapp: Boolean = false,
    val showBanner: Boolean = true,
)

@Serializable
data class TenantPushNotificationRequest(
    val title: String,
    val message: String,
    val noticeType: String = "info",
    val targetScope: String = "all",
)

// ---------------- ACTIVITY LOGS & COMPANY ----------------

@Serializable
data class ActivityLogUser(
    val name: String = "",
    val role: String = "",
)

@Serializable
data class ActivityLogItem(
    val id: Int = 0,
    val logType: String = "",
    val action: String = "",
    val module: String = "",
    val description: String = "",
    val createdAt: String = "",
    val user: ActivityLogUser? = null,
)

@Serializable
data class ActivityLogsData(
    val items: List<ActivityLogItem> = emptyList(),
    val total: Int = 0,
)

@Serializable
data class CutoffStatusResponse(
    val enabled: Boolean = false,
    val lastRunAt: String? = null,
    val expiredCount: Int = 0,
)

@Serializable
data class CompanyProfileDto(
    @SerialName("company_name") val companyName: String = "",
    @SerialName("company_email") val companyEmail: String = "",
    @SerialName("owner_phone") val ownerPhone: String = "",
    @SerialName("support_phone") val supportPhone: String = "",
    val address: String = "",
    @SerialName("tenant_code") val tenantCode: String = "",
)

@Serializable
data class UpdateCompanyProfileRequest(
    @SerialName("company_email") val companyEmail: String,
    @SerialName("owner_phone") val ownerPhone: String,
    @SerialName("support_phone") val supportPhone: String,
    val address: String,
)

// ---------------- REMOTE ROUTER TUNNEL ----------------

@Serializable
data class RemoteRouterVerifyRequest(
    val code: String,
)

@Serializable
data class StaffRemoteRouterSessionDto(
    val sessionUid: String = "",
    val status: String = "",
    val tunnelConnected: Boolean = false,
    val requestedByName: String? = null,
    val requestedByRole: String? = null,
    val routerIp: String? = null,
    val routerPort: Int = 80,
    val routerScheme: String = "http",
    val wifiSsid: String? = null,
    val failedAttempts: Int = 0,
    val maxAttempts: Int = 5,
    val bytesIn: Long = 0L,
    val bytesOut: Long = 0L,
    val requestsCount: Int = 0,
    val remainingSeconds: Int = 0,
    val relayUrl: String? = null,
)

@Serializable
data class StaffRemoteRouterResponse(
    val success: Boolean = true,
    val active: Boolean = false,
    val session: StaffRemoteRouterSessionDto? = null,
    val message: String? = null,
)
