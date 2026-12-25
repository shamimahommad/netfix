package net.mugdho.isp.core.repository

import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.currentCoroutineContext
import kotlinx.coroutines.ensureActive
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.jsonPrimitive
import net.mugdho.isp.BuildConfig
import net.mugdho.isp.core.model.ActiveSessionItem
import net.mugdho.isp.core.model.ActivityLogItem
import net.mugdho.isp.core.model.AdminLoginRequest
import net.mugdho.isp.core.model.AdminLoginResponse
import net.mugdho.isp.core.model.AppConfigResponse
import net.mugdho.isp.core.model.BillingAccountItem
import net.mugdho.isp.core.model.BindMacRequest
import net.mugdho.isp.core.model.BulkRenewRequest
import net.mugdho.isp.core.model.ChangePackageRequest
import net.mugdho.isp.core.model.ChangePasswordRequest
import net.mugdho.isp.core.model.CompanyProfileDto
import net.mugdho.isp.core.model.CreateAreaRequest
import net.mugdho.isp.core.model.CreateFtthBoxRequest
import net.mugdho.isp.core.model.CreateNetworkDeviceRequest
import net.mugdho.isp.core.model.CreateOutageRequest
import net.mugdho.isp.core.model.CreatePackageRequest
import net.mugdho.isp.core.model.CreateSubAreaRequest
import net.mugdho.isp.core.model.CreateTicketRequest
import net.mugdho.isp.core.model.CustomerActionResponse
import net.mugdho.isp.core.model.CustomerDetailPayload
import net.mugdho.isp.core.model.CustomerListItem
import net.mugdho.isp.core.model.CustomerSessionLogItem
import net.mugdho.isp.core.model.CustomerTaskLogItem
import net.mugdho.isp.core.model.CutoffStatusResponse
import net.mugdho.isp.core.model.RemoteRouterVerifyRequest
import net.mugdho.isp.core.model.StaffRemoteRouterResponse
import net.mugdho.isp.core.model.DashboardChartsResponse
import net.mugdho.isp.core.model.DashboardStats
import net.mugdho.isp.core.model.FtthBoxItem
import net.mugdho.isp.core.model.HeartbeatRequest
import net.mugdho.isp.core.model.InvoiceItem
import net.mugdho.isp.core.model.LogoutRequest
import net.mugdho.isp.core.model.MeResponse
import net.mugdho.isp.core.model.NetworkDeviceItem
import net.mugdho.isp.core.model.OltOnusData
import net.mugdho.isp.core.model.OnboardCustomerRequest
import net.mugdho.isp.core.model.OnlineTransactionItem
import net.mugdho.isp.core.model.OutageOverviewData
import net.mugdho.isp.core.model.OutagePreviewData
import net.mugdho.isp.core.model.PackageDropdownItem
import net.mugdho.isp.core.model.PackagePlanItem
import net.mugdho.isp.core.model.PaginatedEnvelope
import net.mugdho.isp.core.model.PingDeviceResponse
import net.mugdho.isp.core.model.PppoeLogsResponse
import net.mugdho.isp.core.model.RechargeHistoryItem
import net.mugdho.isp.core.model.RecordPaymentRequest
import net.mugdho.isp.core.model.ReleaseIdRequest
import net.mugdho.isp.core.model.RenewCustomerRequest
import net.mugdho.isp.core.model.ResellerCreateRequest
import net.mugdho.isp.core.model.ResellerItem
import net.mugdho.isp.core.model.ResellerLedgerItem
import net.mugdho.isp.core.model.ResellerTopupRequest
import net.mugdho.isp.core.model.ReserveIdRequest
import net.mugdho.isp.core.model.ReserveIdResponse
import net.mugdho.isp.core.model.SaasNoticesResponse
import net.mugdho.isp.core.model.ServiceAreaItem
import net.mugdho.isp.core.model.SmsBalanceResponse
import net.mugdho.isp.core.model.SmsLogItem
import net.mugdho.isp.core.model.SmsSendRequest
import net.mugdho.isp.core.model.SubAreaItem
import net.mugdho.isp.core.model.TenantPushNotificationRequest
import net.mugdho.isp.core.model.TicketsResponse
import net.mugdho.isp.core.model.UpdateCompanyProfileRequest
import net.mugdho.isp.core.model.UpdateCustomerRequest
import net.mugdho.isp.core.model.UpdatePackageRequest
import net.mugdho.isp.core.model.UpdateTicketStatusRequest
import net.mugdho.isp.core.network.NetworkModule
import net.mugdho.isp.core.storage.TokenStore
import retrofit2.HttpException
import java.io.IOException

sealed class ApiResult<out T> {
    data class Success<T>(val data: T) : ApiResult<T>()
    data class Error(val message: String, val code: Int? = null, val isNetworkError: Boolean = false) : ApiResult<Nothing>()
}

class IspRepository(
    private val network: NetworkModule,
    private val tokenStore: TokenStore,
) {
    private suspend fun <T> safeCall(block: suspend () -> T): ApiResult<T> {
        currentCoroutineContext().ensureActive()
        return try {
            ApiResult.Success(block())
        } catch (e: CancellationException) {
            throw e
        } catch (e: HttpException) {
            currentCoroutineContext().ensureActive()
            val raw = runCatching { e.response()?.errorBody()?.string() }.getOrNull().orEmpty()
            val extracted = extractSafeMessage(raw)
            val fallback = when (e.code()) {
                401 -> "Session expired. Please sign in again."
                403 -> "You do not have permission for this action."
                404 -> "Requested item was not found."
                429 -> "Too many requests. Please wait a moment."
                in 500..599 -> "Service temporarily unavailable. Please try again later."
                else -> "Unable to complete request. Please try again."
            }
            ApiResult.Error(extracted ?: fallback, e.code(), isNetworkError = false)
        } catch (_: IOException) {
            currentCoroutineContext().ensureActive()
            ApiResult.Error("Connection unavailable. Please check your internet.", isNetworkError = true)
        } catch (_: Exception) {
            currentCoroutineContext().ensureActive()
            ApiResult.Error("Service temporarily unavailable. Please try again later.")
        }
    }

    /**
     * Strictly strip any internal DB/SQL/stack/API-route/IP/token strings before showing to UI.
     */
    private fun extractSafeMessage(raw: String): String? {
        if (raw.isBlank()) return null
        val parsed = runCatching { network.json.decodeFromString(JsonObject.serializer(), raw) }.getOrNull()
            ?: return null
        val msg = parsed["message"]?.jsonPrimitive?.contentOrNull
            ?: parsed["error"]?.jsonPrimitive?.contentOrNull
            ?: return null
        val lowered = msg.lowercase()
        val blocked = listOf(
            "sqlstate", "pdo", "mysql", "mariadb", "select ", "insert ", "update ", "delete ",
            "table ", "column ", "stack trace", "syntax error", "exception", "uncaught", "php ",
            "/api/", "http://", "https://", "jwt", "bearer", "token", "mikrotik", "routeros", "port 8728"
        )
        if (blocked.any { lowered.contains(it) }) {
            return "Service temporarily unavailable. Please try again later."
        }
        return msg
    }

    suspend fun login(login: String, secret: String, rememberMe: Boolean): ApiResult<AdminLoginResponse> {
        val result = safeCall {
            network.service().login(AdminLoginRequest(login = login.trim(), password = secret, returnTokens = true))
        }
        if (result is ApiResult.Success) {
            val body = result.data
            if (!body.authenticated) {
                return ApiResult.Error(body.message ?: "Invalid login credentials")
            }
            val u = body.user
            if (u == null || u.userType == "customer" || u.roleCode.lowercase() == "customer") {
                return ApiResult.Error("Client accounts must use the Mugdho Client app.")
            }
            if (!body.accessToken.isNullOrBlank()) {
                tokenStore.saveTokens(body.accessToken, body.refreshToken)
            } else {
                tokenStore.markCookieAuthenticated()
            }
            tokenStore.saveRememberedCredentials(rememberMe, login.trim(), secret)
        }
        return result
    }

    suspend fun logout() {
        runCatching {
            network.service().logout(LogoutRequest(tokenStore.getRefreshToken()))
        }
        tokenStore.clearSession()
    }

    suspend fun changePassword(currentPassword: String, newPassword: String): ApiResult<String> = safeCall {
        network.service().changePassword(ChangePasswordRequest(currentPassword, newPassword)).message
            ?: "Password updated successfully."
    }

    suspend fun checkAppConfig(): ApiResult<AppConfigResponse> = safeCall {
        network.service().getAppConfig(
            appKey = "isp_app",
            versionCode = BuildConfig.VERSION_CODE,
            versionName = BuildConfig.VERSION_NAME,
            deviceId = tokenStore.getOrCreateDeviceId(),
        )
    }

    suspend fun sendHeartbeat(): ApiResult<AppConfigResponse> = safeCall {
        network.service().sendHeartbeat(
            HeartbeatRequest(
                appKey = "isp_app",
                versionCode = BuildConfig.VERSION_CODE,
                versionName = BuildConfig.VERSION_NAME,
                deviceId = tokenStore.getOrCreateDeviceId(),
                platform = "android",
            )
        )
    }

    private val cacheJson = Json { ignoreUnknownKeys = true; encodeDefaults = false }

    fun getCachedMe(): MeResponse? = tokenStore.getCachedMeJson()?.let { raw ->
        runCatching { cacheJson.decodeFromString<MeResponse>(raw) }.getOrNull()
    }

    suspend fun getMe(): ApiResult<MeResponse> = safeCall {
        val me = network.service().getMe()
        runCatching { tokenStore.saveCachedMeJson(cacheJson.encodeToString(me)) }
        me
    }
    suspend fun getDashboardStats(): ApiResult<DashboardStats> = safeCall { network.service().getDashboardStats() }
    suspend fun getDashboardCharts(): ApiResult<DashboardChartsResponse> = safeCall { network.service().getDashboardCharts() }

    suspend fun getCustomers(
        page: Int = 1,
        limit: Int = 60,
        type: String? = null,
        status: String? = null,
        search: String? = null,
        area: String? = null,
        serverId: String? = null,
        ownerId: String? = null,
    ): ApiResult<List<CustomerListItem>> = safeCall {
        network.service().getCustomers(
            page = page,
            limit = limit,
            type = type?.takeIf { it.isNotBlank() },
            status = status?.takeIf { it.isNotBlank() },
            search = search?.trim()?.takeIf { it.isNotBlank() },
            area = area?.takeIf { it.isNotBlank() && it != "all" },
            serverId = serverId?.takeIf { it.isNotBlank() && it != "all" },
            ownerId = ownerId?.takeIf { it.isNotBlank() && it != "all" },
        ).data
    }

    suspend fun getCustomersPaged(
        page: Int = 1,
        limit: Int = 60,
        type: String? = null,
        status: String? = null,
        search: String? = null,
        area: String? = null,
        serverId: String? = null,
        ownerId: String? = null,
    ): ApiResult<PaginatedEnvelope<CustomerListItem>> = safeCall {
        network.service().getCustomers(
            page = page,
            limit = limit,
            type = type?.takeIf { it.isNotBlank() },
            status = status?.takeIf { it.isNotBlank() },
            search = search?.trim()?.takeIf { it.isNotBlank() },
            area = area?.takeIf { it.isNotBlank() && it != "all" },
            serverId = serverId?.takeIf { it.isNotBlank() && it != "all" },
            ownerId = ownerId?.takeIf { it.isNotBlank() && it != "all" },
        )
    }

    suspend fun getCustomerTaskLogs(id: String): ApiResult<List<CustomerTaskLogItem>> = safeCall {
        network.service().getCustomerTaskLogs(id).data ?: emptyList()
    }

    suspend fun getCustomerSessionLogs(id: String): ApiResult<List<CustomerSessionLogItem>> = safeCall {
        network.service().getCustomerSessionLogs(id, "sessions").data?.rows ?: emptyList()
    }

    suspend fun getCustomerDetail(id: String, liveCheck: Boolean = false): ApiResult<CustomerDetailPayload> = safeCall {
        network.service().getCustomerDetail(id = id, skipLiveCheck = if (liveCheck) 0 else 1).data ?: CustomerDetailPayload()
    }

    suspend fun updateCustomer(id: String, req: UpdateCustomerRequest): ApiResult<String> = safeCall {
        network.service().updateCustomer(id, req).message ?: "Client updated."
    }

    suspend fun changeCustomerPackage(customerId: String, planId: String): ApiResult<String> = safeCall {
        network.service().changeCustomerPackage(ChangePackageRequest(customerId, planId)).message
            ?: "Package updated."
    }

    suspend fun toggleSuspend(id: String): ApiResult<CustomerActionResponse> = safeCall {
        network.service().toggleSuspend(id)
    }

    suspend fun disconnectPppoe(id: String): ApiResult<CustomerActionResponse> = safeCall {
        network.service().disconnectPppoe(id)
    }

    suspend fun pingCustomer(id: String): ApiResult<CustomerActionResponse> = safeCall {
        network.service().pingCustomer(id)
    }

    suspend fun refreshCustomerOnu(id: String): ApiResult<CustomerActionResponse> = safeCall {
        network.service().refreshCustomerOnu(id)
    }

    suspend fun bindCustomerMac(id: String, mac: String?): ApiResult<CustomerActionResponse> = safeCall {
        network.service().bindCustomerMac(id, BindMacRequest(mac))
    }

    suspend fun markCustomerLeft(id: String): ApiResult<String> = safeCall {
        network.service().markCustomerLeft(id).message ?: "Marked as left."
    }

    suspend fun activateCustomerLeft(id: String): ApiResult<String> = safeCall {
        network.service().activateCustomerLeft(id).message ?: "Account reactivated."
    }

    suspend fun getRemoteRouterStatus(id: String): ApiResult<StaffRemoteRouterResponse> = safeCall {
        network.service().getRemoteRouterStatus(id)
    }

    suspend fun requestRemoteRouter(id: String): ApiResult<StaffRemoteRouterResponse> = safeCall {
        network.service().requestRemoteRouter(id)
    }

    suspend fun verifyRemoteRouter(id: String, code: String): ApiResult<StaffRemoteRouterResponse> = safeCall {
        network.service().verifyRemoteRouter(id, RemoteRouterVerifyRequest(code))
    }

    suspend fun closeRemoteRouter(id: String): ApiResult<StaffRemoteRouterResponse> = safeCall {
        network.service().closeRemoteRouter(id)
    }

    suspend fun getCustomerInvoices(id: String): ApiResult<List<InvoiceItem>> = safeCall {
        network.service().getCustomerInvoices(id).data ?: emptyList()
    }

    suspend fun getNextCustomerCode(): ApiResult<String> = safeCall {
        network.service().getNextCustomerCode().customerCode
    }

    suspend fun reserveCustomerId(sessionToken: String? = null): ApiResult<ReserveIdResponse> = safeCall {
        network.service().reserveCustomerId(ReserveIdRequest(sessionToken = sessionToken))
    }

    suspend fun releaseCustomerId(code: String, leaseToken: String) {
        if (code.isBlank() || leaseToken.isBlank()) return
        try {
            network.service().releaseCustomerId(ReleaseIdRequest(customerCode = code, leaseToken = leaseToken))
        } catch (e: CancellationException) {
            throw e
        } catch (_: Exception) {
        }
    }

    suspend fun onboardCustomer(req: OnboardCustomerRequest): ApiResult<String> = safeCall {
        network.service().onboardCustomer(req).message ?: "Client onboarded successfully."
    }

    suspend fun getPackagesDropdown(): ApiResult<List<PackageDropdownItem>> = safeCall {
        network.service().getPackagesDropdown().data ?: emptyList()
    }

    suspend fun getPackages(serverId: String? = null, protocol: String? = null): ApiResult<List<PackagePlanItem>> = safeCall {
        network.service().getPackages(
            page = 1,
            limit = 200,
            serverId = serverId?.takeIf { it.isNotBlank() },
            protocol = protocol?.takeIf { it.isNotBlank() },
        ).data
    }

    suspend fun createPackage(req: CreatePackageRequest): ApiResult<String> = safeCall {
        network.service().createPackage(req).message ?: "Package created."
    }

    suspend fun updatePackage(id: String, req: UpdatePackageRequest): ApiResult<String> = safeCall {
        network.service().updatePackage(id, req).message ?: "Package updated."
    }

    suspend fun getServiceAreas(): ApiResult<List<ServiceAreaItem>> = safeCall {
        network.service().getServiceAreas().data ?: emptyList()
    }

    suspend fun createServiceArea(name: String, desc: String): ApiResult<String> = safeCall {
        network.service().createServiceArea(CreateAreaRequest(name, desc)).message ?: "Area created."
    }

    suspend fun getSubAreas(): ApiResult<List<SubAreaItem>> = safeCall {
        network.service().getSubAreas().data ?: emptyList()
    }

    suspend fun createSubArea(areaId: String, name: String): ApiResult<String> = safeCall {
        network.service().createSubArea(CreateSubAreaRequest(areaId, name)).message ?: "Sub-area created."
    }

    suspend fun renewCustomer(customerId: String, months: Int, isCreditDue: Boolean): ApiResult<String> = safeCall {
        network.service().renewCustomer(
            RenewCustomerRequest(
                customerId = customerId,
                months = months,
                mode = if (isCreditDue) "CREDIT_DUE" else "PAID",
            )
        ).message ?: "Service renewed successfully."
    }

    suspend fun bulkRenew(customerIds: List<String>, months: Int, isCreditDue: Boolean): ApiResult<String> = safeCall {
        network.service().bulkRenew(
            BulkRenewRequest(
                customerIds = customerIds,
                months = months,
                mode = if (isCreditDue) "CREDIT_DUE" else "PAID",
            )
        ).message ?: "Bulk renewal completed."
    }

    suspend fun getBillingAccounts(type: String, search: String? = null): ApiResult<List<BillingAccountItem>> = safeCall {
        network.service().getBillingAccounts(type, 80, search?.trim()?.takeIf { it.isNotBlank() }).data
    }

    suspend fun getInvoices(status: String? = null, search: String? = null): ApiResult<List<InvoiceItem>> = safeCall {
        network.service().getInvoices(
            page = 1,
            limit = 50,
            status = status?.takeIf { it != "all" },
            search = search?.trim()?.takeIf { it.isNotBlank() },
        ).data
    }

    suspend fun cancelInvoice(id: String): ApiResult<String> = safeCall {
        network.service().cancelInvoice(id).message ?: "Invoice cancelled."
    }

    suspend fun recordPayment(customerId: String, amount: Double, method: String, notes: String): ApiResult<String> = safeCall {
        network.service().recordPayment(
            RecordPaymentRequest(
                customerId = customerId,
                amount = amount,
                paymentMethod = method,
                notes = notes.ifBlank { "Collected via ISP Mobile App" },
            )
        ).message ?: "Payment recorded successfully."
    }

    suspend fun getOnlineTransactions(): ApiResult<List<OnlineTransactionItem>> = safeCall {
        network.service().getOnlineTransactions().data?.items ?: emptyList()
    }

    suspend fun getRechargeHistory(): ApiResult<List<RechargeHistoryItem>> = safeCall {
        network.service().getRechargeHistory().data
    }

    suspend fun getCutoffStatus(): ApiResult<CutoffStatusResponse> = safeCall {
        network.service().getCutoffStatus()
    }

    suspend fun runCutoff(): ApiResult<String> = safeCall {
        network.service().runCutoff().message ?: "Auto-cutoff executed."
    }

    suspend fun runReminders(): ApiResult<String> = safeCall {
        network.service().runReminders().message ?: "Expiry reminders dispatched."
    }

    suspend fun getNetworkDevices(type: String? = null): ApiResult<List<NetworkDeviceItem>> = safeCall {
        network.service().getNetworkDevices(type).data ?: emptyList()
    }

    suspend fun getNetworkDevicesDropdown(): ApiResult<List<NetworkDeviceItem>> = safeCall {
        network.service().getNetworkDevicesDropdown().data ?: emptyList()
    }

    suspend fun createNetworkDevice(req: CreateNetworkDeviceRequest): ApiResult<String> = safeCall {
        val call = if (req.deviceType.equals("olt", ignoreCase = true)) {
            network.service().createOltDevice(req)
        } else {
            network.service().createNetworkDevice(req)
        }
        call.message ?: "Device added successfully."
    }

    suspend fun pingNetworkDevice(id: String): ApiResult<PingDeviceResponse> = safeCall {
        network.service().pingNetworkDevice(id)
    }

    suspend fun getActiveSessions(serverId: String? = null): ApiResult<List<ActiveSessionItem>> = safeCall {
        network.service().getActiveSessions(serverId).data ?: emptyList()
    }

    suspend fun getOltOnus(oltId: String, pon: Int? = null): ApiResult<OltOnusData> = safeCall {
        network.service().getOltOnus(oltId, pon).data ?: OltOnusData()
    }

    suspend fun syncOlt(oltId: String): ApiResult<String> = safeCall {
        network.service().syncOlt(oltId).message ?: "OLT synchronization triggered."
    }

    suspend fun getPppoeLogs(
        routerId: String? = null,
        eventType: String? = null,
        search: String? = null,
        limit: Int = 100,
        force: Int? = null,
    ): ApiResult<PppoeLogsResponse> = safeCall {
        network.service().getPppoeLogs(
            limit = limit,
            routerId = routerId?.takeIf { it.isNotBlank() && it != "all" },
            eventType = eventType?.takeIf { it.isNotBlank() && it != "all" },
            search = search?.trim()?.takeIf { it.isNotBlank() },
            force = force,
        )
    }

    suspend fun getFtthBoxes(): ApiResult<List<FtthBoxItem>> = safeCall {
        network.service().getFtthBoxes().data ?: emptyList()
    }

    suspend fun createFtthBox(req: CreateFtthBoxRequest): ApiResult<String> = safeCall {
        network.service().createFtthBox(req).message ?: "FTTH Box added."
    }

    suspend fun getTickets(status: String? = null, search: String? = null): ApiResult<TicketsResponse> = safeCall {
        network.service().getTickets(
            status = status?.takeIf { it != "all" },
            search = search?.trim()?.takeIf { it.isNotBlank() },
        )
    }

    suspend fun createTicket(customerId: String, title: String, description: String, priority: String): ApiResult<String> = safeCall {
        network.service().createTicket(CreateTicketRequest(customerId, title, description, priority)).message
            ?: "Support ticket created."
    }

    suspend fun updateTicketStatus(ticketId: String, status: String): ApiResult<String> = safeCall {
        network.service().updateTicketStatus(ticketId, UpdateTicketStatusRequest(status)).message
            ?: "Ticket updated."
    }

    suspend fun getResellers(): ApiResult<List<ResellerItem>> = safeCall {
        network.service().getResellers().data ?: emptyList()
    }

    suspend fun createReseller(req: ResellerCreateRequest): ApiResult<String> = safeCall {
        network.service().createReseller(req).message ?: "Reseller account created."
    }

    suspend fun getResellerLedger(userId: String): ApiResult<List<ResellerLedgerItem>> = safeCall {
        network.service().getResellerLedger(userId).items
    }

    suspend fun topupReseller(userId: String, amount: Double, notes: String): ApiResult<String> = safeCall {
        network.service().topupReseller(ResellerTopupRequest(userId, amount, notes.ifBlank { "Wallet Top-up" })).message
            ?: "Balance updated successfully."
    }

    suspend fun resetResellerPassword(userId: String): ApiResult<String> = safeCall {
        network.service().resetResellerPassword(userId).message ?: "Password reset."
    }

    suspend fun getSmsBalance(): ApiResult<SmsBalanceResponse> = safeCall { network.service().getSmsBalance() }

    suspend fun sendSms(recipient: String, message: String): ApiResult<String> = safeCall {
        network.service().sendSms(SmsSendRequest(recipient, message)).message ?: "SMS sent."
    }

    suspend fun getSmsLogs(): ApiResult<List<SmsLogItem>> = safeCall { network.service().getSmsLogs().data }

    suspend fun getOutageBroadcasts(): ApiResult<OutageOverviewData> = safeCall {
        network.service().getOutageBroadcasts().data ?: OutageOverviewData()
    }

    suspend fun getOutagePreview(
        areaId: String? = null,
        subAreaId: String? = null,
        deviceId: String? = null,
        resellerId: String? = null,
    ): ApiResult<OutagePreviewData> = safeCall {
        network.service().getOutagePreview(
            scope = "filtered",
            areaId = areaId?.takeIf { it.isNotBlank() && it != "all" },
            subAreaId = subAreaId?.takeIf { it.isNotBlank() && it != "all" },
            deviceId = deviceId?.takeIf { it.isNotBlank() && it != "all" },
            resellerId = resellerId?.takeIf { it.isNotBlank() && it != "all" },
            includeCustomers = 1,
        ).data ?: OutagePreviewData()
    }

    suspend fun createOutageBroadcast(req: CreateOutageRequest): ApiResult<String> = safeCall {
        network.service().createOutageBroadcast(req).message ?: "Broadcast sent successfully."
    }

    suspend fun resolveOutageBroadcast(id: Int): ApiResult<String> = safeCall {
        network.service().resolveOutageBroadcast(id).message ?: "Marked as resolved."
    }

    suspend fun sendCustomerAppNotice(title: String, message: String, type: String): ApiResult<String> = safeCall {
        network.service().sendCustomerAppNotice(TenantPushNotificationRequest(title, message, type, "all")).message
            ?: "Notification sent to clients."
    }

    suspend fun getActivityLogs(): ApiResult<List<ActivityLogItem>> = safeCall {
        network.service().getActivityLogs().data?.items ?: emptyList()
    }

    suspend fun getCompanyProfile(): ApiResult<CompanyProfileDto> = safeCall {
        network.service().getCompanyProfile().data ?: CompanyProfileDto()
    }

    suspend fun updateCompanyProfile(req: UpdateCompanyProfileRequest): ApiResult<String> = safeCall {
        network.service().updateCompanyProfile(req).message ?: "Company profile updated."
    }

    suspend fun getSaasNotices(): ApiResult<SaasNoticesResponse> = safeCall {
        network.service().getSaasNotices("isp_app")
    }
}
