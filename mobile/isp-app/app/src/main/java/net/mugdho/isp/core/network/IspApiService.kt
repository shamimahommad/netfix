package net.mugdho.isp.core.network

import net.mugdho.isp.core.model.ActiveSessionItem
import net.mugdho.isp.core.model.ActivityLogsData
import net.mugdho.isp.core.model.AdminLoginRequest
import net.mugdho.isp.core.model.AdminLoginResponse
import net.mugdho.isp.core.model.ApiEnvelope
import net.mugdho.isp.core.model.AppConfigResponse
import net.mugdho.isp.core.model.BillingAccountItem
import net.mugdho.isp.core.model.BindMacRequest
import net.mugdho.isp.core.model.BulkRenewRequest
import net.mugdho.isp.core.model.BulkRenewResponse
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
import net.mugdho.isp.core.model.CustomerSessionLogsData
import net.mugdho.isp.core.model.CustomerTaskLogItem
import net.mugdho.isp.core.model.CutoffStatusResponse
import net.mugdho.isp.core.model.DashboardChartsResponse
import net.mugdho.isp.core.model.DashboardStats
import net.mugdho.isp.core.model.FtthBoxItem
import net.mugdho.isp.core.model.HeartbeatRequest
import net.mugdho.isp.core.model.InvoiceItem
import net.mugdho.isp.core.model.LogoutRequest
import net.mugdho.isp.core.model.MeResponse
import net.mugdho.isp.core.model.RemoteRouterVerifyRequest
import net.mugdho.isp.core.model.StaffRemoteRouterResponse
import net.mugdho.isp.core.model.NetworkDeviceItem
import net.mugdho.isp.core.model.NextCodeResponse
import net.mugdho.isp.core.model.OltOnusData
import net.mugdho.isp.core.model.OnboardCustomerRequest
import net.mugdho.isp.core.model.OnlineTransactionsData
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
import net.mugdho.isp.core.model.ResellerLedgerResponse
import net.mugdho.isp.core.model.ResellerTopupRequest
import net.mugdho.isp.core.model.ReserveIdRequest
import net.mugdho.isp.core.model.ReserveIdResponse
import net.mugdho.isp.core.model.SaasNoticesResponse
import net.mugdho.isp.core.model.ServiceAreaItem
import net.mugdho.isp.core.model.SimpleResponse
import net.mugdho.isp.core.model.SmsBalanceResponse
import net.mugdho.isp.core.model.SmsLogResponse
import net.mugdho.isp.core.model.SmsSendRequest
import net.mugdho.isp.core.model.SubAreaItem
import net.mugdho.isp.core.model.TenantPushNotificationRequest
import net.mugdho.isp.core.model.TicketsResponse
import net.mugdho.isp.core.model.UpdateCompanyProfileRequest
import net.mugdho.isp.core.model.UpdateCustomerRequest
import net.mugdho.isp.core.model.UpdatePackageRequest
import net.mugdho.isp.core.model.UpdateTicketStatusRequest
import retrofit2.http.Body
import retrofit2.http.GET
import retrofit2.http.PATCH
import retrofit2.http.POST
import retrofit2.http.PUT
import retrofit2.http.Path
import retrofit2.http.Query

interface IspApiService {

    @POST("auth/login")
    suspend fun login(@Body body: AdminLoginRequest): AdminLoginResponse

    @POST("auth/logout")
    suspend fun logout(@Body body: LogoutRequest): SimpleResponse

    @GET("auth/me")
    suspend fun getMe(): MeResponse

    @POST("auth/change-password")
    suspend fun changePassword(@Body body: ChangePasswordRequest): SimpleResponse

    @GET("apps/version-check")
    suspend fun getAppConfig(
        @Query("app_key") appKey: String = "isp_app",
        @Query("version_code") versionCode: Int,
        @Query("version_name") versionName: String,
        @Query("device_id") deviceId: String,
    ): AppConfigResponse

    @POST("apps/heartbeat")
    suspend fun sendHeartbeat(@Body body: HeartbeatRequest): AppConfigResponse

    @GET("apps/notices")
    suspend fun getSaasNotices(@Query("app_key") appKey: String = "isp_app"): SaasNoticesResponse

    // ---------------- DASHBOARD ----------------
    @GET("dashboard/stats")
    suspend fun getDashboardStats(): DashboardStats

    @GET("dashboard/charts")
    suspend fun getDashboardCharts(): DashboardChartsResponse

    // ---------------- CUSTOMERS ----------------
    @GET("customers")
    suspend fun getCustomers(
        @Query("page") page: Int = 1,
        @Query("limit") limit: Int = 60,
        @Query("type") type: String? = null,
        @Query("status") status: String? = null,
        @Query("search") search: String? = null,
        @Query("area") area: String? = null,
        @Query("serverId") serverId: String? = null,
        @Query("ownerId") ownerId: String? = null,
    ): PaginatedEnvelope<CustomerListItem>

    @GET("task-logs/customers/{id}")
    suspend fun getCustomerTaskLogs(@Path("id") id: String): ApiEnvelope<List<CustomerTaskLogItem>>

    @GET("customers/logs/{id}")
    suspend fun getCustomerSessionLogs(
        @Path("id") id: String,
        @Query("tab") tab: String = "sessions",
    ): ApiEnvelope<CustomerSessionLogsData>

    @GET("customers/{id}")
    suspend fun getCustomerDetail(
        @Path("id") id: String,
        @Query("skip_live_check") skipLiveCheck: Int = 1,
    ): ApiEnvelope<CustomerDetailPayload>

    @PATCH("customers/{id}")
    suspend fun updateCustomer(
        @Path("id") id: String,
        @Body body: UpdateCustomerRequest,
    ): SimpleResponse

    @POST("customers/{id}/toggle-suspend")
    suspend fun toggleSuspend(@Path("id") id: String): CustomerActionResponse

    @POST("customers/{id}/disconnect")
    suspend fun disconnectPppoe(@Path("id") id: String): CustomerActionResponse

    @POST("customers/{id}/ping")
    suspend fun pingCustomer(@Path("id") id: String): CustomerActionResponse

    @POST("customers/{id}/refresh-onu")
    suspend fun refreshCustomerOnu(@Path("id") id: String): CustomerActionResponse

    @POST("customers/{id}/bind-mac")
    suspend fun bindCustomerMac(
        @Path("id") id: String,
        @Body body: BindMacRequest,
    ): CustomerActionResponse

    @POST("customers/{id}/mark-left")
    suspend fun markCustomerLeft(@Path("id") id: String): SimpleResponse

    @POST("customers/{id}/activate-left")
    suspend fun activateCustomerLeft(@Path("id") id: String): SimpleResponse

    @GET("customers/{id}/remote-router/status")
    suspend fun getRemoteRouterStatus(@Path("id") id: String): StaffRemoteRouterResponse

    @POST("customers/{id}/remote-router/request")
    suspend fun requestRemoteRouter(@Path("id") id: String): StaffRemoteRouterResponse

    @POST("customers/{id}/remote-router/verify")
    suspend fun verifyRemoteRouter(
        @Path("id") id: String,
        @Body body: RemoteRouterVerifyRequest,
    ): StaffRemoteRouterResponse

    @POST("customers/{id}/remote-router/close")
    suspend fun closeRemoteRouter(@Path("id") id: String): StaffRemoteRouterResponse

    @GET("customers/{id}/invoices")
    suspend fun getCustomerInvoices(@Path("id") id: String): ApiEnvelope<List<InvoiceItem>>

    @GET("customers/next-code")
    suspend fun getNextCustomerCode(): NextCodeResponse

    @POST("customers/reserve-id")
    suspend fun reserveCustomerId(@Body body: ReserveIdRequest = ReserveIdRequest()): ReserveIdResponse

    @POST("customers/release-id")
    suspend fun releaseCustomerId(@Body body: ReleaseIdRequest): SimpleResponse

    @POST("customers/onboard")
    suspend fun onboardCustomer(@Body body: OnboardCustomerRequest): SimpleResponse

    // ---------------- PACKAGES & AREAS ----------------
    @GET("access-profiles/dropdown")
    suspend fun getPackagesDropdown(): ApiEnvelope<List<PackageDropdownItem>>

    @GET("access-profiles")
    suspend fun getPackages(
        @Query("page") page: Int = 1,
        @Query("limit") limit: Int = 100,
        @Query("serverId") serverId: String? = null,
        @Query("protocol") protocol: String? = null,
    ): PaginatedEnvelope<PackagePlanItem>

    @POST("access-profiles")
    suspend fun createPackage(@Body body: CreatePackageRequest): SimpleResponse

    @PUT("access-profiles/{id}")
    suspend fun updatePackage(@Path("id") id: String, @Body body: UpdatePackageRequest): SimpleResponse

    @GET("service-area/areas")
    suspend fun getServiceAreas(): ApiEnvelope<List<ServiceAreaItem>>

    @POST("service-area/areas")
    suspend fun createServiceArea(@Body body: CreateAreaRequest): SimpleResponse

    @GET("service-area/sub-areas")
    suspend fun getSubAreas(): ApiEnvelope<List<SubAreaItem>>

    @POST("service-area/sub-areas")
    suspend fun createSubArea(@Body body: CreateSubAreaRequest): SimpleResponse

    // ---------------- BILLING & PAYMENTS ----------------
    @POST("billing/renew")
    suspend fun renewCustomer(@Body body: RenewCustomerRequest): SimpleResponse

    @POST("billing/bulk-renew")
    suspend fun bulkRenew(@Body body: BulkRenewRequest): BulkRenewResponse

    @POST("billing/change-package")
    suspend fun changeCustomerPackage(@Body body: ChangePackageRequest): SimpleResponse

    @GET("billing/accounts/{type}")
    suspend fun getBillingAccounts(
        @Path("type") type: String,
        @Query("limit") limit: Int = 80,
        @Query("search") search: String? = null,
    ): PaginatedEnvelope<BillingAccountItem>

    @GET("billing/invoices")
    suspend fun getInvoices(
        @Query("page") page: Int = 1,
        @Query("limit") limit: Int = 50,
        @Query("status") status: String? = null,
        @Query("search") search: String? = null,
    ): PaginatedEnvelope<InvoiceItem>

    @POST("billing/invoices/{id}/cancel")
    suspend fun cancelInvoice(@Path("id") id: String): SimpleResponse

    @POST("payments")
    suspend fun recordPayment(@Body body: RecordPaymentRequest): SimpleResponse

    @GET("payments/online-transactions")
    suspend fun getOnlineTransactions(
        @Query("page") page: Int = 1,
        @Query("limit") limit: Int = 40,
    ): ApiEnvelope<OnlineTransactionsData>

    @GET("payments/recharge-history")
    suspend fun getRechargeHistory(
        @Query("page") page: Int = 1,
        @Query("limit") limit: Int = 40,
    ): PaginatedEnvelope<RechargeHistoryItem>

    @GET("billing/cutoff/status")
    suspend fun getCutoffStatus(): CutoffStatusResponse

    @POST("billing/cutoff/run")
    suspend fun runCutoff(): SimpleResponse

    @POST("billing/reminders/run")
    suspend fun runReminders(): SimpleResponse

    // ---------------- NETWORK, OLT & FTTH ----------------
    @GET("network/devices")
    suspend fun getNetworkDevices(@Query("type") type: String? = null): ApiEnvelope<List<NetworkDeviceItem>>

    @GET("network/devices/dropdown")
    suspend fun getNetworkDevicesDropdown(): ApiEnvelope<List<NetworkDeviceItem>>

    @POST("network/devices")
    suspend fun createNetworkDevice(@Body body: CreateNetworkDeviceRequest): SimpleResponse

    @POST("network/devices/olt")
    suspend fun createOltDevice(@Body body: CreateNetworkDeviceRequest): SimpleResponse

    @POST("network/devices/{id}/ping-now")
    suspend fun pingNetworkDevice(@Path("id") id: String): PingDeviceResponse

    @GET("network/mikrotik/sessions")
    suspend fun getActiveSessions(@Query("serverId") serverId: String? = null): ApiEnvelope<List<ActiveSessionItem>>

    @GET("network/devices/{id}/onus")
    suspend fun getOltOnus(
        @Path("id") id: String,
        @Query("pon") pon: Int? = null,
    ): ApiEnvelope<OltOnusData>

    @POST("network/devices/{id}/sync-olt")
    suspend fun syncOlt(@Path("id") id: String): SimpleResponse

    @GET("network/mikrotik/pppoe-logs")
    suspend fun getPppoeLogs(
        @Query("limit") limit: Int = 100,
        @Query("router_id") routerId: String? = null,
        @Query("event_type") eventType: String? = null,
        @Query("search") search: String? = null,
        @Query("force") force: Int? = null,
    ): PppoeLogsResponse

    @GET("ftth/boxes")
    suspend fun getFtthBoxes(): ApiEnvelope<List<FtthBoxItem>>

    @POST("ftth/boxes")
    suspend fun createFtthBox(@Body body: CreateFtthBoxRequest): SimpleResponse

    // ---------------- TICKETS ----------------
    @GET("support/tickets")
    suspend fun getTickets(
        @Query("status") status: String? = null,
        @Query("search") search: String? = null,
    ): TicketsResponse

    @POST("support/tickets")
    suspend fun createTicket(@Body body: CreateTicketRequest): SimpleResponse

    @PUT("support/tickets/{id}/status")
    suspend fun updateTicketStatus(
        @Path("id") id: String,
        @Body body: UpdateTicketStatusRequest,
    ): SimpleResponse

    // ---------------- RESELLERS ----------------
    @GET("resellers")
    suspend fun getResellers(): ApiEnvelope<List<ResellerItem>>

    @POST("resellers")
    suspend fun createReseller(@Body body: ResellerCreateRequest): SimpleResponse

    @GET("resellers/{id}/ledger")
    suspend fun getResellerLedger(@Path("id") id: String): ResellerLedgerResponse

    @POST("resellers/add-balance")
    suspend fun topupReseller(@Body body: ResellerTopupRequest): SimpleResponse

    @POST("resellers/{id}/reset-password")
    suspend fun resetResellerPassword(@Path("id") id: String): SimpleResponse

    // ---------------- SMS ----------------
    @GET("sms/balance")
    suspend fun getSmsBalance(): SmsBalanceResponse

    @POST("sms/send")
    suspend fun sendSms(@Body body: SmsSendRequest): SimpleResponse

    @GET("sms/log")
    suspend fun getSmsLogs(@Query("limit") limit: Int = 40): SmsLogResponse

    // ---------------- OUTAGES, APPS & AUDIT ----------------
    @GET("outage-broadcasts")
    suspend fun getOutageBroadcasts(): ApiEnvelope<OutageOverviewData>

    @GET("outage-broadcasts/preview-count")
    suspend fun getOutagePreview(
        @Query("scope") scope: String = "filtered",
        @Query("areaId") areaId: String? = null,
        @Query("subAreaId") subAreaId: String? = null,
        @Query("deviceId") deviceId: String? = null,
        @Query("resellerId") resellerId: String? = null,
        @Query("includeCustomers") includeCustomers: Int = 1,
    ): ApiEnvelope<OutagePreviewData>

    @POST("outage-broadcasts")
    suspend fun createOutageBroadcast(@Body body: CreateOutageRequest): SimpleResponse

    @POST("outage-broadcasts/{id}/resolve")
    suspend fun resolveOutageBroadcast(@Path("id") id: Int): SimpleResponse

    @POST("tenant/apps/notifications")
    suspend fun sendCustomerAppNotice(@Body body: TenantPushNotificationRequest): SimpleResponse

    @GET("activity-logs")
    suspend fun getActivityLogs(@Query("limit") limit: Int = 40): ApiEnvelope<ActivityLogsData>

    @GET("company/profile")
    suspend fun getCompanyProfile(): ApiEnvelope<CompanyProfileDto>

    @PUT("company/profile")
    suspend fun updateCompanyProfile(@Body body: UpdateCompanyProfileRequest): SimpleResponse
}
